// Интеграционные сценарии на тестовой БД: Telegram и LLM замоканы.
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { noonZone } from "./clock.js";

process.env.TZ_NAME = noonZone(); // тесты не зависят от времени запуска

vi.mock("../src/tg.js", async (importOriginal) => {
  const orig = await importOriginal<typeof import("../src/tg.js")>();
  const fn = () => vi.fn(async (..._a: unknown[]) => ({ message_id: 999 }));
  return {
    ...orig,
    tg: { sendWidget: fn(), editWidgetData: fn(), answerWidgetQuery: fn(), editCaption: fn(), sendRich: fn(), editRich: fn() },
  };
});

const THREE_TASKS = {
  intent: "add" as const,
  target_task_ids: [] as number[],
  tasks: [
    { title: "Скинуть клиенту КП", project: "STOL", due_at: "2026-11-18T18:00:00+03:00", due_kind: "hard" as const, earliest_start_at: null, estimate_min: 60, energy: "med" as const, context: "pc" as const, clear: true },
    { title: "Оплатить хостинг", project: "VPNF", due_at: null, due_kind: null, earliest_start_at: null, estimate_min: 5, energy: "low" as const, context: "any" as const, clear: true },
    { title: "Что-то про отчёт", project: null, due_at: null, due_kind: null, earliest_start_at: null, estimate_min: null, energy: null, context: "any" as const, clear: false },
  ],
  facts: [{ text: "Клиент принимает решения по КП сам", sensitive: false }],
  reply: null,
};

vi.mock("../src/llm/prompts.js", () => ({
  parseTasks: vi.fn(async () => THREE_TASKS),
  patchTasks: vi.fn(async () => null),
  llmChooser: vi.fn(async () => null), // LLM «не ответила» → fallback
}));
vi.mock("../src/llm/llm.js", () => ({ llmEnabled: () => true, aiLimitedUntil: () => null, aiConnected: () => true, structured: vi.fn() }));

const { prisma } = await import("../src/db.js");
const { tg } = await import("../src/tg.js");
const { seedIfNeeded, setKey, getKey } = await import("../src/settings.js");
const { onWidgetQuery } = await import("../src/bot/handlers.js");
const { captureText } = await import("../src/bot/capture.js");
const prompts = await import("../src/llm/prompts.js");
const { recompute } = await import("../src/planner/service.js");
const { loadState } = await import("../src/planner/load.js");
const { log } = await import("../src/log.js");

const OWNER = 111;
const mocked = tg as unknown as Record<string, ReturnType<typeof vi.fn>>;

async function reset() {
  await prisma.$executeRawUnsafe("TRUNCATE projects, tasks, recommendations, events, facts, calendar_events, settings RESTART IDENTITY CASCADE");
  await seedIfNeeded();
  for (const f of Object.values(mocked)) f.mockClear();
}

async function mkTask(title: string, extra: Record<string, unknown> = {}) {
  return prisma.task.create({ data: { title, status: "active", estimate_min: 20, ...extra } });
}

function wq(id: string, data: string, from = OWNER, message_id = 500) {
  return { id, from: { id: from }, chat: { id: from, type: "private" }, message_id, chat_instance: "1", data };
}

async function showCard(taskId: number) {
  await setKey("now_widget", { message_id: 500, classic: false, mode: "rec", rec_id: null, task_id: taskId });
}

beforeEach(reset);
afterAll(async () => { await prisma.$disconnect(); });

