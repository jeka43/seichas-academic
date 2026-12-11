// Статистика и серии — из журнала событий, без отдельных таблиц.
// Сессия работы — завершение таймера (готово / частично / застрял / прервал) с actual_min: конец = ts, начало = ts − actual_min.
// Серии: «фокус» — дни подряд с целью по времени; у каждого регулярного дела — дни подряд, когда сделаны все повторы.
// «Я работаю»: одна работа — несколько долей (по делу или проекту), у всех reason = web:work и общее начало в free_text.
import { prisma } from "./db.js";
import { getKey, getSettings } from "./settings.js";
import { dayKey } from "./planner/core.js";
import { startOfDay } from "./time.js";
import { parseTimes } from "./recur.js";
import { daysOff } from "./dayoff.js";

// worked — время без итога по задаче: доля «Я работаю» на проект, просто работа или уже закрытую задачу
export const FIN_TYPES = ["completed", "partial", "stuck", "stuck_resolved", "aborted", "worked"];
export const RESULT: Record<string, Result> = { completed: "done", partial: "part", stuck: "stuck", stuck_resolved: "stuck", aborted: "abort", worked: "work" };
export type Result = "done" | "part" | "stuck" | "abort" | "work";

export const WORK_REASON = "web:work";
/** Начало работы «Я работаю», к которой относится доля (free_text = work:<unix>); у обычной сессии — null */
export function workGroupStart(e: { reason: string | null; free_text: string | null }): Date | null {
  if (e.reason !== WORK_REASON || !e.free_text?.startsWith("work:")) return null;
  const t = Number(e.free_text.slice(5));
  return Number.isFinite(t) && t > 0 ? new Date(t * 1000) : null;
}
/** Начало сессии: конец минус длительность; у доли «Я работаю» — начало всей работы (доли идут одновременно) */
export function sessionStart(e: { ts: Date; actual_min: number | null; reason: string | null; free_text: string | null }): Date {
  return workGroupStart(e) ?? new Date(e.ts.getTime() - (e.actual_min ?? 0) * 60000);
}

export const DEFAULT_GOAL_MIN = 60;
export const GOAL_OPTIONS = [30, 60, 90, 120, 180, 240];
// Своё время цели: от 10 минут до 16 часов, шаг 5 минут
export const GOAL_CUSTOM = { min: 10, max: 960, step: 5 };
export const validGoal = (m: number) => Number.isInteger(m) && m >= GOAL_CUSTOM.min && m <= GOAL_CUSTOM.max && m % GOAL_CUSTOM.step === 0;
const HISTORY_DAYS = 400;
const DAY_MS = 86400_000;

export interface Session {
  id: number; // событие завершения (для правки); 0 — идёт сейчас
  task_id: number | null;
  title: string;
  project: string | null;
  start: Date;
  end: Date;
  min: number;
  result: Result | "live";
  regular: boolean;
  paused?: boolean; // идущий таймер стоит на паузе
  group?: string; // доля работы «Я работаю»: work:<unix начала> — общая у всех долей одной работы
  work?: boolean; // идущий сейчас таймер «Я работаю»
}

export interface Done { task_id: number; title: string; project: string | null; at: Date; min: number | null; regular: boolean }

interface TaskInfo { title: string; project: string | null; regular: boolean; parent_id: number | null; estimate_min: number | null; instance_date: string | null }

async function taskInfo(ids: number[]): Promise<Map<number, TaskInfo>> {
  const uniq = [...new Set(ids)];
  if (!uniq.length) return new Map();
  const ts = await prisma.task.findMany({
    where: { id: { in: uniq } }, include: { project: true },
  });
  return new Map(ts.map((t) => [t.id, {
    title: t.title, project: t.project?.short ?? null, regular: !!t.instance_date || t.status === "template" || t.recur === "daily",
    parent_id: t.parent_id, estimate_min: t.estimate_min, instance_date: t.instance_date,
  }]));
}

export const goalMin = async () => (await getKey("stats_goal_min", DEFAULT_GOAL_MIN)) || DEFAULT_GOAL_MIN;

