// Регулярные дела: несколько повторов в день со своим временем, приоритет в своё время, нагрузка в плане недели
import { describe, expect, it } from "vitest";
import { instanceSpecs, parseTimes } from "../src/recur.js";
import { decide, rank, slotNow } from "../src/planner/core.js";
import { distribute, type DaySlot } from "../src/planner/week.js";
import { hours, MISC, NOW, state, task, TZ, VPNF } from "./fixtures.js";

const tpl = { id: 17, title: "Публиковать минимум два ролика в день", unit_title: "Выложить ролик", estimate_min: 60, recur_times: "19:00, 12:30" };

describe("Повторы регулярного дела", () => {
  it("«два ролика в день» — две задачи, у каждой своё время, первая раньше второй", () => {
    const sp = instanceSpecs(tpl, NOW, TZ);
    expect(sp.map((x) => x.title)).toEqual(["Выложить ролик · 1 из 2", "Выложить ролик · 2 из 2"]);
    expect(sp[0].due_at.toISOString()).toBe("2026-11-17T09:30:00.000Z"); // 12:30 по Стамбулу
    expect(sp[1].due_at.toISOString()).toBe("2026-11-17T16:00:00.000Z"); // 19:00
    expect(sp[0].estimate_min).toBe(30); // оценка делится на повторы
    expect(+sp[0].due_at - +sp[0].earliest_start_at).toBe(90 * 60000);
    expect(new Set(sp.map((x) => x.key)).size).toBe(2);
  });

  it("один раз в день — без «1 из 1»", () => {
    expect(instanceSpecs({ ...tpl, recur_times: "20:00" }, NOW, TZ)[0].title).toBe("Выложить ролик");
  });

  it("notBefore отсекает уже прошедшие сегодня повторы", () => {
    const sp = instanceSpecs(tpl, NOW, TZ, { notBefore: NOW });
    expect(sp).toHaveLength(1);
    expect(sp[0].idx).toBe(1);
  });

  it("время: мусор отбрасывается, дубли схлопываются, порядок по времени", () => {
    expect(parseTimes("19:00,9:30;19:00 25:00 abc")).toEqual(["09:30", "19:00"]);
    expect(parseTimes(null)).toEqual(["20:00"]);
    expect(parseTimes(["13:00", "20:00"])).toEqual(["13:00", "20:00"]);
  });
});

describe("Повтор в «Сейчас» в своё время", () => {
  const slot = (dueH: number, extra = {}) =>
    task({ id: 50, title: "Выложить ролик · 1 из 2", ...MISC, slot: true, estimate_min: 30, due_at: hours(dueH), due_kind: "soft", earliest_start_at: hours(dueH - 1.5), ...extra });

  it("наступило время — повтор идёт раньше плана дня и важных задач", async () => {
    const pinned = task({ id: 51, ...VPNF, plan_date: "2026-11-17", plan_order: 0 });
    const d = await decide([pinned, slot(0.5)], state(), null);
    expect(d.chosen!.task.id).toBe(50);
    expect(d.why).toContain("лучшее время");
  });

  it("за полтора часа до времени ещё не предлагается", () => {
    expect(rank([slot(3)], state()).ranked).toHaveLength(0);
  });

  it("опоздание больше 3 часов — уже не перебивает план дня", async () => {
    const s = slot(-3.5, { earliest_start_at: hours(-5) });
    expect(slotNow(s, NOW)).toBe(false);
    const pinned = task({ id: 52, ...VPNF, plan_date: "2026-11-17", plan_order: 0 });
    expect((await decide([s, pinned], state(), null)).chosen!.task.id).toBe(52);
  });

  it("жёсткий срок впритык главнее ролика", async () => {
    const hard = task({ id: 53, ...MISC, estimate_min: 30, due_at: hours(1.2), due_kind: "hard" });
    expect((await decide([slot(0.5), hard], state(), null)).chosen!.task.id).toBe(53);
  });

  it("жёсткий срок вечером ждёт 30-минутный ролик, потом снова первый", async () => {
    const hard = task({ id: 54, ...VPNF, estimate_min: 120, due_at: hours(9), due_kind: "hard" });
    const d = await decide([hard, slot(-0.5)], state(), null);
    expect(d.chosen!.task.id).toBe(50);
    expect(d.alts[0].task.id).toBe(54);
    expect((await decide([hard], state(), null)).chosen!.task.id).toBe(54);
  });

  it("регулярное дело в своё время фиксировано: LLM не уводит на другую задачу", async () => {
    const other = task({ id: 55, ...VPNF });
    const chooser = async () => ({ task_id: 55, why: "важнее", confidence: 0.9, question: null });
    const d = await decide([other, slot(0.2)], state(), chooser);
    expect(d.chosen!.task.id).toBe(50);
  });
});

describe("Регулярные дела в плане недели", () => {
  const days: DaySlot[] = ["2026-11-17", "2026-11-18", "2026-11-19"].map((key, i) => ({ key, start: new Date(+NOW + i * 864e5), capacity: 100 }));

  it("будущие дни заранее заняты регулярными делами, сегодня их повторы — обычные задачи", () => {
    const template = task({ id: 60, recur: "daily", status: "template", estimate_min: 60 });
    const big = task({ id: 61, ...VPNF, estimate_min: 90 });
    const inst = task({ id: 62, ...MISC, slot: true, estimate_min: 30, due_at: hours(5), due_kind: "soft" });
    const d = distribute([big, inst], days, state(), { templates: [template], todayKey: "2026-11-17" });
    expect(d.used.get("2026-11-18")).toBe(60);
    expect(d.daily.map((t) => t.id)).toEqual([60]);
    expect(d.days.get("2026-11-17")!.map((p) => p.task.id)).toContain(62);
    // Сегодня регулярные не считаются второй раз: после повтора (30) большой задаче хватает часа на старт
    expect(d.days.get("2026-11-17")!.map((p) => p.task.id)).toContain(61);
  });
});
