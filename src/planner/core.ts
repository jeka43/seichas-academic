// Планировщик: отсеивает и ранжирует код; из нескольких равных кандидатов выбирает LLM (ТЗ, раздел «Планировщик»).
// Модуль чистый: на вход задачи и состояние, на выход решение. БД и Telegram — снаружи.

import {
  DEFAULT_ESTIMATE, LIMITS, PART_MIN, OVERDUE_PROTECT_HOURS, PROTECT_HOURS, SLOT_LATE_HOURS,
  type Chooser, type Decision, type LlmChoice, type LlmChoiceInput, type PTask, type PlannerState, type ScoreParts, type Scored,
} from "./types.js";
import { hhmm, humanDue, isoLocal, startOfDay, zoned } from "../time.js";
import { SMALL_TASK_MIN } from "../calendar/window.js";

const r2 = (x: number) => Math.round(x * 100) / 100;

export function estimate(t: PTask): number {
  return t.estimate_min ?? DEFAULT_ESTIMATE;
}

export function isLight(t: PTask): boolean {
  return t.energy === "low" || (t.energy === null && estimate(t) <= 15);
}

export function isProtected(t: PTask, now: Date): boolean {
  if (t.due_kind !== "hard" || !t.due_at) return false;
  if (t.status === "done" || t.status === "dropped") return false;
  const left = t.due_at.getTime() - now.getTime();
  // Давно просроченный срок (событие уже прошло) не держит задачу первой вечно
  return left <= PROTECT_HOURS * 3600_000 && left > -OVERDUE_PROTECT_HOURS * 3600_000;
}

const TIGHT_BUFFER_MIN = 60; // жёсткий срок «впритык»: осталось меньше оценки + час

/** Наступило время повтора регулярного дела (окно открывается за LEAD до времени и держится SLOT_LATE_HOURS после) */
export function slotNow(t: PTask, now: Date): boolean {
  if (!t.slot || !t.due_at) return false;
  if (t.earliest_start_at && t.earliest_start_at > now) return false;
  return now.getTime() <= t.due_at.getTime() + SLOT_LATE_HOURS * 3600_000;
}

/** Как задача влезает в окно: целиком, частью (работаем, сколько есть) или никак */
export function fitOf(t: PTask, st: PlannerState): "full" | "step" | null {
  const est = estimate(t);
  if (est <= st.windowMin) return "full";
  if (!st.fullFitOnly && st.windowMin >= PART_MIN) return "step";
  return null;
}

/** Дата в TZ владельца: YYYY-MM-DD */
export function dayKey(d: Date, tz: string): string {
  const z = zoned(d, tz);
  return `${z.y}-${String(z.m).padStart(2, "0")}-${String(z.d).padStart(2, "0")}`;
}

/** Вручную поставлена в план на сегодня (или раньше и не сделана) */
export function pinnedToday(t: PTask, st: PlannerState): boolean {
  return !!t.plan_date && t.plan_date <= dayKey(st.now, st.tz);
}

/** Срок для скоринга: у ежедневной задачи без срока — мягкий «до конца сегодняшнего дня» */
export function effectiveDue(t: PTask, st: PlannerState): { at: Date; hard: boolean } | null {
  if (t.due_at) return { at: t.due_at, hard: t.due_kind === "hard" };
  if (t.recur === "daily") return { at: startOfDay(st.now, st.tz, 1), hard: false };
  return null;
}

/** Шаг 1. Фильтр (код). Возвращает причину отсева или null, если задача — кандидат. */
export function rejectReason(t: PTask, st: PlannerState): string | null {
  const now = st.now.getTime();
  if (t.status !== "active") return "status";
  // Вручную перенесена в плане недели на другой день — сегодня не предлагаем
  if (t.plan_date && t.plan_date > dayKey(st.now, st.tz)) return "planned_later";
  if (t.blocked_reason) return "blocked";
  if (t.earliest_start_at && t.earliest_start_at.getTime() > now) return "not_yet";
  if (t.snoozed_until && t.snoozed_until.getTime() > now) return "snoozed";
  const cd = st.cooldowns.get(t.id);
  if (cd && cd.getTime() > now) return "cooldown";
  if (st.noPc && t.context === "pc") return "no_pc";
  if (st.smallOnly && (estimate(t) > SMALL_TASK_MIN || t.context !== "any")) return "small_only";
  if (st.energyLow && !isLight(t)) return "energy";
  if (!fitOf(t, st)) return "no_fit";
  return null;
}

