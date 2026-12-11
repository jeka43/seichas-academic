// Захват: текст и голос → задачи. Сохраняем сразу, подтверждать не нужно.
// Ядро (captureCore, editCore) не знает о Telegram — его используют и бот, и веб-приложение.
import { prisma } from "../db.js";
import type { Prisma } from "../generated/prisma/client.js";
import { parseTasks, patchTasks, type ParsedTask, type INTENTS } from "../llm/prompts.js";
import { aiLimitedUntil, llmEnabled } from "../llm/llm.js";
import { addToBacklog } from "../aiBacklog.js";
import { getSettings } from "../settings.js";
import { hhmm, isoLocal, weekdayRu } from "../time.js";
import { scheduleRecompute } from "../planner/service.js";
import { captureCard } from "../views/rich.js";
import { tg, md } from "../tg.js";
import { truncate } from "../planner/core.js";
import { log } from "../log.js";
import { completionData } from "../tasks.js";
import { getContext, markContextDirty } from "../context.js";
import { ensureDailyInstances, markTemplatesDirty, parseTimes, regenerateToday } from "../recur.js";

type Intent = (typeof INTENTS)[number];
export type TaskWithProject = Prisma.TaskGetPayload<{ include: { project: true } }>;

async function projectsCtx(): Promise<{ text: string; byShort: Map<string, number> }> {
  const projects = await prisma.project.findMany({ where: { status: "active" }, orderBy: { weight: "desc" } });
  return {
    text: projects.map((p) => `${p.short} — ${p.name} — ${p.weight}`).join("\n"),
    byShort: new Map(projects.map((p) => [p.short.toUpperCase(), p.id])),
  };
}

function parseDate(s: string | null | undefined): Date | null {
  if (!s) return null;
  const d = new Date(s);
  return Number.isFinite(d.getTime()) ? d : null;
}

export function taskDataFromParsed(p: ParsedTask, raw: string, byShort: Map<string, number>): Prisma.TaskUncheckedCreateInput {
  const due = parseDate(p.due_at);
  return {
    title: truncate(p.title || raw, 120),
    raw_input: raw,
    project_id: p.project ? byShort.get(p.project.toUpperCase()) ?? null : null,
    // Регулярное дело — шаблон: каждый день порождает задачи на своё время. «Жду ответа» — в ожидание.
    // Уже сделанное — сразу «сделано»: в план не попадает, только в статистику.
    status: p.daily ? "template" : p.done ? "done" : p.waiting ? "waiting" : p.clear ? "active" : "inbox",
    waiting_check_at: p.waiting && !p.daily && !p.done ? new Date(Date.now() + 2 * 86400_000) : null,
    recur: p.daily ? "daily" : null,
    recur_times: p.daily ? parseTimes(p.times).join(",") : null,
    unit_title: p.daily && p.unit_title ? truncate(p.unit_title, 80) : null,
    due_at: p.daily || p.done ? null : due,
    due_kind: !p.daily && !p.done && due ? p.due_kind ?? "soft" : null,
    earliest_start_at: parseDate(p.earliest_start_at),
    estimate_min: p.estimate_min && p.estimate_min > 0 ? Math.min(p.estimate_min, 24 * 60) : null,
    energy: p.energy,
    context: p.context ?? "any",
  };
}

const asIs = (text: string, clear = true): ParsedTask => ({
  title: truncate(text.replace(/\s+/g, " "), 60), project: null, due_at: null, due_kind: null, earliest_start_at: null,
  estimate_min: null, energy: null, context: "any", clear, waiting: false, daily: false, times: [], unit_title: null,
  done: false, spent_min: null, done_at: null,
});

type WithoutLogged<T> = T extends unknown ? Omit<T, "logged"> : never;

/** Уже сделанное дело в статистике: когда закончено и сколько заняло */
export interface Logged { task_id: number; min: number | null; at: Date }
const spentMin = (m: number | null | undefined) => (m && m > 0 ? Math.min(Math.round(m), 720) : null);
/** Момент окончания: названный, но не в будущем; не назван — сейчас */
function doneMoment(iso: string | null | undefined, now: Date): Date {
  const d = parseDate(iso);
  return d && d.getTime() <= now.getTime() ? d : now;
}

