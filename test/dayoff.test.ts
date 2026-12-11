// Выходной: серии не сгорают, уведомлений почти нет, на выходной неделя не планируется
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../src/db.js";
import { getKey, seedIfNeeded, setKey } from "../src/settings.js";
import { streakOf, streaks, weekStats } from "../src/stats.js";
import { instanceReminder, streakRisk } from "../src/push.js";
import { DayOffError, daysOffView, isDayOff, pruneDaysOff, setDayOff, setWeekMax, upcomingDaysOff, weekStart } from "../src/dayoff.js";
import { weekPlan } from "../src/planner/week.js";
import { startOfDay } from "../src/time.js";
import { dayKey } from "../src/planner/core.js";
import { NOW, TZ } from "./fixtures.js";

afterAll(async () => prisma.$disconnect());
beforeEach(async () => {
  await prisma.$executeRawUnsafe("TRUNCATE projects, tasks, recommendations, events, facts, calendar_events, settings RESTART IDENTITY CASCADE");
  await seedIfNeeded();
  await setKey("user", { ...(await getKey("user", null as never)), tz: TZ });
});

const at = (day: number, hh: number) => new Date(startOfDay(NOW, TZ, -day).getTime() + hh * 3600_000);
const key = (day: number) => dayKey(at(day, 12), TZ);
async function session(day: number, min: number) {
  const t = await prisma.task.create({ data: { title: `Задача ${day}`, status: "done" } });
  await prisma.event.create({ data: { type: "completed", task_id: t.id, ts: new Date(at(day, 10).getTime() + min * 60000), actual_min: min } });
}

describe("Серия с выходными", () => {
  const days = ["d0", "d1", "d2", "d3", "d4", "d5"];
  it("несделанный выходной не обрывает серию и не входит в неё", () => {
    expect(streakOf(days, (k) => ["d1", "d3"].includes(k), (k) => k === "d2")).toEqual({ current: 2, best: 2, today: false });
    expect(streakOf(days, (k) => ["d1", "d3"].includes(k))).toEqual({ current: 1, best: 1, today: false }); // без выходного — оборвалась
  });
  it("сделанный выходной засчитывается; рекорд тоже считается через выходные", () => {
    expect(streakOf(days, (k) => ["d0", "d1", "d2", "d4", "d5"].includes(k), (k) => k === "d3")).toEqual({ current: 5, best: 5, today: true });
  });
  it("сегодня выходной и ничего не сделано — серия жива со вчера", () => {
    expect(streakOf(days, (k) => ["d1", "d2"].includes(k), (k) => k === "d0")).toEqual({ current: 2, best: 2, today: false });
  });

  it("серия фокуса и регулярного дела переживают выходной; вечером о серии не напоминаем", async () => {
    await session(1, 70);
    await session(3, 70); // позавчера пропущено (выходной)
    expect((await streaks(NOW)).work.current).toBe(1);
    await setKey("days_off", [key(2)]);
    const s = await streaks(NOW);
    expect(s.work.current).toBe(2);
    expect(s.off_today).toBe(false);
    expect(await streakRisk(NOW)).toHaveLength(1);
    await setKey("days_off", [key(2), key(0)]);
    expect((await streaks(NOW)).off_today).toBe(true);
    expect(await streakRisk(NOW)).toEqual([]);
    // в неделе выходной отмечен
    const w = await weekStats(0, NOW);
    expect(w.days.find((d) => d.key === key(0))?.off).toBe(true);
  });
});

describe("Взять и отменить выходной", () => {
  it("сегодня и вперёд — можно, задним числом и дальше 2 месяцев — нельзя", async () => {
    await setDayOff(key(0), true, NOW, TZ);
    await setDayOff(key(-3), true, NOW, TZ);
    await setDayOff(key(-3), true, NOW, TZ); // повтор не дублирует
    expect(await upcomingDaysOff(NOW, TZ)).toEqual([key(0), key(-3)]);
    expect(await isDayOff(NOW, TZ)).toBe(true);
    await expect(setDayOff(key(1), true, NOW, TZ)).rejects.toThrow(DayOffError);
    await expect(setDayOff(key(-61), true, NOW, TZ)).rejects.toThrow(DayOffError);
    await expect(setDayOff("2026-13-45", true, NOW, TZ)).rejects.toThrow(DayOffError);
    await setDayOff(key(0), false, NOW, TZ);
    expect(await isDayOff(NOW, TZ)).toBe(false);
  });
  it("старые выходные чистятся, нужные сериям — остаются", () => {
    expect(pruneDaysOff(["2026-11-20", "2025-01-01", "2026-11-17", "2026-11-17", "мусор"], "2026-11-17")).toEqual(["2026-11-17", "2026-11-20"]);
  });
});

