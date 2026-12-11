// Аккаунты: у каждого пользователя свои задачи, проекты, настройки, события, календарь; чужое не видно и не меняется.
// Строгий режим: без runAs() запросы к данным падают (как в бою). LLM и Telegram замоканы.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import http from "node:http";
import type { AddressInfo } from "node:net";

process.env.WEB_SECRET = "test-secret-0123456789abcdef";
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
const { OWNER_USER_ID, perUser, runAs, setFallbackUser } = await import("../src/user.js");
const { seedIfNeeded, getKey, getSettings, setKey, updateSettings } = await import("../src/settings.js");
const { handleWeb } = await import("../src/web/api.js");
const { tickAll } = await import("../src/morning.js");
const { llmEnabled } = await import("../src/llm/llm.js");
const { tg } = await import("../src/tg.js");

let base = "";
const server = http.createServer((req, res) => void handleWeb(req, res));
beforeAll(async () => {
  setFallbackUser(null); // как в бою: без пользователя — ошибка
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/${process.env.WEB_SECRET}/api/`;
});
afterAll(async () => {
  server.close();
  await unscoped.user.deleteMany({ where: { id: { not: OWNER_USER_ID } } });
  await prisma.$disconnect();
});

async function call(path: string, body?: unknown) {
  const r = await fetch(base + path, body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { status: r.status, json: (await r.json()) as any }; // eslint-disable-line @typescript-eslint/no-explicit-any
}

let other = 0; // второй пользователь
beforeEach(async () => {
  await unscoped.$executeRawUnsafe("TRUNCATE projects, tasks, recommendations, events, facts, calendar_events, settings RESTART IDENTITY CASCADE");
  await unscoped.user.deleteMany({ where: { id: { not: OWNER_USER_ID } } });
  other = (await unscoped.user.create({ data: { name: "Гость" } })).id;
  await runAs(OWNER_USER_ID, () => seedIfNeeded());
  await runAs(other, () => seedIfNeeded());
  vi.mocked(tg.sendRich).mockClear();
});

describe("Защита от утечек", () => {
  it("без пользователя запрос к данным падает, а не возвращает всё", async () => {
    await expect(prisma.task.findMany()).rejects.toThrow("нет текущего пользователя");
    await expect(prisma.setting.count()).rejects.toThrow("нет текущего пользователя");
  });

  it("запись в обход разделения не проходит: user_id по умолчанию 0 — такого пользователя нет", async () => {
    await expect(unscoped.task.create({ data: { title: "Ничья" } })).rejects.toThrow();
  });

  it("user_id нельзя подменить при создании и изменении", async () => {
    await runAs(other, async () => {
      await expect(prisma.task.create({ data: { title: "Подмена", user_id: OWNER_USER_ID } })).rejects.toThrow("user_id нельзя менять");
      const t = await prisma.task.create({ data: { title: "Своя" } });
      await expect(prisma.task.update({ where: { id: t.id }, data: { user_id: OWNER_USER_ID } })).rejects.toThrow("user_id нельзя менять");
    });
    expect(await unscoped.task.count({ where: { user_id: OWNER_USER_ID } })).toBe(0);
  });
});

describe("У каждого свои данные", () => {
  it("задачи, проекты, настройки, события, факты, календарь не пересекаются", async () => {
    const start = new Date("2026-11-24T09:00:00Z");
    const mine = await runAs(OWNER_USER_ID, async () => {
      const t = await prisma.task.create({ data: { title: "Моя задача", status: "active" } });
      await updateSettings({ tz: "Europe/Moscow" });
      await prisma.event.create({ data: { type: "captured", task_id: t.id, idempotency_key: "k1" } });
      await prisma.fact.create({ data: { text: "мой факт" } });
      await prisma.calendarEvent.create({ data: { uid: "e1", source: "ics", start_at: start, end_at: start, title: "Моя встреча" } });
      return t;
    });
    const theirs = await runAs(other, async () => {
      const t = await prisma.task.create({ data: { title: "Чужая задача", status: "active" } });
      await updateSettings({ tz: "Asia/Tokyo" });
      // те же ключи, что у владельца, — у другого пользователя разрешены
      await prisma.event.create({ data: { type: "captured", task_id: t.id, idempotency_key: "k1" } });
      await prisma.calendarEvent.create({ data: { uid: "e1", source: "ics", start_at: start, end_at: start, title: "Чужая встреча" } });
      return t;
    });

    await runAs(OWNER_USER_ID, async () => {
      expect((await prisma.task.findMany()).map((t) => t.title)).toEqual(["Моя задача"]);
      expect(await prisma.task.findUnique({ where: { id: theirs.id } })).toBeNull();
      expect(await prisma.task.findFirst({ where: { title: "Чужая задача" } })).toBeNull();
      expect(await prisma.event.count()).toBe(1);
      expect((await prisma.fact.findMany()).map((f) => f.text)).toEqual(["мой факт"]);
      expect((await prisma.calendarEvent.findMany()).map((e) => e.title)).toEqual(["Моя встреча"]);
      expect((await getSettings()).tz).toBe("Europe/Moscow");
      expect((await prisma.project.findMany()).length).toBeGreaterThan(0);
    });
    await runAs(other, async () => {
      expect((await prisma.task.findMany()).map((t) => t.title)).toEqual(["Чужая задача"]);
      expect(await prisma.fact.count()).toBe(0);
      expect((await getSettings()).tz).toBe("Asia/Tokyo");
      expect(await prisma.task.findUnique({ where: { id: mine.id } })).toBeNull();
    });
  });

  it("чужую задачу нельзя изменить или удалить по id", async () => {
    const theirs = await runAs(other, () => prisma.task.create({ data: { title: "Чужая", status: "active" } }));
    await runAs(OWNER_USER_ID, async () => {
      await expect(prisma.task.update({ where: { id: theirs.id }, data: { title: "Взлом" } })).rejects.toThrow();
      await expect(prisma.task.delete({ where: { id: theirs.id } })).rejects.toThrow();
      expect((await prisma.task.updateMany({ where: { id: theirs.id }, data: { status: "done" } })).count).toBe(0);
      await prisma.task.deleteMany({}); // «удалить всё» — только своё
      await prisma.setting.deleteMany({});
    });
    const after = await unscoped.task.findUniqueOrThrow({ where: { id: theirs.id } });
    expect(after).toMatchObject({ title: "Чужая", status: "active", user_id: other });
    expect(await runAs(other, () => getKey("seeded", false))).toBe(true);
  });

  it("транзакции (интерактивные и пакетные) пишут текущему пользователю", async () => {
    const start = new Date("2026-11-24T09:00:00Z");
    const t = await runAs(other, () => prisma.$transaction(async (tx) => {
      const x = await tx.task.create({ data: { title: "В транзакции" } });
      await tx.event.create({ data: { type: "captured", task_id: x.id } });
      return x;
    }));
    await runAs(other, () => prisma.$transaction([
      prisma.calendarEvent.deleteMany({ where: { source: "ics" } }),
      prisma.calendarEvent.createMany({ data: [{ uid: "a", source: "ics", start_at: start, end_at: start, title: "Пакет" }] }),
    ]));
    expect(await unscoped.task.findUniqueOrThrow({ where: { id: t.id } })).toMatchObject({ user_id: other });
    expect(await unscoped.event.count({ where: { user_id: other } })).toBe(1);
    expect(await unscoped.calendarEvent.findMany({ select: { user_id: true, title: true } })).toEqual([{ user_id: other, title: "Пакет" }]);
  });

  it("состояние в памяти (таймеры, «последний раз») — своё у каждого", () => {
    const st = perUser(() => 0);
    runAs(OWNER_USER_ID, () => st.set(5));
    expect(runAs(other, () => st.get())).toBe(0);
    expect(runAs(OWNER_USER_ID, () => st.get())).toBe(5);
  });

  it("ИИ сервера (Codex владельца) другим пользователям недоступен", () => {
    expect(runAs(other, () => llmEnabled())).toBe(false);
  });
});

describe("Старый вход по секретному пути — аккаунт владельца", () => {
  it("видны только задачи владельца; чужую задачу не изменить", async () => {
    await runAs(OWNER_USER_ID, () => prisma.task.create({ data: { title: "Моя", status: "active" } }));
    const theirs = await runAs(other, () => prisma.task.create({ data: { title: "Чужая", status: "active" } }));
    const list = (await call("tasks")).json;
    expect(list.tasks.map((t: { title: string }) => t.title)).toEqual(["Моя"]);
    const r = await call(`tasks/${theirs.id}`, { op: "done" });
    expect(r.status).toBe(404);
    expect((await unscoped.task.findUniqueOrThrow({ where: { id: theirs.id } })).status).toBe("active");
    const now = (await call("now")).json.now;
    expect(now.task_id).not.toBe(theirs.id);
  });

  it("настройки и проекты — владельца", async () => {
    await runAs(other, () => prisma.project.create({ data: { short: "SECRET", name: "Чужой проект" } }));
    const meta = (await call("meta")).json;
    expect(meta.projects.map((p: { short: string }) => p.short)).not.toContain("SECRET");
  });
});

describe("Тик расписания", () => {
  it("идёт по всем пользователям, каждый со своими данными; в Telegram пишет только владельцу", async () => {
    const now = new Date("2026-11-24T09:00:00Z"); // 12:00 по Стамбулу — не тихие часы, утро уже прошло
    const check = new Date("2026-11-20T09:00:00Z");
    const mine = await runAs(OWNER_USER_ID, async () => {
      await setKey("morning_sent_on", "2026-11-24");
      return prisma.task.create({ data: { title: "Жду ответа от Пети", status: "waiting", waiting_check_at: check } });
    });
    const theirs = await runAs(other, async () => {
      await setKey("morning_sent_on", "2026-11-24");
      return prisma.task.create({ data: { title: "Жду ответа от Маши", status: "waiting", waiting_check_at: check } });
    });
    await tickAll(now);
    // «Пришёл ли ответ?» спрошен у обоих: отметка снята каждому в его данных
    expect((await unscoped.task.findUniqueOrThrow({ where: { id: mine.id } })).waiting_check_at).toBeNull();
    expect((await unscoped.task.findUniqueOrThrow({ where: { id: theirs.id } })).waiting_check_at).toBeNull();
    const sent = vi.mocked(tg.sendRich).mock.calls.map((c) => String(c[1]));
    expect(sent.some((s) => s.includes("Пети"))).toBe(true);
    expect(sent.some((s) => s.includes("Маши"))).toBe(false);
  });
});