/** Шаг 2. Скоринг (код): S = 3U + W + 1.5F + B − P */
export function score(t: PTask, st: PlannerState, fit: "full" | "step"): ScoreParts {
  let U = 0;
  const due = effectiveDue(t, st);
  if (due) {
    const days = Math.max(0, (due.at.getTime() - st.now.getTime()) / 86400_000);
    U = 1 / (1 + days);
    if (due.hard) U *= 1.5;
  }
  const W = t.weight;
  const F = fit === "full" ? 1 : 0.5;
  let B = 0;
  if (t.started) B += 0.5;
  if (st.energyLow && t.energy === "low") B += 0.5;
  // Закреплена в плане на сегодня: чем выше в списке дня, тем больше бонус
  if (pinnedToday(t, st)) B += Math.max(1.5, 3 - 0.3 * (t.plan_order ?? 0));
  let P = 0;
  if (st.lastProjectId !== null && t.project_id !== st.lastProjectId) P += 0.3;
  const S = 3 * U + W + 1.5 * F + B - P;
  return { S: r2(S), U: r2(U), W: r2(W), F, B: r2(B), P: r2(P) };
}

export function rank(tasks: PTask[], st: PlannerState): { ranked: Scored[]; red: PTask | null } {
  const ranked: Scored[] = [];
  let red: PTask | null = null;
  for (const t of tasks) {
    const prot = isProtected(t, st.now);
    const why = rejectReason(t, st);
    if (why) {
      // Защищённая задача, которая не влезает, висит красной строкой
      if (prot && (why === "no_fit" || why === "no_pc" || why === "energy" || why === "cooldown" || why === "small_only")) {
        if (!red || (t.due_at! < red.due_at!)) red = t;
      }
      continue;
    }
    const fit = fitOf(t, st)!;
    ranked.push({ task: t, fit, parts: score(t, st, fit), protected: prot });
  }
  // Порядок по ярусам: горящий впритык срок → регулярное дело в своё время → остальные жёсткие сроки → план дня → скор S.
  // Ролик на 30 минут в лучшее время не ждёт задачу, до срока которой ещё полдня.
  const tier = (s: Scored) => {
    if (s.protected && s.task.due_at!.getTime() - st.now.getTime() < (estimate(s.task) + TIGHT_BUFFER_MIN) * 60000) return 0;
    if (slotNow(s.task, st.now)) return 1;
    if (s.protected) return 2;
    if (pinnedToday(s.task, st)) return 3;
    return 4;
  };
  ranked.sort((a, b) => {
    const ta = tier(a), tb = tier(b);
    if (ta !== tb) return ta - tb;
    if (ta <= 2) return a.task.due_at!.getTime() - b.task.due_at!.getTime() || a.task.id - b.task.id;
    if (ta === 3) return (a.task.plan_date! < b.task.plan_date! ? -1 : a.task.plan_date! > b.task.plan_date! ? 1 : 0) || (a.task.plan_order ?? 0) - (b.task.plan_order ?? 0) || a.task.id - b.task.id;
    return b.parts.S - a.parts.S || a.task.id - b.task.id;
  });
  return { ranked, red };
}

/** Шаг 4. Валидация ответа LLM */
export function validateChoice(c: LlmChoice | null, shortlist: Scored[]): string | null {
  if (!c) return "no_llm_answer";
  const item = shortlist.find((s) => s.task.id === c.task_id);
  if (!item) return "id_not_in_shortlist";
  const why = (c.why ?? "").trim();
  if (!why || [...why].length > LIMITS.why) return "why_len";
  return null;
}

