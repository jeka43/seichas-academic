// Свой ИИ пользователя: вход ChatGPT по ссылке и по коду устройства, API-ключ, шифрование, изоляция, отключение,
// лимит подписки и отложенный разбор записей. Codex — поддельный.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import http from "node:http";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import * as z from "zod/v4";

const USERS_DIR = mkdtempSync(path.join(tmpdir(), "codex-users-test-"));
process.env.WEB_SECRET = "test-secret-0123456789abcdef";
process.env.BOT_USERNAME = "test_now_bot";
process.env.VAPID_PUBLIC_KEY = "";
process.env.VAPID_PRIVATE_KEY = "";
process.env.AI_TOKENS_KEY = randomBytes(32).toString("base64");
process.env.CODEX_BIN = path.join(import.meta.dirname, "fake-codex.mjs");
process.env.CODEX_USERS_DIR = USERS_DIR;

// Поддельный OpenAI для проверки ключа: «sk-good…» — 200, остальное — 401
const openai = http.createServer((req, res) => {
  const ok = req.url === "/v1/models" && /^Bearer sk-good/.test(req.headers.authorization ?? "");
  res.writeHead(ok ? 200 : 401, { "Content-Type": "application/json" }).end(ok ? '{"data":[]}' : '{"error":{}}');
});
await new Promise<void>((r) => openai.listen(0, "127.0.0.1", r));
process.env.OPENAI_API_BASE = `http://127.0.0.1:${(openai.address() as AddressInfo).port}/v1`;

vi.mock("../src/tg.js", async (importOriginal) => {
  const orig = await importOriginal<typeof import("../src/tg.js")>();
  const fn = () => vi.fn(async (..._a: unknown[]) => ({ message_id: 999 }));
  return { ...orig, tg: { sendWidget: fn(), editWidgetData: fn(), answerWidgetQuery: fn(), editCaption: fn(), sendRich: fn(), editRich: fn() } };
});

const { prisma, unscoped } = await import("../src/db.js");
const { OWNER_USER_ID, runAs, setFallbackUser } = await import("../src/user.js");
const { seedIfNeeded } = await import("../src/settings.js");
const { handleWeb } = await import("../src/web/api.js");
const auth = await import("../src/auth.js");
const { structured } = await import("../src/llm/llm.js");
const { open, seal } = await import("../src/crypto.js");
const { clearLimits, noteRunFailure, resetAt } = await import("../src/llm/limit.js");
const { probeAiLimit } = await import("../src/llm/llm.js");
const { getKey, setKey } = await import("../src/settings.js");
const { backlogTick } = await import("../src/aiBacklog.js");
const { callbackParams } = await import("../src/llm/userCodex.js");

let origin = "";
const server = http.createServer((req, res) => void handleWeb(req, res).then((ok) => { if (!ok) { res.writeHead(404); res.end(); } }));
const logs: string[] = [];
const write = process.stdout.write.bind(process.stdout);
beforeAll(async () => {
  setFallbackUser(null);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  vi.spyOn(process.stdout, "write").mockImplementation((chunk: string | Uint8Array, ...rest: unknown[]) => { logs.push(String(chunk)); return write(chunk as string, ...(rest as [])); });
});
afterAll(async () => {
  server.close();
  openai.close();
  await unscoped.user.deleteMany({ where: { id: { not: OWNER_USER_ID } } });
  await prisma.$disconnect();
});
beforeEach(async () => {
  await unscoped.$executeRawUnsafe("TRUNCATE projects, tasks, recommendations, events, facts, calendar_events, settings, sessions, login_requests, ai_credentials RESTART IDENTITY CASCADE");
  await unscoped.user.deleteMany({ where: { id: { not: OWNER_USER_ID } } });
  await runAs(OWNER_USER_ID, () => seedIfNeeded());
  for (const f of ["FAIL_LOGIN", "EXEC_AUTH_LOST", "EXEC_LIMIT", "EXEC_COUNT", "EXEC_ANSWER"]) rmSync(path.join(USERS_DIR, f), { force: true });
  clearLimits();
});

