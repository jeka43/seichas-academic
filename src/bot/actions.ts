// Протокол виджет ↔ бот: короткие коды действий. Тот же обработчик для «классики» (callback_query).
import { Prisma } from "../generated/prisma/client.js";
import { InlineKeyboard } from "grammy";
import { prisma } from "../db.js";
import { getKey, getSettings, setKey, type Modes, type NowState } from "../settings.js";
import { recompute } from "../planner/service.js";
import { focusCard, THINK, type CardData } from "../widget/card.js";
import { updateNow } from "./present.js";
import { atLocalTime } from "../time.js";
import { bot, tg, md } from "../tg.js";
import { log } from "../log.js";
import { completionData } from "../tasks.js";
import { markContextDirty } from "../context.js";

export const REASON_CODES = ["time", "energy", "notready", "nopc", "wait", "irrelevant", "nowant", "other"] as const;
export type Reason = (typeof REASON_CODES)[number];

export type Action =
  | { kind: "go"; taskId: number }
  | { kind: "alt"; taskId: number }
  | { kind: "why"; taskId: number }
  | { kind: "ref" }
  | { kind: "rej"; taskId: number; reason: Reason }
  | { kind: "snz"; taskId: number; period: "1h" | "2h" | "eve" | "tmr" }
  | { kind: "fin"; taskId: number; result: "done" | "part" | "stuck" | "abort" }
  // «Есть дело важнее»: показанная задача подобрана неверно по срочности — работаю над выбранной
  | { kind: "pri"; taskId: number; pickId: number };

const CODE_RE =
  /^(?:(go|alt|why):(\d{1,9})|(ref)|rej:(\d{1,9}):(time|energy|notready|nopc|wait|irrelevant|nowant|other)|snz:(\d{1,9}):(1h|2h|eve|tmr)|fin:(\d{1,9}):(done|part|stuck|abort)|pri:(\d{1,9}):(\d{1,9}))$/;

/** data из виджета — недоверенный ввод: строгая регулярка, ASCII, ≤ 64 байт */
export function parseCode(data: string): Action | null {
  if (typeof data !== "string" || data.length > 64) return null;
  const m = CODE_RE.exec(data);
  if (!m) return null;
  if (m[1]) return { kind: m[1] as "go" | "alt" | "why", taskId: +m[2] };
  if (m[3]) return { kind: "ref" };
  if (m[4]) return { kind: "rej", taskId: +m[4], reason: m[5] as Reason };
  if (m[6]) return { kind: "snz", taskId: +m[6], period: m[7] as "1h" | "2h" | "eve" | "tmr" };
  if (m[8]) return { kind: "fin", taskId: +m[8], result: m[9] as "done" | "part" | "stuck" | "abort" };
  if (m[10]) return m[10] === m[11] ? null : { kind: "pri", taskId: +m[10], pickId: +m[11] };
  return null;
}

export interface CommitResult {
  ok: boolean;
  err?: string;
  duplicate?: boolean;
  actualMin?: number;
}

/** Проверка действия против состояния, которое держит бот */
function checkAgainstState(a: Action, st: NowState): string | null {
  if (a.kind === "ref") return null;
  if (a.kind === "alt") return st.mode === "rec" ? null : "нет карточки";
  if (a.kind === "fin") return st.mode === "focus" && st.task_id === a.taskId ? null : "не в фокусе";
  if (a.kind === "go" || a.kind === "rej" || a.kind === "snz" || a.kind === "why" || a.kind === "pri") {
    return st.task_id === a.taskId ? null : "другая задача";
  }
  return null;
}

export function snoozeUntil(period: "1h" | "2h" | "eve" | "tmr", now: Date, tz: string, morning: string): Date {
  if (period === "1h") return new Date(now.getTime() + 3600_000);
  if (period === "2h") return new Date(now.getTime() + 2 * 3600_000);
  if (period === "eve") {
    const eve = atLocalTime(now, "19:00", tz);
    return eve > now ? eve : new Date(now.getTime() + 2 * 3600_000);
  }
  return atLocalTime(now, morning, tz, 1);
}

