// Вход через Telegram и приложение /app/: регистрация, сессии, изоляция, выход, удаление аккаунта, перенос входа на экран «Домой».
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import http from "node:http";
import type { AddressInfo } from "node:net";

process.env.WEB_SECRET = "test-secret-0123456789abcdef";
process.env.BOT_USERNAME = "test_now_bot";
process.env.VAPID_PUBLIC_KEY = "";
process.env.VAPID_PRIVATE_KEY = "";

vi.mock("../src/tg.js", async (importOriginal) => {
  const orig = await importOriginal<typeof import("../src/tg.js")>();
  const fn = () => vi.fn(async (..._a: unknown[]) => ({ message_id: 999 }));
  return { ...orig, tg: { sendWidget: fn(), editWidgetData: fn(), answerWidgetQuery: fn(), editCaption: fn(), sendRich: fn(), editRich: fn() } };
});
vi.mock("../src/llm/prompts.js", () => ({
  parseTasks: vi.fn(async () => null), patchTasks: vi.fn(async () => null), decomposeTask: vi.fn(async () => null), llmChooser: vi.fn(async () => null),
}));
vi.mock("../src/context.js", () => ({
  getContext: async () => null, markContextDirty: () => undefined, canWriteDoc: () => false, curateContext: async () => null, contextTick: async () => undefined,
}));

const { prisma, unscoped } = await import("../src/db.js");
const { OWNER_USER_ID, runAs, setFallbackUser } = await import("../src/user.js");
const { seedIfNeeded } = await import("../src/settings.js");
const { handleWeb } = await import("../src/web/api.js");
const auth = await import("../src/auth.js");

const OWNER_TG = 111; // OWNER_ID в vitest.config.ts
let origin = "";
const server = http.createServer((req, res) => void handleWeb(req, res).then((ok) => { if (!ok) { res.writeHead(404); res.end(); } }));
beforeAll(async () => {
  setFallbackUser(null);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  server.close();
  await unscoped.user.deleteMany({ where: { id: { not: OWNER_USER_ID } } });
  await prisma.$disconnect();
});

beforeEach(async () => {
  await unscoped.$executeRawUnsafe("TRUNCATE projects, tasks, recommendations, events, facts, calendar_events, settings, sessions, login_requests RESTART IDENTITY CASCADE");
  await unscoped.user.deleteMany({ where: { id: { not: OWNER_USER_ID } } });
  await unscoped.user.update({ where: { id: OWNER_USER_ID }, data: { tg_id: BigInt(OWNER_TG) } });
  await runAs(OWNER_USER_ID, () => seedIfNeeded());
});