/** Сессии и отметки «сделано» за [from, to). Идущий сейчас таймер — отдельной сессией result = live. */
export async function journal(from: Date, to: Date, tz: string, now = new Date()) {
  const fins = await prisma.event.findMany({
    where: { type: { in: FIN_TYPES }, ts: { gte: from, lt: new Date(to.getTime() + DAY_MS) } },
    orderBy: { ts: "asc" },
  });
  const live = await liveFocus(now);
  const info = await taskInfo([...fins.map((e) => e.task_id).filter((x): x is number => !!x), ...live.map((l) => l.task_id)]);
  // Доля «Я работаю» на проект без задачи — проект записан в самом событии
  const projIds = [...new Set(fins.filter((e) => !e.task_id && e.project_id).map((e) => e.project_id!))];
  const projShort = new Map(projIds.length ? (await prisma.project.findMany({ where: { id: { in: projIds } }, select: { id: true, short: true } })).map((p) => [p.id, p.short]) : []);
  const sessions: Session[] = [];
  const done: Done[] = [];
  const seenDone = new Set<string>();
  for (const e of fins) {
    const t = e.task_id ? info.get(e.task_id) : undefined;
    const group = workGroupStart(e) ? e.free_text! : null;
    const base = {
      task_id: e.task_id, title: t?.title ?? (group || e.type === "worked" ? "Работа" : "Задача"),
      project: t?.project ?? (e.project_id ? projShort.get(e.project_id) ?? null : null), regular: !!t?.regular, ...(group ? { group } : {}),
    };
    if (e.actual_min && e.actual_min > 0) {
      const start = sessionStart(e);
      if (start >= from && start < to) sessions.push({ ...base, id: e.id, start, end: e.ts, min: e.actual_min, result: RESULT[e.type] });
    }
    if (e.type === "completed" && e.task_id && e.ts >= from && e.ts < to) {
      // Одна задача — одна отметка за день, даже если «Готово» нажато дважды
      const k = `${e.task_id}:${dayKey(e.ts, tz)}`;
      if (!seenDone.has(k)) {
        seenDone.add(k);
        done.push({ ...base, task_id: e.task_id, at: e.ts, min: e.actual_min ?? null });
      }
    }
  }
  for (const l of live) {
    if (l.start < from || l.start >= to) continue;
    const t = info.get(l.task_id);
    sessions.push({
      id: 0, task_id: l.task_id, title: t?.title ?? "Задача", project: t?.project ?? null, regular: !!t?.regular,
      start: l.start, end: l.end, min: Math.max(0, Math.floor((l.end.getTime() - l.start.getTime()) / 60000)), result: "live",
      ...(l.paused ? { paused: true } : {}),
    });
  }
  // Идёт «Я работаю»: на паузе время стоит
  const w = await getKey("now_work", null);
  if (w && w.started_at * 1000 <= now.getTime()) {
    const start = new Date(w.started_at * 1000), end = new Date(w.paused_at ? Math.min(now.getTime(), w.paused_at * 1000) : now.getTime());
    if (start >= from && start < to) {
      sessions.push({
        id: 0, task_id: null, title: "Работа", project: null, regular: false, start, end,
        min: Math.max(0, Math.floor((end.getTime() - start.getTime()) / 60000)), result: "live", work: true, ...(w.paused_at ? { paused: true } : {}),
      });
    }
  }
  sessions.sort((a, b) => +a.start - +b.start);
  return { sessions, done };
}

/** Таймеры, идущие сейчас (сайт, параллельные, Telegram), и задачи на паузе: сессия на паузе заканчивается моментом паузы и не растёт. */
async function liveFocus(now: Date): Promise<{ task_id: number; start: Date; end: Date; paused: boolean }[]> {
  const out = new Map<number, { start: Date; end: Date; paused: boolean }>();
  for (const x of (await getKey("now_shelf", [])) ?? []) {
    const end = Math.min(now.getTime(), x.paused_at * 1000);
    out.set(x.task_id, { start: new Date(end - x.worked * 1000), end: new Date(end), paused: true });
  }
  for (const x of (await getKey("now_parallel", [])) ?? []) {
    if (x.started_at * 1000 <= now.getTime()) out.set(x.task_id, { start: new Date(x.started_at * 1000), end: now, paused: false });
  }
  for (const st of [await getKey("now_web", null), await getKey("now_widget", null)]) {
    if (st?.mode !== "focus" || !st.task_id || !st.started_at || st.started_at * 1000 > now.getTime()) continue;
    const p = "paused_at" in st && st.paused_at ? Math.min(now.getTime(), st.paused_at * 1000) : null;
    out.set(st.task_id, { start: new Date(st.started_at * 1000), end: p ? new Date(p) : now, paused: !!p });
  }
  return [...out].map(([task_id, l]) => ({ task_id, ...l }));
}

