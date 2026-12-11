// Загрузка чужой ссылки-календаря с сервера — без доступа во внутреннюю сеть.
// Ссылку вводит пользователь, поэтому: только https и порт 443, адрес сайта должен быть публичным
// (проверяется на каждом соединении, в том числе после перенаправлений), не больше 5 МБ и 30 секунд.
import https from "node:https";
import dns from "node:dns";
import net from "node:net";

const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";
const MAX_BYTES = 5 * 1024 * 1024;
const MAX_REDIRECTS = 3;

/** Адрес не из интернета: локальный, частная сеть, служебные диапазоны */
export function privateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19));
  }
  const x = ip.toLowerCase();
  if (x.startsWith("::ffff:")) return privateIp(x.slice(7)) || !net.isIPv4(x.slice(7));
  // Публичные IPv6 — только 2000::/3, кроме документационных и 6to4 (в них может быть зашит частный IPv4)
  return !/^[23]/.test(x) || x.startsWith("2001:db8") || x.startsWith("2002:");
}

class BlockedError extends Error {}

type LookupCb = (err: NodeJS.ErrnoException | null, address: string | dns.LookupAddress[], family?: number) => void;

/** DNS с проверкой: все адреса имени должны быть публичными */
function safeLookup(host: string, opts: dns.LookupOptions, cb: LookupCb): void {
  dns.lookup(host, { ...opts, all: true }, (err, addrs) => {
    if (err) return cb(err, "");
    const list = addrs as unknown as dns.LookupAddress[];
    if (!list.length || list.some((a) => privateIp(a.address))) return cb(new BlockedError("адрес во внутренней сети") as NodeJS.ErrnoException, "");
    if (opts.all) cb(null, list);
    else cb(null, list[0].address, list[0].family);
  });
}

/** Проверка ссылки до запроса: https, порт 443, без логина в адресе, не внутренний IP */
export function checkUrl(raw: string): URL {
  let u: URL;
  try { u = new URL(raw.trim().replace(/^webcal:/i, "https:")); } catch { throw new BlockedError("это не ссылка"); }
  if (u.protocol !== "https:") throw new BlockedError("нужна ссылка https:// или webcal://");
  if (u.port && u.port !== "443") throw new BlockedError("ссылка с нестандартным портом не подходит");
  if (u.username || u.password) throw new BlockedError("ссылка с логином не подходит");
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".internal") || !host.includes(".") && !net.isIP(host)) {
    throw new BlockedError("адрес во внутренней сети");
  }
  if (net.isIP(host) && privateIp(host)) throw new BlockedError("адрес во внутренней сети");
  return u;
}

/** GET чужой ссылки: текст ответа или ошибка с понятным текстом */
export async function safeGetText(raw: string, hops = 0): Promise<string> {
  const u = checkUrl(raw);
  return new Promise((resolve, reject) => {
    const req = https.get(u, {
      headers: { "User-Agent": UA, Accept: "text/calendar, */*" },
      lookup: safeLookup as unknown as typeof dns.lookup, timeout: 30000, agent: false,
    }, (res) => {
      const code = res.statusCode ?? 0;
      if (code >= 300 && code < 400 && res.headers.location) {
        res.resume();
        if (hops >= MAX_REDIRECTS) return reject(new Error("слишком много перенаправлений"));
        let next: string;
        try { next = new URL(res.headers.location, u).toString(); } catch { return reject(new Error("неверное перенаправление")); }
        return safeGetText(next, hops + 1).then(resolve, reject);
      }
      if (code !== 200) { res.resume(); return reject(new Error(`HTTP ${code}`)); }
      let size = 0;
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => {
        size += c.length;
        if (size > MAX_BYTES) req.destroy(new Error("календарь больше 5 МБ"));
        else chunks.push(c);
      });
      res.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
      res.on("error", reject);
    });
    req.on("timeout", () => req.destroy(new Error("сайт не ответил за 30 секунд")));
    req.on("error", (e) => reject(e instanceof BlockedError ? e : new Error(String((e as Error).message || e))));
  });
}
