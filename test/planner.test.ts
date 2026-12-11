// Приёмочные сценарии ТЗ v0.2 — тесты планировщика на фикстурах (чистые, без БД)
import { describe, expect, it, vi } from "vitest";
import { decide, rank, score, validateChoice } from "../src/planner/core.js";
import { cooldownsFromEvents } from "../src/planner/load.js";
import { buildSegments, classKey, classShort, computeWindow } from "../src/calendar/window.js";
import { completionData } from "../src/tasks.js";
import { bytes, cardFromDecision, CHAT_DATA_LIMIT, fitCard } from "../src/widget/card.js";
import { chooser, hours, MISC, NOW, state, task, TZ, VPNF } from "./fixtures.js";

describe("№1 До пары 20 минут", () => {
  const big = task({ id: 10, title: "Написать модуль платежей", ...VPNF, estimate_min: 90 });
  const small = task({ id: 11, title: "Ответить клиенту", ...MISC, estimate_min: 15 });
  const st = state({ windowMin: 20 });

  it("задача ≤ 20 минут или часть большой, не 90-минутная целиком (fallback)", async () => {
    const d = await decide([big, small], st, null);
    expect(d.mode).toBe("rec");
    const card = cardFromDecision(d, NOW, null);
    expect(card.t!.min).toBeLessThanOrEqual(20);
    if (d.chosen!.task.estimate_min! > 20) expect(card.t!.f).toBe(0);
  });

  it("LLM выбирает 90-минутную задачу — она идёт частью: таймер на окно, без «первого шага»", async () => {
    const d = await decide([big, small], st, chooser(() => ({ task_id: 10, why: "Учебный проект — приоритет; начать до пары", confidence: 0.8, question: null })));
    expect(d.source).toBe("llm");
    const card = cardFromDecision(d, NOW, null);
    expect(card.t!.f).toBe(0);
    expect(card.t!.min).toBe(20);
    expect(card.t).not.toHaveProperty("st");
  });

  it("окно меньше подготовительного шага — большая задача отсеивается", async () => {
    const tiny = task({ id: 12, title: "Переслать счёт", ...MISC, estimate_min: 10 });
    const d = await decide([big, small, tiny], state({ windowMin: 12 }), null);
    expect(d.chosen?.task.id).toBe(12);
    expect(d.shortlist.map((s) => s.task.id)).toEqual([12]);
  });
});

describe("№2 Завтра жёсткий срок, работа не начата", () => {
  const hard = task({ id: 20, title: "Скинуть клиенту КП", ...MISC, due_at: hours(28), due_kind: "hard", estimate_min: 60 });
  const v1 = task({ id: 21, title: "Рекуррентные платежи", ...VPNF, estimate_min: 45, started: true });
  const v2 = task({ id: 22, title: "Лендинг Учебный проект", ...VPNF, estimate_min: 60 });

  it("задача первая и не вытесняется Учебный проект-задачами без срока", async () => {
    const d = await decide([v1, v2, hard], state(), null);
    expect(d.chosen!.task.id).toBe(20);
    expect(d.chosen!.protected).toBe(true);
  });

  it("защищённая задача одна в шорт-листе — LLM не зовётся вовсе, причину пишет код", async () => {
    const llm = vi.fn(async () => ({ task_id: 21, why: "VPNF", confidence: 0.9, question: null }));
    const d = await decide([v1, v2, hard], state(), llm);
    expect(llm).not.toHaveBeenCalled();
    expect(d.chosen!.task.id).toBe(20);
    expect(d.source).toBe("fallback");
    expect(d.fallbackReason).toBeNull();
    expect(d.why).toMatch(/жёсткий срок/);
  });

  it("давно просроченный жёсткий срок (событие прошло) не держит задачу первой", async () => {
    const past = task({ id: 25, title: "Экзамен 5 дней назад", ...MISC, due_at: hours(-120), due_kind: "hard", estimate_min: 60 });
    const d = await decide([v1, past], state(), null);
    expect(d.chosen!.protected).toBe(false);
    const fresh = task({ id: 26, title: "Просрочено час назад", ...MISC, due_at: hours(-1), due_kind: "hard", estimate_min: 30 });
    const d2 = await decide([v1, fresh], state(), null);
    expect(d2.chosen!.task.id).toBe(26);
  });

  it("защищённая задача, которая не влезает, висит красной строкой", async () => {
    const d = await decide([v1, hard], state({ windowMin: 10 }), null);
    expect(d.red).toMatch(/Скинуть клиенту КП/);
    expect(d.red).toMatch(/срок завтра/);
  });
});

