// Знакомство: импорт ответа ChatGPT (формат now-import/v1), интервью без ИИ, сохранение черновика, часовой пояс.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import http from "node:http";
import type { AddressInfo } from "node:net";

process.env.WEB_SECRET = "test-secret-0123456789abcdef";
process.env.BOT_USERNAME = "test_now_bot";
process.env.VAPID_PUBLIC_KEY = "";
process.env.VAPID_PRIVATE_KEY = "";
process.env.GDOC_ID = "owner-google-doc-id-123"; // Google Doc владельца — другим его ссылка не отдаётся

vi.mock("../src/tg.js", async (importOriginal) => {
  const orig = await importOriginal<typeof import("../src/tg.js")>();
  const fn = () => vi.fn(async (..._a: unknown[]) => ({ message_id: 999 }));
  return { ...orig, tg: { sendWidget: fn(), editWidgetData: fn(), answerWidgetQuery: fn(), editCaption: fn(), sendRich: fn(), editRich: fn() } };
});

const { prisma, unscoped } = await import("../src/db.js");
const { OWNER_USER_ID, runAs, setFallbackUser } = await import("../src/user.js");
const { seedIfNeeded, getSettings } = await import("../src/settings.js");
const { handleWeb } = await import("../src/web/api.js");
const auth = await import("../src/auth.js");
const intro = await import("../src/intro.js");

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
  await runAs(OWNER_USER_ID, () => seedIfNeeded());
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
  await auth.botAnswerLogin(seen!.id, { id: tgId, first_name: "Новичок" }, true);
  await b.call("/app/api/auth/poll", { code: s.code, poll: s.poll });
  return { b, id: (await b.call("/app/api/me")).json.id as number };
}

const CHATGPT_ANSWER = `Вот ваши данные:

\`\`\`json
{
  "format": "now-import/v1",
  "about": "Дизайнер интерфейсов, учусь в магистратуре",
  "day": { "start": "09:30", "end": "23:00" },
  "projects": [
    { "name": "Студия", "code": "STD", "priority": 1, "about": "Сайт для студии йоги, заказчик Оля" },
    { "name": "Магистратура", "code": null, "priority": 3, "about": null }
  ],
  "tasks": [
    { "title": "Отправить макеты Оле", "project": "STD", "due": "2026-12-01", "due_time": "12:00", "hard": true, "minutes": 30, "waiting_for": null },
    { "title": "Получить отзыв научрука", "project": "Магистратура", "due": null, "due_time": null, "hard": false, "minutes": 15, "waiting_for": "научрук" },
    { "title": "Купить кофе", "project": null, "due": null, "due_time": null, "hard": null, "minutes": null, "waiting_for": null }
  ],
  "notes": "Не люблю созвоны по утрам"
}
\`\`\`
Если что-то не так — скажите.`;

describe("Импорт из ChatGPT", () => {
  it("ответ с JSON в блоке кода → проекты с весами, задачи со сроками, ожидание, режим дня, контекст", () => {
    const data = intro.parseImportText(CHATGPT_ANSWER)!;
    const d = intro.draftFromImport(data, "Europe/Moscow");
    expect(d.projects).toEqual([{ short: "STD", name: "Студия", weight: 3 }, { short: "MAGI", name: "Магистратура", weight: 1.5 }]);
    expect(d.tasks[0]).toMatchObject({ title: "Отправить макеты Оле", project: "STD", due_at: "2026-12-01T09:00:00.000Z", due_kind: "hard", estimate_min: 30, waiting: false });
    expect(d.tasks[1]).toMatchObject({ project: "MAGI", waiting: true, due_at: null });
    expect(d.tasks[2]).toMatchObject({ project: null });
    expect(d.settings).toEqual({ morning: "09:30", quiet_from: "23:00", quiet_to: "09:30" });
    expect(d.context).toContain("## STD — Студия");
    expect(d.context).toContain("Сайт для студии йоги");
    expect(d.context).toContain("жду: научрук");
    expect(d.context).toContain("Не люблю созвоны");
  });

  it("не JSON и без ИИ — каждая строка становится задачей", async () => {
    const { b } = await login(8001);
    const r = await b.call("/app/api/import/parse", { text: "- Позвонить маме\n- Сдать отчёт\n" });
    expect(r.status).toBe(200);
    expect(r.json.draft.tasks.map((t: { title: string }) => t.title)).toEqual(["Позвонить маме", "Сдать отчёт"]);
    expect((await b.call("/app/api/import/parse", { text: "??" })).status).toBe(422);
  });

  it("промпт для ChatGPT описывает формат", async () => {
    const { b } = await login(8002);
    const r = (await b.call("/app/api/intro")).json;
    expect(r.questions).toHaveLength(7);
    expect(r.prompt).toContain("schedules");
    expect(r.prompt).toContain("now-import/v1");
    expect(r.prompt).toMatch(/Сегодня \d{4}-\d{2}-\d{2}/);
  });
});

