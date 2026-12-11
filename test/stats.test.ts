// Статистика и серии на тестовой БД: сессии по дням, неделя, серия фокуса и регулярных дел, похвала, вечернее напоминание
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../src/db.js";
import { seedIfNeeded, setKey } from "../src/settings.js";
import { cheer, streakOf, streaks, weekStats } from "../src/stats.js";
import { streakRisk } from "../src/push.js";
import { startOfDay } from "../src/time.js";
import { dayKey } from "../src/planner/core.js";
import { NOW, TZ } from "./fixtures.js";

afterAll(async () => prisma.$disconnect());
beforeEach(async () => {
  await prisma.$executeRawUnsafe("TRUNCATE projects, tasks, recommendations, events, facts, calendar_events, settings RESTART IDENTITY CASCADE");
  await seedIfNeeded();
});

/** Момент: day дней назад от NOW (0 — сегодня), локальное время hh:mm */
const at = (day: number, hh: number, mm = 0) => new Date(startOfDay(NOW, TZ, -day).getTime() + (hh * 60 + mm) * 60000);

async function session(day: number, hh: number, min: number, p: { type?: string; project?: string; title?: string } = {}) {
  const project = p.project ? await prisma.project.findFirst({ where: { short: p.project } }) : null;
  const t = await prisma.task.create({ data: { title: p.title ?? `Задача ${day}:${hh}`, status: "done", estimate_min: 30, project_id: project?.id ?? null } });
  const start = at(day, hh);
  await prisma.event.create({ data: { type: p.type ?? "completed", task_id: t.id, ts: new Date(start.getTime() + min * 60000), actual_min: min } });
  return t;
}

describe("Серия: подсчёт по дням", () => {
  const days = ["d0", "d1", "d2", "d3", "d4"];
  it("сегодня ещё не засчитан — серия жива со вчера", () => {
    expect(streakOf(days, (k) => ["d1", "d2"].includes(k))).toEqual({ current: 2, best: 2, today: false });
  });
  it("сегодня засчитан — входит в серию; рекорд — самая длинная", () => {
    expect(streakOf(days, (k) => ["d0", "d1", "d3"].includes(k))).toEqual({ current: 2, best: 2, today: true });
    expect(streakOf(days, (k) => k !== "d1")).toEqual({ current: 1, best: 3, today: true });
  });
  it("пропущен вчерашний день — серия 0", () => {
    expect(streakOf(days, (k) => ["d2", "d3"].includes(k)).current).toBe(0);
  });
});

describe("Серия фокуса", () => {
  it("дни с целью подряд; сегодняшний добирается сессией", async () => {
    await session(0, 9, 30);
    await session(1, 10, 70);
    await session(2, 10, 40, { type: "partial" });
    await session(2, 15, 25, { type: "stuck_resolved" });
    await session(3, 10, 20);
    await session(4, 10, 90);
    let s = await streaks(NOW);
    expect(s.goal_min).toBe(60);
    expect(s.work).toMatchObject({ current: 2, today: false, today_min: 30, best: 2 });
    await session(0, 11, 40);
    s = await streaks(NOW);
    expect(s.work).toMatchObject({ current: 3, today: true, today_min: 70, best: 3 });
  });

  it("сессия через полночь считается в день начала", async () => {
    await session(1, 23, 50); // 23:00–23:50 вчера
    const t = await prisma.task.create({ data: { title: "Ночная", status: "done" } });
    await prisma.event.create({ data: { type: "completed", task_id: t.id, ts: at(0, 0, 20), actual_min: 40 } }); // 23:40–00:20
    const s = await streaks(NOW);
    expect(s.work.today_min).toBe(0);
    expect(s.work.current).toBe(1);
  });

  it("цель меняется — серия пересчитывается", async () => {
    await session(1, 10, 35);
    await session(2, 10, 35);
    expect((await streaks(NOW)).work.current).toBe(0);
    await setKey("stats_goal_min", 30);
    expect((await streaks(NOW)).work.current).toBe(2);
  });
});