/** Быстрые намерения без LLM: короткие явные фразы */
export function quickIntent(text: string): "now" | "list" | null {
  const t = text.trim().toLowerCase().replace(/[?!.…]+$/g, "");
  if (/^(что|чем)( мне)? (сейчас|теперь|дальше|делать|заняться)( сейчас| дальше)?$|^что дальше$|^сейчас$/.test(t)) return "now";
  if (/^(покажи |список |мои )?(задачи|список задач|все задачи)$/.test(t)) return "list";
  return null;
}

// ---------- Ядро ----------

export type CaptureResult =
  | { intent: "now" | "list"; ids: number[] }
  | { intent: "add"; ids: number[]; tasks: TaskWithProject[]; facts: number; note?: string; logged: Logged[] }
  | { intent: "update"; ids: number[]; tasks: TaskWithProject[]; reply: string; created: TaskWithProject[]; logged: Logged[] }
  | { intent: "done" | "drop"; ids: number[]; titles: Array<{ id: number; title: string }>; created: TaskWithProject[]; logged: Logged[] }
  | { intent: "chat"; ids: number[]; reply: string };

/** ИИ недоступен (лимит, сбой) — повторный разбор записи откладывается */
export class AiUnavailable extends Error {}

export interface CaptureOpts {
  transcript?: boolean;
  focusTaskId?: number | null;
  /** Повторный разбор записи, сохранённой без ИИ: момент записи (от него считаются «завтра», «через час») */
  at?: Date;
  /** …и задача «как есть», которую заменяют разобранные дела */
  replaceTaskId?: number | null;
}

/**
 * Любой текст — добавление задач, если явно не подразумевается другое
 * (уточнение, сделал, удали, что сейчас, список, болтовня).
 * Без ИИ (лимит подписки, сбой) текст сохраняется одной задачей как есть и встаёт в очередь на разбор (src/aiBacklog.ts).
 */
