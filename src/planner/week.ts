// План на неделю: задачи заранее разложены по дням в порядке выполнения.
// Ёмкость дня — свободное время (пары, дорога, события учтены) с запасом на жизнь.
// Ручные перестановки (plan_date/plan_order) главнее, остальное раскладывается автоматически.
import { prisma } from "../db.js";
import { getSettings } from "../settings.js";
import { atLocalTime, minutesBetween, startOfDay } from "../time.js";
import { freeSlots } from "../calendar/window.js";
import { dayKey, estimate, isProtected, score } from "./core.js";
import { loadActiveTasks, loadSchedCtx, loadSegments, loadState, toPTask } from "./load.js";
import type { SchedKind } from "../calendar/schedules.js";
import { daysOff } from "../dayoff.js";
import type { PTask, PlannerState } from "./types.js";

export const LOAD_FACTOR = 0.75; // не забиваем свободное время целиком

export interface DaySlot { key: string; start: Date; capacity: number }
export interface Placed { task: PTask; pinned: boolean; S: number }
export interface Distribution { days: Map<string, Placed[]>; daily: PTask[]; later: Placed[]; used: Map<string, number> }

/**
 * Раскладка по дням (чистая функция). Порядок задач без закрепления: жёсткие сроки → мягкие сроки → скор S.
 * Задача уходит в первый день, где хватает остатка ёмкости, не раньше «не раньше» / «отложено до»
 * и по возможности не позже срока; не влезла никуда до срока — встаёт в день срока (перегруз виден).
 */
export function distribute(tasks: PTask[], days: DaySlot[], st: PlannerState, opts: { templates?: PTask[]; todayKey?: string } = {}): Distribution {
  const out = new Map<string, Placed[]>(days.map((d) => [d.key, []]));
  const used = new Map<string, number>(days.map((d) => [d.key, 0]));
  const keys = days.map((d) => d.key);
  const first = keys[0], last = keys[keys.length - 1];
  const daily = [...(opts.templates ?? []), ...tasks.filter((t) => t.recur === "daily")];
  // Регулярные дела занимают время каждый день; сегодня их повторы уже лежат обычными задачами
  for (const d of days) used.set(d.key, d.key === opts.todayKey ? 0 : daily.reduce((m, t) => m + estimate(t), 0));

  const S = (t: PTask) => score(t, st, "full").S;
  const rest = tasks.filter((t) => t.recur !== "daily");
  // 1. Закреплённые вручную (на эту неделю; прошедшие дни переезжают на сегодня)
  const pinned = rest.filter((t) => t.plan_date && t.plan_date <= last);
  pinned.sort((a, b) => (a.plan_date! < b.plan_date! ? -1 : a.plan_date! > b.plan_date! ? 1 : (a.plan_order ?? 0) - (b.plan_order ?? 0) || a.id - b.id));
  for (const t of pinned) {
    const key = t.plan_date! < first ? first : t.plan_date!;
    out.get(key)!.push({ task: t, pinned: t.plan_date! >= first, S: S(t) });
    used.set(key, used.get(key)! + estimate(t));
  }
  // 2. Остальные — по приоритету
  const later: Placed[] = [];
  const auto = rest.filter((t) => !t.plan_date || t.plan_date > last);
  const rank = (t: PTask) => (isProtected(t, st.now) ? 0 : t.due_kind === "hard" && t.due_at ? 1 : t.due_at ? 2 : 3);
  auto.sort((a, b) => rank(a) - rank(b) || (a.due_at && b.due_at ? +a.due_at - +b.due_at : 0) || S(b) - S(a) || a.id - b.id);
  for (const t of auto) {
    if (t.plan_date && t.plan_date > last) { later.push({ task: t, pinned: true, S: S(t) }); continue; }
    const notBefore = [t.earliest_start_at, t.snoozed_until].filter(Boolean).map((d) => dayKey(d!, st.tz)).sort().pop() ?? first;
    const fromIdx = keys.findIndex((k) => k >= notBefore);
    if (fromIdx === -1) { later.push({ task: t, pinned: false, S: S(t) }); continue; } // раньше следующей недели не начать
    const dueKey = t.due_at ? dayKey(t.due_at, st.tz) : null;
    const dueIdx = dueKey ? keys.findIndex((k) => k >= dueKey) : -1; // просрочено → сегодня; срок за неделей → -1
    const lastIdx = dueIdx !== -1 ? Math.max(fromIdx, dueIdx) : days.length - 1;
    const est = estimate(t);
    const need = Math.min(est, 60); // большую задачу достаточно начать: нужен хотя бы час
    let target = -1;
    for (let i = fromIdx; i <= lastIdx; i++) {
      if (used.get(keys[i])! + need <= days[i].capacity) { target = i; break; }
    }
    if (target === -1 && dueIdx !== -1) target = lastIdx; // не влезает до срока — в день срока, перегруз будет виден
    if (target === -1) { later.push({ task: t, pinned: false, S: S(t) }); continue; }
    out.get(keys[target])!.push({ task: t, pinned: false, S: S(t) });
    used.set(keys[target], used.get(keys[target])! + est);
  }
  return { days: out, daily, later, used };
}