/** Браузер с cookie: как настоящий, хранит сессию между запросами */
function browser() {
  let cookie = "";
  return {
    async call(path: string, body?: unknown, headers: Record<string, string> = {}) {
      const r = await fetch(origin + path, {
        method: body === undefined ? "GET" : "POST",
        headers: { ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...(cookie ? { Cookie: cookie } : {}), ...headers },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const set = r.headers.get("set-cookie");
      if (set) cookie = set.split(";")[0].endsWith("=") ? "" : set.split(";")[0];
      const text = await r.text();
      let json: any = null; // eslint-disable-line @typescript-eslint/no-explicit-any
      try { json = JSON.parse(text); } catch { /* html */ }
      return { status: r.status, json, text, setCookie: set };
    },
    get cookie() { return cookie; },
  };
}

/** Полный вход: сайт → бот (открыл ссылку, нажал «Войти») → сайт получает сессию */
async function login(b = browser(), tg: { id: number; first_name: string; username?: string } = { id: 5001, first_name: "Аня", username: "anya" }) {
  const s = (await b.call("/app/api/auth/start", { consent: true })).json;
  expect(s.link).toBe(`https://t.me/test_now_bot?start=login_${s.code}`);
  expect((await b.call("/app/api/auth/poll", { code: s.code, poll: s.poll })).json.status).toBe("pending");
  const seen = await auth.botSawLogin(s.code, tg.id);
  expect(seen).not.toBeNull();
  expect(await auth.botAnswerLogin(seen!.id, tg, true)).toBe("ok");
  const done = await b.call("/app/api/auth/poll", { code: s.code, poll: s.poll });
  expect(done.json.status).toBe("ok");
  expect(done.setCookie).toMatch(/now_sid=.+; Path=\/app; HttpOnly; SameSite=Lax/);
  return b;
}

describe("Вход через Telegram", () => {
  it("новый человек: регистрация, свой аккаунт с одним проектом «Разное», чужих задач не видно", async () => {
    await runAs(OWNER_USER_ID, () => prisma.task.create({ data: { title: "Задача владельца", status: "active" } }));
    const b = await login();
    const me = (await b.call("/app/api/me")).json;
    expect(me).toMatchObject({ name: "Аня", username: "anya", owner: false, legacy: false, onboarding: {} });
    const u = await unscoped.user.findUniqueOrThrow({ where: { id: me.id } });
    expect(u.tg_id).toBe(5001n);
    expect(u.accepted_terms_at).not.toBeNull();
    expect((await b.call("/app/api/meta")).json.projects.map((p: { short: string }) => p.short)).toEqual(["MISC"]);
    expect((await b.call("/app/api/tasks")).json.tasks).toEqual([]);
    // своя задача — только у себя
    const t = await runAs(me.id, () => prisma.task.create({ data: { title: "Моя первая", status: "active" } }));
    expect((await b.call("/app/api/tasks")).json.tasks.map((x: { id: number }) => x.id)).toEqual([t.id]);
  });

  it("повторный вход того же человека — тот же аккаунт", async () => {
    const a = (await (await login()).call("/app/api/me")).json.id;
    const b = (await (await login()).call("/app/api/me")).json.id;
    expect(b).toBe(a);
    expect(await unscoped.user.count()).toBe(2);
  });

  it("владелец входит через Telegram в свой аккаунт 1 и видит свои данные", async () => {
    await runAs(OWNER_USER_ID, () => prisma.task.create({ data: { title: "Задача владельца", status: "active" } }));
    const b = await login(browser(), { id: OWNER_TG, first_name: "Владелец", username: "owner" });
    const me = (await b.call("/app/api/me")).json;
    expect(me).toMatchObject({ id: OWNER_USER_ID, owner: true, onboarding: { tour: "done", intro: "done" } });
    expect((await b.call("/app/api/tasks")).json.tasks.map((t: { title: string }) => t.title)).toEqual(["Задача владельца"]);
  });

  it("без входа данные не отдаются, а оболочка приложения открывается", async () => {
    const b = browser();
    expect((await b.call("/app/api/tasks")).status).toBe(401);
    expect((await b.call("/app/api/me")).status).toBe(401);
    const page = await b.call("/app/");
    expect(page.status).toBe(200);
    expect(page.text).toContain("<title>Сейчас</title>");
    expect((await b.call("/app")).status).toBe(200); // редирект на /app/
  });

  it("без согласия с условиями вход не начинается", async () => {
    expect((await browser().call("/app/api/auth/start", { consent: false })).status).toBe(400);
  });

  it("чужой секрет опроса не даёт сессию; подтверждённый вход одноразовый", async () => {
    const b = browser();
    const s = (await b.call("/app/api/auth/start", { consent: true })).json;
    const seen = await auth.botSawLogin(s.code, 5002);
    await auth.botAnswerLogin(seen!.id, { id: 5002, first_name: "Боб" }, true);
    const thief = browser();
    expect((await thief.call("/app/api/auth/poll", { code: s.code, poll: "x".repeat(32) })).json.status).toBe("expired");
    expect((await b.call("/app/api/auth/poll", { code: s.code, poll: s.poll })).json.status).toBe("ok");
    expect((await browser().call("/app/api/auth/poll", { code: s.code, poll: s.poll })).json.status).toBe("expired");
  });

  it("ссылку открыл другой человек — второй не может её перехватить; «Это не я» отменяет вход", async () => {
    const b = browser();
    const s = (await b.call("/app/api/auth/start", { consent: true })).json;
    const seen = await auth.botSawLogin(s.code, 6001);
    expect(await auth.botSawLogin(s.code, 6002)).toBeNull();
    expect(await auth.botAnswerLogin(seen!.id, { id: 6002, first_name: "Чужой" }, true)).toBe("expired");
    expect(await auth.botAnswerLogin(seen!.id, { id: 6001, first_name: "Свой" }, false)).toBe("rejected");
    expect((await b.call("/app/api/auth/poll", { code: s.code, poll: s.poll })).json.status).toBe("rejected");
    expect(await unscoped.user.count({ where: { tg_id: { in: [6001n, 6002n] } } })).toBe(0);
  });

  it("устаревшая ссылка не работает", async () => {
    const b = browser();
    const s = (await b.call("/app/api/auth/start", { consent: true })).json;
    await unscoped.loginRequest.updateMany({ data: { expires_at: new Date(Date.now() - 1000) } });
    expect(await auth.botSawLogin(s.code, 5001)).toBeNull();
  });

  it("заблокированный аккаунт не входит, а его сессии перестают работать", async () => {
    const b = await login();
    const id = (await b.call("/app/api/me")).json.id;
    await unscoped.user.update({ where: { id }, data: { status: "blocked" } });
    expect((await b.call("/app/api/me")).status).toBe(401);
    const c = browser();
    const s = (await c.call("/app/api/auth/start", { consent: true })).json;
    const seen = await auth.botSawLogin(s.code, 5001);
    expect(await auth.botAnswerLogin(seen!.id, { id: 5001, first_name: "Аня" }, true)).toBe("blocked");
  });

  it("POST с чужого сайта отклоняется", async () => {
    const b = await login();
    expect((await b.call("/app/api/onboarding", { step: "tour", state: "done" }, { Origin: "https://evil.example" })).status).toBe(403);
    expect((await b.call("/app/api/onboarding", { step: "tour", state: "done" })).status).toBe(200);
  });
});

describe("Сессия и аккаунт", () => {
  it("выход завершает сессию", async () => {
    const b = await login();
    const old = b.cookie;
    expect((await b.call("/app/api/auth/logout", {})).status).toBe(200);
    expect((await b.call("/app/api/me")).status).toBe(401);
    expect((await fetch(origin + "/app/api/me", { headers: { Cookie: old } })).status).toBe(401);
  });

  it("первые шаги запоминаются у каждого свои", async () => {
    const b = await login();
    await b.call("/app/api/onboarding", { step: "tour", state: "done" });
    await b.call("/app/api/onboarding", { step: "install", state: "skipped" });
    expect((await b.call("/app/api/me")).json.onboarding).toEqual({ tour: "done", install: "skipped" });
    const other = await login(browser(), { id: 7001, first_name: "Вера", username: "vera" });
    expect((await other.call("/app/api/me")).json.onboarding).toEqual({});
  });

  it("удаление аккаунта стирает все его данные; аккаунт владельца так не удалить", async () => {
    const b = await login();
    const id = (await b.call("/app/api/me")).json.id;
    await runAs(id, () => prisma.task.create({ data: { title: "Удалится", status: "active" } }));
    expect((await b.call("/app/api/account/delete", { confirm: true })).status).toBe(200);
    expect(await unscoped.user.findUnique({ where: { id } })).toBeNull();
    expect(await unscoped.task.count({ where: { user_id: id } })).toBe(0);
    expect((await b.call("/app/api/me")).status).toBe(401);
    const o = await login(browser(), { id: OWNER_TG, first_name: "Владелец" });
    expect((await o.call("/app/api/account/delete", { confirm: true })).status).toBe(400);
    expect(await unscoped.user.findUnique({ where: { id: OWNER_USER_ID } })).not.toBeNull();
  });

  it("перенос входа в приложение на экране «Домой»: токен одноразовый", async () => {
    const b = await login();
    const id = (await b.call("/app/api/me")).json.id;
    const { token } = (await b.call("/app/api/install-token", {})).json;
    const pwa = browser(); // у приложения с экрана «Домой» на iPhone свои cookie
    expect((await pwa.call("/app/api/me")).status).toBe(401);
    expect((await pwa.call("/app/api/auth/redeem", { token })).json.status).toBe("ok");
    expect((await pwa.call("/app/api/me")).json.id).toBe(id);
    expect((await browser().call("/app/api/auth/redeem", { token })).json.status).toBe("expired");
  });
});

describe("Старый вход по секретному пути не изменился", () => {
  it("работает без входа и показывает аккаунт владельца", async () => {
    await runAs(OWNER_USER_ID, () => prisma.task.create({ data: { title: "Задача владельца", status: "active" } }));
    const base = `/${process.env.WEB_SECRET}/api/`;
    const b = browser();
    expect((await b.call(base + "me")).json).toMatchObject({ id: OWNER_USER_ID, legacy: true, owner: true, onboarding: { tour: "done" } });
    expect((await b.call(base + "tasks")).json.tasks.map((t: { title: string }) => t.title)).toEqual(["Задача владельца"]);
    expect((await b.call(base + "install-token", {})).status).toBe(400);
  });

  it("корень сайта отдаёт страницу, неизвестные адреса — 404", async () => {
    const b = browser();
    expect((await b.call("/")).status).toBe(200);
    expect((await b.call("/nope")).status).toBe(404);
    expect((await b.call("/wp-login.php")).status).toBe(404);
  });
});

describe("Сайт-презентация", () => {
  it("главная, политика и условия открываются и индексируются; приложение — нет", async () => {
    for (const [p, text] of [["/", "Одно дело."], ["/privacy", "Политика конфиденциальности"], ["/terms", "Условия использования"]]) {
      const r = await fetch(origin + p);
      expect(r.status).toBe(200);
      expect(r.headers.get("content-type")).toContain("text/html");
      expect(r.headers.get("x-robots-tag")).toBeNull();
      const html = await r.text();
      expect(html).toContain(text);
      expect(html).not.toMatch(/\{\{[A-Z]+\}\}/); // все подстановки на месте
    }
    expect((await fetch(origin + "/app/")).headers.get("x-robots-tag")).toBe("noindex, nofollow");
    expect(await (await fetch(origin + "/robots.txt")).text()).toContain("Disallow: /app/");
  });

  it("стили и скрипт сайта версионируются по содержимому", async () => {
    const html = await (await fetch(origin + "/")).text();
    const css = /href="(\/site\.css\?v=[0-9a-f]{12})"/.exec(html)?.[1];
    expect(css).toBeTruthy();
    const r = await fetch(origin + css!);
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toContain("immutable");
  });
});