export async function captureCore(text: string, opts: CaptureOpts = {}): Promise<CaptureResult> {
  const replaceId = opts.replaceTaskId ?? null;
  const quick = opts.transcript || replaceId ? null : quickIntent(text);
  if (quick) return { intent: quick, ids: [] };

  const s = await getSettings();
  const now = opts.at ?? new Date();
  const { text: projText, byShort } = await projectsCtx();
  const current = await prisma.task.findMany({
    where: { status: { in: ["active", "waiting", "inbox"] } }, orderBy: { id: "desc" }, take: 80, select: { id: true, title: true },
  });
  if (replaceId) current.splice(0, current.length, ...current.filter((t) => t.id !== replaceId));
  const known = new Set(current.map((t) => t.id));
  // Задача на экране «Сейчас» (или в фокусе) — уточнения по умолчанию относятся к ней
  const focus = opts.focusTaskId ? await prisma.task.findUnique({ where: { id: opts.focusTaskId }, include: { project: true } }) : null;
  if (focus) known.add(focus.id);
  const focusText = focus
    ? `#${focus.id} «${focus.title}»${focus.project ? ` (${focus.project.short})` : ""}, оценка ${focus.estimate_min ?? "?"} мин` +
      `${focus.due_at ? `, срок ${isoLocal(focus.due_at, s.tz)} (${focus.due_kind === "hard" ? "жёсткий" : "мягкий"})` : ", без срока"}`
    : undefined;

  const aiOn = llmEnabled();
  let parsed = aiOn
    ? await parseTasks(text, {
        now: isoLocal(now, s.tz), weekday: weekdayRu(now, s.tz), tz: s.tz, projects: projText,
        current: current.map((t) => `${t.id} — ${t.title}`).join("\n"),
        context: ((await getContext())?.text ?? "").slice(0, 12000),
        focus: focusText,
      })
    : null;

  let note: string | undefined;
  let backlog = false;
  if (!parsed) {
    if (replaceId) throw new AiUnavailable();
    // Без LLM — одна активная задача как есть, ничего не теряем. ИИ подключён, но на паузе (лимит) или не ответил —
    // запись разберётся позже, когда он снова заработает.
    const wait = aiLimitedUntil();
    backlog = wait !== null || aiOn;
    note = wait ? `Лимит ИИ исчерпан — сохранил как есть, разберу после ${hhmm(wait, s.tz)}`
      : aiOn ? "ИИ не ответил — сохранил как есть, разберу чуть позже" : "LLM не подключена — сохранил текст как есть";
    parsed = { intent: "add", target_task_ids: [], tasks: [asIs(text)], facts: [], reply: null, spent_min: null, done_at: null };
  }
  const source = opts.transcript ? "voice" : "text";

  if (parsed.intent === "now" || parsed.intent === "list") {
    if (parsed.facts.length) await saveFacts(parsed.facts, source);
    return { intent: parsed.intent, ids: [] };
  }

  // Правка / готово / удалить — и в том же сообщении могут быть новые дела, всплывшие по ходу
  let handled: WithoutLogged<Extract<CaptureResult, { intent: "update" | "done" | "drop" }>> | null = null;
  const logged: Logged[] = [];
  if (parsed.intent === "update") {
    const ids = parsed.target_task_ids.filter((id) => known.has(id));
    if (ids.length) {
      const r = await editCore(ids, text);
      if (r.ok) handled = { intent: "update", ids, tasks: r.tasks, reply: r.reply, created: [] };
    }
    if (!handled && parsed.tasks.length === 0) parsed.tasks = [asIs(text)]; // не поняли, что уточняется, — не теряем
  }
  if (parsed.intent === "done" || parsed.intent === "drop") {
    const ids = parsed.target_task_ids.filter((id) => known.has(id));
    if (ids.length) {
      const titles: Array<{ id: number; title: string }> = [];
      // «Сделал КП, ушёл час» — названное время идёт в статистику (для одной задачи; для нескольких не делим)
      const min = parsed.intent === "done" && ids.length === 1 ? spentMin(parsed.spent_min) : null;
      const at = min ? doneMoment(parsed.done_at, now) : now;
      for (const id of ids) {
        const t = await prisma.task.findUniqueOrThrow({ where: { id }, select: { recur: true, title: true } });
        await prisma.task.update({ where: { id }, data: parsed.intent === "done" ? completionData(t, now, s.tz, s.morning) : { status: "dropped" } });
        await prisma.event.create({
          data: { type: parsed.intent === "done" ? "completed" : "edited", task_id: id, reason: `${source}:${parsed.intent}`, ...(min ? { actual_min: min, ts: at } : {}) },
        });
        if (min) logged.push({ task_id: id, min, at });
        titles.push({ id, title: t.title });
      }
      markContextDirty();
      scheduleRecompute(`text:${parsed.intent}`);
      handled = { intent: parsed.intent, ids, titles, created: [] };
    } else if (parsed.tasks.length === 0) parsed.tasks = [asIs(text, false)]; // не нашли задачу — это новая
  }

  if (!handled && parsed.tasks.length === 0) {
    if (parsed.facts.length) await saveFacts(parsed.facts, source);
    return { intent: "chat", ids: [], reply: parsed.reply ?? "Не нашёл здесь задач. Напиши, что нужно сделать." };
  }

  // Повторный разбор: запись оказалась правкой / «сделал» / «удали» — задача «как есть» больше не нужна
  if (handled && replaceId && !parsed.tasks.length) {
    await prisma.task.update({ where: { id: replaceId }, data: { status: "dropped" } });
    await prisma.event.create({ data: { type: "edited", task_id: replaceId, reason: "ai:backlog-merged" } });
  }

  const created = parsed.tasks.length
    ? await prisma.$transaction(async (tx) => {
        const out: TaskWithProject[] = [];
        for (const [i, p] of parsed!.tasks.entries()) {
          const data = taskDataFromParsed(p, text, byShort);
          // Повторный разбор: первое дело встаёт на место задачи «как есть» (тот же id), остальные — новые
          const t = i === 0 && replaceId
            ? await tx.task.update({ where: { id: replaceId }, data: data as Prisma.TaskUncheckedUpdateInput, include: { project: true } })
            : await tx.task.create({ data, include: { project: true } });
          await tx.event.create({ data: i === 0 && replaceId ? { type: "edited", task_id: t.id, reason: "ai:backlog" } : { type: "captured", task_id: t.id, reason: source } });
          if (t.status === "done") {
            // Сделанное вне плана — сессия в статистике: закончил в done_at, работал spent_min
            const at = doneMoment(p.done_at, now), min = spentMin(p.spent_min) ?? spentMin(p.estimate_min);
            await tx.event.create({ data: { type: "completed", task_id: t.id, reason: `${source}:manual`, ts: at, actual_min: min } });
            logged.push({ task_id: t.id, min, at });
          }
          out.push(t);
        }
        return out;
      })
    : [];
  const facts = await saveFacts(parsed.facts, source);
  if (created.some((t) => t.status === "template")) {
    markTemplatesDirty();
    await ensureDailyInstances(new Date(), true); // повторы на сегодня появляются сразу
  }
  if (created.length) scheduleRecompute("capture");
  if (backlog && created[0]) {
    await addToBacklog({ task_id: created[0].id, title: created[0].title, text: text.slice(0, 4000), at: now.toISOString(), voice: !!opts.transcript, tries: 0 });
  }
  log.info({ tag: "capture", intent: handled?.intent ?? "add", tasks: created.length, facts, ...(replaceId ? { backlog: replaceId } : {}) }, "captured");
  if (logged.length) markContextDirty();
  if (handled) return { ...handled, created, logged } as CaptureResult;
  return { intent: "add", ids: created.map((t) => t.id), tasks: created, facts, note, logged };
}