describe("№4 Отказ «жду ответа»", () => {
  it("задача в waiting, через 2 дня спросим, предложена независимая", async () => {
    const x = await mkTask("Согласовать договор");
    const y = await mkTask("Отчёт по ИСТ");
    await showCard(x.id);
    await onWidgetQuery(wq("q1", `rej:${x.id}:wait`));

    expect(mocked.answerWidgetQuery).toHaveBeenCalledWith("q1", JSON.stringify({ ok: 1 }));
    const after = await prisma.task.findUniqueOrThrow({ where: { id: x.id } });
    expect(after.status).toBe("waiting");
    const days = (after.waiting_check_at!.getTime() - Date.now()) / 86400_000;
    expect(days).toBeGreaterThan(1.9);

    // Новая карточка — с независимой задачей
    await vi.waitFor(async () => {
      const st = await getKey("now_widget", null);
      expect(st?.task_id).toBe(y.id);
    }, { timeout: 5000 });
    const lastData = mocked.editWidgetData.mock.calls.at(-1)!;
    expect(JSON.parse(lastData[2] as string).t.id).toBe(y.id);
  });
});

describe("№3 Отказ «нет сил» (через протокол и БД)", () => {
  it("2 часа только лёгкие; потом исходная снова в игре", async () => {
    const heavy = await mkTask("Разобраться с вебхуками", { energy: "high", estimate_min: 60 });
    await mkTask("Оплатить хостинг", { energy: "low", estimate_min: 5 });
    await showCard(heavy.id);
    await onWidgetQuery(wq("q-energy", `rej:${heavy.id}:energy`));

    const now = await loadState(new Date());
    expect(now.energyLow).toBe(true);
    expect(now.cooldowns.get(heavy.id)!.getTime()).toBeGreaterThan(Date.now());

    const later = await loadState(new Date(Date.now() + 2 * 3600_000 + 60_000));
    expect(later.energyLow).toBe(false);
    expect(later.cooldowns.get(heavy.id)!.getTime()).toBeLessThan(later.now.getTime());
    const t = await prisma.task.findUniqueOrThrow({ where: { id: heavy.id } });
    expect(t.reject_count).toBe(0); // важность не тронута
  });
});

describe("№5 Голосовое с тремя делами", () => {
  it("три задачи, у каждой сохранён исходный текст; непонятное — во входящие", async () => {
    const transcript = "Так, завтра до шести скинуть клиенту КП, это час. Оплатить хостинг. И ещё что-то про отчёт, потом разберусь.";
    const { ids, intent } = await captureText(OWNER, transcript, { transcript: true });
    expect(intent).toBe("add");
    expect(ids).toHaveLength(3);
    const tasks = await prisma.task.findMany({ where: { id: { in: ids } }, include: { project: true }, orderBy: { id: "asc" } });
    expect(tasks.every((t) => t.raw_input === transcript)).toBe(true);
    expect(tasks.map((t) => t.status)).toEqual(["active", "active", "inbox"]);
    expect(tasks[0].project?.short).toBe("STOL");
    expect(tasks[0].due_kind).toBe("hard");
    expect(tasks.every((t) => t.card_message_id === 999)).toBe(true);
    expect(await prisma.fact.count()).toBe(1);
    const card = mocked.sendRich.mock.calls.at(-1)![1] as string;
    expect(card).toMatch(/🎙/);
    expect(card).toMatch(/Записал задач: 3/);
  });
});