export function fallbackWhy(s: Scored, st: PlannerState): string {
  const bits: string[] = [];
  const t = s.task;
  if (t.slot && t.due_at) bits.push(`регулярное дело, лучшее время — ${hhmm(t.due_at, st.tz)}`);
  else if (t.due_at) bits.push(`${t.due_kind === "hard" ? "жёсткий срок" : "срок"} ${humanDue(t.due_at, st.now, st.tz)}`);
  else if (t.recur === "daily") bits.push("ежедневное — сегодня ещё не сделано");
  if (t.plan_date && t.plan_date === dayKey(st.now, st.tz)) bits.push("стоит в плане на сегодня");
  bits.push(s.fit === "full" ? `влезает в окно ${st.windowMin} мин` : `целиком не влезет — ${st.windowMin} мин на часть`);
  if (t.project_short && t.weight >= 2) bits.push(`${t.project_short} — приоритет (вес ${t.weight})`);
  if (t.started) bits.push("уже начата");
  return truncate(bits.join("; "), LIMITS.why);
}

export function truncate(s: string, max: number): string {
  const chars = [...s.trim()];
  return chars.length <= max ? chars.join("") : chars.slice(0, max - 1).join("").trimEnd() + "…";
}

export function llmInput(shortlist: Scored[], st: PlannerState, facts: string[]): LlmChoiceInput {
  return {
    now: isoLocal(st.now, st.tz),
    window_min: st.windowMin,
    window_note: st.windowNote,
    modes: { energy_low: st.energyLow, no_pc: st.noPc },
    shortlist: shortlist.map((s) => ({
      id: s.task.id,
      title: s.task.title,
      project: s.task.project_short,
      due: s.task.due_at ? isoLocal(s.task.due_at, st.tz) : null,
      due_kind: s.task.due_kind,
      est: s.task.estimate_min,
      energy: s.task.energy,
      ctx: s.task.context,
      started: s.task.started,
      fit: s.fit,
      S: s.parts.S,
    })),
    facts,
  };
}

/** Полный цикл: фильтр → скоринг → LLM → валидация → fallback */
export async function decide(
  tasks: PTask[], st: PlannerState, chooser: Chooser | null, facts: string[] = [],
): Promise<Decision> {
  const { ranked, red } = rank(tasks, st);
  const notes: string[] = [];
  if (st.windowNote) notes.push(st.windowNote);
  if (st.calendarStaleH !== null) notes.push(`календарь не обновлялся ${st.calendarStaleH} ч`);
  const note = notes.join(" · ") || null;
  const redLine = red ? `⚠ ${truncate(red.title, 40)} — срок ${humanDue(red.due_at!, st.now, st.tz)}` : null;

  const base = { red: redLine, note, windowMin: st.windowMin };

  // Выбор альтернативы: задача фиксирована, LLM только формулирует
  let pool = ranked;
  if (st.forcedTaskId) {
    const forced = ranked.find((s) => s.task.id === st.forcedTaskId);
    if (forced) pool = [forced, ...ranked.filter((s) => s !== forced)];
  }

  if (pool.length === 0) {
    return {
      mode: st.energyLow ? "brk" : "empty", chosen: null, why: null,
      confidence: null, source: "none", fallbackReason: null, alts: [], shortlist: [], ...base,
    };
  }

  // Защищённая задача или регулярное дело в своё время — первые без вариантов
  const fixed = st.forcedTaskId || pool[0].protected || slotNow(pool[0].task, st.now) ? pool[0] : null;
  const shortlist = fixed ? [fixed] : pool.slice(0, 5);

  // Выбирать не из чего — LLM не зовём: причину пишет код, без ожидания и токенов
  let choice: LlmChoice | null = null;
  let err: string | null = shortlist.length > 1 ? "no_llm" : null;
  if (chooser && shortlist.length > 1) {
    try {
      choice = await chooser(llmInput(shortlist, st, facts));
      err = validateChoice(choice, shortlist);
    } catch (e) {
      err = `llm_error: ${(e as Error).message}`.slice(0, 200);
    }
  }

  let chosen: Scored;
  let why: string, confidence: number | null, source: "llm" | "fallback";
  if (!err && choice) {
    chosen = shortlist.find((s) => s.task.id === choice!.task_id)!;
    why = choice.why.trim();
    confidence = Math.max(0, Math.min(1, choice.confidence));
    source = "llm";
  } else {
    chosen = shortlist[0];
    why = fallbackWhy(chosen, st);
    confidence = null;
    source = "fallback";
  }

  const alts = pool.filter((s) => s !== chosen).slice(0, 2);
  return {
    mode: "rec", chosen, why, confidence, source,
    fallbackReason: source === "fallback" ? err : null, alts, shortlist: pool.slice(0, 5), ...base,
  };
}