const sumMin = (xs: Session[]) => xs.reduce((a, s) => a + s.min, 0);

// ---------- Серии ----------

export interface Streak { current: number; best: number; today: boolean } // today — сегодняшний день уже засчитан

/**
 * ok(day) по дням от сегодня назад: серия жива, если сегодня ещё не засчитано, но вчера — да.
 * off(day) — выходной: несделанный выходной серию не прерывает и в неё не входит, сделанный — засчитывается.
 */
export function streakOf(days: string[], ok: (key: string) => boolean, off: (key: string) => boolean = () => false): Streak {
  // days — от сегодня в прошлое
  const today = days.length ? ok(days[0]) : false;
  let current = 0;
  for (let i = today ? 0 : 1; i < days.length; i++) {
    if (ok(days[i])) current++;
    else if (!off(days[i])) break;
  }
  let best = 0, run = 0;
  for (let i = days.length - 1; i >= 0; i--) {
    if (ok(days[i])) run++;
    else if (!off(days[i])) run = 0;
    best = Math.max(best, run);
  }
  return { current, best: Math.max(best, current), today };
}

function dayKeys(now: Date, tz: string, n: number): string[] {
  const out: string[] = [];
  for (let i = 0; i < n; i++) out.push(dayKey(startOfDay(now, tz, -i), tz));
  return out;
}

export interface RegularStreak extends Streak {
  id: number; title: string; project: string | null; times: string[];
  today_done: number; today_total: number;
  last: { key: string; done: number; total: number }[]; // последние 14 дней, старые слева
}

export interface Streaks {
  goal_min: number;
  off_today: boolean; // сегодня выходной
  work: Streak & { today_min: number; first_day: string | null };
  regular: RegularStreak[];
}

/** Все серии разом: фокус по дням + регулярные дела. now — для тестов. */
export async function streaks(now = new Date()): Promise<Streaks> {
  const s = await getSettings();
  const goal = await goalMin();
  const from = startOfDay(now, s.tz, -HISTORY_DAYS);
  const offs = await daysOff();
  const off = (k: string) => offs.has(k);

  // Фокус: минуты по дням (по началу сессии), идущий таймер не считается, пока не закрыт
  const fins = await prisma.event.findMany({
    where: { type: { in: FIN_TYPES }, actual_min: { gt: 0 }, ts: { gte: from } }, select: { ts: true, actual_min: true, reason: true, free_text: true },
  });
  const byDay = new Map<string, number>();
  for (const e of fins) {
    const k = dayKey(sessionStart(e), s.tz);
    byDay.set(k, (byDay.get(k) ?? 0) + e.actual_min!);
  }
  const first = [...byDay.keys()].sort()[0] ?? null;
  const span = first ? Math.min(HISTORY_DAYS, Math.round((Date.parse(dayKey(now, s.tz)) - Date.parse(first)) / DAY_MS) + 1) : 1;
  const keys = dayKeys(now, s.tz, Math.max(1, span));
  const work = { ...streakOf(keys, (k) => (byDay.get(k) ?? 0) >= goal, off), today_min: byDay.get(keys[0]) ?? 0, first_day: first };

  // Регулярные дела: день засчитан, когда сделаны все повторы этого дня
  const tpls = await prisma.task.findMany({ where: { status: "template" }, include: { project: true }, orderBy: { id: "asc" } });
  const regular: RegularStreak[] = [];
  if (tpls.length) {
    const inst = await prisma.task.findMany({
      where: { parent_id: { in: tpls.map((t) => t.id) }, instance_date: { not: null, gte: dayKey(from, s.tz) } },
      select: { parent_id: true, instance_date: true, status: true },
    });
    // До повторов (раньше регулярное дело было одной задачей) — «Готово» по самой задаче-шаблону
    const legacy = await prisma.event.findMany({
      where: { type: "completed", task_id: { in: tpls.map((t) => t.id) }, ts: { gte: from } }, select: { task_id: true, ts: true },
    });
    for (const t of tpls) {
      const times = parseTimes(t.recur_times);
      const per = new Map<string, { done: number; total: number; legacy?: boolean }>();
      for (const x of inst) {
        if (x.parent_id !== t.id) continue;
        const d = per.get(x.instance_date!) ?? { done: 0, total: 0 };
        d.total++;
        if (x.status === "done") d.done++;
        per.set(x.instance_date!, d);
      }
      for (const e of legacy) {
        if (e.task_id !== t.id) continue;
        const k = dayKey(e.ts, s.tz);
        if (per.has(k) && !per.get(k)!.legacy) continue; // в этот день уже были повторы — по ним
        const d = per.get(k) ?? { done: 0, total: times.length, legacy: true };
        d.done = Math.min(d.total, d.done + 1);
        per.set(k, d);
      }
      const created = dayKey(t.created_at, s.tz);
      const firstData = [...per.keys(), created].sort()[0];
      const n = Math.max(1, Math.round((Date.parse(dayKey(now, s.tz)) - Date.parse(firstData)) / DAY_MS) + 1);
      const ks = dayKeys(now, s.tz, Math.min(HISTORY_DAYS, n));
      const ok = (k: string) => { const d = per.get(k); return !!d && d.total > 0 && d.done >= d.total; };
      const td = per.get(ks[0]) ?? { done: 0, total: 0 };
      regular.push({
        id: t.id, title: (t.unit_title || t.title).trim(), project: t.project?.short ?? null, times,
        ...streakOf(ks, ok, off), today_done: td.done, today_total: td.total || times.length,
        last: dayKeys(now, s.tz, 14).reverse().map((k) => ({ key: k, ...(per.get(k) ?? { done: 0, total: 0 }) })).map(({ key, done, total }) => ({ key, done, total })),
      });
    }
  }
  return { goal_min: goal, off_today: off(dayKey(now, s.tz)), work, regular };
}