describe("Лимит выходных в неделю", () => {
  // NOW — вторник 17.11; неделя — пн 16 … вс 22
  it("неделя считается с понедельника", () => {
    expect(weekStart("2026-11-17")).toBe("2026-11-16");
    expect(weekStart("2026-11-16")).toBe("2026-11-16");
    expect(weekStart("2026-11-22")).toBe("2026-11-16");
    expect(weekStart("2026-11-23")).toBe("2026-11-23");
    expect(weekStart("2027-01-01")).toBe("2026-12-28");
  });

  it("сверх лимита взять нельзя; следующая неделя — своя; поднял лимит — можно; снизил — взятые остаются", async () => {
    await setWeekMax(1);
    await setDayOff(key(0), true, NOW, TZ); // вт 17
    await expect(setDayOff(key(-3), true, NOW, TZ)).rejects.toThrow("На этой неделе уже 1 выходной"); // пт 20
    await setDayOff(key(-7), true, NOW, TZ); // вт 24 — следующая неделя
    await expect(setDayOff(key(-8), true, NOW, TZ)).rejects.toThrow("На следующей неделе"); // ср 25
    await setDayOff(key(0), true, NOW, TZ); // повтор уже взятого — не упирается в лимит
    await setWeekMax(2);
    await setDayOff(key(-3), true, NOW, TZ);
    await setWeekMax(1);
    expect(await upcomingDaysOff(NOW, TZ)).toEqual([key(0), key(-3), key(-7)]);
    await setDayOff(key(-3), false, NOW, TZ); // отменить можно всегда
    await setWeekMax(null);
    await setDayOff(key(-4), true, NOW, TZ);
    await setDayOff(key(-5), true, NOW, TZ);
    await expect(setWeekMax(5)).rejects.toThrow(DayOffError);
  });

  it("прошедший выходной этой недели тоже считается", async () => {
    await setKey("days_off", ["2026-11-16"]);
    await setWeekMax(1);
    await expect(setDayOff(key(0), true, NOW, TZ)).rejects.toThrow(DayOffError);
    expect(await daysOffView(NOW, TZ)).toMatchObject({ today: "2026-11-17", list: [], taken: ["2026-11-16"], week_max: 1 });
  });
});

describe("Уведомления в выходной", () => {
  it("по регулярному делу — одно «Пора», без «Напоминаю» каждые 5 минут", () => {
    const t = { id: 7, title: "Выложить ролик · 1 из 2", due_at: NOW };
    const late = new Date(NOW.getTime() + 23 * 60000);
    expect(instanceReminder(t, late, TZ).key).toBe("push:inst:7:4");
    const off = instanceReminder(t, late, TZ, true);
    expect(off.key).toBe("push:inst:7:0"); // тот же ключ, что у первого «Пора»: второй раз не придёт
    expect(off.msg.title).toBe("Пора: Выложить ролик · 1 из 2");
  });
});

describe("План недели", () => {
  it("на выходной дела не раскладываются — переезжают на следующий день", async () => {
    for (let i = 0; i < 8; i++) await prisma.task.create({ data: { title: `Большое ${i}`, status: "active", estimate_min: 180 } });
    await setDayOff(key(-1), true, NOW, TZ);
    const { days, dist } = await weekPlan(0, NOW);
    const tomorrow = days.find((d) => d.key === key(-1))!;
    expect(tomorrow).toMatchObject({ off: true, capacity: 0 });
    expect(dist.days.get(tomorrow.key)).toEqual([]);
    expect(dist.days.get(key(0))!.length).toBeGreaterThan(0);
    expect(dist.days.get(key(-2))!.length).toBeGreaterThan(0);
    expect(days.find((d) => d.key === key(0))!.off).toBe(false);
  });
});