describe("Серия регулярного дела", () => {
  it("день засчитан, только когда сделаны все повторы", async () => {
    const tpl = await prisma.task.create({
      data: { title: "Два ролика в день", unit_title: "Выложить ролик", status: "template", recur: "daily", recur_times: "10:00,18:00", created_at: at(10, 9) },
    });
    const inst = async (day: number, statuses: string[]) => {
      const date = dayKey(at(day, 12), TZ);
      for (const [i, st] of statuses.entries()) {
        await prisma.task.create({ data: { title: `Выложить ролик · ${i + 1} из 2`, status: st, parent_id: tpl.id, instance_date: date, recur_key: `${tpl.id}:${date}:${i}` } });
      }
    };
    await inst(3, ["done", "dropped"]);
    await inst(2, ["done", "done"]);
    await inst(1, ["done", "done"]);
    await inst(0, ["done", "active"]);
    const r = (await streaks(NOW)).regular[0];
    expect(r).toMatchObject({ id: tpl.id, title: "Выложить ролик", current: 2, today: false, today_done: 1, today_total: 2, best: 2 });
    expect(r.last).toHaveLength(14);
    expect(r.last.at(-1)).toMatchObject({ done: 1, total: 2 });
    expect(r.last.at(-4)).toMatchObject({ done: 1, total: 2 });

    // Вечером серия под угрозой — напоминание называет, сколько осталось
    expect(await streakRisk(NOW)).toEqual(["Выложить ролик: 2 дня подряд — осталось 1 из 2"]);

    // Последний повтор сделан — похвала с серией
    const last = await prisma.task.findFirstOrThrow({ where: { parent_id: tpl.id, status: "active" } });
    await prisma.task.update({ where: { id: last.id }, data: { status: "done" } });
    expect(await cheer(last.id, 0, NOW)).toBe("🔥 «Выложить ролик» — 3 дня подряд");
    expect(await streakRisk(NOW)).toEqual([]);
  });
});

describe("Неделя", () => {
  it("сессии и отметки по дням, проекты, идущий таймер отдельно", async () => {
    await session(2, 10, 50, { title: "Прошлое воскресенье" }); // 15 ноября — прошлая неделя
    await session(1, 10, 30, { project: "VPNF", title: "Бэкенд" }); // пн 16-го
    await session(0, 9, 45, { type: "partial", title: "Лендинг" }); // вт 17-го
    const mark = await prisma.task.create({ data: { title: "Позвонить", status: "done" } });
    await prisma.event.create({ data: { type: "completed", task_id: mark.id, ts: at(0, 12) } });
    await prisma.event.create({ data: { type: "completed", task_id: mark.id, ts: at(0, 12, 5) } }); // двойное нажатие
    const live = await prisma.task.create({ data: { title: "Сейчас делаю", status: "active" } });
    await setKey("now_web", { mode: "focus", rec_id: null, task_id: live.id, started_at: Math.floor(NOW.getTime() / 1000) - 20 * 60, card: {}, at: NOW.toISOString() });

    const w = await weekStats(0, NOW);
    expect(w.days.map((d) => d.key)).toEqual(["2026-11-16", "2026-11-17", "2026-11-18", "2026-11-19", "2026-11-20", "2026-11-21", "2026-11-22"]);
    expect(w.days[0]).toMatchObject({ min: 30, done: 1, met: false, today: false });
    expect(w.days[1]).toMatchObject({ min: 45, live_min: 20, done: 1, today: true });
    expect(w.days[1].sessions.map((s) => [s.title, s.result])).toEqual([["Лендинг", "part"], ["Сейчас делаю", "live"]]);
    expect(w.days[1].marks.map((m) => m.title)).toEqual(["Позвонить"]);
    expect(w.days[2].future).toBe(true);
    expect(w.week).toMatchObject({ total_min: 75, avg_min: 38, done: 2, sessions: 2, avg_session: 38 });
    expect(w.week.by_project[0]).toMatchObject({ project: null, min: 45 });
    expect(w.week.by_project[1]).toMatchObject({ project: "VPNF", min: 30, done: 1 });

    // Пользуется приложением только со вторника — среднее по одному дню, а не по двум
    await prisma.event.deleteMany({ where: { ts: { lt: at(0, 0) } } });
    expect((await weekStats(0, NOW)).week).toMatchObject({ total_min: 45, avg_min: 45 });
    await session(2, 10, 50, { title: "Прошлое воскресенье" });
    await session(1, 10, 30, { project: "VPNF", title: "Бэкенд" });

    const prev = await weekStats(1, NOW);
    expect(prev.days[6]).toMatchObject({ key: "2026-11-15", min: 50 });
  });

  it("похвала, когда сессия добирает цель дня", async () => {
    await session(1, 10, 60);
    await session(0, 9, 50);
    const t = await session(0, 11, 15);
    expect(await cheer(t.id, 15, NOW)).toBe("🔥 Цель дня выполнена — 2 дня подряд");
    const t2 = await session(0, 13, 10);
    expect(await cheer(t2.id, 10, NOW)).toBeNull(); // цель уже была
  });

  it("вечером: серия фокуса под угрозой", async () => {
    await session(1, 10, 60);
    await session(2, 10, 60);
    await session(0, 10, 10);
    expect(await streakRisk(NOW)).toEqual(["Фокус 2 дня подряд — сегодня ещё 50 мин"]);
  });
});