describe("Интервью без ИИ", () => {
  it("проекты списком, важность по порядку ответа, время дня по числам, задачи по строкам", async () => {
    const { b } = await login(8003);
    const answers = {
      about: "Фрилансер-разработчик", projects: "Магазин чая, блог, английский", priorities: "Сначала блог, потом магазин чая",
      routine: "Начинаю в 10, заканчиваю к 22:30", urgent: "Сдать магазин чая до пятницы\nОплатить хостинг", other: "Написать пост в блог; купить лампу",
    };
    const d = (await b.call("/app/api/intro/analyze", { answers })).json;
    expect(d.ai).toBe(false);
    expect(d.draft.projects.map((p: { name: string }) => p.name)).toEqual(["Блог", "Магазин чая", "Английский"]);
    expect(d.draft.projects[0].weight).toBe(3);
    expect(d.draft.settings).toEqual({ morning: "10:00", quiet_from: "22:30", quiet_to: "10:00" });
    expect(d.draft.tasks.map((t: { title: string }) => t.title)).toEqual(["Сдать магазин чая до пятницы", "Оплатить хостинг", "Написать пост в блог", "Купить лампу"]);
    expect(d.draft.tasks[0].project).toBe(d.draft.projects[1].short); // «магазин чая» ↔ «Магазин чая»
    expect(d.draft.tasks[2].project).toBe(d.draft.projects[0].short); // «пост в блог» ↔ «Блог»
    expect(d.draft.context).toContain("Фрилансер-разработчик");
  });
});

describe("Сохранение черновика", () => {
  it("создаёт проекты, задачи, режим дня и контекст у себя; повтор не плодит дубли; часовой пояс — из браузера", async () => {
    const { b, id } = await login(8004);
    expect((await b.call("/app/api/tz", { tz: "Asia/Novosibirsk" })).json.tz).toBe("Asia/Novosibirsk");
    const { draft } = (await b.call("/app/api/import/parse", { text: CHATGPT_ANSWER })).json;
    const r = await b.call("/app/api/intro/apply", { draft });
    expect(r.json).toEqual({ projects: 2, tasks: 3, schedules: 0 });
    expect((await b.call("/app/api/intro/apply", { draft })).json.tasks).toBe(0);
    const tasks = (await b.call("/app/api/tasks")).json.tasks;
    expect(tasks.map((t: { title: string }) => t.title).sort()).toEqual(["Купить кофе", "Отправить макеты Оле", "Получить отзыв научрука"]);
    expect(tasks.find((t: { title: string }) => t.title === "Получить отзыв научрука").status).toBe("waiting");
    const s = await runAs(id, () => getSettings());
    expect(s).toMatchObject({ tz: "Asia/Novosibirsk", morning: "09:30", quiet_from: "23:00" });
    expect((await b.call("/app/api/context")).json.text).toContain("## STD — Студия");
    expect((await b.call("/app/api/meta")).json.projects.map((p: { short: string }) => p.short)).toEqual(["STD", "MAGI", "MISC"]);
    // у владельца ничего не появилось, его часовой пояс не меняется
    expect(await runAs(OWNER_USER_ID, () => prisma.task.count())).toBe(0);
    const legacy = await fetch(`${origin}/${process.env.WEB_SECRET}/api/tz`, { method: "POST", headers: { "Content-Type": "application/json" }, body: '{"tz":"Asia/Tokyo"}' }).then((x) => x.json());
    expect(legacy.tz).not.toBe("Asia/Tokyo");
  });
});

describe("Контекст и Google Doc", () => {
  it("ссылку на Google Doc владельца видит только владелец; свой контекст человек правит у себя", async () => {
    const { b } = await login(8005);
    const mine = (await b.call("/app/api/context")).json;
    expect(mine).toMatchObject({ doc_url: null, owner: false, can_write: false });
    expect(JSON.stringify(mine)).not.toContain("owner-google-doc-id-123");
    const saved = await b.call("/app/api/context", { text: "# Контекст\n\n## Общее\n- учусь в магистратуре" });
    expect(saved.status).toBe(200);
    expect((await b.call("/app/api/context")).json.text).toContain("учусь в магистратуре");
    const owner = await fetch(`${origin}/${process.env.WEB_SECRET}/api/context`).then((r) => r.json());
    expect(owner.doc_url).toContain("owner-google-doc-id-123");
    expect(owner.text ?? "").not.toContain("учусь в магистратуре");
  });
});
