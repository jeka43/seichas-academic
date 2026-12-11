// Ежедневные задачи в «Сейчас» и раскладка недели
import { describe, expect, it } from "vitest";
import { decide, rank, score } from "../src/planner/core.js";
import { distribute, type DaySlot } from "../src/planner/week.js";
import { hours, MISC, NOW, state, task, VPNF } from "./fixtures.js";

const STOL = { project_id: 2, project_short: "STOL", weight: 3 };
const CONT = { project_id: 7, project_short: "CONT", weight: 1.5 };

describe("Ежедневные задачи", () => {
  it("у ежедневной задачи неявный срок «до конца дня» — она обходит задачу без срока даже с большим весом", async () => {
    const reels = task({ id: 1, title: "Публиковать Reels", ...CONT, estimate_min: 30, recur: "daily" });
    const stol = task({ id: 2, title: "Оценка 3D", ...STOL, estimate_min: 90 });
    const d = await decide([stol, reels], state(), null);
    expect(d.chosen!.task.id).toBe(1);
    expect(score(reels, state(), "full").U).toBeGreaterThan(0.5);
  });

  it("сделанная сегодня (отложена до утра) не предлагается", async () => {
    const reels = task({ id: 1, ...CONT, recur: "daily", snoozed_until: hours(18) });
    const { ranked } = rank([reels], state());
    expect(ranked).toHaveLength(0);
  });
});

describe("Закрепления в плане недели", () => {
  it("перенесённая на другой день задача сегодня не предлагается", () => {
    const t = task({ id: 5, ...STOL, plan_date: "2026-11-20" });
    expect(rank([t], state()).ranked).toHaveLength(0);
  });

  it("закреплённая на сегодня первой получает бонус и обходит более важную", async () => {
    const mine = task({ id: 6, ...MISC, plan_date: "2026-11-17", plan_order: 0 });
    const big = task({ id: 7, ...VPNF });
    expect((await decide([big, mine], state(), null)).chosen!.task.id).toBe(6);
  });
});

describe("Раскладка недели", () => {
  const days: DaySlot[] = ["2026-11-17", "2026-11-18", "2026-11-19", "2026-11-20", "2026-11-21", "2026-11-22", "2026-11-23"]
    .map((key, i) => ({ key, start: hours(i * 24), capacity: i === 0 ? 90 : 240 }));
  const at = (d: ReturnType<typeof distribute>, key: string) => d.days.get(key)!.map((p) => p.task.id);

  it("заполняет дни по ёмкости, срочное — раньше", () => {
    const urgent = task({ id: 1, due_at: hours(30), due_kind: "hard", estimate_min: 60 });
    const a = task({ id: 2, ...VPNF, estimate_min: 60 });
    const b = task({ id: 3, ...MISC, estimate_min: 60 });
    const dist = distribute([a, b, urgent], days, state());
    expect(at(dist, "2026-11-17")).toEqual([1]); // сегодня 90 мин: влезает только одна
    expect(at(dist, "2026-11-18")).toEqual([2, 3]);
  });

  it("не раньше «не раньше» и не позже срока; не влезает до срока — в день срока с перегрузом", () => {
    const later = task({ id: 1, earliest_start_at: hours(3 * 24), estimate_min: 30 });
    const fat = [2, 3, 4].map((id) => task({ id, due_at: hours(20), due_kind: "hard", estimate_min: 80 }));
    const dist = distribute([later, ...fat], days, state());
    expect(at(dist, "2026-11-20")).toContain(1);
    expect(at(dist, "2026-11-17")).toEqual([2]);
    expect(at(dist, "2026-11-18")).toEqual([3, 4]); // день срока: перегруз, но не позже
    expect(dist.used.get("2026-11-18")).toBe(160);
  });

  it("ручной порядок дня сохраняется, прошедшие закрепления переезжают на сегодня", () => {
    const p1 = task({ id: 1, plan_date: "2026-11-19", plan_order: 1 });
    const p2 = task({ id: 2, plan_date: "2026-11-19", plan_order: 0 });
    const old = task({ id: 3, plan_date: "2026-11-10", plan_order: 0 });
    const dist = distribute([p1, p2, old], days, state());
    expect(at(dist, "2026-11-19")).toEqual([2, 1]);
    expect(at(dist, "2026-11-17")).toEqual([3]);
    expect(dist.days.get("2026-11-19")!.every((p) => p.pinned)).toBe(true);
  });

  it("ежедневные занимают время каждого дня и не раскладываются как обычные", () => {
    const reels = task({ id: 9, recur: "daily", estimate_min: 30 });
    const dist = distribute([reels], days, state());
    expect(dist.daily.map((t) => t.id)).toEqual([9]);
    expect([...dist.days.values()].every((l) => l.length === 0)).toBe(true);
    expect(dist.used.get("2026-11-20")).toBe(30);
  });

  it("если места нет и срока нет — в «Позже»", () => {
    const tiny: DaySlot[] = days.map((d) => ({ ...d, capacity: 20 }));
    const t = task({ id: 1, estimate_min: 120 });
    expect(distribute([t], tiny, state()).later.map((p) => p.task.id)).toEqual([1]);
  });
});