async function saveFacts(facts: Array<{ text: string; sensitive: boolean }>, source: string): Promise<number> {
  if (!facts.length) return 0;
  await prisma.fact.createMany({ data: facts.map((f) => ({ text: f.text, sensitive: f.sensitive, source })) });
  markContextDirty();
  return facts.length;
}

/** Правка задач по тексту через LLM */
export async function editCore(taskIds: number[], text: string): Promise<{ ok: true; tasks: TaskWithProject[]; reply: string } | { ok: false; reason: string }> {
  const tasks = await prisma.task.findMany({ where: { id: { in: taskIds } }, include: { project: true }, orderBy: { id: "asc" } });
  if (tasks.length === 0) return { ok: false, reason: "Задача не найдена." };
  if (!llmEnabled()) return { ok: false, reason: "Правка текстом работает через LLM, а она не подключена." };
  const s = await getSettings();
  const now = new Date();
  const { text: projText, byShort } = await projectsCtx();
  const tasksJson = JSON.stringify(tasks.map((t) => ({
    task_id: t.id, title: t.title, project: t.project?.short ?? null, due_at: t.due_at ? isoLocal(t.due_at, s.tz) : null,
    due_kind: t.due_kind, estimate_min: t.estimate_min, energy: t.energy, context: t.context, status: t.status,
  })));
  const res = await patchTasks(text, tasksJson, { now: isoLocal(now, s.tz), weekday: weekdayRu(now, s.tz), projects: projText });
  if (!res) return { ok: false, reason: "Не получилось разобрать правку. Попробуй переформулировать." };
  const ids = new Set(tasks.map((t) => t.id));
  for (const p of res.patches) {
    if (!ids.has(p.task_id)) continue;
    const data: Prisma.TaskUncheckedUpdateInput = {};
    if (p.title) data.title = truncate(p.title, 120);
    if (p.project) data.project_id = byShort.get(p.project.toUpperCase()) ?? undefined;
    if (p.clear_due) { data.due_at = null; data.due_kind = null; }
    else if (p.due_at && parseDate(p.due_at)) { data.due_at = parseDate(p.due_at); data.due_kind = p.due_kind ?? "soft"; }
    else if (p.due_kind) data.due_kind = p.due_kind;
    if (p.estimate_min) data.estimate_min = p.estimate_min;
    if (p.energy) data.energy = p.energy;
    if (p.context) data.context = p.context;
    if (p.status) data.status = p.status;
    const tpl = tasks.find((t) => t.id === p.task_id)?.status === "template";
    if (tpl) {
      if (p.times?.length) data.recur_times = parseTimes(p.times).join(",");
      if (p.unit_title) data.unit_title = truncate(p.unit_title, 80);
      if (p.status === "done") data.status = "template"; // шаблон «сделать» нельзя — он регулярный
      delete data.due_at; delete data.due_kind;
    }
    await prisma.task.update({ where: { id: p.task_id }, data });
    if (tpl && p.status === "dropped") {
      await prisma.task.updateMany({ where: { parent_id: p.task_id, instance_date: { not: null }, status: "active" }, data: { status: "dropped" } });
    } else if (tpl && (p.times?.length || p.unit_title || p.estimate_min || p.title)) await regenerateToday(p.task_id);
    await prisma.event.create({ data: { type: "edited", task_id: p.task_id, free_text: text.slice(0, 500) } });
  }
  markContextDirty();
  scheduleRecompute("edit");
  const updated = await prisma.task.findMany({ where: { id: { in: [...ids] } }, include: { project: true }, orderBy: { id: "asc" } });
  return { ok: true, tasks: updated, reply: res.reply };
}