describe("Любой текст — задача, если не подразумевается другое", () => {
  const parse = () => prompts.parseTasks as unknown as ReturnType<typeof vi.fn>;

  it("«сделал КП» закрывает существующую задачу, а не создаёт новую", async () => {
    const t = await mkTask("Скинуть клиенту КП");
    parse().mockResolvedValueOnce({ intent: "done", target_task_ids: [t.id], tasks: [], facts: [], reply: "Отлично" });
    const out = await captureText(OWNER, "сделал КП клиенту");
    expect(out).toEqual({ intent: "done", ids: [t.id] });
    expect((await prisma.task.findUniqueOrThrow({ where: { id: t.id } })).status).toBe("done");
    expect(await prisma.task.count()).toBe(1);
  });

  it("done с неизвестным id → всё равно сохраняется как задача", async () => {
    parse().mockResolvedValueOnce({ intent: "done", target_task_ids: [999], tasks: [], facts: [], reply: null });
    const out = await captureText(OWNER, "сделал что-то непонятное");
    expect(out.intent).toBe("add");
    expect(await prisma.task.count()).toBe(1);
  });

  it("«что сейчас?» распознаётся без LLM и не создаёт задачу", async () => {
    parse().mockClear();
    const out = await captureText(OWNER, "Что сейчас?");
    expect(out.intent).toBe("now");
    expect(parse()).not.toHaveBeenCalled();
    expect(await prisma.task.count()).toBe(0);
  });

  it("выгрузка: задача «жду ответа» попадает в ожидание с напоминанием через 2 дня", async () => {
    parse().mockResolvedValueOnce({
      intent: "add", target_task_ids: [], facts: [], reply: null,
      tasks: [
        { ...THREE_TASKS.tasks[0], waiting: false },
        { ...THREE_TASKS.tasks[1], title: "Согласовать макет с дизайнером", waiting: true },
      ],
    });
    const { ids } = await captureText(OWNER, "Проект STOL:\n- скинуть КП | ...\n- согласовать макет (жду ответа)");
    const tasks = await prisma.task.findMany({ where: { id: { in: ids } }, orderBy: { id: "asc" } });
    expect(tasks.map((t) => t.status)).toEqual(["active", "waiting"]);
    expect((tasks[1].waiting_check_at!.getTime() - Date.now()) / 86400_000).toBeGreaterThan(1.9);
  });

  it("уточнение без ответа на карточку правит существующую задачу, а не создаёт новую", async () => {
    const t = await mkTask("Сдать экзамен по вождению", { estimate_min: 60 });
    parse().mockResolvedValueOnce({ intent: "update", target_task_ids: [t.id], tasks: [], facts: [], reply: null });
    (prompts.patchTasks as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      patches: [{ task_id: t.id, title: null, project: null, due_at: "2026-11-17T16:00:00+03:00", clear_due: false, due_kind: "hard", estimate_min: 120, energy: null, context: "outside", status: null }],
      reply: "срок 16:00, выйти в 15:00",
    });
    const out = await captureText(OWNER, "в 16:00 начало, а ехать туда час, т.е. в 15:00 выходить");
    expect(out).toEqual({ intent: "update", ids: [t.id] });
    expect(await prisma.task.count()).toBe(1);
    const after = await prisma.task.findUniqueOrThrow({ where: { id: t.id } });
    expect(after.due_at!.toISOString()).toBe("2026-11-17T13:00:00.000Z");
    expect(after.context).toBe("outside");
    expect(mocked.sendRich.mock.calls.at(-1)![1]).toMatch(/Поправил/);
  });

  it("болтовня — ответ без задач", async () => {
    parse().mockResolvedValueOnce({ intent: "chat", target_task_ids: [], tasks: [], facts: [], reply: "Привет!" });
    const out = await captureText(OWNER, "привет");
    expect(out.intent).toBe("chat");
    expect(await prisma.task.count()).toBe(0);
    expect(mocked.sendRich.mock.calls.at(-1)![1]).toMatch(/Привет/);
  });
});

describe("№6 Fallback пишется в лог рекомендаций", () => {
  it("LLM не ответила → source = fallback", async () => {
    await mkTask("Задача");
    const r = await recompute("test");
    const rec = await prisma.recommendation.findUniqueOrThrow({ where: { id: r.recId } });
    expect(rec.source).toBe("fallback");
    expect(rec.planner_version).toBe("p0.1");
    expect(Array.isArray(rec.shortlist)).toBe(true);
  });
});

describe("№7 Тап в виджете: ack ≤ 1 с", () => {
  it("answerWidgetQuery вызывается до пересчёта и быстро", async () => {
    const x = await mkTask("A");
    await mkTask("B");
    await showCard(x.id);
    const t0 = Date.now();
    await onWidgetQuery(wq("q-fast", `rej:${x.id}:time`));
    const ack = Date.now() - t0;
    expect(mocked.answerWidgetQuery).toHaveBeenCalledTimes(1);
    expect(ack).toBeLessThan(1000);
  });
});

