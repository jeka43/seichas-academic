// Веб-API на тестовой БД: правки «по ходу» текущей задачи, «Застрял», регулярные дела. LLM и Telegram замоканы.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import http from "node:http";
import type { AddressInfo } from "node:net";

import { noonZone } from "./clock.js";

process.env.TZ_NAME = noonZone(); // тесты не зависят от времени запуска
process.env.WEB_SECRET = "test-secret-0123456789abcdef";
process.env.VAPID_PUBLIC_KEY = "";
process.env.VAPID_PRIVATE_KEY = "";

vi.mock("../src/tg.js", async (importOriginal) => {
  const orig = await importOriginal<typeof import("../src/tg.js")>();
  const fn = () => vi.fn(async (..._a: unknown[]) => ({ message_id: 999 }));
  return { ...orig, tg: { sendWidget: fn(), editWidgetData: fn(), answerWidgetQuery: fn(), editCaption: fn(), sendRich: fn(), editRich: fn() } };
});
vi.mock("../src/llm/prompts.js", () => ({
  parseTasks: vi.fn(async () => null),
  patchTasks: vi.fn(async () => null),
  decomposeTask: vi.fn(async () => null),
  llmChooser: vi.fn(async () => null),
}));
vi.mock("../src/llm/llm.js", () => ({ llmEnabled: () => true, aiLimitedUntil: () => null, aiConnected: () => true, structured: vi.fn() }));
vi.mock("../src/context.js", () => ({
  getContext: async () => null, markContextDirty: () => undefined, canWriteDoc: () => false, curateContext: async () => null, contextTick: async () => undefined,
}));

const { prisma } = await import("../src/db.js");
const { seedIfNeeded, getKey, setKey } = await import("../src/settings.js");
const { handleWeb } = await import("../src/web/api.js");
const { ensureDailyInstances } = await import("../src/recur.js");
const prompts = await import("../src/llm/prompts.js");
const mocked = prompts as unknown as Record<"parseTasks" | "patchTasks" | "decomposeTask", ReturnType<typeof vi.fn>>;