/** «1 день», «3 дня», «5 дней» */
export function daysRu(n: number): string {
  const m10 = n % 10, m100 = n % 100;
  const w = m10 === 1 && m100 !== 11 ? "день" : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? "дня" : "дней";
  return `${n} ${w}`;
}

export function minRu(min: number): string {
  const h = Math.floor(min / 60), m = min % 60;
  return h ? (m ? `${h} ч ${m} мин` : `${h} ч`) : `${m} мин`;
}

/**
 * Похвала после «Готово»: перешёл цель дня по фокусу или закрыл последний повтор регулярного дела.
 * addedMin — сколько минут только что записано.
 */
export async function cheer(taskId: number | null, addedMin: number, now = new Date()): Promise<string | null> {
  const st = await streaks(now);
  const w = st.work;
  if (addedMin > 0 && w.today && w.today_min - addedMin < st.goal_min) {
    return w.current > 1 ? `🔥 Цель дня выполнена — ${daysRu(w.current)} подряд` : `🔥 Цель дня выполнена: ${minRu(st.goal_min)} фокуса`;
  }
  if (taskId) {
    const t = await prisma.task.findUnique({ where: { id: taskId }, select: { parent_id: true, instance_date: true, status: true } });
    const r = t?.instance_date && t.status === "done" ? st.regular.find((x) => x.id === t.parent_id) : null;
    if (r && r.today) return r.current > 1 ? `🔥 «${r.title}» — ${daysRu(r.current)} подряд` : `✓ «${r.title}» на сегодня — всё`;
  }
  return null;
}

// ---------- Неделя ----------

/** Понедельник недели (offset 0 — текущая, 1 — прошлая) */
export function weekStart(now: Date, tz: string, offset = 0): Date {
  const wd = (new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short" }).format(now));
  const back = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 }[wd] ?? 0;
  return startOfDay(now, tz, -back - offset * 7);
}