/** Шаг 2 из ТЗ: в одной транзакции — запись в events (ключ идемпотентности) и смена статуса задачи */
export async function commitAction(a: Action, idemKey: string, st: NowState): Promise<CommitResult> {
  const bad = checkAgainstState(a, st);
  if (bad) return { ok: false, err: bad };
  const now = new Date();
  const s = await getSettings();
  const taskId = "taskId" in a ? a.taskId : null;
  let recur: string | null = null;
  if (taskId !== null) {
    const t = await prisma.task.findUnique({ where: { id: taskId }, select: { status: true, recur: true } });
    if (!t || (t.status !== "active" && a.kind !== "fin")) return { ok: false, err: "задача неактивна" };
    recur = t.recur;
  }
  if (a.kind === "pri") {
    const p = await prisma.task.findUnique({ where: { id: a.pickId }, select: { status: true } });
    if (p?.status !== "active") return { ok: false, err: "выбранная задача неактивна" };
  }
  let actualMin: number | undefined;
  const modesPatch: Partial<Modes> = {};
  try {
    await prisma.$transaction(async (tx) => {
      const base = { idempotency_key: idemKey, recommendation_id: st.rec_id, task_id: taskId };
      switch (a.kind) {
        case "go":
          await tx.event.create({ data: { ...base, type: "started" } });
          break;
        case "alt":
          // Показанная задача уходит в короткий кулдаун, выбрана альтернатива
          await tx.event.create({ data: { ...base, task_id: st.task_id, type: "alt_skipped", free_text: `alt:${a.taskId}` } });
          break;
        case "why":
          await tx.event.create({ data: { ...base, type: "why" } });
          break;
        case "ref":
          await tx.event.create({ data: { ...base, type: "refresh" } });
          break;
        case "rej": {
          await tx.event.create({ data: { ...base, type: "rejected", reason: a.reason } });
          const data: Prisma.TaskUpdateInput = {};
          if (a.reason === "wait") {
            data.status = "waiting";
            data.waiting_check_at = new Date(now.getTime() + 2 * 86400_000);
          }
          if (a.reason === "notready" || a.reason === "nowant") data.reject_count = { increment: 1 };
          if (Object.keys(data).length) await tx.task.update({ where: { id: a.taskId }, data });
          if (a.reason === "energy") modesPatch.energy_low_until = new Date(now.getTime() + 2 * 3600_000).toISOString();
          if (a.reason === "nopc") modesPatch.no_pc_until = new Date(now.getTime() + 2 * 3600_000).toISOString();
          if (a.reason === "time") modesPatch.full_fit_until = new Date(now.getTime() + 30 * 60000).toISOString();
          break;
        }
        case "pri":
          // Показанная уходит в кулдаун (подобрана неверно по срочности), выбранная — в работу
          await tx.event.create({ data: { ...base, type: "rejected", reason: "priority", free_text: `pick:${a.pickId}` } });
          await tx.event.create({ data: { ...base, idempotency_key: `${idemKey}:pick`, task_id: a.pickId, type: "started", reason: "priority" } });
          break;
        case "snz": {
          const u = snoozeUntil(a.period, now, s.tz, s.morning);
          await tx.event.create({ data: { ...base, type: "snoozed", reason: a.period } });
          await tx.task.update({ where: { id: a.taskId }, data: { snoozed_until: u } });
          break;
        }
        case "fin": {
          actualMin = st.started_at ? Math.max(1, Math.round((now.getTime() / 1000 - st.started_at) / 60)) : undefined;
          const type = { done: "completed", part: "partial", stuck: "stuck", abort: "aborted" }[a.result];
          await tx.event.create({ data: { ...base, type, actual_min: actualMin ?? null } });
          if (a.result === "done") await tx.task.update({ where: { id: a.taskId }, data: completionData({ recur }, now, s.tz, s.morning) });
          break;
        }
      }
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return { ok: true, duplicate: true };
    throw e;
  }
  if (Object.keys(modesPatch).length) {
    const modes = await getKey("modes", {} as Modes);
    await setKey("modes", { ...modes, ...modesPatch });
  }
  // Завершения и ожидания меняют картину по проекту — контекст надо актуализировать
  if (a.kind === "fin" || (a.kind === "rej" && (a.reason === "wait" || a.reason === "irrelevant"))) markContextDirty();
  return { ok: true, actualMin };
}

/** Шаг 4 из ТЗ: асинхронно пересчитать и обновить карточку на месте */
export async function followUp(a: Action, chatId: number, st: NowState, res: CommitResult): Promise<void> {
  if (res.duplicate) return;
  try {
    if (a.kind === "go" || a.kind === "pri") {
      const id = a.kind === "pri" ? a.pickId : a.taskId;
      const t = await prisma.task.findUnique({ where: { id }, include: { project: true } });
      const rec = st.rec_id ? await prisma.recommendation.findUnique({ where: { id: st.rec_id } }) : null;
      const shown = rec?.card as unknown as CardData | undefined;
      const min = shown?.t?.id === id ? shown.t.min : t?.estimate_min ?? 30;
      const card = focusCard(id, t?.title ?? "", t?.project?.short ?? null, min, Math.floor(Date.now() / 1000));
      await updateNow(chatId, st, card);
      return;
    }
    if (a.kind === "why") {
      const rec = st.rec_id ? await prisma.recommendation.findUnique({ where: { id: st.rec_id } }) : null;
      await tg.sendRich(chatId, `**Почему именно это?**\n\n${md(rec?.why ?? "Нет объяснения")}`);
      return;
    }

    await updateNow(chatId, st, THINK(undefined));
    let prev: string | undefined;
    if (a.kind === "fin") {
      const label = { done: "✓ Готово", part: "◐ Частично", stuck: "🧱 Застрял", abort: "✖ Прервано" }[a.result];
      prev = res.actualMin ? `${label} · ${res.actualMin} мин` : label;
    }
    const r = await recompute(`act:${a.kind}`, { forcedTaskId: a.kind === "alt" ? a.taskId : null, prev, fast: true });
    const cur = (await getKey("now_widget", null)) ?? st;
    await updateNow(chatId, cur, r.card, r.recId);
    await prisma.recommendation.update({ where: { id: r.recId }, data: { message_id: cur.message_id } });
    if (r.card.t) await prisma.event.create({ data: { type: "shown", task_id: r.card.t.id, recommendation_id: r.recId } });

    if (a.kind === "rej" && a.reason === "other") await askReason(chatId, a.taskId);
    if (a.kind === "rej" && a.reason === "irrelevant") await askIrrelevant(chatId, a.taskId);
    if (a.kind === "rej" && a.reason === "wait") {
      const t = await prisma.task.findUnique({ where: { id: a.taskId } });
      if (t) await tg.sendRich(chatId, `📨 «${md(t.title)}» — в ожидании. Через 2 дня спрошу, пришёл ли ответ.`);
    }
  } catch (e) {
    log.error({ tag: "action", action: a, err: String(e) }, "follow-up failed");
  }
}

async function askReason(chatId: number, taskId: number): Promise<void> {
  const ev = await prisma.event.findFirst({ where: { task_id: taskId, type: "rejected", reason: "other" }, orderBy: { id: "desc" } });
  const m = await bot.api.sendMessage(chatId, "Почему не сейчас? Одной фразой.", { reply_markup: { force_reply: true, input_field_placeholder: "Причина" } });
  if (ev) await setKey("pending_reason", { event_id: ev.id, prompt_message_id: m.message_id });
}

async function askIrrelevant(chatId: number, taskId: number): Promise<void> {
  const t = await prisma.task.findUnique({ where: { id: taskId } });
  if (!t) return;
  const kb = new InlineKeyboard().text("🗑 Удалить", `del:${taskId}`).text("Оставить", `keep:${taskId}`);
  const m = await tg.sendRich(
    chatId,
    `«${md(t.title)}» неактуальна?\n\n_Чтобы поменять срок, ответь на это сообщение: «срок — в пятницу»._`,
    { reply_markup: kb },
  );
  await prisma.task.update({ where: { id: taskId }, data: { card_message_id: m.message_id } });
}
