// Сборка входа планировщика из БД: задачи, окно, режимы, кулдауны от отказов.
import { prisma } from "../db.js";
import type { Task, Project } from "../db.js";
import { getKey, getSettings, type Modes } from "../settings.js";
import { buildSegments, computeWindow, type Segment } from "../calendar/window.js";
import { allSchedules, metaMap } from "../calendar/schedules.js";
import { hasIcsCalendars } from "../calendar/ics.js";
import type { Energy, Ctx, PTask, PlannerState } from "./types.js";

/** Сколько задача не предлагается после отказа с этой причиной (минуты) */
export const COOLDOWN_MIN: Record<string, number> = {
  time: 30,
  energy: 120,
  notready: 60,
  nowant: 60,
  nopc: 120,
  other: 60,
  irrelevant: 24 * 60,
  stuck: 60,
  aborted: 30,
  alt: 20, // показанная задача, вместо которой выбрали альтернативу
  priority: 120, // «есть дело важнее»: подобрана неверно по срочности
};

export function toPTask(t: Task & { project: Project | null }, started: boolean): PTask {
  return {
    id: t.id,
    title: t.title,
    project_id: t.project_id,
    project_short: t.project?.short ?? null,
    weight: t.project?.weight ?? 1,
    status: t.status,
    due_at: t.due_at,
    due_kind: (t.due_kind as PTask["due_kind"]) ?? null,
    earliest_start_at: t.earliest_start_at,
    estimate_min: t.estimate_min,
    energy: (t.energy as Energy | null) ?? null,
    context: (t.context as Ctx) ?? "any",
    blocked_reason: t.blocked_reason,
    reject_count: t.reject_count,
    snoozed_until: t.snoozed_until,
    started,
    recur: t.recur,
    slot: !!t.instance_date,
    plan_date: t.plan_date,
    plan_order: t.plan_order,
  };
}

export async function loadActiveTasks(): Promise<PTask[]> {
  const tasks = await prisma.task.findMany({ where: { status: "active" }, include: { project: true } });
  const ids = tasks.map((t) => t.id);
  const startedRows = ids.length
    ? await prisma.event.findMany({
        where: { task_id: { in: ids }, type: { in: ["started", "partial"] } },
        select: { task_id: true },
        distinct: ["task_id"],
      })
    : [];
  const started = new Set(startedRows.map((r) => r.task_id));
  return tasks.map((t) => toPTask(t, started.has(t.id)));
}

const until = (iso?: string | null) => (iso ? new Date(iso) : null);

/** Отказ меняет условия подбора, а не важность: задача просто не предлагается какое-то время */
export function cooldownsFromEvents(evs: Array<{ ts: Date; type: string; reason: string | null; task_id: number | null }>): Map<number, Date> {
  const cooldowns = new Map<number, Date>();
  for (const e of evs) {
    if (e.task_id === null) continue;
    const key = e.type === "rejected" ? e.reason ?? "other" : e.type === "alt_skipped" ? "alt" : e.type;
    const min = COOLDOWN_MIN[key] ?? 30;
    const u = new Date(e.ts.getTime() + min * 60000);
    const prev = cooldowns.get(e.task_id);
    if (!prev || prev < u) cooldowns.set(e.task_id, u);
  }
  return cooldowns;
}

export async function loadState(now: Date, forcedTaskId?: number | null): Promise<PlannerState> {
  const s = await getSettings();
  const modes = await getKey("modes", {} as Modes);

  // Кулдауны из журнала отказов за сутки
  const since = new Date(now.getTime() - 24 * 3600_000);
  const evs = await prisma.event.findMany({
    where: { ts: { gte: since }, type: { in: ["rejected", "aborted", "stuck", "alt_skipped"] }, task_id: { not: null } },
    orderBy: { ts: "asc" },
  });
  const cooldowns = cooldownsFromEvents(evs);
  // Задачи на паузе и идущие параллельно не предлагаются: они уже в работе
  for (const x of [...((await getKey("now_shelf", [])) ?? []), ...((await getKey("now_parallel", [])) ?? [])]) cooldowns.set(x.task_id, new Date(now.getTime() + 7 * 86400_000));

  // Последний проект, с которым работал (для штрафа за переключение)
  const lastWork = await prisma.event.findFirst({
    where: { ts: { gte: new Date(now.getTime() - 4 * 3600_000) }, type: { in: ["started", "completed", "partial"] }, task_id: { not: null } },
    orderBy: { ts: "desc" },
  });
  let lastProjectId: number | null = null;
  if (lastWork?.task_id) {
    const t = await prisma.task.findUnique({ where: { id: lastWork.task_id }, select: { project_id: true } });
    lastProjectId = t?.project_id ?? null;
  }

  // Окно с учётом календаря, пар с оценками и дороги
  const segments = await loadSegments(new Date(now.getTime() - 12 * 3600_000), new Date(now.getTime() + 36 * 3600_000));
  const w = computeWindow(now, segments, s.tz, s.quiet_from, s.quiet_to);

  let calendarStaleH: number | null = null;
  if (hasIcsCalendars(s, await getKey("schedules", []))) {
    const synced = await getKey("calendar_synced_at", null);
    const ageH = synced ? (now.getTime() - new Date(synced).getTime()) / 3600_000 : Infinity;
    if (ageH > 1) calendarStaleH = Number.isFinite(ageH) ? Math.floor(ageH) : 99;
  }

  const active = (iso?: string | null) => {
    const u = until(iso);
    return !!u && u > now;
  };

  return {
    now,
    tz: s.tz,
    windowMin: w.windowMin,
    windowEndsAt: w.windowEndsAt,
    windowNote: w.windowNote,
    energyLow: active(modes.energy_low_until),
    noPc: active(modes.no_pc_until),
    fullFitOnly: active(modes.full_fit_until),
    smallOnly: w.smallOnly,
    lastProjectId,
    cooldowns,
    calendarStaleH,
    forcedTaskId: forcedTaskId ?? null,
  };
}

/** Расписания человека и исключения на день — для отрезков и подписей */
export async function loadSchedCtx() {
  const s = await getSettings();
  const [ratings, list, marks] = await Promise.all([getKey("class_ratings", {}), getKey("schedules", []), getKey("schedule_marks", {})]);
  return { s, ratings, marks, meta: metaMap(allSchedules(s, list)) };
}

/** Занятые и «только мелочи» отрезки: события, пары и другие расписания по оценкам и исключениям дня, дорога */
export async function loadSegments(from: Date, to: Date): Promise<Segment[]> {
  const { s, ratings, marks, meta } = await loadSchedCtx();
  const events = await prisma.calendarEvent.findMany({ where: { end_at: { gt: from }, start_at: { lt: to } } });
  return buildSegments(events, ratings, s.commute_min, s.tz, { meta, marks });
}

/** Контекст для LLM: документ по проектам, а если его нет — последние факты */
export async function loadFacts(now: Date): Promise<string[]> {
  const doc = await getKey("context_doc", null);
  if (doc?.text.trim()) return [doc.text.slice(0, 15000)];
  const facts = await prisma.fact.findMany({
    where: { sensitive: false, OR: [{ valid_until: null }, { valid_until: { gt: now } }] },
    orderBy: { created_at: "desc" },
    take: 15,
  });
  return facts.map((f) => f.text);
}
