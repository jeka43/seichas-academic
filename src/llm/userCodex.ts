// Свой ИИ пользователя: Codex CLI с его входом в ChatGPT (по ссылке или по коду устройства) или с его API-ключом OpenAI.
//
// Изоляция и хранение:
// - доступ (auth.json или ключ) лежит только в БД, зашифрованным (src/crypto.ts), и не пишется в журналы;
// - на время запуска он расшифровывается в CODEX_HOME пользователя: свой каталог с правами 700, свой системный uid
//   (setpriv, CODEX_UID_BASE + id) — чужие каталоги и вход владельца в /root/.codex недоступны; после запуска каталог стирается;
// - процессу передаются только PATH/HOME/CODEX_HOME/LANG — ни токена бота, ни адреса базы;
// - у Codex выключены команды, браузер, плагины и веб-поиск: он только читает текст и отвечает JSON по схеме.
// Codex сам обновляет токены ChatGPT — новые сохраняются обратно в БД.
import { spawn, type ChildProcess } from "node:child_process";
import { chmod, chown, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import * as z from "zod/v4";
import { config } from "../config.js";
import { prisma } from "../db.js";
import { currentUserId, maybeUserId, runAs } from "../user.js";
import { cryptoReady, open, seal } from "../crypto.js";
import { log } from "../log.js";
import { GUARD, readStructured, run, slot, strictSchema } from "./codex.js";

export type AiKind = "chatgpt" | "apikey";
/** ok — работает; expired — вход в ChatGPT сброшен или ключ больше не принимается: приложение просит войти снова */
export type AiStatus = "ok" | "expired";

// ---------- Каталоги и запуск от uid пользователя ----------

const sysUid = (userId: number): number | null => (config.codexUidBase === null ? null : config.codexUidBase + userId);
const homeOf = (userId: number, kind: "run" | "login") => path.join(config.codexUsersDir, `${userId}-${kind}`);
const ANSI = /\x1b\[[0-9;]*m/g;

async function freshHome(userId: number, kind: "run" | "login"): Promise<string> {
  await mkdir(config.codexUsersDir, { recursive: true, mode: 0o711 });
  await chmod(config.codexUsersDir, 0o711); // соседи не видят список каталогов друг друга
  const home = homeOf(userId, kind);
  await rm(home, { recursive: true, force: true });
  await mkdir(home, { mode: 0o700 });
  await own(home, userId);
  return home;
}
async function own(p: string, userId: number): Promise<void> {
  const uid = sysUid(userId);
  if (uid !== null) await chown(p, uid, uid);
}
async function writePrivate(p: string, body: string, userId: number): Promise<void> {
  await writeFile(p, body, { mode: 0o600 });
  await chmod(p, 0o600);
  await own(p, userId);
}
/** Стереть всё Codex-ное пользователя: и запуск, и незавершённый вход */
export async function wipeUserCodex(userId: number): Promise<void> {
  await rm(homeOf(userId, "run"), { recursive: true, force: true });
  await rm(homeOf(userId, "login"), { recursive: true, force: true });
}

const userEnv = (home: string): NodeJS.ProcessEnv => ({
  PATH: process.env.PATH ?? "/usr/local/bin:/usr/bin:/bin", HOME: home, CODEX_HOME: home, LANG: "C.UTF-8", TZ: process.env.TZ ?? "UTC",
});
function command(userId: number, args: string[]): { bin: string; args: string[] } {
  const uid = sysUid(userId);
  return uid === null ? { bin: config.codexBin, args } : { bin: "setpriv", args: [`--reuid=${uid}`, `--regid=${uid}`, "--clear-groups", "--", config.codexBin, ...args] };
}

// ---------- Доступ: хранение ----------

const aad = (userId: number) => `ai:${userId}`;
const flags = new Map<number, { kind: AiKind | null; status: AiStatus; at: number }>();

/** Сохранить доступ (новый вход, новый ключ или обновлённые токены) — он снова рабочий */
export async function saveCredential(kind: AiKind, plain: string): Promise<void> {
  const uid = currentUserId();
  const enc = seal(plain, aad(uid));
  await prisma.aiCredential.upsert({ where: { user_id: uid }, create: { kind, enc }, update: { kind, enc, status: "ok", failed_at: null } });
  flags.set(uid, { kind, status: "ok", at: Date.now() });
}

// Codex не смог войти: токены ChatGPT отозваны/протухли или OpenAI не принимает ключ. Лимит подписки — не сюда.
const AUTH_LOST = /\b401\b|unauthori[sz]ed|incorrect api key|invalid[_ ]api[_ ]key|refresh[_ ]token|token[_ ](?:expired|revoked|invalid)|invalid_grant|(?:sign|log)[ -]?in again|re-?authenticat|not logged in|account (?:has been )?deactivated/i;
export const looksLikeLostLogin = (out: string): boolean => AUTH_LOST.test(out) && !/usage limit/i.test(out);

/** Вход сброшен: пометить доступ, выключить ИИ у пользователя (без долгих повторных попыток) и сообщить ему один раз */
async function markExpired(kind: AiKind): Promise<void> {
  const uid = currentUserId();
  const now = new Date();
  const r = await prisma.aiCredential.updateMany({ where: { status: "ok" }, data: { status: "expired", failed_at: now } });
  flags.set(uid, { kind, status: "expired", at: Date.now() });
  if (!r.count) return; // уже помечен — второй раз не беспокоим
  log.warn({ tag: "ai", user: uid, kind }, "ai login lost — user asked to sign in again");
  const { notify } = await import("../push.js");
  await notify({
    title: kind === "chatgpt" ? "Вход в ChatGPT сброшен" : "OpenAI не принимает ваш ключ",
    body: kind === "chatgpt"
      ? "ИИ временно не работает. Откройте «Сейчас» и войдите снова — это минута."
      : "ИИ временно не работает. Откройте «Сейчас» и введите новый API-ключ.",
    tag: "ai-expired", url: "./#ai",
  }, `push:ai-expired:${now.toISOString()}`).catch(() => undefined);
}
async function loadCredential(): Promise<{ kind: AiKind; plain: string; status: AiStatus } | null> {
  const uid = currentUserId();
  const c = await prisma.aiCredential.findUnique({ where: { user_id: uid } });
  if (!c) return null;
  try {
    return { kind: c.kind as AiKind, plain: open(c.enc, aad(uid)), status: c.status as AiStatus };
  } catch {
    log.warn({ tag: "ai", user: uid }, "credential decrypt failed");
    return null;
  }
}
export async function disconnectAi(): Promise<void> {
  const uid = currentUserId();
  cancelChatgptLogin();
  await prisma.aiCredential.deleteMany({});
  flags.set(uid, { kind: null, status: "ok", at: Date.now() });
  await wipeUserCodex(uid);
  log.info({ tag: "ai", user: uid }, "ai disconnected");
}

/** Обновить признак «у пользователя есть свой ИИ» (кэш на минуту; llmEnabled() синхронный) */
export async function refreshAiFlag(force = false): Promise<void> {
  const uid = currentUserId();
  const f = flags.get(uid);
  if (!force && f && Date.now() - f.at < 60_000) return;
  const c = await prisma.aiCredential.findUnique({ where: { user_id: uid }, select: { kind: true, status: true } });
  flags.set(uid, { kind: (c?.kind as AiKind | undefined) ?? null, status: (c?.status as AiStatus | undefined) ?? "ok", at: Date.now() });
}
export const userAiKind = (): AiKind | null => {
  const uid = maybeUserId();
  return uid === null ? null : flags.get(uid)?.kind ?? null;
};
/** Статус подключённого ИИ: null — не подключён */
export const userAiStatus = (): AiStatus | null => {
  const uid = maybeUserId();
  const f = uid === null ? undefined : flags.get(uid);
  return f?.kind ? f.status : null;
};
export const userAiReady = (): boolean => userAiStatus() === "ok" && cryptoReady();

// ---------- Запуск codex exec ----------

// Выключено всё, кроме ответа текстом: команды, браузер, плагины, приложения, веб-поиск
const LOCKDOWN = [
  "shell_tool", "unified_exec", "shell_snapshot", "browser_use", "browser_use_external", "in_app_browser", "apps", "plugins",
  "remote_plugin", "tool_suggest", "skill_search",
].flatMap((f) => ["-c", `features.${f}=false`]).concat(["-c", 'web_search="disabled"']);

// Один запуск на пользователя за раз: Codex может обновить токены, второй запуск не должен их перетереть
const chains = new Map<number, Promise<unknown>>();
function serial<T>(userId: number, fn: () => Promise<T>): Promise<T> {
  const prev = chains.get(userId) ?? Promise.resolve();
  const next = prev.catch(() => undefined).then(fn);
  chains.set(userId, next.finally(() => { if (chains.get(userId) === next) chains.delete(userId); }));
  return next;
}

export async function userCodexStructured<S extends z.ZodType>(
  schema: S, system: string, user: string, opts: { timeoutMs: number; tag: string },
): Promise<z.infer<S> | null> {
  const uid = currentUserId();
  return serial(uid, () => slot(async () => {
    const cred = await loadCredential();
    if (!cred || cred.status !== "ok") return null;
    const started = Date.now();
    const home = await freshHome(uid, "run");
    try {
      const env = userEnv(home);
      if (cred.kind === "chatgpt") await writePrivate(path.join(home, "auth.json"), cred.plain, uid);
      else {
        const c = command(uid, ["login", "--with-api-key"]);
        const r = await run(c.bin, c.args, { input: cred.plain, timeoutMs: 20000, cwd: home, env });
        if (r.code !== 0) { log.warn({ tag: opts.tag, user: uid, code: r.code }, "codex api key login failed"); return null; }
      }
      const dir = path.join(home, "work");
      await mkdir(dir, { mode: 0o700 });
      await own(dir, uid);
      const schemaFile = path.join(dir, "schema.json"), outFile = path.join(dir, "out.json");
      await writePrivate(schemaFile, JSON.stringify(strictSchema(schema)), uid);
      const args = [
        "exec", "--skip-git-repo-check", "--ephemeral", "--ignore-user-config", "--sandbox", "read-only", "--color", "never",
        "-C", dir, "--output-schema", schemaFile, "-o", outFile, "-c", `model_reasoning_effort="${config.codexEffort}"`,
        ...LOCKDOWN, ...(config.codexModel ? ["-m", config.codexModel] : []), "-",
      ];
      const c = command(uid, args);
      const r = await run(c.bin, c.args, { input: `${system}\n\n${GUARD}\n\n${user}`, timeoutMs: opts.timeoutMs, cwd: dir, env });
      const res = await readStructured(schema, outFile, r, { tag: opts.tag, started, logErr: false, user: uid });
      // Вход сброшен — дальше не мучаем Codex повторными попытками, а просим человека войти снова
      if (res === null && r.code !== 0 && !r.timedOut && looksLikeLostLogin(r.stderr + r.stdout)) {
        await markExpired(cred.kind);
        return null;
      }
      // Codex обновил токены ChatGPT — сохраняем новые (иначе через какое-то время вход «протухнет»)
      if (cred.kind === "chatgpt") {
        const now = await readFile(path.join(home, "auth.json"), "utf8").catch(() => null);
        if (now && now.trim() && now !== cred.plain) await saveCredential("chatgpt", now);
      }
      return res;
    } catch (e) {
      log.warn({ tag: opts.tag, user: uid, err: String(e).slice(0, 200) }, "user codex error");
      return null;
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  }));
}

// ---------- Вход через ChatGPT ----------
//
// Основной способ — ссылка, как у `codex login` на компьютере: сервер запускает `codex login` в CODEX_HOME пользователя,
// тот печатает ссылку входа OpenAI. Человек входит в ChatGPT, браузер переходит на http://127.0.0.1:1455/auth/callback?code=…
// (на телефоне эта страница не открывается — это нормально) — человек копирует адрес и вставляет в приложение,
// сервер передаёт его тому же процессу `codex login` (он слушает 127.0.0.1:1455 внутри контейнера), и Codex сохраняет вход.
// Порт у входа Codex один (1455), поэтому одновременно входит только один человек; брошенный вход освобождается через 10 минут.
// Запасной способ — код устройства (`codex login --device-auth`): работает, если в ChatGPT включён «Вход по коду устройства».

export type LoginMode = "link" | "device";
export interface LoginView {
  state: "waiting" | "done" | "failed" | null; mode?: LoginMode; url?: string; code?: string; error?: string; expires_at?: number;
  busy_until?: number; // вход по ссылке занят другим человеком — до этого момента
}
interface LoginState extends LoginView {
  child?: ChildProcess; started: number; oauthState?: string; exited?: Promise<void>;
  callbackOk?: boolean; // OpenAI вернул код, Codex его принял — вход сохраняется, даже если процесс пришлось остановить
}
const logins = new Map<number, LoginState>();
const DEVICE_TTL_MS = 15 * 60_000;
const LINK_TTL_MS = 10 * 60_000;
const LOGIN_PORT = 1455;
const ttl = (st: { mode?: LoginMode }) => (st.mode === "link" ? LINK_TTL_MS : DEVICE_TTL_MS);
/** Кто сейчас держит порт входа по ссылке: процесс `codex login`, пока он не завершился */
let portHolder: { uid: number; until: number; exited: Promise<void> } | null = null;

function friendly(out: string, mode: LoginMode): string {
  const s = out.toLowerCase();
  if (mode === "device" && /device code|device-code|device auth/.test(s) && /(not enabled|disabled|403|forbidden|not allowed)/.test(s)) {
    return "В ChatGPT не включён вход по коду устройства. Войдите по ссылке — так проще.";
  }
  if (/address already in use|addrinuse|os error 98/.test(s)) return "Вход сейчас занят. Попробуйте через минуту.";
  if (/expired|timed out|timeout/.test(s)) return mode === "link" ? "Ссылка устарела. Получите новую." : "Код устарел. Получите новый.";
  if (/state mismatch|invalid state/.test(s)) return "Это адрес от другой попытки входа. Получите новую ссылку и войдите снова.";
  if (/access_denied|denied/.test(s)) return "Вход отменён на странице OpenAI. Получите новую ссылку и попробуйте снова.";
  return mode === "link" ? "Вход не завершён. Получите новую ссылку и попробуйте снова." : "Вход не завершён. Получите новый код и попробуйте снова.";
}

export function loginView(): LoginView {
  const st = logins.get(currentUserId());
  if (!st) return { state: null };
  const { state, mode, url, code, error, busy_until } = st;
  const stale = state === "waiting" && Date.now() - st.started > ttl(st);
  return { state: stale ? "failed" : state, mode, url, code, error: stale ? friendly("expired", mode ?? "link") : error, expires_at: st.started + ttl(st), busy_until };
}

export function cancelChatgptLogin(): void {
  const uid = currentUserId();
  const st = logins.get(uid);
  st?.child?.kill("SIGKILL"); // порт освободится, когда процесс завершится (portHolder снимается там же)
  logins.delete(uid);
}

/** Порт входа по ссылке занят чужим входом, который ещё идёт */
function portBusyFor(uid: number): boolean {
  if (!portHolder || portHolder.uid === uid) return false;
  const other = logins.get(portHolder.uid);
  return Date.now() < portHolder.until && other?.state === "waiting" && !!other.child;
}

/** Освободить порт: брошенный или отменённый вход завершается, ждём его до 3 секунд */
async function releasePort(): Promise<void> {
  const h = portHolder;
  if (!h) return;
  logins.get(h.uid)?.child?.kill("SIGKILL");
  await Promise.race([h.exited, new Promise((r) => setTimeout(r, 3000))]);
  if (portHolder === h) portHolder = null;
}

/**
 * Запустить вход: по ссылке (`codex login`) или по коду устройства (`codex login --device-auth`).
 * Возвращает ссылку (и код для device) или уже идущий вход того же способа.
 */
export async function startChatgptLogin(mode: LoginMode = "link"): Promise<LoginView> {
  const uid = currentUserId();
  if (!cryptoReady()) return { state: "failed", mode, error: "Подключение ИИ на сервере ещё не настроено." };
  const cur = logins.get(uid);
  if (cur?.state === "waiting" && cur.mode === mode && cur.child && Date.now() - cur.started < ttl(cur)) return loginView();
  if (mode === "link" && portBusyFor(uid)) {
    return { state: "failed", mode, busy_until: portHolder!.until, error: "Сейчас через сервер входит другой человек. Попробуйте через пару минут — или войдите по коду устройства." };
  }
  logins.delete(uid);
  if (cur?.child) {
    cur.child.kill("SIGKILL");
    await Promise.race([cur.exited, new Promise((r) => setTimeout(r, 3000))]);
  }
  if (mode === "link") await releasePort(); // порт 1455 должен освободиться

  const home = await freshHome(uid, "login");
  const c = command(uid, mode === "link" ? ["login"] : ["login", "--device-auth"]);
  const child = spawn(c.bin, c.args, { cwd: home, env: userEnv(home), stdio: ["ignore", "pipe", "pipe"] });
  const st: LoginState = { state: null, mode, started: Date.now(), child };
  logins.set(uid, st);
  let out = "";
  const onData = (d: Buffer) => {
    if (out.length > 20000) return;
    out += String(d).replace(ANSI, "");
    if (st.state !== null) return;
    if (mode === "link") {
      const url = /https:\/\/auth\.openai\.com\/oauth\/authorize\?[^\s)"']+/.exec(out)?.[0];
      const state = url ? new URL(url).searchParams.get("state") : null;
      if (url && state) Object.assign(st, { state: "waiting", url, oauthState: state });
    } else {
      const url = /https:\/\/[^\s)]+/.exec(out)?.[0];
      const code = /\b[A-Z0-9]{4}-[A-Z0-9]{4,6}\b/.exec(out)?.[0];
      if (url && code) Object.assign(st, { state: "waiting", url, code });
    }
  };
  // Без обработчика ошибка запуска (нет программы codex) уронила бы весь сервер; «close» придёт следом
  child.on("error", (e) => {
    st.error ??= "Не удалось запустить вход на сервере. Попробуйте позже.";
    log.error({ tag: "ai", user: uid, err: String(e).slice(0, 200) }, "codex login spawn failed");
  });
  child.stdout!.on("data", onData);
  child.stderr!.on("data", onData);
  const timer = setTimeout(() => child.kill("SIGKILL"), ttl(st) + (mode === "link" ? 0 : 60_000));
  st.exited = new Promise<void>((resolve) => {
    child.on("close", (exit) => {
      clearTimeout(timer);
      if (portHolder?.exited === st.exited) portHolder = null;
      void runAs(uid, async () => {
        try {
          if (logins.get(uid) !== st) return; // отменён или начат новый
          const auth = await readFile(path.join(home, "auth.json"), "utf8").catch(() => null);
          if ((exit === 0 || st.callbackOk) && auth && auth.trim().length > 10) {
            await saveCredential("chatgpt", auth);
            Object.assign(st, { state: "done", url: undefined, code: undefined, oauthState: undefined });
            log.info({ tag: "ai", user: uid, mode }, "chatgpt connected");
          } else {
            Object.assign(st, { state: "failed", error: st.error ?? friendly(out, mode), url: undefined, code: undefined, oauthState: undefined });
            log.warn({ tag: "ai", user: uid, exit, mode }, "chatgpt login not completed");
          }
        } catch (e) {
          Object.assign(st, { state: "failed", error: "Не удалось сохранить вход. Попробуйте ещё раз." });
          log.warn({ tag: "ai", user: uid, err: String(e).slice(0, 200) }, "chatgpt login save failed");
        } finally {
          delete st.child;
          await rm(home, { recursive: true, force: true }).catch(() => undefined);
          resolve();
        }
      });
    });
  });
  if (mode === "link") portHolder = { uid, until: st.started + LINK_TTL_MS, exited: st.exited };
  // Ждём ссылку (и код) — Codex печатает их сразу; до 20 секунд
  for (let i = 0; i < 200 && st.state === null; i++) await Promise.race([new Promise((r) => setTimeout(r, 100)), st.exited]);
  if (st.state === null) {
    child.kill("SIGKILL");
    Object.assign(st, { state: "failed", error: friendly(out, mode) });
    log.warn({ tag: "ai", user: uid, mode }, "chatgpt login did not start");
  }
  return loginView();
}

const PARAM = /^[A-Za-z0-9._~+\/=% -]{1,4096}$/;

/** Из вставленного адреса — параметры ответа OpenAI: code, state, scope или error */
export function callbackParams(pasted: string): { code?: string; state?: string; scope?: string; error?: string } | null {
  const t = pasted.trim();
  const i = t.indexOf("?");
  const q = i >= 0 ? t.slice(i + 1) : t;
  let sp: URLSearchParams;
  try { sp = new URLSearchParams(q.split("#")[0]); } catch { return null; }
  const pick = (k: string) => { const v = sp.get(k); return v && PARAM.test(v) ? v : undefined; };
  const r = { code: pick("code"), state: pick("state"), scope: pick("scope"), error: pick("error") };
  return (r.code || r.error) && r.state ? r : null;
}

/**
 * Завершить вход по ссылке: человек вставил адрес, на который его отправил OpenAI (http://127.0.0.1:1455/auth/callback?code=…).
 * Передаём его процессу `codex login` этого человека и ждём, пока он сохранит вход.
 */
export async function completeChatgptLogin(pasted: string): Promise<LoginView> {
  const uid = currentUserId();
  const st = logins.get(uid);
  if (!st || st.mode !== "link" || st.state !== "waiting" || !st.child) {
    return st?.state === "done" ? loginView() : { state: "failed", mode: "link", error: "Вход не начат или устарел. Получите новую ссылку." };
  }
  const p = callbackParams(pasted);
  if (!p) return { ...loginView(), error: "Не похоже на адрес после входа. Скопируйте весь адрес из строки браузера — он начинается с http://127.0.0.1:1455/auth/callback." };
  if (p.state !== st.oauthState) return { ...loginView(), error: "Это адрес от другой попытки входа. Войдите по последней ссылке из приложения." };
  const qs = new URLSearchParams(Object.entries(p).filter(([, v]) => v) as Array<[string, string]>).toString();
  let body = "";
  const base = `http://127.0.0.1:${LOGIN_PORT}`;
  try {
    const r = await fetch(`${base}/auth/callback?${qs}`, { redirect: "manual", signal: AbortSignal.timeout(45_000) });
    if (r.status >= 400) body = (await r.text().catch(() => "")).slice(0, 500);
    // Успех — Codex отправляет на свою страницу /success и после неё завершается. Идём туда сами и только к нему же.
    const loc = r.status >= 300 && r.status < 400 ? r.headers.get("location") : null;
    if (loc) {
      const u = new URL(loc, base);
      if (u.pathname === "/success") {
        st.callbackOk = true;
        await fetch(`${base}${u.pathname}${u.search}`, { redirect: "manual", signal: AbortSignal.timeout(15_000) }).then((x) => x.arrayBuffer()).catch(() => undefined);
      } else body = u.pathname;
    }
  } catch (e) {
    log.warn({ tag: "ai", user: uid, err: String(e).slice(0, 120) }, "chatgpt callback forward failed");
    body = String(e);
  }
  // Codex обменивает код на токены, пишет auth.json и завершается — ждём до 45 секунд
  await Promise.race([st.exited, new Promise((r) => setTimeout(r, 45_000))]);
  if (st.state === "waiting") {
    if (!st.callbackOk) st.error = friendly(body, "link");
    st.child?.kill("SIGKILL");
    await st.exited;
  } else if (st.state === "failed" && body) st.error = friendly(body, "link");
  return loginView();
}

// ---------- API-ключ ----------

export async function connectApiKey(key: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const k = key.trim();
  if (!/^sk-[A-Za-z0-9_-]{20,200}$/.test(k)) return { ok: false, error: "Это не похоже на API-ключ OpenAI: он начинается с «sk-»." };
  if (!cryptoReady()) return { ok: false, error: "Подключение ИИ на сервере ещё не настроено." };
  const r = await fetch(`${config.openaiApiBase}/models`, { headers: { Authorization: `Bearer ${k}` }, signal: AbortSignal.timeout(15000) }).catch(() => null);
  if (!r) return { ok: false, error: "Не удалось проверить ключ: нет связи с OpenAI. Попробуйте позже." };
  if (r.status === 401) return { ok: false, error: "OpenAI не принял ключ. Проверьте, что он скопирован целиком и не отозван." };
  if (!r.ok) return { ok: false, error: `OpenAI ответил ошибкой ${r.status}. Попробуйте позже.` };
  await saveCredential("apikey", k);
  log.info({ tag: "ai", user: currentUserId() }, "api key connected");
  return { ok: true };
}