let base = "";
const server = http.createServer((req, res) => void handleWeb(req, res));
beforeAll(async () => {
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/${process.env.WEB_SECRET}/api/`;
});
afterAll(async () => {
  server.close();
  await prisma.$disconnect();
});

async function call(path: string, body?: unknown) {
  const r = await fetch(base + path, body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { status: r.status, json: (await r.json()) as any }; // eslint-disable-line @typescript-eslint/no-explicit-any
}

const parsed = (p: Record<string, unknown>) => ({
  title: "Задача", project: null, due_at: null, due_kind: null, earliest_start_at: null, estimate_min: 15, energy: null,
  context: "any", clear: true, waiting: false, daily: false, times: [], unit_title: null, ...p,
});
const patch = (p: Record<string, unknown>) => ({
  title: null, project: null, due_at: null, clear_due: false, due_kind: null, estimate_min: null, energy: null, context: null,
  status: null, times: null, unit_title: null, ...p,
});

beforeEach(async () => {
  await prisma.$executeRawUnsafe("TRUNCATE projects, tasks, recommendations, events, facts, calendar_events, settings RESTART IDENTITY CASCADE");
  await seedIfNeeded();
  Object.values(mocked).forEach((f) => f.mockReset());
});

async function startFocus(title = "Сверстать лендинг", extra: Record<string, unknown> = {}) {
  const t = await prisma.task.create({ data: { title, status: "active", estimate_min: 30, ...extra } });
  const now = (await call("now")).json.now;
  expect(now.task_id).toBe(t.id);
  const go = (await call("now/action", { code: `go:${t.id}`, key: "k-go-" + t.id })).json;
  expect(go.now.mode).toBe("focus");
  // min на карточке фокуса — оценка, урезанная свободным окном (вечером окно до тихих часов короче 30 минут)
  return { t, started: go.now.started_at as number, min: go.now.card.t.min as number };
}

describe("Правка задачи во время работы", () => {
  it("текст про текущую задачу правит её, таймер не сбрасывается; новое дело из того же сообщения записывается", async () => {
    const { t, started } = await startFocus();
    mocked.parseTasks.mockResolvedValueOnce({ intent: "update", target_task_ids: [t.id], tasks: [parsed({ title: "Написать Пете про шрифты" })], facts: [], reply: null });
    mocked.patchTasks.mockResolvedValueOnce({ patches: [patch({ task_id: t.id, estimate_min: 90, title: "Сверстать лендинг: хедер и меню" })], reply: "Оценка 90 минут" });

    const r = (await call("capture", { text: "это скорее на полтора часа, начну с хедера; и ещё написать Пете про шрифты", focus_task_id: t.id })).json;
    expect(r.intent).toBe("update");
    expect(r.created.map((x: { title: string }) => x.title)).toEqual(["Написать Пете про шрифты"]);
    expect(r.now.mode).toBe("focus");
    expect(r.now.started_at).toBe(started);
    expect(r.now.card.t.min).toBe(90);
    expect(r.now.card.t.ti).toBe("Сверстать лендинг: хедер и меню");
    expect(r.now.card.t.st).toBeUndefined();
    // LLM видела, какая задача на экране
    expect(mocked.parseTasks.mock.calls[0][1].focus).toContain("Сверстать лендинг");
  });

  it("«сделал» про текущую задачу — сразу следующая карточка", async () => {
    const { t } = await startFocus();
    await prisma.task.create({ data: { title: "Следующая", status: "active", estimate_min: 20 } });
    mocked.parseTasks.mockResolvedValueOnce({ intent: "done", target_task_ids: [t.id], tasks: [], facts: [], reply: null });
    const r = (await call("capture", { text: "всё, готово", focus_task_id: t.id })).json;
    expect(r.intent).toBe("done");
    expect(r.now.mode).toBe("rec");
    expect(r.now.card.t.ti).toBe("Следующая");
    expect(r.now.card.prev).toBe("Готово");
  });

  it("новое дело без отношения к экрану карточку не трогает", async () => {
    const { started } = await startFocus();
    mocked.parseTasks.mockResolvedValueOnce({ intent: "add", target_task_ids: [], tasks: [parsed({ title: "Купить корм коту" })], facts: [], reply: null });
    const r = (await call("capture", { text: "купить корм коту", focus_task_id: null })).json;
    expect(r.now).toBeNull();
    expect((await getKey("now_web", null))!.started_at).toBe(started);
  });
});

describe("«Застрял»", () => {
  it("разбивка: подзадачи вместо задачи, первая сразу в «Сейчас», кулдауна нет", async () => {
    const { t } = await startFocus("Подготовить КП для клиента", { estimate_min: 120 });
    mocked.decomposeTask.mockResolvedValueOnce({
      small: "Открыть прошлое КП",
      subtasks: [
        { title: "Выписать позиции и цены", estimate_min: 15 },
        { title: "Собрать документ по шаблону", estimate_min: 45 },
        { title: "Отправить клиенту", estimate_min: 10 },
      ],
      reply: "Разбил на три шага, первый — на 15 минут",
    });
    const r = (await call(`tasks/${t.id}/unstick`, { mode: "split", key: "k-stuck-1" })).json;
    expect(r.created).toHaveLength(3);
    expect(r.now.mode).toBe("rec");
    expect(r.now.card.t.id).toBe(r.created[0].id);
    expect(r.small).toBeNull();
    expect((await prisma.task.findUniqueOrThrow({ where: { id: t.id } })).status).toBe("dropped");
    const evs = await prisma.event.findMany({ where: { task_id: t.id, type: { in: ["stuck", "stuck_resolved"] } } });
    expect(evs.map((e) => e.type)).toEqual(["stuck_resolved"]);
    expect(evs[0].actual_min).not.toBeNull();
  });

  it("с чего начать: маленькое дело на 10 минут отдельной задачей, основная остаётся", async () => {
    const { t } = await startFocus("Позвонить в банк");
    mocked.decomposeTask.mockResolvedValueOnce({ small: "Найти номер на сайте банка", subtasks: [], reply: "Начни с номера" });
    const r = (await call(`tasks/${t.id}/unstick`, { mode: "step", key: "k-stuck-2" })).json;
    expect(r.small).toMatchObject({ title: "Найти номер на сайте банка", estimate_min: 10, parent_id: t.id });
    expect(r.now.card.t).toMatchObject({ id: r.small.id, ti: "Найти номер на сайте банка", min: 10 });
    expect((await prisma.task.findUniqueOrThrow({ where: { id: t.id } })).status).toBe("active");
  });

  it("LLM не ответила — время записано, показывается другая задача, без ошибки", async () => {
    const { t } = await startFocus("Сложная штука");
    await prisma.task.create({ data: { title: "Другая", status: "active", estimate_min: 20 } });
    const r = await call(`tasks/${t.id}/unstick`, { mode: "step", key: "k-stuck-3" });
    expect(r.status).toBe(200);
    expect(r.json.now.card.t.ti).toBe("Другая");
    expect(await prisma.event.count({ where: { task_id: t.id, type: "stuck" } })).toBe(1);
  });

  it("жду кого-то — задача в «Жду»", async () => {
    const { t } = await startFocus("Согласовать макет");
    const r = (await call(`tasks/${t.id}/unstick`, { mode: "wait", key: "k-stuck-4" })).json;
    expect(r.now.mode).not.toBe("focus");
    expect((await prisma.task.findUniqueOrThrow({ where: { id: t.id } })).status).toBe("waiting");
  });
});

describe("Регулярные дела в API", () => {
  it("шаблон с двумя временами → две задачи на сегодня; удаление шаблона убирает и их", async () => {
    const tpl = await prisma.task.create({
      data: { title: "Публиковать два ролика в день", unit_title: "Выложить ролик", status: "template", recur: "daily", recur_times: "00:01,23:59", estimate_min: 40, created_at: new Date(Date.now() - 2 * 864e5) },
    });
    await ensureDailyInstances(new Date(), true);
    const inst = await prisma.task.findMany({ where: { parent_id: tpl.id }, orderBy: { due_at: "asc" } });
    expect(inst.map((x) => x.title)).toEqual(["Выложить ролик · 1 из 2", "Выложить ролик · 2 из 2"]);
    await ensureDailyInstances(new Date(), true); // повторный запуск не плодит дубли
    expect(await prisma.task.count({ where: { parent_id: tpl.id } })).toBe(2);

    const list = (await call("tasks")).json;
    expect(list.tasks.find((x: { id: number }) => x.id === inst[0].id)).toBeUndefined(); // повторы не засоряют список
    expect(list.templates[0].times).toEqual(["00:01", "23:59"]);
    expect(list.templates[0].today).toHaveLength(2);

    const day = (await call("today?day=0")).json;
    expect(day.daily.map((x: { title: string }) => x.title)).toEqual(["Выложить ролик · 1 из 2", "Выложить ролик · 2 из 2"]);
    const tomorrow = (await call("today?day=1")).json;
    expect(tomorrow.daily.map((x: { time: string }) => x.time)).toEqual(["00:01", "23:59"]);

    expect((await call(`tasks/${tpl.id}`, { op: "done" })).status).toBe(400);
    await call(`tasks/${tpl.id}`, { op: "drop" });
    expect(await prisma.task.count({ where: { parent_id: tpl.id, status: "active" } })).toBe(0);
  });

  it("невыполненные повторы прошлого дня сгорают", async () => {
    const old = await prisma.task.create({ data: { title: "Выложить ролик · 1 из 2", status: "active", instance_date: "2020-01-01", recur_key: "x:2020-01-01:0" } });
    await ensureDailyInstances(new Date(), true);
    expect((await prisma.task.findUniqueOrThrow({ where: { id: old.id } })).status).toBe("dropped");
  });

  it("push без ключей на сервере честно говорит, что не настроен", async () => {
    expect((await call("push")).json.enabled).toBe(false);
    expect((await call("push/subscribe", { endpoint: "https://web.push.apple.com/x", keys: { p256dh: "a", auth: "b" } })).status).toBe(503);
  });
});

describe("Время работы не теряется", () => {
  const backdate = async (min: number) => {
    const st = (await getKey("now_web", null))!;
    await setKey("now_web", { ...st, started_at: st.started_at! - min * 60, card: { ...(st.card as object), s: st.started_at! - min * 60 } });
  };

  it("«всё, готово» словами — минуты таймера дописываются в «Готово»", async () => {
    const { t } = await startFocus();
    await backdate(25);
    mocked.parseTasks.mockResolvedValueOnce({ intent: "done", target_task_ids: [t.id], tasks: [], facts: [], reply: null });
    await call("capture", { text: "всё, сделал", focus_task_id: t.id });
    const evs = await prisma.event.findMany({ where: { task_id: t.id, type: "completed" } });
    expect(evs).toHaveLength(1);
    expect(evs[0].actual_min).toBe(25);
  });

  it("«Готово» из списка по задаче с таймером — время записано, карточка пересчитается", async () => {
    const { t } = await startFocus();
    await backdate(40);
    const r = (await call(`tasks/${t.id}`, { op: "done" })).json;
    expect(r.task.status).toBe("done");
    expect(r.cheer).toBeNull(); // 40 мин < цели 60
    expect((await prisma.event.findFirstOrThrow({ where: { task_id: t.id, type: "completed" } })).actual_min).toBe(40);
    expect(await getKey("now_web", null)).toBeNull();
  });

  it("убрал задачу словами во время таймера — сессия «прервано»", async () => {
    const { t } = await startFocus();
    await backdate(10);
    mocked.parseTasks.mockResolvedValueOnce({ intent: "drop", target_task_ids: [t.id], tasks: [], facts: [], reply: null });
    await call("capture", { text: "это уже не нужно", focus_task_id: t.id });
    expect(await prisma.event.findFirst({ where: { task_id: t.id, type: "aborted" } })).toMatchObject({ actual_min: 10 });
  });

  it("перетаскивание в плане и ↻ не сбрасывают идущий таймер", async () => {
    const { t, started } = await startFocus();
    const other = await prisma.task.create({ data: { title: "Другая", status: "active" } });
    await call("plan/move", { id: other.id, date: "2030-01-01" });
    await call("plan", { date: "2030-01-02", ids: [other.id] });
    expect((await call("now")).json.now).toMatchObject({ mode: "focus", task_id: t.id, started_at: started });
    expect((await call("now?refresh=1")).json.now).toMatchObject({ mode: "focus", task_id: t.id, started_at: started });
  });

  it("задачу закрыли в другом месте — при открытии «Сейчас» время записано", async () => {
    const { t } = await startFocus();
    await backdate(15);
    await prisma.task.update({ where: { id: t.id }, data: { status: "done" } });
    const now = (await call("now")).json.now;
    expect(now.mode).not.toBe("focus");
    expect(await prisma.event.findFirst({ where: { task_id: t.id, type: "completed" } })).toMatchObject({ actual_min: 15 });
    await call("now?refresh=1"); // повторно не пишется
    expect(await prisma.event.count({ where: { task_id: t.id, actual_min: { not: null } } })).toBe(1);
  });

  it("«Готово» кнопкой, добравшее цель дня, — похвала в ответе", async () => {
    const prior = await prisma.task.create({ data: { title: "Утром", status: "done" } });
    await prisma.event.create({ data: { type: "completed", task_id: prior.id, ts: new Date(Date.now() - 60000), actual_min: 50 } });
    const { t } = await startFocus();
    await backdate(12);
    const r = (await call("now/action", { code: `fin:${t.id}:done`, key: "k-fin-" + t.id })).json;
    expect(r.ok).toBe(true);
    expect(r.cheer).toContain("Цель дня выполнена");
  });
});

describe("Сделанное вне плана — словами в статистику", () => {
  const iso = (msAgo: number) => new Date(Date.now() - msAgo).toISOString();
  const todayOf = async () => (await call("stats")).json.days.find((d: { today: boolean }) => d.today);

  it("внезапное дело: сразу «сделано», в своём проекте, сессия с названным временем окончания", async () => {
    const at = iso(10 * 60000);
    mocked.parseTasks.mockResolvedValueOnce({
      intent: "add", target_task_ids: [], facts: [], reply: null, spent_min: null, done_at: null,
      tasks: [parsed({ title: "Созвон с Артёмом по серверу", project: "VPNF", done: true, spent_min: 40, done_at: at, estimate_min: 30 })],
    });
    const r = (await call("capture", { text: "внезапно созвонились с Артёмом по серверу, минут 40, закончили 10 минут назад" })).json;
    expect(r.intent).toBe("add");
    expect(r.tasks[0]).toMatchObject({ status: "done", project: "VPNF" });
    expect(r.logged).toEqual([{ id: r.tasks[0].id, min: 40, at }]);

    const ev = await prisma.event.findFirstOrThrow({ where: { task_id: r.tasks[0].id, type: "completed" } });
    expect(ev).toMatchObject({ actual_min: 40, reason: "text:manual" });
    expect(ev.ts.toISOString()).toBe(at);
    const day = await todayOf();
    expect(day.sessions.at(-1)).toMatchObject({ title: "Созвон с Артёмом по серверу", project: "VPNF", min: 40, result: "done" });
    expect(day.min).toBe(40);
    expect(day.done).toBe(1); // в «сделано за день»; отдельной отметкой без таймера не дублируется
    expect(day.marks).toEqual([]);
    // В список дел и в «Сейчас» не попадает
    expect((await call("tasks")).json.tasks.find((t: { id: number }) => t.id === r.tasks[0].id)).toBeUndefined();
  });

  it("время в будущем — «только что»; длительность не названа — берётся прикидка", async () => {
    mocked.parseTasks.mockResolvedValueOnce({
      intent: "add", target_task_ids: [], facts: [], reply: null, spent_min: null, done_at: null,
      tasks: [parsed({ title: "Помог соседу с роутером", done: true, spent_min: null, done_at: iso(-3600_000), estimate_min: 25 }), parsed({ title: "Купить корм коту" })],
    });
    const r = (await call("capture", { text: "помог соседу с роутером; и надо купить корм коту" })).json;
    expect(r.tasks.map((t: { status: string }) => t.status)).toEqual(["done", "active"]);
    const ev = await prisma.event.findFirstOrThrow({ where: { task_id: r.tasks[0].id, type: "completed" } });
    expect(ev.actual_min).toBe(25);
    expect(Math.abs(ev.ts.getTime() - Date.now())).toBeLessThan(5000);
  });

  it("«сделал КП, ушло полтора часа» про задачу из списка — время идёт в статистику", async () => {
    const t = await prisma.task.create({ data: { title: "Сделать КП", status: "active", estimate_min: 60 } });
    mocked.parseTasks.mockResolvedValueOnce({ intent: "done", target_task_ids: [t.id], tasks: [], facts: [], reply: null, spent_min: 90, done_at: null });
    const r = (await call("capture", { text: "сделал КП, ушло полтора часа" })).json;
    expect(r.intent).toBe("done");
    expect(r.logged[0]).toMatchObject({ id: t.id, min: 90 });
    expect((await prisma.event.findFirstOrThrow({ where: { task_id: t.id, type: "completed" } })).actual_min).toBe(90);
    expect(r.cheer).toContain("Цель дня выполнена"); // 90 мин ≥ цели 60
  });

  it("сделанное добирает цель дня — похвала; в точность оценок не идёт", async () => {
    const prior = await prisma.task.create({ data: { title: "Утром", status: "done", estimate_min: 30 } });
    await prisma.event.create({ data: { type: "completed", task_id: prior.id, ts: new Date(Date.now() - 60000), actual_min: 30 } });
    mocked.parseTasks.mockResolvedValueOnce({
      intent: "add", target_task_ids: [], facts: [], reply: null, spent_min: null, done_at: null,
      tasks: [parsed({ title: "Разобрал почту", done: true, spent_min: 35, done_at: null, estimate_min: 5 })],
    });
    const r = (await call("capture", { text: "разобрал почту, полчаса с лишним" })).json;
    expect(r.cheer).toContain("Цель дня выполнена");
    const { estimateRatio } = await import("../src/stats.js");
    const ids = (await prisma.event.findMany({ where: { reason: "text:manual" } })).map((e) => e.task_id);
    expect(ids).toHaveLength(1);
    expect(await estimateRatio()).toBeNull(); // одна настоящая задача, ручная запись не считается
  });
});

describe("Пауза и переключение задач", () => {
  const unix = () => Math.floor(Date.now() / 1000);
  /** Сдвинуть идущий таймер: начат min минут назад */
  const backdate = async (min: number) => {
    const st = (await getKey("now_web", null))!;
    const s = unix() - min * 60;
    await setKey("now_web", { ...st, started_at: s, card: { ...(st.card as object), s } });
  };
  /** Задача на паузе: отработано workedMin, стоит на паузе pausedMin */
  const parkAs = async (id: number, workedMin: number, pausedMin: number) => {
    const shelf = await getKey("now_shelf", []);
    await setKey("now_shelf", shelf.map((x) => (x.task_id === id ? { ...x, worked: workedMin * 60, paused_at: unix() - pausedMin * 60 } : x)));
  };
  const today = async () => (await call("stats")).json.days.find((d: { today: boolean }) => d.today);

  it("«Пауза» — задача уходит в «На паузе», на экране карточка другой; «Продолжить» — время с того же места", async () => {
    const { t, min } = await startFocus();
    const b = await prisma.task.create({ data: { title: "Вторая", status: "active", estimate_min: 30 } });
    const r = (await call("now/pause", { on: true })).json;
    expect(r.ok).toBe(true);
    expect(r.now).toMatchObject({ mode: "rec", task_id: b.id });
    expect(r.now.shelf).toEqual([expect.objectContaining({ id: t.id, ti: t.title, min })]);

    await parkAs(t.id, 10, 20); // работал 10 минут, 20 минут на паузе
    expect(await today()).toMatchObject({ live_min: 10 });
    expect((await today()).sessions.at(-1)).toMatchObject({ task_id: t.id, result: "live", paused: true, min: 10 });
    // ↻ не предлагает задачу с паузы
    expect((await call("now?refresh=1")).json.now).toMatchObject({ task_id: b.id, shelf: [expect.objectContaining({ id: t.id })] });

    const res = (await call("now/resume", { id: t.id })).json;
    expect(res.now).toMatchObject({ mode: "focus", task_id: t.id, shelf: [] });
    expect(Math.round((unix() - res.now.started_at) / 60)).toBe(10);
    expect(res.now.card.s).toBe(res.now.started_at);

    await call("now/action", { code: `fin:${t.id}:done`, key: "k-fin-p1" });
    expect((await prisma.event.findFirstOrThrow({ where: { task_id: t.id, type: "completed" } })).actual_min).toBe(10);
    expect(await prisma.event.count({ where: { task_id: t.id, type: { in: ["paused", "resumed"] } } })).toBe(2);
    expect((await call("now/resume", { id: t.id })).json.ok).toBe(false); // её уже нет на паузе
  });

  it("переключение: «Начать» другую паузу не трогает, «Перейти» ставит текущую на паузу", async () => {
    const { t: a } = await startFocus("Первая");
    const b = await prisma.task.create({ data: { title: "Вторая", status: "active", estimate_min: 30 } });
    await call("now/pause", { on: true });
    const go = (await call("now/action", { code: `go:${b.id}`, key: "k-go-b" })).json;
    expect(go.now).toMatchObject({ mode: "focus", task_id: b.id, shelf: [expect.objectContaining({ id: a.id })] });

    await backdate(15);
    const sw = (await call("now/resume", { id: a.id })).json;
    expect(sw.now).toMatchObject({ mode: "focus", task_id: a.id });
    expect(sw.now.shelf).toEqual([expect.objectContaining({ id: b.id })]);
    expect(Math.round(sw.now.shelf[0].worked / 60)).toBe(15);

    // Закончил первую — вторая так и ждёт на паузе и не предлагается карточкой
    const fin = (await call("now/action", { code: `fin:${a.id}:done`, key: "k-fin-a" })).json;
    expect(fin.now.task_id).not.toBe(b.id);
    expect(fin.now.shelf).toEqual([expect.objectContaining({ id: b.id })]);
    const back = (await call("now/resume", { id: b.id })).json;
    expect(Math.round((unix() - back.now.started_at) / 60)).toBe(15);
  });

  it("задачу на паузе закрыли из списка — её время в статистике; забытая на 12 часов — записана «частично»", async () => {
    const { t } = await startFocus();
    await backdate(25);
    await call("now/pause", { on: true });
    const r = (await call(`tasks/${t.id}`, { op: "done" })).json;
    expect(r.task.status).toBe("done");
    expect((await prisma.event.findFirstOrThrow({ where: { task_id: t.id, type: "completed" } })).actual_min).toBe(25);
    expect(await getKey("now_shelf", [])).toEqual([]);

    await setKey("now_web", null); // пустая карточка «всё разобрано» ещё свежая — новая задача создана мимо API
    const b = await startFocus("Вторая");
    await call("now/pause", { on: true });
    await parkAs(b.t.id, 10, 13 * 60);
    expect((await call("now")).json.now.shelf).toEqual([]);
    const ev = await prisma.event.findFirstOrThrow({ where: { task_id: b.t.id, type: "partial" } });
    expect(ev.actual_min).toBe(10);
    expect(Math.round((Date.now() - ev.ts.getTime()) / 3600_000)).toBe(13); // сессия там, где была работа
  });

  it("пауза старого вида (таймер стоял на месте) переезжает в «На паузе»; без таймера пауза не ставится", async () => {
    const { t } = await startFocus();
    const st = (await getKey("now_web", null))!;
    const s = unix() - 30 * 60;
    await setKey("now_web", { ...st, started_at: s, paused_at: unix() - 20 * 60, card: { ...(st.card as object), s } });
    const now = (await call("now")).json.now;
    expect(now.mode).not.toBe("focus");
    expect(now.shelf).toEqual([expect.objectContaining({ id: t.id, worked: 600 })]);
    const off = (await call("now/pause", { on: true })).json;
    expect(off.ok).toBe(false);
  });
});

describe("Параллельные задачи", () => {
  const unix = () => Math.floor(Date.now() / 1000);
  /** Параллельная задача начата min минут назад */
  const parSince = async (id: number, min: number) => {
    await setKey("now_parallel", (await getKey("now_parallel", [])).map((x) => (x.task_id === id ? { ...x, started_at: unix() - min * 60 } : x)));
  };
  const backdate = async (min: number) => {
    const st = (await getKey("now_web", null))!;
    await setKey("now_web", { ...st, started_at: unix() - min * 60, card: { ...(st.card as object), s: unix() - min * 60 } });
  };
  const live = async () => (await call("stats")).json.days.find((d: { today: boolean }) => d.today).sessions.filter((x: { result: string }) => x.result === "live");

  it("«Параллельно»: первая идёт дальше, на экране карточка; «Начать» вторую — идут обе", async () => {
    const { t: a } = await startFocus("Первая");
    const b = await prisma.task.create({ data: { title: "Вторая", status: "active", estimate_min: 30 } });
    const r = (await call("now/aside", {})).json;
    expect(r.ok).toBe(true);
    expect(r.now).toMatchObject({ mode: "rec", task_id: b.id, par: [expect.objectContaining({ id: a.id, ti: "Первая" })] });

    const go = (await call("now/action", { code: `go:${b.id}`, key: "k-go-par-b" })).json;
    expect(go.now).toMatchObject({ mode: "focus", task_id: b.id, par: [expect.objectContaining({ id: a.id })] });
    await parSince(a.id, 20);
    await backdate(5);
    const l = await live();
    expect(l).toHaveLength(2);
    const la = l.find((x: { task_id: number }) => x.task_id === a.id);
    expect(la.min).toBe(20);
    expect(la.paused).toBeFalsy();
    expect(l.find((x: { task_id: number }) => x.task_id === b.id)).toMatchObject({ min: 5 });
    // ↻ на карточке не предлагает идущую задачу
    expect((await call("now?refresh=1")).json.now).toMatchObject({ mode: "focus", task_id: b.id });
  });

  it("каждую можно закончить и поставить на паузу отдельно; открыть другую — обе идут", async () => {
    const { t: a } = await startFocus("Первая");
    await call("now/aside", {});
    const b = (await call("now/start", { title: "Вторая", key: "own-par-1" })).json.task;
    const c = (await call("now/start", { title: "Третья", parallel: true, key: "own-par-2" })).json;
    expect(c.now).toMatchObject({ mode: "focus", task_id: c.task.id });
    expect(c.now.par.map((x: { id: number }) => x.id)).toEqual([b.id, a.id]);

    // ✓ у параллельной: время записано, экран не меняется
    await parSince(a.id, 25);
    const done = (await call("now/action", { code: `fin:${a.id}:done`, key: "k-fin-par-a" })).json;
    expect(done).toMatchObject({ ok: true, prev: "Готово · 25 мин", now: { mode: "focus", task_id: c.task.id } });
    expect(done.now.par.map((x: { id: number }) => x.id)).toEqual([b.id]);
    expect((await prisma.task.findUniqueOrThrow({ where: { id: a.id } })).status).toBe("done");
    expect((await prisma.event.findFirstOrThrow({ where: { task_id: a.id, type: "completed" } })).actual_min).toBe(25);

    // Открыть вторую: третья тоже идёт дальше, со своим временем
    await parSince(b.id, 12);
    await backdate(7);
    const fr = (await call("now/front", { id: b.id })).json;
    expect(fr.now).toMatchObject({ mode: "focus", task_id: b.id });
    expect(Math.round((unix() - fr.now.started_at) / 60)).toBe(12);
    expect(fr.now.par).toEqual([expect.objectContaining({ id: c.task.id })]);
    expect(Math.round((unix() - fr.now.par[0].s) / 60)).toBe(7);

    // ⏸ у параллельной: в «На паузе» со своим временем, экран тот же
    const ps = (await call("now/pause", { on: true, id: c.task.id })).json;
    expect(ps.now).toMatchObject({ mode: "focus", task_id: b.id, par: [] });
    expect(ps.now.shelf).toEqual([expect.objectContaining({ id: c.task.id })]);
    expect(Math.round(ps.now.shelf[0].worked / 60)).toBe(7);
  });

  it("закончил задачу на экране — на экран встаёт та, что шла параллельно, её таймер не прерывается", async () => {
    const { t: a } = await startFocus("Первая");
    await backdate(30);
    const b = (await call("now/start", { title: "Вторая", parallel: true, key: "own-par-3" })).json.task;
    await call("now/front", { id: a.id });
    await parSince(b.id, 10);
    const r = (await call("now/action", { code: `fin:${a.id}:part`, key: "k-fin-par-a2" })).json;
    expect(r).toMatchObject({ ok: true, prev: "Частично · 30 мин", now: { mode: "focus", task_id: b.id, par: [] } });
    expect(Math.round((unix() - r.now.started_at) / 60)).toBe(10);
    expect((await prisma.event.findFirstOrThrow({ where: { task_id: a.id, type: "partial" } })).actual_min).toBe(30);
  });

  it("параллельную закрыли из списка — время до этого момента в статистике", async () => {
    const { t: a } = await startFocus("Первая");
    await call("now/start", { title: "Вторая", parallel: true, key: "own-par-4" });
    await parSince(a.id, 18);
    const r = (await call(`tasks/${a.id}`, { op: "done" })).json;
    expect(r.task.status).toBe("done");
    expect((await prisma.event.findFirstOrThrow({ where: { task_id: a.id, type: "completed" } })).actual_min).toBe(18);
    expect(await getKey("now_parallel", [])).toEqual([]);
    expect((await call("now")).json.now).toMatchObject({ mode: "focus", par: [] });
  });
});

describe("Своя задача «+»", () => {
  it("создаётся в выбранном проекте и сразу идёт таймер; текущая встаёт на паузу; в статистике — в своём проекте", async () => {
    const { t } = await startFocus();
    const r = (await call("now/start", { title: "Созвон с Витей по договору", project: "STOL", estimate_min: 45, key: "own-key-1" })).json;
    expect(r.ok).toBe(true);
    expect(r.task).toMatchObject({ title: "Созвон с Витей по договору", project: "STOL", status: "active", estimate_min: 45 });
    expect(r.now).toMatchObject({ mode: "focus", task_id: r.task.id, card: { t: { ti: "Созвон с Витей по договору", p: "STOL", min: 45 } } });
    expect(r.now.shelf).toEqual([expect.objectContaining({ id: t.id })]);
    expect(await prisma.event.count({ where: { task_id: r.task.id, type: { in: ["captured", "started"] } } })).toBe(2);

    // Двойное нажатие — вторая задача не появляется
    const again = (await call("now/start", { title: "Созвон с Витей по договору", project: "STOL", key: "own-key-1" })).json;
    expect(again.now.task_id).toBe(r.task.id);
    expect(await prisma.task.count({ where: { title: "Созвон с Витей по договору" } })).toBe(1);

    const st = (await getKey("now_web", null))!;
    await setKey("now_web", { ...st, started_at: st.started_at! - 20 * 60, card: { ...(st.card as object), s: st.started_at! - 20 * 60 } });
    await call("now/action", { code: `fin:${r.task.id}:done`, key: "k-fin-own" });
    const w = (await call("stats")).json;
    expect(w.days.find((d: { today: boolean }) => d.today).sessions).toContainEqual(expect.objectContaining({ title: "Созвон с Витей по договору", project: "STOL", min: 20, result: "done" }));
    expect(w.week.by_project).toContainEqual(expect.objectContaining({ project: "STOL", min: 20 }));
  });

  it("без проекта и прикидки — тоже можно; неизвестный проект — ошибка", async () => {
    const r = (await call("now/start", { title: "Разобрать почту", key: "own-key-2" })).json;
    expect(r.now).toMatchObject({ mode: "focus", card: { t: { p: null, min: 30 } }, shelf: [] });
    expect((await call("now/start", { title: "x", project: "NOPE", key: "own-key-3" })).status).toBe(400);
    expect((await call("now/start", { title: "  ", key: "own-key-4" })).status).toBe(400);
  });
});

describe("«Есть дело важнее»", () => {
  it("выбор из списка: показанная уходит на 2 часа, выбранная сразу в работе", async () => {
    const urgent = await prisma.task.create({ data: { title: "Отчёт к вечеру", status: "active", estimate_min: 30, due_at: new Date(Date.now() + 5 * 3600_000), due_kind: "hard" } });
    const other = await prisma.task.create({ data: { title: "Позвонить в банк", status: "active", estimate_min: 15 } });
    await prisma.task.create({ data: { title: "Отложенная", status: "active", snoozed_until: new Date(Date.now() + 3600_000) } });
    await prisma.task.create({ data: { title: "Во входящих", status: "inbox" } });
    const now = (await call("now")).json.now;
    expect(now.task_id).toBe(urgent.id);

    const opts = (await call("now/options")).json.tasks;
    expect(opts.map((x: { title: string }) => x.title)).toEqual(["Позвонить в банк"]); // без показанной, отложенных и входящих
    expect(opts[0]).toMatchObject({ id: other.id, min: 15, regular: false, paused: false });

    const r = (await call("now/action", { code: `pri:${urgent.id}:${other.id}`, key: "k-pri-1" })).json;
    expect(r.ok).toBe(true);
    expect(r.now).toMatchObject({ mode: "focus", task_id: other.id, card: { t: { ti: "Позвонить в банк" } } });
    expect(await prisma.event.findFirst({ where: { task_id: urgent.id, type: "rejected" } })).toMatchObject({ reason: "priority", free_text: `pick:${other.id}` });
    expect(await prisma.event.count({ where: { task_id: other.id, type: "started" } })).toBe(1);
    // повтор того же нажатия — ничего не задваивается
    await call("now/action", { code: `pri:${urgent.id}:${other.id}`, key: "k-pri-1" });
    expect(await prisma.event.count({ where: { task_id: other.id, type: "started" } })).toBe(1);

    // закончил — показанная не возвращается сразу (кулдаун 2 часа)
    const fin = (await call("now/action", { code: `fin:${other.id}:done`, key: "k-pri-fin" })).json;
    expect(fin.now.task_id).not.toBe(urgent.id);
  });

  it("неверный выбор отклоняется; своё дело вместо показанного — показанная тоже уходит", async () => {
    const a = await prisma.task.create({ data: { title: "Первая", status: "active", estimate_min: 30, due_at: new Date(Date.now() + 3 * 3600_000) } });
    const gone = await prisma.task.create({ data: { title: "Удалённая", status: "dropped" } });
    expect((await call("now")).json.now.task_id).toBe(a.id);
    expect((await call("now/action", { code: `pri:${a.id}:${a.id}`, key: "k-pri-2" })).status).toBe(400);
    expect((await call("now/action", { code: `pri:${a.id}:${gone.id}`, key: "k-pri-3" })).json.ok).toBe(false);
    const own = (await call("now/start", { title: "Срочно ответить клиенту", key: "own-pri-1", skip: a.id })).json;
    expect(own.now).toMatchObject({ mode: "focus", task_id: own.task.id });
    expect(await prisma.event.findFirst({ where: { task_id: a.id, type: "rejected" } })).toMatchObject({ reason: "priority", free_text: `pick:${own.task.id}` });
  });
});

describe("Итог сессии в статистике", () => {
  const sess = async (taskId: number, type: string, min = 20) =>
    prisma.event.create({ data: { type, task_id: taskId, ts: new Date(Date.now() - 60000), actual_min: min } });

  it("«Прервал» → «Готово» закрывает задачу; обратно — возвращает в работу", async () => {
    const t = await prisma.task.create({ data: { title: "Нажал из интереса", status: "active", estimate_min: 30 } });
    const e = await sess(t.id, "aborted");
    let r = (await call(`sessions/${e.id}`, { result: "done" })).json;
    expect(r).toEqual({ ok: true, task_status: "done" });
    expect((await prisma.event.findUniqueOrThrow({ where: { id: e.id } })).type).toBe("completed");
    const day = (await call("stats")).json.days.find((d: { today: boolean }) => d.today);
    expect(day.sessions.find((x: { id: number }) => x.id === e.id).result).toBe("done");
    expect(day.done).toBe(1);

    r = (await call(`sessions/${e.id}`, { result: "part", min: 35 })).json;
    expect(r.task_status).toBe("active");
    const e2 = await prisma.event.findUniqueOrThrow({ where: { id: e.id } });
    expect(e2).toMatchObject({ type: "partial", actual_min: 35 });
    expect(await prisma.event.count({ where: { task_id: t.id, type: "edited", reason: { startsWith: "session:" } } })).toBe(2);
  });

  it("другое «Готово» по задаче остаётся — задача не открывается; «застрял» после разбора не меняется", async () => {
    const t = await prisma.task.create({ data: { title: "Две сессии", status: "done" } });
    const a = await sess(t.id, "completed");
    await sess(t.id, "completed", 10);
    expect((await call(`sessions/${a.id}`, { result: "abort" })).json.task_status).toBe("done");

    const u = await prisma.task.create({ data: { title: "Разобрал застревание", status: "active" } });
    const st = await sess(u.id, "stuck_resolved");
    await call(`sessions/${st.id}`, { result: "stuck" });
    expect((await prisma.event.findUniqueOrThrow({ where: { id: st.id } })).type).toBe("stuck_resolved");

    const mark = await prisma.event.create({ data: { type: "completed", task_id: u.id } }); // отметка без таймера — не сессия
    expect((await call(`sessions/${mark.id}`, { result: "abort" })).status).toBe(404);
    expect((await call(`sessions/${a.id}`, { result: "maybe" })).status).toBe(400);
  });
});

describe("Статистика в API", () => {
  it("неделя, серии, цель и правка сессии", async () => {
    const t = await prisma.task.create({ data: { title: "Забыл остановить", status: "done" } });
    const end = new Date(Date.now() - 60000);
    const ev = await prisma.event.create({ data: { type: "completed", task_id: t.id, ts: end, actual_min: 300 } });
    const start = end.getTime() - 300 * 60000;

    let st = (await call("stats")).json;
    expect(st.days).toHaveLength(7);
    expect(st.goal_min).toBe(60);
    expect(st.streaks.work).toMatchObject({ today: expect.any(Boolean) });

    expect((await call(`sessions/${ev.id}`, { min: 30 })).status).toBe(200);
    const e2 = await prisma.event.findUniqueOrThrow({ where: { id: ev.id } });
    expect(e2.actual_min).toBe(30);
    expect(e2.ts.getTime()).toBe(start + 30 * 60000); // начало на месте

    st = (await call("stats/goal", { min: 30 })).json;
    expect(st.goal_min).toBe(30);
    expect((await call("stats/goal", { min: 7 })).status).toBe(400);
    // Своё время — больше 4 часов, шаг 5 минут, не больше 16 часов
    expect((await call("stats/goal", { min: 330 })).json.goal_min).toBe(330);
    expect((await call("stats/goal", { min: 962 })).status).toBe(400);
    expect((await call("stats/goal", { min: 333 })).status).toBe(400);
    expect((await call("stats/goal", { min: 965 })).status).toBe(400);
    expect((await call("stats")).json).toMatchObject({ goal_min: 330, goal_custom: { min: 10, max: 960, step: 5 } });
    await call("stats/goal", { min: 30 });

    await call(`sessions/${ev.id}`, { min: null });
    expect((await prisma.event.findUniqueOrThrow({ where: { id: ev.id } })).actual_min).toBeNull();
    expect((await call(`sessions/${ev.id}`, { min: 10 })).status).toBe(404);
  });
});

describe("Выходной: лимит в неделю", () => {
  it("лимит ставится и снимается; сверх лимита — понятная ошибка", async () => {
    let r = (await call("daysoff")).json;
    expect(r).toMatchObject({ week_max: null, week_max_options: [1, 2, 3] });
    // Понедельник и вторник следующей недели — всегда в будущем и в одной неделе
    const [y, m, d] = r.today.split("-").map(Number);
    const wd = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
    const day = (n: number) => new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
    const mon = day(7 - wd), tue = day(8 - wd);
    expect((await call("daysoff/limit", { max: 1 })).json.week_max).toBe(1);
    expect((await call("daysoff", { day: mon, on: true })).json.taken).toContain(mon);
    r = await call("daysoff", { day: tue, on: true });
    expect(r.status).toBe(400);
    expect(r.json.error).toContain("лимит");
    expect((await call("daysoff/limit", { max: 7 })).status).toBe(400);
    expect((await call("daysoff/limit", { max: null })).json.week_max).toBeNull();
    expect((await call("daysoff", { day: tue, on: true })).status).toBe(200);
    await call("daysoff", { day: mon, on: false });
    await call("daysoff", { day: tue, on: false });
  });
});

describe("«Я работаю»: таймер без задачи, что сделал — в конце", () => {
  const unix = () => Math.floor(Date.now() / 1000);
  const todayOf = async () => (await call("stats")).json.days.find((d: { today: boolean }) => d.today);
  /** Будто работа идёт уже min минут */
  async function backdate(min: number) {
    const w = (await getKey("now_work", null))!;
    await setKey("now_work", { ...w, started_at: w.started_at - min * 60, since: w.since - min * 60 });
  }

  it("старт: задача с экрана и параллельные — на паузу, экран — таймер работы, карточка не подбирается", async () => {
    const { t } = await startFocus("Сверстать лендинг");
    const b = (await call("now/start", { title: "Вторая", parallel: true, key: "work-par-1" })).json.task;
    const r = (await call("work/start", {})).json;
    expect(r.ok).toBe(true);
    expect(r.now.work).toMatchObject({ p: null });
    expect(Math.abs(r.now.work.s - unix())).toBeLessThan(3);
    expect(r.now.par).toEqual([]);
    expect(r.now.shelf.map((x: { id: number }) => x.id).sort()).toEqual([t.id, b.id].sort());
    // Повторное нажатие не сбрасывает таймер
    await backdate(5);
    const again = (await call("work/start", {})).json;
    expect(unix() - again.now.work.s).toBeGreaterThanOrEqual(300);
    // Пока идёт работа, «Сейчас» не подбирает задачу и не пишет «показано»
    const shown = await prisma.event.count({ where: { type: "shown" } });
    expect((await call("now?refresh=1")).json.now.work).toBeTruthy();
    expect(await prisma.event.count({ where: { type: "shown" } })).toBe(shown);
    // Идёт — видно в статистике дня
    const live = (await todayOf()).sessions.find((x: { result: string; work?: boolean }) => x.result === "live" && x.work);
    expect(live).toMatchObject({ title: "Работа", min: 5 });
  });

  it("пауза: время стоит, после «Продолжить» идёт дальше с того же места", async () => {
    await call("work/start", {});
    await backdate(20);
    const p = (await call("work/pause", { on: true })).json.now.work;
    expect(p.p).toBeTruthy();
    // Пауза длилась 10 минут
    const w = (await getKey("now_work", null))!;
    await setKey("now_work", { ...w, paused_at: w.paused_at! - 600 });
    const r = (await call("work/pause", { on: false })).json.now.work;
    expect(r.p).toBeNull();
    expect(Math.round((unix() - r.s) / 60)).toBe(10); // 20 минут работы минус 10 минут паузы
  });

  it("итог: проекты, старые задачи и новые дела — время поровну, статистика одной работой", async () => {
    const vpnf = await prisma.project.findFirstOrThrow({ where: { short: "VPNF" } });
    const a = await prisma.task.create({ data: { title: "Починить оплату", status: "active", project_id: vpnf.id } });
    const b = await prisma.task.create({ data: { title: "Ответить Пете", status: "inbox" } });
    await call("work/start", {});
    await backdate(125);

    const opts = (await call("work/options")).json;
    expect(opts.tasks.map((x: { id: number }) => x.id)).toEqual(expect.arrayContaining([a.id, b.id]));
    expect(Math.round(opts.worked / 60)).toBe(125);

    const body = {
      key: "work-fin-1", min: 120, projects: ["VPNF", "DEV"],
      tasks: [{ id: a.id, done: true }, { id: b.id, done: false }],
      added: [{ title: "Позвонил в банк", project: null, done: true }],
    };
    const r = (await call("work/finish", body)).json;
    expect(r.ok).toBe(true);
    expect(r.now.work).toBeNull();
    // VPNF закрыт задачей — своей доли нет; DEV без задачи — своя доля: 4 доли по 30 минут
    expect(r.logged).toMatchObject({ min: 120, items: 4, done: 2, shares: [30, 30, 30, 30] });
    expect(r.created[0]).toMatchObject({ title: "Позвонил в банк", status: "done" });
    expect((await prisma.task.findUniqueOrThrow({ where: { id: a.id } })).status).toBe("done");
    expect((await prisma.task.findUniqueOrThrow({ where: { id: b.id } })).status).toBe("inbox");
    expect(await prisma.event.findFirstOrThrow({ where: { task_id: a.id, type: "completed" } })).toMatchObject({ actual_min: 30, reason: "web:work" });
    expect(await prisma.event.findFirstOrThrow({ where: { task_id: b.id, type: "partial" } })).toMatchObject({ actual_min: 30 });

    const st = (await call("stats")).json;
    const day = st.days.find((d: { today: boolean }) => d.today);
    expect(day.min).toBe(120);
    expect(day.done).toBe(2);
    const slices = day.sessions.filter((x: { group?: string }) => x.group);
    expect(slices).toHaveLength(4);
    expect(new Set(slices.map((x: { group: string }) => x.group)).size).toBe(1);
    // Все доли — одна работа: общее начало и конец
    expect(new Set(slices.map((x: { start: string }) => x.start)).size).toBe(1);
    expect(Date.parse(slices[0].end) - Date.parse(slices[0].start)).toBe(120 * 60000);
    expect(slices.map((x: { title: string; project: string | null; result: string }) => [x.title, x.project, x.result])).toEqual(expect.arrayContaining([
      ["Починить оплату", "VPNF", "done"], ["Ответить Пете", null, "part"], ["Позвонил в банк", null, "done"], ["Работа", "DEV", "work"],
    ]));
    expect(st.week.sessions).toBe(1);
    expect(st.week.by_project).toEqual(expect.arrayContaining([
      expect.objectContaining({ project: "VPNF", min: 30, done: 1 }), expect.objectContaining({ project: "DEV", min: 30 }),
      expect.objectContaining({ project: null, min: 60, done: 1 }),
    ]));
    expect(st.streaks.work.today_min).toBe(120);

    // Двойное нажатие — ничего не записывается второй раз
    const n = await prisma.event.count();
    expect((await call("work/finish", body)).json).toMatchObject({ ok: true, duplicate: true });
    expect(await prisma.event.count()).toBe(n);
    // Доли — не замер оценки
    const { estimateRatio } = await import("../src/stats.js");
    expect(await estimateRatio()).toBeNull();
  });

  it("ничего не выбрал — просто «Работа»; правка доли меняет время, конец на месте; итога у неё нет", async () => {
    await call("work/start", {});
    await backdate(45);
    const r = (await call("work/finish", { key: "work-fin-2", min: 45 })).json;
    expect(r.logged).toMatchObject({ items: 1, done: 0, shares: [45] });
    const s = (await todayOf()).sessions.find((x: { group?: string }) => x.group);
    expect(s).toMatchObject({ title: "Работа", project: null, result: "work", min: 45, task_id: null });
    const ev = await prisma.event.findUniqueOrThrow({ where: { id: s.id } });
    expect((await call(`sessions/${s.id}`, { min: 30 })).status).toBe(200);
    const ed = await prisma.event.findUniqueOrThrow({ where: { id: s.id } });
    expect(ed.actual_min).toBe(30);
    expect(ed.ts.getTime()).toBe(ev.ts.getTime());
    expect((await call(`sessions/${s.id}`, { result: "done" })).status).toBe(400);
  });

  it("отмеченное «Готово» за время работы — сверху в итоге; выбранное, получает долю в своё «Готово»", async () => {
    const a = await prisma.task.create({ data: { title: "Сдать отчёт", status: "active" } });
    const c = await prisma.task.create({ data: { title: "Другое", status: "active" } });
    await call("work/start", {});
    await backdate(60);
    await call(`tasks/${a.id}`, { op: "done" });
    const opts = (await call("work/options")).json;
    expect(opts.tasks[0]).toMatchObject({ id: a.id, done_during: true, timed: false, status: "done" });
    expect(opts.tasks.filter((x: { id: number }) => x.id === a.id)).toHaveLength(1);
    await call("work/finish", { key: "work-fin-3", min: 60, tasks: [{ id: a.id, done: true }, { id: c.id, done: true }] });
    const fins = await prisma.event.findMany({ where: { task_id: a.id, type: "completed" } });
    expect(fins).toHaveLength(1);
    expect(fins[0]).toMatchObject({ actual_min: 30, reason: "web:work" });
    expect((await prisma.task.findUniqueOrThrow({ where: { id: c.id } })).status).toBe("done");
  });

  it("задача, вставшая на паузу при старте, выбрана в итоге — её время до работы тоже записано", async () => {
    const { t } = await startFocus("Сверстать лендинг");
    // Таймер задачи шёл 15 минут
    const st = (await getKey("now_web", null))!;
    await setKey("now_web", { ...st, started_at: st.started_at! - 900 });
    await call("work/start", {});
    expect((await getKey("now_shelf", [])).map((x) => x.task_id)).toEqual([t.id]);
    await backdate(40);
    const r = (await call("work/finish", { key: "work-fin-4", min: 40, tasks: [{ id: t.id, done: true }] })).json;
    expect(r.now.shelf).toEqual([]);
    const evs = await prisma.event.findMany({ where: { task_id: t.id, type: { in: ["partial", "completed"] } }, orderBy: { id: "asc" } });
    expect(evs.map((e) => [e.type, e.actual_min])).toEqual([["partial", 15], ["completed", 40]]);
    expect((await todayOf()).min).toBe(55);
  });

  it("«Не записывать» — время никуда не идёт; неверные данные — ошибка", async () => {
    await call("work/start", {});
    expect((await call("work/finish", { key: "work-bad-1", min: 10, projects: ["NOPE"] })).status).toBe(400);
    expect((await call("work/finish", { key: "work-bad-2", min: 10, tasks: [{ id: 99999, done: true }] })).status).toBe(400);
    expect((await call("work/finish", { key: "work-bad-3", min: 0 })).status).toBe(400);
    expect((await call("work/drop", {})).json.now.work).toBeNull();
    expect((await todayOf()).sessions).toEqual([]);
    expect((await call("work/finish", { key: "work-bad-4", min: 10 })).json).toMatchObject({ ok: false });
  });
});
