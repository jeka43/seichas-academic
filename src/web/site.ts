// Сайт-презентация на корне домена: статические страницы из src/web/site/. Индексируется (в отличие от приложения).
import type { IncomingMessage, ServerResponse } from "node:http";
import { readFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "../config.js";

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "site");
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml; charset=utf-8", ".png": "image/png", ".txt": "text/plain; charset=utf-8", ".xml": "application/xml; charset=utf-8",
};
const sha = (b: Buffer | string) => createHash("sha1").update(b).digest("hex").slice(0, 12);

// Подстановки в страницах: {{URL}} — адрес сайта, {{OPERATOR}}/{{CONTACT}} — для политики и условий
const VARS: Record<string, string> = {
  URL: config.publicUrl,
  OPERATOR: process.env.LEGAL_OPERATOR || "Администрация сервиса «Сейчас»",
  CONTACT: process.env.LEGAL_CONTACT || "через Telegram-бота сервиса",
};

interface F { body: Buffer; type: string; etag: string }
const files = new Map<string, F>();
function load(): void {
  let names: string[] = [];
  try { names = readdirSync(DIR); } catch { return; }
  for (const f of names) {
    let body = readFileSync(path.join(DIR, f));
    const type = TYPES[path.extname(f)] ?? "application/octet-stream";
    if (/\.(html|txt|xml)$/.test(f)) body = Buffer.from(body.toString("utf8").replace(/\{\{(URL|OPERATOR|CONTACT)\}\}/g, (_m, k: string) => VARS[k]));
    files.set(f, { body, type, etag: `"${sha(body)}"` });
  }
  // Версии ресурсов по содержимому: после деплоя браузер сразу берёт новые site.css / site.js
  for (const [name, f] of files) {
    if (!name.endsWith(".html")) continue;
    const html = f.body.toString("utf8").replace(/(href|src)="\/(site\.(?:css|js))"/g, (_m, attr, x) => `${attr}="/${x}?v=${files.get(x) ? sha(files.get(x)!.body) : "0"}"`);
    files.set(name, { ...f, body: Buffer.from(html), etag: `"${sha(html)}"` });
  }
}
load();

// Красивые адреса страниц
const ROUTES: Record<string, string> = { "/": "index.html", "/privacy": "privacy.html", "/terms": "terms.html" };

export async function serveSite(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> {
  const method = req.method ?? "GET";
  if (method !== "GET" && method !== "HEAD") return false;
  if (process.env.NODE_ENV !== "production") load(); // локально правки страниц видны без перезапуска
  const name = ROUTES[url.pathname] ?? (/^\/[a-z0-9-]+\.(css|js|svg|png|txt|xml)$/.test(url.pathname) ? url.pathname.slice(1) : null);
  const f = name ? files.get(name) : undefined;
  if (!f) return false;
  const headers: Record<string, string> = {
    "Content-Type": f.type, ETag: f.etag, "X-Content-Type-Options": "nosniff", "Referrer-Policy": "strict-origin-when-cross-origin",
    // Страницы — всегда свежие (ETag), ресурсы с ?v= — навсегда: версия меняется вместе с содержимым
    "Cache-Control": url.searchParams.has("v") ? "public, max-age=31536000, immutable" : f.type.startsWith("text/html") ? "no-cache" : "public, max-age=3600",
  };
  if (req.headers["if-none-match"] === f.etag) return res.writeHead(304, headers), res.end(), true;
  res.writeHead(200, headers);
  res.end(method === "HEAD" ? "" : f.body);
  return true;
}