export async function weekStats(offset: number, now = new Date()) {
  const s = await getSettings();
  const goal = await goalMin();
  const start = weekStart(now, s.tz, offset);
  const starts = Array.from({ length: 8 }, (_, i) => startOfDay(new Date(start.getTime() + 12 * 3600_000), s.tz, i));
  const { sessions, done } = await journal(starts[0], starts[7], s.tz, now);
  const todayKey = dayKey(now, s.tz);
  const offs = await daysOff();

  const days = starts.slice(0, 7).map((d0, i) => {
    const d1 = starts[i + 1];
    const ss = sessions.filter((x) => x.start >= d0 && x.start < d1);
    const dn = done.filter((x) => x.at >= d0 && x.at < d1);
    const key = dayKey(d0, s.tz);
    const closed = sumMin(ss.filter((x) => x.result !== "live"));
    return {
      key, date: d0.toISOString(), today: key === todayKey, future: key > todayKey,
      min: closed, live_min: sumMin(ss.filter((x) => x.result === "live")), done: dn.length, met: closed >= goal, off: offs.has(key),
      sessions: ss.map((x) => ({ ...x, start: x.start.toISOString(), end: x.end.toISOString() })),
      // Отмечено «сделано» без таймера — тоже часть «что делал»
      marks: dn.filter((x) => !x.min).map((x) => ({ task_id: x.task_id, title: x.title, project: x.project, at: x.at.toISOString(), regular: x.regular })),
    };
  });

  const closed = sessions.filter((x) => x.result !== "live");
  const total = sumMin(closed);
  // Среднее — с первого дня с таймером: первая неделя не размывается днями до начала пользования
  const first = await prisma.event.findFirst({ where: { type: { in: FIN_TYPES }, actual_min: { gt: 0 } }, orderBy: { ts: "asc" }, select: { ts: true, actual_min: true, reason: true, free_text: true } });
  const firstKey = first ? dayKey(sessionStart(first), s.tz) : todayKey;
  const elapsed = days.filter((d) => !d.future && d.key >= firstKey).length || 1;
  const proj = new Map<string, { project: string | null; min: number; done: number }>();
  for (const x of closed) {
    const k = x.project ?? "";
    const p = proj.get(k) ?? { project: x.project, min: 0, done: 0 };
    p.min += x.min;
    proj.set(k, p);
  }
  for (const x of done) {
    const k = x.project ?? "";
    const p = proj.get(k) ?? { project: x.project, min: 0, done: 0 };
    p.done++;
    proj.set(k, p);
  }
  // Работа «Я работаю» с несколькими делами — одна сессия
  const nSess = new Set(closed.map((x) => x.group ?? `id:${x.id}`)).size;
  return {
    tz: s.tz, goal_min: goal, offset,
    week: {
      from: days[0].key, to: days[6].key, total_min: total, avg_min: Math.round(total / elapsed), done: done.length,
      sessions: nSess, avg_session: nSess ? Math.round(total / nSess) : 0,
      by_project: [...proj.values()].sort((a, b) => b.min - a.min || b.done - a.done),
    },
    days,
  };
}

/** Точность оценок за 30 дней: сколько реально уходит относительно плана (медиана) */
export async function estimateRatio(now = new Date()): Promise<{ ratio: number; n: number } | null> {
  const evs = await prisma.event.findMany({
    where: { type: { in: FIN_TYPES }, actual_min: { gt: 0 }, ts: { gte: new Date(now.getTime() - 30 * DAY_MS) } },
    select: { task_id: true, type: true, actual_min: true, reason: true },
  });
  const per = new Map<number, { min: number; done: boolean }>();
  for (const e of evs) {
    // Сделанное вне плана, записанное словами, и доля «Я работаю» (время делилось поровну) — не замер оценки
    if (!e.task_id || e.reason?.endsWith(":manual") || e.reason === WORK_REASON || e.type === "worked") continue;
    const p = per.get(e.task_id) ?? { min: 0, done: false };
    p.min += e.actual_min!;
    if (e.type === "completed") p.done = true;
    per.set(e.task_id, p);
  }
  const info = await taskInfo([...per.keys()]);
  // Минутные «Готово» — это отметка уже сделанного, не замер
  const ratios = [...per].filter(([id, p]) => p.done && p.min >= 3 && (info.get(id)?.estimate_min ?? 0) > 0)
    .map(([id, p]) => p.min / info.get(id)!.estimate_min!).sort((a, b) => a - b);
  if (ratios.length < 5) return null;
  const mid = ratios.length >> 1;
  const med = ratios.length % 2 ? ratios[mid] : (ratios[mid - 1] + ratios[mid]) / 2;
  return { ratio: Math.round(med * 10) / 10, n: ratios.length };
}