describe("№9 ICS не обновлялся больше часа", () => {
  it("loadState считает возраст синка", async () => {
    await setKey("user", { tz: "Europe/Istanbul", morning: "08:30", morning_on: true, quiet_from: "23:00", quiet_to: "08:00", ics: ["https://example.com/cal.ics"], classes_url: null, commute_min: 40, classic: false });
    await setKey("calendar_synced_at", new Date(Date.now() - 3 * 3600_000 - 60_000).toISOString());
    const st = await loadState(new Date());
    expect(st.calendarStaleH).toBe(3);
  });
});

describe("№11 Запрос с чужого user_id", () => {
  it("игнор, запись в лог, ничего не меняется", async () => {
    const x = await mkTask("A");
    await showCard(x.id);
    const warn = vi.spyOn(log, "warn");
    await onWidgetQuery(wq("q-evil", `go:${x.id}`, 222));
    expect(mocked.answerWidgetQuery).not.toHaveBeenCalled();
    expect(await prisma.event.count()).toBe(0);
    expect(warn).toHaveBeenCalledWith(expect.objectContaining({ tag: "auth", from: 222 }), expect.any(String));
  });
});

describe("Протокол: идемпотентность, старые карточки, проверка против состояния", () => {
  it("повтор того же запроса не создаёт второе событие", async () => {
    const x = await mkTask("A");
    await showCard(x.id);
    await onWidgetQuery(wq("dup", `go:${x.id}`));
    await setKey("now_widget", { message_id: 500, classic: false, mode: "rec", rec_id: null, task_id: x.id });
    await onWidgetQuery(wq("dup", `go:${x.id}`));
    expect(await prisma.event.count({ where: { type: "started" } })).toBe(1);
  });

  it("тап по старому виджету → «устарело» и перевод в stale", async () => {
    const x = await mkTask("A");
    await showCard(x.id);
    await onWidgetQuery(wq("old", `go:${x.id}`, OWNER, 123));
    expect(mocked.answerWidgetQuery).toHaveBeenCalledWith("old", expect.stringContaining('"ok":0'));
    await vi.waitFor(() => expect(mocked.editWidgetData).toHaveBeenCalledWith(OWNER, 123, JSON.stringify({ v: 1, m: "stale" })));
  });

  it("действие над чужой задачей отклоняется", async () => {
    const x = await mkTask("A");
    const y = await mkTask("B");
    await showCard(x.id);
    await onWidgetQuery(wq("other", `go:${y.id}`));
    expect(mocked.answerWidgetQuery).toHaveBeenCalledWith("other", expect.stringContaining('"ok":0'));
    expect(await prisma.event.count()).toBe(0);
  });

  it("старт → фокус, «Готово» пишет фактическое время и закрывает задачу", async () => {
    const x = await mkTask("A");
    await mkTask("B");
    await showCard(x.id);
    await onWidgetQuery(wq("s1", `go:${x.id}`));
    await vi.waitFor(async () => expect((await getKey("now_widget", null))?.mode).toBe("focus"));
    const st = (await getKey("now_widget", null))!;
    await setKey("now_widget", { ...st, started_at: Math.floor(Date.now() / 1000) - 35 * 60 });
    await onWidgetQuery(wq("s2", `fin:${x.id}:done`));
    const ev = await prisma.event.findFirstOrThrow({ where: { type: "completed" } });
    expect(ev.actual_min).toBe(35);
    expect((await prisma.task.findUniqueOrThrow({ where: { id: x.id } })).status).toBe("done");
    await vi.waitFor(async () => expect((await getKey("now_widget", null))?.mode).toBe("rec"));
    const last = JSON.parse(mocked.editWidgetData.mock.calls.at(-1)![2] as string);
    expect(last.prev).toMatch(/35 мин/);
  });
});