describe("№3 Отказ «нет сил»", () => {
  const heavy = task({ id: 30, title: "Разобраться с вебхуками", ...VPNF, energy: "high", estimate_min: 60 });
  const light = task({ id: 31, title: "Оплатить хостинг", ...MISC, energy: "low", estimate_min: 5 });

  it("после отказа — лёгкая задача", async () => {
    const cooldowns = cooldownsFromEvents([{ ts: NOW, type: "rejected", reason: "energy", task_id: 30 }]);
    const d = await decide([heavy, light], state({ energyLow: true, cooldowns }), null);
    expect(d.chosen!.task.id).toBe(31);
  });

  it("лёгких нет — перерыв", async () => {
    const cooldowns = cooldownsFromEvents([{ ts: NOW, type: "rejected", reason: "energy", task_id: 30 }]);
    const d = await decide([heavy], state({ energyLow: true, cooldowns }), null);
    expect(d.mode).toBe("brk");
  });

  it("S исходной через 2 часа прежний", () => {
    const before = score(heavy, state(), "full").S;
    const cooldowns = cooldownsFromEvents([{ ts: NOW, type: "rejected", reason: "energy", task_id: 30 }]);
    const later = state({ now: new Date(hours(2).getTime() + 60000), cooldowns, energyLow: false });
    const { ranked } = rank([heavy, light], later);
    const h = ranked.find((s) => s.task.id === 30);
    expect(h).toBeDefined();
    expect(h!.parts.S).toBe(before);
  });
});

describe("№4 Отказ «жду ответа» (часть планировщика)", () => {
  it("задача в waiting не предлагается, предложена независимая", async () => {
    const waiting = task({ id: 40, title: "Согласовать договор", status: "waiting", ...VPNF });
    const other = task({ id: 41, title: "Отчёт по ИСТ", ...MISC });
    const d = await decide([waiting, other], state(), null);
    expect(d.chosen!.task.id).toBe(41);
  });
});

describe("№6 LLM вернула чужой ID или задачу длиннее окна", () => {
  const a = task({ id: 60, title: "A", ...VPNF, estimate_min: 30 });
  const b = task({ id: 61, title: "B", ...MISC, estimate_min: 20 });

  it("чужой ID → fallback", async () => {
    const d = await decide([a, b], state(), chooser(() => ({ task_id: 999, why: "y", confidence: 1, question: null })));
    expect(d.source).toBe("fallback");
    expect(d.fallbackReason).toBe("id_not_in_shortlist");
    expect(d.chosen!.task.id).toBe(60);
  });

  it("слишком длинное why → fallback", async () => {
    const d = await decide([a, b], state(), chooser(() => ({ task_id: 61, why: "о".repeat(121), confidence: 1, question: null })));
    expect(d.fallbackReason).toBe("why_len");
  });

  it("исключение в LLM → fallback, а не падение", async () => {
    const d = await decide([a, b], state(), async () => { throw new Error("timeout"); });
    expect(d.source).toBe("fallback");
    expect(d.fallbackReason).toMatch(/llm_error/);
  });

  it("корректный ответ принимается", () => {
    const { ranked } = rank([a, b], state());
    expect(validateChoice({ task_id: 61, why: "Коротко", confidence: 0.5, question: null }, ranked)).toBeNull();
  });
});