/** Неделя от сегодняшнего дня (offset — сдвиг в неделях) */
export async function weekPlan(offsetWeeks = 0, now = new Date()) {
  const s = await getSettings();
  const st = await loadState(now);
  // Для недели — нейтральное состояние: без временных режимов и окна «сейчас»
  const neutral: PlannerState = { ...st, windowMin: 240, windowNote: null, smallOnly: false, energyLow: false, noPc: false, fullFitOnly: false, cooldowns: new Map(), lastProjectId: null };
  const startDay = offsetWeeks * 7;
  const days: Array<DaySlot & { free: number; classes: number; blocks: Partial<Record<SchedKind, number>>; label: Date; off: boolean }> = [];
  const offs = await daysOff();
  const { meta } = await loadSchedCtx();
  const segments = await loadSegments(startOfDay(now, s.tz, startDay - 1), startOfDay(now, s.tz, startDay + 8));
  const classes = await prisma.calendarEvent.findMany({
    where: { kind: "class", start_at: { gte: startOfDay(now, s.tz, startDay), lt: startOfDay(now, s.tz, startDay + 7) } },
  });
  for (let i = 0; i < 7; i++) {
    const d = startOfDay(now, s.tz, startDay + i);
    const isToday = startDay + i === 0;
    const from = isToday ? new Date(Math.max(now.getTime(), atLocalTime(now, s.morning, s.tz).getTime())) : atLocalTime(d, s.morning, s.tz);
    const to = atLocalTime(d, s.quiet_from, s.tz);
    const free = to > from ? freeSlots(from, to, segments).reduce((m, x) => m + minutesBetween(x.start, x.end), 0) : 0;
    const key = dayKey(d, s.tz);
    const mine = classes.filter((c) => dayKey(c.start_at, s.tz) === key);
    // Сколько блоков каждого вида: «3 пары», «работа», «2 урока»
    const blocks: Partial<Record<SchedKind, number>> = {};
    for (const c of mine) { const k = meta.get(c.source)?.kind ?? "uni"; blocks[k] = (blocks[k] ?? 0) + 1; }
    // Выходной: дела на этот день не раскладываются (кроме тех, у которых в этот день срок)
    const off = offs.has(key);
    days.push({ key, start: d, capacity: off ? 0 : Math.round(free * LOAD_FACTOR), free, classes: mine.length, blocks, label: d, off });
  }
  const tasks = (await loadActiveTasks()).filter((t) => t.status === "active");
  const templates = (await prisma.task.findMany({ where: { status: "template" }, include: { project: true }, orderBy: { id: "asc" } }))
    .map((t) => toPTask(t, false));
  const dist = distribute(tasks, days, neutral, { templates, todayKey: dayKey(now, s.tz) });
  return { tz: s.tz, days, dist };
}

/** Закрепить порядок дня после перетаскивания: весь список дня становится ручным */
export async function pinDay(date: string, ids: number[]): Promise<void> {
  await prisma.$transaction(ids.map((id, i) => prisma.task.update({ where: { id }, data: { plan_date: date, plan_order: i } })));
}

/** Сбросить ручную раскладку (с сегодняшнего дня) — неделя пересоберётся автоматически */
export async function resetPlan(fromKey: string): Promise<number> {
  const r = await prisma.task.updateMany({ where: { plan_date: { gte: fromKey } }, data: { plan_date: null, plan_order: null } });
  return r.count;
}