// ---------- Telegram ----------

export type CaptureOutcome = { intent: Intent; ids: number[] };

/** Захват в чате: ядро + карточки. now/list возвращаются вызывающему коду. */
export async function captureText(chatId: number, text: string, opts: { replyTo?: number; transcript?: boolean; focusTaskId?: number | null } = {}): Promise<CaptureOutcome> {
  const r = await captureCore(text, opts);
  const s = await getSettings();
  const heard = opts.transcript ? `🎙 _«${md(text.length > 300 ? text.slice(0, 299) + "…" : text)}»_\n\n` : "";
  switch (r.intent) {
    case "now":
    case "list":
      break;
    case "chat":
      await tg.sendRich(chatId, heard + md(r.reply), { reply_to: opts.replyTo });
      break;
    case "done":
    case "drop": {
      const titles = r.titles.map((t) => `**${md(t.title)}** \`#${t.id}\``).join("\n");
      await tg.sendRich(chatId, `${heard}${r.intent === "done" ? "✅ Отметил сделанным:" : "🗑 Удалил:"}\n${titles}`, { reply_to: opts.replyTo });
      break;
    }
    case "update": {
      const card = captureCard(r.tasks, new Date(), s.tz, { heading: `✏️ **Поправил:** ${md(r.reply)}` });
      const msg = await tg.sendRich(chatId, card.markdown, { reply_markup: card.keyboard, reply_to: opts.replyTo });
      await prisma.task.updateMany({ where: { id: { in: r.ids } }, data: { card_message_id: msg.message_id } });
      break;
    }
    case "add": {
      const card = captureCard(r.tasks, new Date(), s.tz, { transcript: opts.transcript ? text : undefined, facts: r.facts, note: r.note });
      const msg = await tg.sendRich(chatId, card.markdown, { reply_markup: card.keyboard, reply_to: opts.replyTo });
      await prisma.task.updateMany({ where: { id: { in: r.ids } }, data: { card_message_id: msg.message_id } });
      break;
    }
  }
  // Новые дела, пришедшие вместе с правкой или «сделал»
  if ((r.intent === "update" || r.intent === "done" || r.intent === "drop") && r.created.length) {
    const card = captureCard(r.created, new Date(), s.tz);
    const msg = await tg.sendRich(chatId, card.markdown, { reply_markup: card.keyboard });
    await prisma.task.updateMany({ where: { id: { in: r.created.map((t) => t.id) } }, data: { card_message_id: msg.message_id } });
  }
  return { intent: r.intent, ids: r.ids };
}

/** Правка ответом на карточку. false — это не карточка задач. */
export async function editByReply(chatId: number, replyToId: number, text: string, messageId: number): Promise<boolean> {
  const tasks = await prisma.task.findMany({ where: { card_message_id: replyToId }, select: { id: true } });
  if (tasks.length === 0) return false;
  const r = await editCore(tasks.map((t) => t.id), text);
  if (!r.ok) {
    await tg.sendRich(chatId, md(r.reason), { reply_to: messageId });
    return true;
  }
  const s = await getSettings();
  const card = captureCard(r.tasks, new Date(), s.tz);
  await tg.editRich(chatId, replyToId, card.markdown, card.keyboard);
  await tg.sendRich(chatId, `✏️ ${md(r.reply)}`, { reply_to: messageId });
  return true;
}
