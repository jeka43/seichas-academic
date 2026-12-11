// Пересчёт рекомендации + кэш.
// Интерфейс никогда не ждёт LLM: в быстром режиме задачу выбирает код (мгновенно).
// Фоновый пересчёт после событий — полный (LLM выбирает из шорт-листа, если есть из чего) и кладётся в кэш на 15 минут.
import { prisma } from "../db.js";
import { PLANNER_VERSION } from "../config.js";
import { decide, rank, slotNow } from "./core.js";
import { loadActiveTasks, loadFacts, loadState } from "./load.js";
import { llmChooser } from "../llm/prompts.js";
import { llmEnabled } from "../llm/llm.js";
import { cardFromDecision, type CardData } from "../widget/card.js";
import { log } from "../log.js";
import type { Decision } from "./types.js";
import { perUser } from "../user.js";

export const CACHE_TTL_MIN = 15;

export interface RecResult {
  recId: number;
  card: CardData;
  decision: Decision | null; // null — взято из кэша
  windowEndsAt: Date | null;
}

export async function recompute(trigger: string, opts: { forcedTaskId?: number | null; prev?: string; fast?: boolean } = {}): Promise<RecResult> {
  const now = new Date();
  const [tasks, state, facts] = await Promise.all([loadActiveTasks(), loadState(now, opts.forcedTaskId), loadFacts(now)]);
  const useLlm = llmEnabled();
  const decision = await decide(tasks, state, useLlm && !opts.fast ? llmChooser : null, facts);
  const card = cardFromDecision(decision, now, state.windowEndsAt, opts.prev, state.tz);
  const rec = await prisma.recommendation.create({
    data: {
      shortlist: decision.shortlist.map((s) => ({ id: s.task.id, fit: s.fit, prot: s.protected, ...s.parts })),
      chosen_task_id: decision.chosen?.task.id ?? null,
      why: decision.why,
      confidence: decision.confidence,
      source: decision.source,
      planner_version: PLANNER_VERSION,
      window_min: decision.windowMin,
      card: card as object,
      trigger,
    },
  });
  log.info({
    tag: "planner", trigger, rec: rec.id, chosen: decision.chosen?.task.id ?? null, source: decision.source, fast: !!opts.fast,
    fallback: decision.fallbackReason, window: decision.windowMin, candidates: decision.shortlist.length,
  }, "recomputed");
  return { recId: rec.id, card, decision, windowEndsAt: state.windowEndsAt };
}

// ---------- Фоновый пересчёт и кэш ----------

// Отложенный фоновый пересчёт — у каждого пользователя свой (таймер выполняется в контексте того, кто его поставил)
const timer = perUser<NodeJS.Timeout | null>(() => null);

/** После каждого события (новая задача, отказ, завершение, синк календаря) — полный пересчёт в фоне */
export function scheduleRecompute(trigger: string): void {
  const prev = timer.get();
  if (prev) clearTimeout(prev);
  timer.set(setTimeout(() => {
    timer.set(null);
    recompute(`bg:${trigger}`).catch((e) => log.error({ tag: "planner", err: String(e) }, "background recompute failed"));
  }, 800));
}

/** Свежая рекомендация из кэша или мгновенный пересчёт (LLM дописывает в фоне) */
export async function getRecommendation(trigger: string): Promise<RecResult> {
  const now = new Date();
  if (!timer.get()) {
    const cached = await prisma.recommendation.findFirst({
      where: { created_at: { gte: new Date(now.getTime() - CACHE_TTL_MIN * 60000) }, trigger: { startsWith: "bg:" } },
      orderBy: { id: "desc" },
    });
    const latest = await prisma.recommendation.findFirst({ orderBy: { id: "desc" }, select: { id: true } });
    if (cached && latest && cached.id === latest.id && cached.card && cached.chosen_task_id) {
      // Выбранная задача всё ещё проходит фильтр, и её не вытеснила горящая
      const [tasks, state] = await Promise.all([loadActiveTasks(), loadState(now)]);
      const { ranked } = rank(tasks, state);
      const top = ranked[0];
      const stillValid = ranked.some((s) => s.task.id === cached.chosen_task_id);
      // …и её не обогнала горящая задача или регулярное дело, время которого наступило
      const protectedMissed = !!top && (top.protected || slotNow(top.task, now)) && top.task.id !== cached.chosen_task_id;
      if (stillValid && !protectedMissed && state.windowMin >= (cached.window_min ?? 0) - 15) {
        const card = { ...(cached.card as unknown as CardData), win: state.windowMin };
        return { recId: cached.id, card, decision: null, windowEndsAt: state.windowEndsAt };
      }
    }
  }
  return recompute(trigger, { fast: true });
}