function browser() {
  let cookie = "";
  return {
    async call(p: string, body?: unknown) {
      const r = await fetch(origin + p, {
        method: body === undefined ? "GET" : "POST",
        headers: { ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...(cookie ? { Cookie: cookie } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const set = r.headers.get("set-cookie");
      if (set) cookie = set.split(";")[0];
      return { status: r.status, json: (await r.json().catch(() => null)) as any }; // eslint-disable-line @typescript-eslint/no-explicit-any
    },
  };
}
async function login(tgId: number) {
  const b = browser();
  const s = (await b.call("/app/api/auth/start", { consent: true })).json;
  const seen = await auth.botSawLogin(s.code, tgId);
  await auth.botAnswerLogin(seen!.id, { id: tgId, first_name: `Пользователь ${tgId}` }, true);
  await b.call("/app/api/auth/poll", { code: s.code, poll: s.poll });
  const id = (await b.call("/app/api/me")).json.id as number;
  return { b, id };
}
async function until<T>(fn: () => Promise<T>, ok: (x: T) => boolean): Promise<T> {
  for (let i = 0; i < 60; i++) { const x = await fn(); if (ok(x)) return x; await new Promise((r) => setTimeout(r, 100)); }
  return fn();
}
const Probe = z.object({ ok: z.boolean(), leaked: z.string(), lockdown: z.boolean(), mode: z.string() });
const ask = (id: number) => runAs(id, () => structured(Probe, "система", "вопрос", { timeoutMs: 10000, maxTokens: 100, tag: "test" }));

describe("Шифрование доступа", () => {
  it("расшифровывается только для своего пользователя", () => {
    const s = seal("секрет", "ai:5");
    expect(s).not.toContain("секрет");
    expect(open(s, "ai:5")).toBe("секрет");
    expect(() => open(s, "ai:6")).toThrow();
  });
});

describe("Вход ChatGPT по коду устройства", () => {
  it("код и ссылка → подтверждение → ИИ подключён; доступ в базе зашифрован; Codex запускается без секретов и без команд", async () => {
    const { b, id } = await login(7001);
    expect((await b.call("/app/api/ai")).json).toMatchObject({ owner: false, available: true, kind: null, llm: false });
    const start = (await b.call("/app/api/ai/chatgpt/start", { mode: "device" })).json.login;
    expect(start).toMatchObject({ state: "waiting", mode: "device", url: "https://auth.openai.com/codex/device", code: "ABCD-EFGHI" });
    const ai = await until(() => b.call("/app/api/ai").then((r) => r.json), (j) => j.kind === "chatgpt");
    expect(ai).toMatchObject({ kind: "chatgpt", llm: true, login: { state: "done" } });
    expect((await b.call("/app/api/me")).json.llm).toBe(true);

    const row = await unscoped.aiCredential.findUniqueOrThrow({ where: { user_id: id } });
    expect(row.enc).not.toContain("fake-access");
    expect(readdirSync(USERS_DIR).filter((d) => d.startsWith(`${id}-`))).toEqual([]); // каталог входа стёрт

    expect(await ask(id)).toEqual({ ok: true, leaked: "", lockdown: true, mode: "chatgpt" });
    // Codex обновил токены — в базе новые
    const after = await unscoped.aiCredential.findUniqueOrThrow({ where: { user_id: id } });
    expect(JSON.parse(open(after.enc, `ai:${id}`)).tokens.access_token).toBe("fake-access-2");
    expect(readdirSync(USERS_DIR).filter((d) => d.startsWith(`${id}-`))).toEqual([]); // после запуска — тоже
    expect(logs.join("")).not.toMatch(/fake-access|fake-refresh|ABCD-EFGHI/);
  });

  it("вход не включён в ChatGPT — понятная подсказка, ИИ не подключён", async () => {
    writeFileSync(path.join(USERS_DIR, "FAIL_LOGIN"), "");
    const { b } = await login(7002);
    await b.call("/app/api/ai/chatgpt/start", { mode: "device" });
    const ai = await until(() => b.call("/app/api/ai").then((r) => r.json), (j) => j.login.state === "failed");
    expect(ai.kind).toBeNull();
    expect(ai.login.error).toContain("вход по коду устройства");
  });
});

describe("API-ключ OpenAI", () => {
  it("неверный формат и непринятый ключ — ошибка; верный — подключён, Codex входит по ключу", async () => {
    const { b, id } = await login(7003);
    expect((await b.call("/app/api/ai/apikey", { key: "hello-world-1234" })).status).toBe(422);
    const bad = await b.call("/app/api/ai/apikey", { key: "sk-bad" + "x".repeat(30) });
    expect(bad.status).toBe(422);
    expect(bad.json.error).toContain("не принял");
    expect((await b.call("/app/api/ai/apikey", { key: "sk-good" + "x".repeat(30) })).status).toBe(200);
    expect((await b.call("/app/api/ai")).json).toMatchObject({ kind: "apikey", llm: true });
    expect(await ask(id)).toMatchObject({ ok: true, leaked: "", mode: "apikey" });
    expect(logs.join("")).not.toContain("sk-good");
  });
});

const execCount = () => { try { return Number(readFileSync(path.join(USERS_DIR, "EXEC_COUNT"), "utf8")); } catch { return 0; } };

describe("Вход сброшен", () => {
  it("Codex не может войти — ИИ помечен «вход сброшен», приложение просит войти снова; новый вход возвращает ИИ", async () => {
    const { b, id } = await login(7101);
    await b.call("/app/api/ai/chatgpt/start", { mode: "device" });
    await until(() => b.call("/app/api/ai").then((r) => r.json), (j) => j.kind === "chatgpt");
    writeFileSync(path.join(USERS_DIR, "EXEC_AUTH_LOST"), "");
    expect(await ask(id)).toBeNull();
    expect((await b.call("/app/api/ai")).json).toMatchObject({ kind: "chatgpt", status: "expired", llm: false });
    expect((await b.call("/app/api/me")).json).toMatchObject({ ai_kind: "chatgpt", ai_status: "expired", llm: false });
    expect((await unscoped.aiCredential.findUniqueOrThrow({ where: { user_id: id } })).failed_at).not.toBeNull();
    // дальше Codex с мёртвым входом не запускается — разбор сразу без ИИ
    const before = execCount();
    expect(await ask(id)).toBeNull();
    expect(execCount()).toBe(before);
    // вошёл снова — всё работает
    rmSync(path.join(USERS_DIR, "EXEC_AUTH_LOST"));
    await b.call("/app/api/ai/chatgpt/start", { mode: "device" });
    const ai = await until(() => b.call("/app/api/ai").then((r) => r.json), (j) => j.status === "ok");
    expect(ai).toMatchObject({ kind: "chatgpt", status: "ok", llm: true });
    expect(await ask(id)).toMatchObject({ ok: true, mode: "chatgpt" });
  });

  it("неверный ключ тоже просит ввести новый; исчерпанный лимит подписки — не сброс входа", async () => {
    const { b, id } = await login(7102);
    await b.call("/app/api/ai/apikey", { key: "sk-good" + "q".repeat(30) });
    writeFileSync(path.join(USERS_DIR, "EXEC_LIMIT"), "");
    expect(await ask(id)).toBeNull();
    // лимит — не сброс входа: ИИ на паузе до обновления лимита, Codex до тех пор не запускается
    expect((await b.call("/app/api/ai")).json).toMatchObject({ kind: "apikey", status: "ok", llm: false });
    const n = execCount();
    expect(await ask(id)).toBeNull();
    expect(execCount()).toBe(n);
    rmSync(path.join(USERS_DIR, "EXEC_LIMIT"));
    clearLimits();
    writeFileSync(path.join(USERS_DIR, "EXEC_AUTH_LOST"), "");
    expect(await ask(id)).toBeNull();
    expect((await b.call("/app/api/ai")).json).toMatchObject({ kind: "apikey", status: "expired" });
    rmSync(path.join(USERS_DIR, "EXEC_AUTH_LOST"));
    expect((await b.call("/app/api/ai/apikey", { key: "sk-good" + "w".repeat(30) })).status).toBe(200);
    expect((await b.call("/app/api/ai")).json).toMatchObject({ kind: "apikey", status: "ok", llm: true });
  });
});

describe("Изоляция и отключение", () => {
  it("свой ИИ одного пользователя не работает за другого; Codex владельца — только у владельца", async () => {
    const a = await login(7004);
    await a.b.call("/app/api/ai/apikey", { key: "sk-good" + "y".repeat(30) });
    const c = await login(7005);
    expect((await c.b.call("/app/api/ai")).json).toMatchObject({ kind: null, llm: false });
    expect(await ask(c.id)).toBeNull();
    expect(await ask(a.id)).toMatchObject({ ok: true });
    const legacy = await fetch(`${origin}/${process.env.WEB_SECRET}/api/ai`).then((r) => r.json());
    expect(legacy).toMatchObject({ owner: true, kind: "server" });
    expect((await fetch(`${origin}/${process.env.WEB_SECRET}/api/ai/disconnect`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" })).status).toBe(400);
  });

  it("отключение удаляет доступ; удаление аккаунта — тоже", async () => {
    const { b, id } = await login(7006);
    await b.call("/app/api/ai/apikey", { key: "sk-good" + "z".repeat(30) });
    expect((await b.call("/app/api/ai/disconnect", {})).status).toBe(200);
    expect((await b.call("/app/api/ai")).json).toMatchObject({ kind: null, llm: false });
    expect(await unscoped.aiCredential.count({ where: { user_id: id } })).toBe(0);
    await b.call("/app/api/ai/apikey", { key: "sk-good" + "z".repeat(30) });
    await b.call("/app/api/account/delete", { confirm: true });
    expect(await unscoped.aiCredential.count({ where: { user_id: id } })).toBe(0);
  });
});

describe("Вход ChatGPT по ссылке", () => {
  const cb = (state: string, extra = "code=c-123&scope=openid") => `http://127.0.0.1:1455/auth/callback?${extra}&state=${state}`;

  it("ссылка → вход в ChatGPT → адрес из браузера → ИИ подключён", async () => {
    const { b, id } = await login(7201);
    const start = (await b.call("/app/api/ai/chatgpt/start", {})).json.login;
    expect(start).toMatchObject({ state: "waiting", mode: "link" });
    expect(start.url).toMatch(/^https:\/\/auth\.openai\.com\/oauth\/authorize\?/);
    const state = new URL(start.url).searchParams.get("state")!;
    // не адрес — понятная ошибка, вход продолжается
    let r = (await b.call("/app/api/ai/chatgpt/complete", { url: "просто текст без кода" })).json.login;
    expect(r).toMatchObject({ state: "waiting" });
    expect(r.error).toContain("адрес");
    // адрес от другой попытки — не принимается
    r = (await b.call("/app/api/ai/chatgpt/complete", { url: cb("st-other") })).json.login;
    expect(r.state).toBe("waiting");
    expect(r.error).toContain("другой попытки");
    // правильный — вход сохранён
    r = (await b.call("/app/api/ai/chatgpt/complete", { url: `  ${cb(state)}  ` })).json.login;
    expect(r.state).toBe("done");
    expect((await b.call("/app/api/ai")).json).toMatchObject({ kind: "chatgpt", status: "ok", llm: true });
    expect(await ask(id)).toMatchObject({ ok: true, mode: "chatgpt" });
    expect(readdirSync(USERS_DIR).filter((d) => d.startsWith(`${id}-login`))).toEqual([]);
    expect(logs.join("")).not.toMatch(/fake-access|c-123/);
  });

  it("отказ на странице OpenAI — понятная ошибка, ИИ не подключён", async () => {
    const { b } = await login(7202);
    const start = (await b.call("/app/api/ai/chatgpt/start", {})).json.login;
    const state = new URL(start.url).searchParams.get("state")!;
    const r = (await b.call("/app/api/ai/chatgpt/complete", { url: cb(state, "error=access_denied") })).json.login;
    expect(r.state).toBe("failed");
    expect(r.error).toContain("отменён");
    expect((await b.call("/app/api/ai")).json.kind).toBeNull();
  });

  it("пока входит один — второму предлагается подождать или войти по коду; отмена освобождает вход", async () => {
    const a = await login(7203), c = await login(7204);
    expect((await a.b.call("/app/api/ai/chatgpt/start", {})).json.login.state).toBe("waiting");
    const busy = (await c.b.call("/app/api/ai/chatgpt/start", {})).json.login;
    expect(busy.state).toBe("failed");
    expect(busy.busy_until).toBeGreaterThan(Date.now());
    expect(busy.error).toContain("другой человек");
    expect((await c.b.call("/app/api/ai/chatgpt/start", { mode: "device" })).json.login).toMatchObject({ state: "waiting", mode: "device" });
    await c.b.call("/app/api/ai/chatgpt/cancel", {});
    await a.b.call("/app/api/ai/chatgpt/cancel", {});
    const again = (await c.b.call("/app/api/ai/chatgpt/start", {})).json.login;
    expect(again).toMatchObject({ state: "waiting", mode: "link" });
    await c.b.call("/app/api/ai/chatgpt/cancel", {});
  });

  it("программа входа не запускается — понятная ошибка, сервер жив", async () => {
    const { config } = await import("../src/config.js");
    const { b } = await login(7205);
    const bin = config.codexBin;
    config.codexBin = path.join(USERS_DIR, "нет-такой-программы");
    try {
      const r = (await b.call("/app/api/ai/chatgpt/start", {})).json.login;
      expect(r).toMatchObject({ state: "failed", mode: "link" });
      expect(r.error).toContain("запустить вход");
    } finally { config.codexBin = bin; }
    expect((await b.call("/app/api/ai/chatgpt/start", {})).json.login.state).toBe("waiting");
    await b.call("/app/api/ai/chatgpt/cancel", {});
  });

  it("из вставленного текста берутся только параметры ответа", () => {
    expect(callbackParams("http://127.0.0.1:1455/auth/callback?code=ab_c-1&scope=openid+profile&state=xyz#frag")).toMatchObject({ code: "ab_c-1", state: "xyz", scope: "openid profile" });
    expect(callbackParams("code=1&state=2")).toMatchObject({ code: "1", state: "2" });
    expect(callbackParams("http://127.0.0.1:1455/auth/callback?code=1")).toBeNull(); // без state
    expect(callbackParams("http://127.0.0.1:1455/auth/callback?code=<script>&state=1")).toBeNull();
  });
});

describe("Лимит подписки и отложенный разбор", () => {
  it("время обновления лимита из ответа Codex", () => {
    const now = new Date(2026, 10, 24, 17, 2); // 17:02 по часам процесса
    expect(resetAt("ERROR: You've hit your usage limit. ... or try again at 5:32 PM.", now)).toEqual(new Date(2026, 10, 24, 17, 33));
    expect(resetAt("try again at 9:15 AM.", now)).toEqual(new Date(2026, 10, 25, 9, 16)); // утро — уже завтра
    expect(resetAt("try again at Nov 28th, 2026 3:00 PM.", now)).toEqual(new Date(2026, 10, 28, 15, 1));
    expect(resetAt("You've hit your usage limit. Try again later.", now)).toEqual(new Date(now.getTime() + 30 * 60000));
  });

  it("лимит: запись сохраняется как есть, ИИ не дёргается; лимит обновился — запись разобрана как надо", async () => {
    const { b, id } = await login(7301);
    await b.call("/app/api/ai/apikey", { key: "sk-good" + "b".repeat(30) });
    writeFileSync(path.join(USERS_DIR, "EXEC_LIMIT"), "");
    const r1 = (await b.call("/app/api/capture", { text: "завтра купить хлеб и позвонить маме" })).json;
    expect(r1.intent).toBe("add");
    expect(r1.note).toMatch(/^Лимит ИИ исчерпан — сохранил как есть, разберу после \d{1,2}:\d{2}$/);
    const n = execCount();
    await b.call("/app/api/capture", { text: "сделать отчёт" });
    expect(execCount()).toBe(n); // на паузе Codex не запускается
    const now = (await b.call("/app/api/now")).json.now;
    expect(now.ai_wait).not.toBeNull();
    expect(now.ai_backlog).toBe(2);
    const asIs = r1.tasks[0].id as number;
    // человек начал второе дело сам — его не трогаем
    const second = (await runAs(id, () => getKey("ai_backlog", [])))[1];
    await runAs(id, () => prisma.event.create({ data: { type: "started", task_id: second.task_id } }));

    // лимит обновился: ИИ разбирает первую запись (сроки — от момента записи)
    rmSync(path.join(USERS_DIR, "EXEC_LIMIT"));
    clearLimits();
    const p = (t: Record<string, unknown>) => ({ title: "Задача", project: null, due_at: null, due_kind: null, earliest_start_at: null, estimate_min: 10, energy: null, context: "any",
      clear: true, waiting: false, daily: false, times: [], unit_title: null, done: false, spent_min: null, done_at: null, ...t });
    writeFileSync(path.join(USERS_DIR, "EXEC_ANSWER"), JSON.stringify({
      intent: "add", target_task_ids: [], facts: [], reply: null, spent_min: null, done_at: null,
      tasks: [p({ title: "Купить хлеб", due_at: "2026-11-27T20:00:00+03:00", due_kind: "soft" }), p({ title: "Позвонить маме", estimate_min: 15 })],
    }));
    expect(await runAs(id, () => backlogTick())).toBe(1);
    const tasks = await runAs(id, () => prisma.task.findMany({ orderBy: { id: "asc" } }));
    expect(tasks.find((t) => t.id === asIs)).toMatchObject({ title: "Купить хлеб", due_kind: "soft", status: "active" }); // тот же id
    expect(tasks.some((t) => t.title === "Позвонить маме")).toBe(true);
    expect(tasks.find((t) => t.id === second.task_id)?.title).toBe("сделать отчёт");
    expect(await runAs(id, () => getKey("ai_backlog", []))).toEqual([]);
    expect((await b.call("/app/api/now")).json.now).toMatchObject({ ai_wait: null, ai_backlog: 0 });
  });

  it("лимит обновился раньше срока: проверка раз в 20 минут снимает паузу", async () => {
    const { b, id } = await login(7303);
    await b.call("/app/api/ai/apikey", { key: "sk-good" + "d".repeat(30) });
    // Codex назвал срок через 3 дня
    await runAs(id, async () => noteRunFailure("You've hit your usage limit. Try again in 3 days."));
    expect((await b.call("/app/api/ai")).json.llm).toBe(false);
    const t0 = Date.now();
    expect(await runAs(id, () => probeAiLimit(false, t0))).toBe(false); // первая проверка — через 20 минут
    // лимит всё ещё есть: проверка ничего не меняет, следующая — снова через 20 минут
    writeFileSync(path.join(USERS_DIR, "EXEC_LIMIT"), "");
    const runs = () => Number(readFileSync(path.join(USERS_DIR, "EXEC_COUNT"), "utf8").trim() || 0);
    writeFileSync(path.join(USERS_DIR, "EXEC_COUNT"), "0");
    expect(await runAs(id, () => probeAiLimit(false, t0 + 21 * 60_000))).toBe(false);
    expect(runs()).toBe(1);
    expect((await b.call("/app/api/now")).json.now.ai_wait).not.toBeNull();
    expect(await runAs(id, () => probeAiLimit(false, t0 + 30 * 60_000))).toBe(false); // рано — Codex не запускается
    expect(runs()).toBe(1);
    // лимит обновился — следующая проверка снимает паузу
    rmSync(path.join(USERS_DIR, "EXEC_LIMIT"));
    expect(await runAs(id, () => probeAiLimit(false, Date.now() + 45 * 60_000))).toBe(true);
    expect((await b.call("/app/api/ai")).json.llm).toBe(true);
    expect((await b.call("/app/api/now")).json.now.ai_wait).toBeNull();
  });

  it("«Проверить сейчас»: лимит ещё есть — пауза остаётся; обновился — ИИ работает и разбирает записанное", async () => {
    const { b, id } = await login(7304);
    await b.call("/app/api/ai/apikey", { key: "sk-good" + "e".repeat(30) });
    writeFileSync(path.join(USERS_DIR, "EXEC_LIMIT"), "");
    expect((await b.call("/app/api/capture", { text: "купить батарейки" })).json.note).toContain("Лимит ИИ исчерпан");
    let r = (await b.call("/app/api/ai/recheck", {})).json;
    expect(r).toMatchObject({ back: false, ai_backlog: 1 });
    expect(r.ai_wait).not.toBeNull();
    rmSync(path.join(USERS_DIR, "EXEC_LIMIT"));
    const p = (t: Record<string, unknown>) => ({ title: "Задача", project: null, due_at: null, due_kind: null, earliest_start_at: null, estimate_min: 10, energy: null, context: "any",
      clear: true, waiting: false, daily: false, times: [], unit_title: null, done: false, spent_min: null, done_at: null, ...t });
    writeFileSync(path.join(USERS_DIR, "EXEC_ANSWER"), JSON.stringify({
      intent: "add", target_task_ids: [], facts: [], reply: null, spent_min: null, done_at: null, tasks: [p({ title: "Купить батарейки AA", estimate_min: 15 })],
    }));
    r = (await b.call("/app/api/ai/recheck", {})).json;
    expect(r).toMatchObject({ back: true, ai_wait: null });
    for (let i = 0; i < 50 && (await runAs(id, () => getKey("ai_backlog", []))).length; i++) await new Promise((x) => setTimeout(x, 100));
    expect(await runAs(id, () => getKey("ai_backlog", []))).toEqual([]);
    expect((await runAs(id, () => prisma.task.findFirstOrThrow())).title).toBe("Купить батарейки AA");
    // кнопку не нажать чаще 3 раз в минуту
    await b.call("/app/api/ai/recheck", {});
    expect((await b.call("/app/api/ai/recheck", {})).status).toBe(429);
  });

  it("ИИ не ответил — попытка позже; разбор не удался 4 раза — запись остаётся как есть", async () => {
    const { b, id } = await login(7302);
    await b.call("/app/api/ai/apikey", { key: "sk-good" + "c".repeat(30) });
    writeFileSync(path.join(USERS_DIR, "EXEC_ANSWER"), "не JSON");
    const r = (await b.call("/app/api/capture", { text: "написать отчёт" })).json;
    expect(r.note).toContain("разберу чуть позже");
    let list = await runAs(id, () => getKey("ai_backlog", []));
    expect(list).toHaveLength(1);
    for (let i = 0; i < 4; i++) {
      await runAs(id, () => setKey("ai_backlog", list.map((e) => ({ ...e, next_at: null }))));
      await runAs(id, () => backlogTick());
      list = await runAs(id, () => getKey("ai_backlog", []));
    }
    expect(list).toEqual([]);
    expect((await runAs(id, () => prisma.task.findFirstOrThrow())).title).toBe("написать отчёт");
  });
});