describe("№8 Длинное русское название и длинное why", () => {
  it("chat_data ≤ 1024 байт, обрезка по правилам", async () => {
    const long = "Очень длинное русское название задачи про рекуррентные платежи и вебхуки ЮKassa для Учебный проект";
    const t = task({ id: 80, title: long, ...VPNF });
    const alts = [81, 82].map((id) => task({ id, title: `Альтернатива с длинным русским названием номер ${id} и ещё словами` }));
    const d = await decide([t, ...alts], state(), chooser(() => ({
      task_id: 80,
      why: "Почему".padEnd(120, "ы"),
      confidence: 0.7,
      question: null,
    })));
    const card = cardFromDecision(d, NOW, hours(2), "✓ Готово · 35 мин");
    const size = bytes(JSON.stringify(card));
    expect(size).toBeLessThanOrEqual(CHAT_DATA_LIMIT);
    expect([...card.t!.ti].length).toBeLessThanOrEqual(60);
  });

  it("при переполнении сначала режется why, потом альтернативы", () => {
    const big = {
      v: 1 as const, m: "rec" as const,
      t: { id: 1, ti: "Ж".repeat(60), p: "VPNF", min: 10, why: "Ы".repeat(120), f: 1 as const },
      alt: [[2, "А".repeat(40), 10], [3, "Б".repeat(40), 10]] as Array<[number, string, number]>,
      note: "Н".repeat(100), red: "К".repeat(60), prev: "П".repeat(40),
    };
    const fitted = fitCard(big);
    expect(bytes(JSON.stringify(fitted))).toBeLessThanOrEqual(CHAT_DATA_LIMIT);
    // why укорочен или убран раньше, чем тронуты альтернативы
    if (fitted.alt?.length !== 2) expect(fitted.t!.why).toBeUndefined();
  });
});

describe("№9 ICS не обновлялся больше часа", () => {
  it("на карточке пометка «календарь не обновлялся N ч»", async () => {
    const d = await decide([task({ id: 90 })], state({ calendarStaleH: 3 }), null);
    const card = cardFromDecision(d, NOW, null);
    expect(card.note).toBe("календарь не обновлялся 3 ч");
  });
});

describe("Окно по календарю", () => {
  const ev = (startH: number, endH: number, title = "Встреча") => ({ start_at: hours(startH), end_at: hours(endH), title, busy: true });
  const seg = (events: ReturnType<typeof ev>[]) => buildSegments(events, {}, 0, TZ);

  it("до следующего события", () => {
    const w = computeWindow(NOW, seg([ev(1 / 3, 2)]), TZ, "23:00", "08:00");
    expect(w.windowMin).toBe(20);
    expect(w.windowNote).toMatch(/до «Встреча» в 14:20/);
  });

  it("во время события — план на после него", () => {
    const w = computeWindow(NOW, seg([ev(-0.5, 1)]), TZ, "23:00", "08:00");
    expect(w.startsAt.getTime()).toBe(hours(1).getTime());
    expect(w.windowNote).toMatch(/сейчас «Встреча» до 15:00 — это на после/);
    expect(w.windowMin).toBe(240);
  });

  it("событие «свободно» и всё прошедшее не блокируют", () => {
    const w = computeWindow(NOW, seg([{ ...ev(0.5, 1), busy: false }, ev(-3, -2)]), TZ, "23:00", "08:00");
    expect(w.windowMin).toBe(240);
  });

  it("окно обрезается тихими часами", () => {
    const late = new Date("2026-11-17T19:30:00Z"); // 22:30 по Стамбулу
    const w = computeWindow(late, [], TZ, "23:00", "08:00");
    expect(w.windowMin).toBe(30);
  });
});

