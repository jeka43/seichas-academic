// Напоминания о регулярных делах: в своё время и дальше каждые 5 минут, пока не сделано, не отложено и не в работе
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../src/db.js";
import { seedIfNeeded, setKey } from "../src/settings.js";
import { dueInstances, instanceReminder } from "../src/push.js";
import { dayKey } from "../src/planner/core.js";
import { NOW, TZ } from "./fixtures.js";

afterAll(async () => prisma.$disconnect());
beforeEach(async () => {
  await prisma.$executeRawUnsafe("TRUNCATE projects, tasks, recommendations, events, facts, calendar_events, settings RESTART IDENTITY CASCADE");
  await seedIfNeeded();
});

const min = (m: number) => new Date(NOW.getTime() + m * 60000);
const today = dayKey(NOW, TZ);

async function inst(title: string, dueMin: number, extra: Record<string, unknown> = {}) {
  return prisma.task.create({ data: { title, status: "active", instance_date: today, due_at: min(dueMin), recur_key: `${title}:${today}`, ...extra } });
}

describe("Какие повторы напоминать", () => {
  it("только наступившие, не сделанные, не отложенные, не в работе и не на паузе", async () => {
    const due = await inst("Выложить ролик · 1 из 2", -20);
    await inst("Выложить ролик · 2 из 2", 40); // время ещё не пришло
    await inst("Отложенный", -30, { snoozed_until: min(60) });
    const snoozeOver = await inst("Отложенный, время вышло", -90, { snoozed_until: min(-5) });
    await inst("Сделанный", -10, { status: "done" });
    await prisma.task.create({ data: { title: "Вчерашний", status: "active", instance_date: dayKey(min(-24 * 60), TZ), due_at: min(-24 * 60) } });
    const rejected = await inst("Не сейчас", -15);
    await prisma.event.create({ data: { type: "rejected", reason: "notready", task_id: rejected.id, ts: min(-2) } });
    const working = await inst("В работе", -5);
    await setKey("now_web", { mode: "focus", rec_id: null, task_id: working.id, started_at: Math.floor(min(-3).getTime() / 1000), card: {}, at: NOW.toISOString() });
    const parked = await inst("На паузе", -25);
    await setKey("now_shelf", [{ task_id: parked.id, rec_id: null, title: parked.title, project: null, min: 30, worked: 300, paused_at: Math.floor(min(-1).getTime() / 1000) }]);

    expect((await dueInstances(NOW, TZ)).map((t) => t.id)).toEqual([snoozeOver.id, due.id]);
  });
});

describe("Текст и частота", () => {
  const t = { id: 7, title: "Выложить ролик · 1 из 2", due_at: min(0) };
  it("в своё время — «Пора», потом раз в 5 минут — «Напоминаю», ключ на каждую пятиминутку", () => {
    const first = instanceReminder(t, new Date(NOW.getTime() + 30_000), TZ);
    expect(first.msg.title).toBe("Пора: Выложить ролик · 1 из 2");
    expect(first.key).toBe("push:inst:7:0");
    expect(instanceReminder(t, min(4), TZ).key).toBe("push:inst:7:0"); // ещё та же пятиминутка — не повторяем
    const again = instanceReminder(t, min(11), TZ);
    expect(again.key).toBe("push:inst:7:2");
    expect(again.msg.title).toBe("Напоминаю: Выложить ролик · 1 из 2");
    expect(again.msg).toMatchObject({ tag: "inst-7", url: "./#now" });
  });
});
