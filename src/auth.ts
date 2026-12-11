// Вход и сессии. Регистрация = первый вход через Telegram:
// 1) сайт создаёт запрос на вход (код для ссылки t.me/<бот>?start=login_<код> и секрет опроса, который знает только этот браузер);
// 2) человек открывает бота и нажимает «Войти» — бот показывает, с какого устройства начат вход (защита от чужих ссылок);
// 3) сайт опрашивает запрос своим секретом и получает сессию (cookie httpOnly; в базе только SHA-256 токена).
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { unscoped, type User } from "./db.js";
import { config } from "./config.js";
import { OWNER_USER_ID, runAs } from "./user.js";
import { seedIfNeeded } from "./settings.js";
import { log } from "./log.js";
import { cancelChatgptLogin, wipeUserCodex } from "./llm/userCodex.js";

export const SESSION_COOKIE = "now_sid";
const SESSION_MS = 365 * 86400_000;
const LOGIN_TTL_MS = 10 * 60_000;
const INSTALL_TTL_MS = 24 * 3600_000;

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const newToken = (bytes: number) => randomBytes(bytes).toString("base64url");
function sameHash(a: string, b: string): boolean {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

// ---------- Бот и ссылка входа ----------

let botUsername = config.botUsername;
export function setBotUsername(u: string | undefined): void {
  if (u) botUsername = u;
}
export const loginLink = (code: string): string | null => (botUsername ? `https://t.me/${botUsername}?start=login_${code}` : null);

// ---------- Лимит попыток (в памяти, по IP) ----------

const hits = new Map<string, number[]>();
export function rateLimited(key: string, max: number, windowMs: number, now = Date.now()): boolean {
  const xs = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  xs.push(now);
  hits.set(key, xs);
  if (hits.size > 5000) for (const [k, v] of hits) if (!v.some((t) => now - t < windowMs)) hits.delete(k);
  return xs.length > max;
}

export function clientIp(req: IncomingMessage): string {
  const xf = req.headers["x-forwarded-for"];
  const first = (Array.isArray(xf) ? xf[0] : xf)?.split(",")[0]?.trim();
  return first || req.socket.remoteAddress || "?";
}

/** «iPhone · Safari» — чтобы в боте было видно, где начат вход */
export function deviceLabel(ua: string | null | undefined): string {
  const s = ua ?? "";
  const device = /iPhone/.test(s) ? "iPhone" : /iPad/.test(s) ? "iPad" : /Android/.test(s) ? "Android" : /Mac OS X|Macintosh/.test(s) ? "Mac"
    : /Windows/.test(s) ? "Windows" : /Linux/.test(s) ? "Linux" : "устройство";
  const browser = /YaBrowser/.test(s) ? "Яндекс Браузер" : /Edg\//.test(s) ? "Edge" : /OPR\//.test(s) ? "Opera" : /Firefox|FxiOS/.test(s) ? "Firefox"
    : /CriOS|Chrome\//.test(s) ? "Chrome" : /Safari\//.test(s) ? "Safari" : "браузер";
  return `${device} · ${browser}`;
}

// ---------- Запрос на вход ----------

export async function startLogin(opts: { consent: boolean; ua?: string | null }): Promise<{ code: string; poll: string; link: string | null; ttl_s: number }> {
  const code = newToken(18), poll = newToken(24);
  await unscoped.loginRequest.create({
    data: { code_hash: sha(code), poll_hash: sha(poll), consent: opts.consent, ua: opts.ua?.slice(0, 300) ?? null, expires_at: new Date(Date.now() + LOGIN_TTL_MS) },
  });
  return { code, poll, link: loginLink(code), ttl_s: LOGIN_TTL_MS / 1000 };
}

const fresh = (r: { expires_at: Date }) => r.expires_at.getTime() > Date.now();

/** Бот: человек открыл ссылку входа. null — ссылка устарела или её уже открыл другой человек. */
export async function botSawLogin(code: string, tgId: number): Promise<{ id: number; device: string } | null> {
  const r = await unscoped.loginRequest.findUnique({ where: { code_hash: sha(code) } });
  if (!r || r.kind !== "login" || !fresh(r) || !["pending", "seen"].includes(r.status)) return null;
  if (r.tg_id !== null && r.tg_id !== BigInt(tgId)) return null;
  await unscoped.loginRequest.update({ where: { id: r.id }, data: { status: "seen", tg_id: BigInt(tgId) } });
  return { id: r.id, device: deviceLabel(r.ua) };
}

export interface TgUser { id: number; first_name?: string; last_name?: string; username?: string }

/** Бот: «Войти» или «Это не я». Подтверждение создаёт аккаунт, если его ещё нет. */
export async function botAnswerLogin(id: number, tg: TgUser, ok: boolean): Promise<"ok" | "rejected" | "expired" | "blocked"> {
  const r = await unscoped.loginRequest.findUnique({ where: { id } });
  if (!r || r.kind !== "login" || r.status !== "seen" || r.tg_id !== BigInt(tg.id) || !fresh(r)) return "expired";
  if (!ok) {
    await unscoped.loginRequest.update({ where: { id }, data: { status: "rejected" } });
    return "rejected";
  }
  const user = await userForTelegram(tg, r.consent);
  if (user.status !== "active") {
    await unscoped.loginRequest.update({ where: { id }, data: { status: "rejected" } });
    return "blocked";
  }
  await unscoped.loginRequest.update({ where: { id }, data: { status: "confirmed", user_id: user.id } });
  log.info({ tag: "auth", user: user.id }, "login confirmed");
  return "ok";
}

async function userForTelegram(tg: TgUser, consent: boolean): Promise<User> {
  const tgId = BigInt(tg.id);
  const name = [tg.first_name, tg.last_name].filter(Boolean).join(" ").trim().slice(0, 100) || null;
  const existing = await unscoped.user.findUnique({ where: { tg_id: tgId } });
  if (existing) {
    return unscoped.user.update({
      where: { id: existing.id },
      data: {
        tg_username: tg.username ?? existing.tg_username, name: existing.name && existing.id === OWNER_USER_ID ? existing.name : name ?? existing.name,
        ...(consent && !existing.accepted_terms_at ? { accepted_terms_at: new Date() } : {}),
      },
    });
  }
  const u = await unscoped.user.create({ data: { tg_id: tgId, tg_username: tg.username ?? null, name, accepted_terms_at: consent ? new Date() : null } });
  await runAs(u.id, () => seedIfNeeded());
  log.info({ tag: "auth", user: u.id }, "user registered");
  return u;
}

/** Сайт: состояние запроса на вход; подтверждён — одноразово выдаёт новую сессию */
export async function pollLogin(code: string, poll: string, ua?: string | null):
  Promise<{ status: "pending" | "seen" | "rejected" | "expired" } | { status: "ok"; token: string; userId: number }> {
  const r = await unscoped.loginRequest.findUnique({ where: { code_hash: sha(code) } });
  if (!r || r.kind !== "login" || !r.poll_hash || !sameHash(r.poll_hash, sha(poll))) return { status: "expired" };
  if (r.status === "rejected") return { status: "rejected" };
  if (!fresh(r) || r.status === "used") return { status: "expired" };
  if (r.status !== "confirmed" || r.user_id === null) return { status: r.status === "seen" ? "seen" : "pending" };
  const used = await unscoped.loginRequest.updateMany({ where: { id: r.id, status: "confirmed" }, data: { status: "used" } });
  if (used.count !== 1) return { status: "expired" };
  return { status: "ok", token: await createSession(r.user_id, ua), userId: r.user_id };
}

// ---------- Перенос входа в приложение на экране «Домой» ----------

/** Одноразовый токен (24 часа): ссылка ?t=… открывает установленное приложение уже с входом */
export async function createInstallToken(userId: number): Promise<string> {
  const code = newToken(18);
  await unscoped.loginRequest.create({
    data: { kind: "install", code_hash: sha(code), status: "confirmed", user_id: userId, expires_at: new Date(Date.now() + INSTALL_TTL_MS) },
  });
  return code;
}

export async function redeemInstallToken(code: string, ua?: string | null): Promise<string | null> {
  if (!/^[A-Za-z0-9_-]{16,40}$/.test(code)) return null;
  const r = await unscoped.loginRequest.findUnique({ where: { code_hash: sha(code) } });
  if (!r || r.kind !== "install" || r.status !== "confirmed" || r.user_id === null || !fresh(r)) return null;
  const used = await unscoped.loginRequest.updateMany({ where: { id: r.id, status: "confirmed" }, data: { status: "used" } });
  if (used.count !== 1) return null;
  const user = await unscoped.user.findUnique({ where: { id: r.user_id } });
  if (!user || user.status !== "active") return null;
  return createSession(r.user_id, ua);
}

// ---------- Сессии ----------

export async function createSession(userId: number, ua?: string | null): Promise<string> {
  const token = newToken(32);
  await unscoped.session.create({ data: { id: sha(token), user_id: userId, expires_at: new Date(Date.now() + SESSION_MS), ua: ua?.slice(0, 300) ?? null } });
  return token;
}

export function readCookie(req: IncomingMessage, name: string): string | null {
  const raw = req.headers.cookie;
  if (!raw) return null;
  for (const part of raw.split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim() || null;
  }
  return null;
}

/** Пользователь по cookie сессии; null — не вошёл, сессия истекла или аккаунт заблокирован */
export async function sessionUser(req: IncomingMessage): Promise<User | null> {
  const token = readCookie(req, SESSION_COOKIE);
  if (!token || token.length > 100) return null;
  const s = await unscoped.session.findUnique({ where: { id: sha(token) }, include: { user: true } });
  if (!s || s.expires_at.getTime() < Date.now() || s.user.status !== "active") return null;
  if (Date.now() - s.last_seen_at.getTime() > 10 * 60_000) {
    const now = new Date();
    void unscoped.session.update({ where: { id: s.id }, data: { last_seen_at: now } }).catch(() => undefined);
    void unscoped.user.update({ where: { id: s.user_id }, data: { last_seen_at: now } }).catch(() => undefined);
  }
  return s.user;
}

export async function endSession(req: IncomingMessage): Promise<void> {
  const token = readCookie(req, SESSION_COOKIE);
  if (token) await unscoped.session.deleteMany({ where: { id: sha(token) } });
}

/** Set-Cookie сессии: только для /app, недоступна скриптам, не уходит на чужие сайты */
export function sessionCookie(token: string | null, secure: boolean): string {
  const base = `${SESSION_COOKIE}=${token ?? ""}; Path=/app; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`;
  return `${base}; Max-Age=${token ? SESSION_MS / 1000 : 0}`;
}

export const isHttps = (req: IncomingMessage) => req.headers["x-forwarded-proto"] === "https";

/** POST только со своего сайта (Origin совпадает с Host) — защита от подделки запросов */
export function sameOrigin(req: IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    return new URL(origin).host === (req.headers["x-forwarded-host"] ?? req.headers.host);
  } catch {
    return false;
  }
}

// ---------- Аккаунт ----------

/** Удалить аккаунт со всеми данными (каскад) и доступом к ИИ. Аккаунт владельца так не удаляется. */
export async function deleteAccount(userId: number): Promise<void> {
  if (userId === OWNER_USER_ID) throw new Error("аккаунт владельца не удаляется");
  await runAs(userId, () => cancelChatgptLogin());
  await unscoped.user.delete({ where: { id: userId } });
  await wipeUserCodex(userId).catch(() => undefined);
  log.info({ tag: "auth", user: userId }, "account deleted");
}

/** Раз в час: старые запросы на вход и истёкшие сессии */
export async function cleanupAuth(now = new Date()): Promise<void> {
  await unscoped.loginRequest.deleteMany({ where: { expires_at: { lt: new Date(now.getTime() - 86400_000) } } });
  await unscoped.session.deleteMany({ where: { expires_at: { lt: now } } });
}