describe("Пары с оценкой 0–3 и дорога", () => {
  const BD = "Базы данных (Лабораторная работа)";
  const pair = (startH: number, endH: number, title = BD) => ({ start_at: hours(startH), end_at: hours(endH), title, busy: true, kind: "class" });
  const at = (r: number, events = [pair(-0.5, 1)], commute = 0) => computeWindow(NOW, buildSegments(events, { [BD]: r }, commute, TZ), TZ, "23:00", "08:00");

  it("0 — не иду: пара не мешает", () => {
    expect(at(0).windowMin).toBe(240);
    expect(at(0).smallOnly).toBe(false);
  });

  it("1 — могу работать на паре: окно свободно", () => {
    const w = at(1);
    expect(w.windowMin).toBe(240);
    expect(w.smallOnly).toBe(false);
  });

  it("2 — мелкие задачи: окно до конца пары, только мелочи", () => {
    const w = at(2);
    expect(w.smallOnly).toBe(true);
    expect(w.windowMin).toBe(60);
    expect(w.windowNote).toMatch(/пара «Базы данных» до 15:00 — только мелкие задачи/);
  });

  it("3 — не могу: план на после пары", () => {
    const w = at(3);
    expect(w.startsAt.getTime()).toBe(hours(1).getTime());
    expect(w.windowNote).toMatch(/сейчас пара «Базы данных» до 15:00 — это на после/);
  });

  it("без оценки — как 3", () => {
    const w = computeWindow(NOW, buildSegments([pair(-0.5, 1)], {}, 0, TZ), TZ, "23:00", "08:00");
    expect(w.windowNote).toMatch(/это на после/);
  });

  it("дорога 40 мин до первой посещаемой пары — только мелочи с телефона", () => {
    const w = at(1, [pair(0.5, 2)], 40); // пара в 14:30, сейчас 14:00 — уже в дороге
    expect(w.smallOnly).toBe(true);
    expect(w.windowNote).toMatch(/дорога в вуз/);
  });

  it("на пару не иду — и дороги нет", () => {
    const w = at(0, [pair(0.5, 2)], 40);
    expect(w.smallOnly).toBe(false);
    expect(w.windowMin).toBe(240);
  });

  it("в режиме «только мелочи» планировщик берёт задачу ≤ 15 мин без ПК", async () => {
    const big = task({ id: 300, title: "Писать презентацию", estimate_min: 180, context: "pc", ...VPNF });
    const small = task({ id: 301, title: "Ответить клиенту", estimate_min: 10, context: "any", ...MISC });
    const pcSmall = task({ id: 302, title: "Поправить конфиг", estimate_min: 5, context: "pc" });
    const d = await decide([big, small, pcSmall], state({ windowMin: 60, smallOnly: true }), null);
    expect(d.chosen!.task.id).toBe(301);
    expect(d.shortlist.map((s) => s.task.id)).toEqual([301]);
  });

  it("название пары из фида нормализуется, короткая подпись для кнопки", () => {
    expect(classKey("Иностранный язык (Практическое занятие)\\, подгруппа 1 [pleh.tech]")).toBe("Иностранный язык (Практическое занятие), подгруппа 1");
    expect(classShort("Иностранный язык (Практическое занятие), подгруппа 1")).toBe("Иностранный язык · практ · пг1");
    expect(classShort(BD)).toBe("Базы данных · лаб");
  });
});

describe("Ежедневные задачи", () => {
  it("«Готово» по ежедневной — вернётся завтра утром, обычная закрывается", () => {
    expect(completionData({ recur: null }, NOW, TZ, "08:30")).toEqual({ status: "done" });
    const d = completionData({ recur: "daily" }, NOW, TZ, "08:30") as { snoozed_until: Date };
    expect(d.snoozed_until.toISOString()).toBe("2026-11-18T05:30:00.000Z");
  });
});

describe("Фильтр", () => {
  it("snoozed, blocked, earliest_start в будущем, нет ПК — отсеиваются", () => {
    const tasks = [
      task({ id: 1, snoozed_until: hours(1) }),
      task({ id: 2, blocked_reason: "ждёт доступ" }),
      task({ id: 3, earliest_start_at: hours(3) }),
      task({ id: 4, context: "pc" }),
      task({ id: 5 }),
    ];
    const { ranked } = rank(tasks, state({ noPc: true }));
    expect(ranked.map((s) => s.task.id)).toEqual([5]);
  });

  it("штраф −0.3 за переключение проекта и бонус за начатую", () => {
    const st = state({ lastProjectId: 1 });
    const same = score(task({ ...VPNF }), st, "full");
    const other = score(task({ ...MISC, started: true }), st, "full");
    expect(same.P).toBe(0);
    expect(other.P).toBe(0.3);
    expect(other.B).toBe(0.5);
  });

  it("формула S = 3U + W + 1.5F + B − P", () => {
    const t = task({ ...VPNF, due_at: hours(24), due_kind: "hard" });
    const p = score(t, state(), "full");
    // U = 1/(1+1) * 1.5 = 0.75 → 3U = 2.25; W = 3; F = 1 → 1.5
    expect(p.U).toBe(0.75);
    expect(p.S).toBe(6.75);
  });
});
