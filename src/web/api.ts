// Веб-приложение: статика и JSON API под секретным путём https://домен/<WEB_SECRET>/…
// Без логина: секрет в пути и есть доступ. Ничего не индексируется, Referer не уходит наружу.
import { DayOffError, daysOff, daysOffView, isDayOff, setDayOff, setWeekMax } from "../dayoff.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import { readFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as z from "zod/v4";
import { config } from "../config.js";
import { prisma, unscoped } from "../db.js";
import { OWNER_USER_ID, runAs } from "../user.js";
import type { User } from "../db.js";
import {
  clientIp, createInstallToken, deleteAccount, endSession, isHttps, pollLogin, rateLimited, redeemInstallToken, sameOrigin,
  sessionCookie, sessionUser, startLogin,
} from "../auth.js";
import { serveSite } from "./site.js";
import { AnswersSchema, DraftSchema, INTERVIEW, analyzeImport, analyzeInterview, applyDraft, chatgptPrompt } from "../intro.js";
import { cancelChatgptLogin, connectApiKey, disconnectAi, loginView, refreshAiFlag, startChatgptLogin, completeChatgptLogin, userAiKind, userAiStatus } from "../llm/userCodex.js";
import { cryptoReady } from "../crypto.js";
import { getKey, getSettings, setKey, updateSettings, type NowState, type Onboarding, type Running, type Shelved, type WebNow, type Work } from "../settings.js";
import { commitAction, parseCode, snoozeUntil } from "../bot/actions.js";
import { getRecommendation, recompute, scheduleRecompute } from "../planner/service.js";
import { focusCard, type CardData } from "../widget/card.js";
import { modeOf } from "../bot/present.js";
import { captureCore, editCore, type CaptureResult, type TaskWithProject } from "../bot/capture.js";
import { completionData } from "../tasks.js";
import { classTitles } from "../bot/commands.js";
import { classShort } from "../calendar/window.js";
import { homeKey, localDay, markKey } from "../calendar/schedules.js";
import { deleteSchedule, markDay, MarkInput, saveSchedule, SchedError, SchedInput, schedulesView } from "../calendar/scheduleService.js";
import { dayData } from "../morning.js";
import { canWriteDoc, curateContext, getContext, markContextDirty, setContext } from "../context.js";
import { transcribe, voiceEnabled } from "../llm/transcribe.js";
import { aiLimitedUntil, llmEnabled, probeAiLimit } from "../llm/llm.js";
import { backlogSize, backlogTick } from "../aiBacklog.js";
import { decomposeTask } from "../llm/prompts.js";
import { parseTimes } from "../recur.js";
import { addSub, notify, pushEnabled, removeSub, subs } from "../push.js";
import { estimate, score, truncate } from "../planner/core.js";
import { loadActiveTasks, loadState } from "../planner/load.js";
import { isoLocal, startOfDay } from "../time.js";
import { pinDay, resetPlan, weekPlan } from "../planner/week.js";
import { dayKey } from "../planner/core.js";
import type { PTask } from "../planner/types.js";
import { log } from "../log.js";
import { Prisma } from "../generated/prisma/client.js";
import { cheer, estimateRatio, FIN_TYPES, GOAL_CUSTOM, GOAL_OPTIONS, RESULT, streaks, validGoal, weekStats, WORK_REASON } from "../stats.js";

// ---------- Статика ----------

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), "public");
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".webmanifest": "application/manifest+json", ".png": "image/png", ".svg": "image/svg+xml; charset=utf-8",
};
const files = new Map<string, { body: Buffer; type: string; etag: string }>();
const sha = (b: Buffer | string) => createHash("sha1").update(b).digest("hex").slice(0, 12);
let appVersion = ""; // «js.css» — отдаётся с каждым ответом API: открытое приложение узнаёт, что вышла новая версия
function loadPublic(): void {
  for (const f of readdirSync(PUBLIC)) {
    const body = readFileSync(path.join(PUBLIC, f));
    files.set(f, { body, type: TYPES[path.extname(f)] ?? "application/octet-stream", etag: `"${sha(body)}"` });
  }
  // Версия ресурсов по содержимому: после деплоя iPhone сразу берёт новые app.css / app.js
  const index = files.get("index.html")!;
  const html = index.body.toString("utf8").replace(/(href|src)="(app\.(?:css|js))"/g, (_m, attr, f) => `${attr}="${f}?v=${sha(files.get(f)!.body)}"`);
  files.set("index.html", { ...index, body: Buffer.from(html), etag: `"${sha(html)}"` });
  appVersion = `${sha(files.get("app.js")!.body)}.${sha(files.get("app.css")!.body)}`;
}
loadPublic();
const DEV = process.env.NODE_ENV !== "production";

const SEC_HEADERS = {
  "X-Robots-Tag": "noindex, nofollow",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
};

function send(res: ServerResponse, code: number, body: string | Buffer, type: string, extra: Record<string, string> = {}) {
  res.writeHead(code, { "Content-Type": type, ...SEC_HEADERS, ...extra });
  res.end(body);
}
const json = (res: ServerResponse, code: number, obj: unknown) =>
  send(res, code, JSON.stringify(obj), "application/json; charset=utf-8", { "Cache-Control": "no-store", "X-App-V": appVersion });

async function body(req: IncomingMessage, limit: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > limit) throw new HttpError(413, "слишком большой запрос");
    chunks.push(c as Buffer);
  }
  return Buffer.concat(chunks);
}

class HttpError extends Error {
  constructor(public code: number, msg: string) { super(msg); }
}

async function jsonBody<S extends z.ZodType>(req: IncomingMessage, schema: S): Promise<z.infer<S>> {
  let raw: unknown;
  try { raw = JSON.parse((await body(req, 100_000)).toString("utf8") || "{}"); } catch { throw new HttpError(400, "невалидный JSON"); }
  const r = schema.safeParse(raw);
  if (!r.success) throw new HttpError(400, "неверные данные");
  return r.data;
}

// ---------- Сериализация ----------

function taskOut(t: TaskWithProject) {
  return {
    id: t.id, title: t.title, status: t.status, project: t.project?.short ?? null,
    due_at: t.due_at?.toISOString() ?? null, due_kind: t.due_kind, estimate_min: t.estimate_min,
    energy: t.energy, context: t.context, recur: t.recur, plan_date: t.plan_date,
    snoozed_until: t.snoozed_until && t.snoozed_until > new Date() ? t.snoozed_until.toISOString() : null,
    waiting_check_at: t.waiting_check_at?.toISOString() ?? null,
    times: t.status === "template" ? parseTimes(t.recur_times) : null, unit_title: t.unit_title,
    slot: t.instance_date ? 1 : 0, parent_id: t.parent_id,
  };
}

// ---------- «Сейчас» ----------

const FRESH_MS = 10 * 60000;
const SHELF_TTL_S = 12 * 3600; // забытая на паузе задача через 12 часов записывается в статистику как «частично»
const unix = () => Math.floor(Date.now() / 1000);

/** Задача на паузе для экрана: id, название, проект, оценка, отработано секунд, когда поставлена на паузу */
interface ShelfOut { id: number; ti: string; p: string | null; min: number; worked: number; at: number }
/** Задача, идущая параллельно: s — начало за вычетом пауз (unix) */
interface ParOut { id: number; ti: string; p: string | null; min: number; s: number }
/** «Я работаю»: s — начало за вычетом пауз (unix), since — когда нажал, p — на паузе с (unix) */
interface WorkOut { s: number; since: number; p: number | null }
type NowOut = WebNow & { shelf: ShelfOut[]; par: ParOut[]; work: WorkOut | null; off: boolean; ai_wait: string | null; ai_backlog: number };

const getShelf = async (): Promise<Shelved[]> => (await getKey("now_shelf", [])) ?? [];
const getPar = async (): Promise<Running[]> => (await getKey("now_parallel", [])) ?? [];

/** Карточка для экрана — вместе с задачами на паузе и идущими параллельно */
async function withShelf(st: WebNow): Promise<NowOut> {
  const [shelf, par, s, work] = await Promise.all([getShelf(), getPar(), getSettings(), getKey("now_work", null)]);
  return {
    ...st,
    off: await isDayOff(new Date(), s.tz), // сегодня выходной — экран «Сейчас» спокойный
    // ИИ на паузе до обновления лимита подписки; сколько записей ждут разбора
    ai_wait: aiLimitedUntil()?.toISOString() ?? null,
    ai_backlog: await backlogSize(),
    shelf: shelf.map((x) => ({ id: x.task_id, ti: x.title, p: x.project, min: x.min, worked: x.worked, at: x.paused_at })),
    par: par.map((x) => ({ id: x.task_id, ti: x.title, p: x.project, min: x.min, s: x.started_at })),
    work: work ? { s: work.started_at, since: work.since, p: work.paused_at ?? null } : null,
  };
}

async function saveNow(st: WebNow): Promise<NowOut> {
  const clean: WebNow & { shelf?: unknown; par?: unknown; work?: unknown; off?: unknown; ai_wait?: unknown; ai_backlog?: unknown } = { ...st };
  delete clean.shelf;
  delete clean.par;
  delete clean.work;
  delete clean.off;
  delete clean.ai_wait;
  delete clean.ai_backlog;
  await setKey("now_web", clean);
  return withShelf(clean);
}

function fromRec(recId: number, card: CardData): WebNow {
  return { mode: modeOf(card), rec_id: recId, task_id: card.t?.id ?? null, started_at: card.s, card, at: new Date().toISOString() };
}

/** Пока идёт «Я работаю», карточка не нужна: экран занят таймером работы, задачу не подбираем и «показано» не пишем */
const IDLE_NOW: WebNow = { mode: "empty", rec_id: null, task_id: null, card: { v: 1, m: "empty" }, at: new Date(0).toISOString() };

async function currentNow(force = false): Promise<NowOut> {
  await cleanBusy();
  const st = await getKey("now_web", null);
  if (await getKey("now_work", null)) return withShelf(st && st.mode !== "focus" ? st : IDLE_NOW);
  if (st) {
    const t = st.task_id ? await prisma.task.findUnique({ where: { id: st.task_id }, select: { status: true, snoozed_until: true } }) : null;
    const taskOk = !st.task_id || (t?.status === "active" && !(t.snoozed_until && t.snoozed_until > new Date()));
    // Идущий таймер не сбрасывается ни пересчётом, ни ↻ — только кнопками фокуса
    if (st.mode === "focus" && taskOk && !st.paused_at) return withShelf(st);
    // Пауза старого вида (таймер стоял на месте) — задача уходит в «На паузе»
    if (st.mode === "focus" && taskOk) await shelve(st);
    // Задачу закрыли где-то ещё (бот, список) — отработанное время всё равно в статистику
    else if (st.mode === "focus") await settleFocus(st, "focus:lost");
    else if (!force && taskOk && Date.now() - Date.parse(st.at) < FRESH_MS && !(await busyIds()).has(st.task_id ?? 0)) return withShelf(st);
  }
  // ↻ — честный пересчёт; иначе свежий фоновый кэш, если есть
  const r = force ? await recompute("web:refresh", { fast: true }) : await getRecommendation("web");
  await prisma.event.create({ data: { type: "now_opened", reason: "web" } });
  if (r.card.t) await prisma.event.create({ data: { type: "shown", task_id: r.card.t.id, recommendation_id: r.recId } });
  return saveNow(fromRec(r.recId, r.card));
}

/** Начало работы за вычетом паузы: «сейчас − начало» = отработанное время, на паузе оно не растёт */
function workStart(st: WebNow): number | undefined {
  if (!st.started_at) return undefined;
  return st.paused_at ? st.started_at + Math.max(0, unix() - st.paused_at) : st.started_at;
}

/** Идущий таймер — в «На паузе»: отработанное сохраняется, к задаче можно вернуться */
async function shelve(st: WebNow): Promise<void> {
  if (st.mode !== "focus" || !st.task_id || !st.started_at) return;
  const card = st.card as CardData;
  const at = st.paused_at ?? unix();
  const item: Shelved = {
    task_id: st.task_id, rec_id: st.rec_id, title: card?.t?.ti ?? "Задача", project: card?.t?.p ?? null,
    min: card?.t?.min ?? 30, worked: Math.max(0, at - st.started_at), paused_at: at,
  };
  await setKey("now_shelf", [item, ...(await getShelf()).filter((x) => x.task_id !== st.task_id)]);
  await prisma.event.create({ data: { type: "paused", task_id: st.task_id, recommendation_id: st.rec_id, reason: "web" } });
}

/** Задачи на паузе и идущие параллельно — их карточка не предлагает */
const busyIds = async () => new Set([...(await getShelf()), ...(await getPar())].map((x) => x.task_id));

/** Задача с экрана как идущая параллельно: таймер не останавливается */
function runningOf(st: WebNow): Running | null {
  if (st.mode !== "focus" || !st.task_id || !st.started_at) return null;
  const card = st.card as CardData;
  return { task_id: st.task_id, rec_id: st.rec_id, title: card?.t?.ti ?? "Задача", project: card?.t?.p ?? null, min: card?.t?.min ?? 30, started_at: workStart(st)! };
}

/** Идущая на экране задача уходит «в фон» и продолжает идти */
async function toParallel(st: WebNow): Promise<void> {
  const x = runningOf(st);
  if (x) await setKey("now_parallel", [x, ...(await getPar()).filter((y) => y.task_id !== x.task_id)]);
}

/** «Параллельно»: задача на экране продолжает идти, на экране — карточка, чтобы взять ещё одну */
async function asideFocus() {
  const st = await currentNow();
  if (st.mode !== "focus" || !st.started_at) return { ok: false, error: "таймер не идёт", now: st };
  await toParallel(st);
  const r = await recompute("web:aside", { fast: true });
  if (r.card.t) await prisma.event.create({ data: { type: "shown", task_id: r.card.t.id, recommendation_id: r.recId } });
  return { ok: true, now: await saveNow(fromRec(r.recId, r.card)) };
}

/** Открыть на экране задачу, идущую параллельно; та, что была на экране, тоже идёт дальше */
async function frontTask(id: number) {
  await cleanBusy();
  const par = await getPar(), x = par.find((y) => y.task_id === id);
  if (!x) return { ok: false, error: "эта задача уже не идёт", now: await currentNow() };
  const t = await prisma.task.findUniqueOrThrow({ where: { id }, include: { project: true } });
  const st = await getKey("now_web", null);
  const cur = st && st.task_id !== id ? runningOf(st) : null;
  await setKey("now_parallel", [...(cur ? [cur] : []), ...par.filter((y) => y.task_id !== id)]);
  const card = focusCard(t.id, t.title, t.project?.short ?? null, x.min, x.started_at);
  return { ok: true, now: await saveNow({ mode: "focus", rec_id: x.rec_id, task_id: id, started_at: x.started_at, card, at: new Date().toISOString() }) };
}

/** Пауза задачи, идущей параллельно: уходит в «На паузе», экран не меняется */
async function pauseParallel(id: number) {
  const par = await getPar(), x = par.find((y) => y.task_id === id);
  if (!x) return { ok: false, error: "эта задача уже не идёт", now: await currentNow() };
  const t = unix();
  const item: Shelved = { task_id: x.task_id, rec_id: x.rec_id, title: x.title, project: x.project, min: x.min, worked: Math.max(0, t - x.started_at), paused_at: t };
  await setKey("now_parallel", par.filter((y) => y.task_id !== id));
  await setKey("now_shelf", [item, ...(await getShelf()).filter((y) => y.task_id !== id)]);
  await prisma.event.create({ data: { type: "paused", task_id: id, recommendation_id: x.rec_id, reason: "web:parallel" } });
  return { ok: true, now: await currentNow() };
}

const FIN_LABEL = { done: "Готово", part: "Частично", stuck: "Застрял", abort: "Прервано" } as const;

/** «Готово» и другие итоги по задаче, идущей параллельно: время записано, экран не меняется */
async function finParallel(a: { kind: "fin"; taskId: number; result: keyof typeof FIN_LABEL }, key: string, x: Running) {
  const ns: NowState = { message_id: 0, classic: false, mode: "focus", rec_id: x.rec_id, task_id: x.task_id, started_at: x.started_at };
  const res = await commitAction(a, `web:${key}`, ns);
  if (!res.ok) return { ok: false, error: res.err, now: await currentNow() };
  await setKey("now_parallel", (await getPar()).filter((y) => y.task_id !== x.task_id));
  if (!res.duplicate) scheduleRecompute("web:fin-parallel");
  const ch = res.actualMin ? await cheer(x.task_id, res.actualMin).catch(() => null) : null;
  return { ok: true, now: await currentNow(), cheer: ch, prev: res.actualMin ? `${FIN_LABEL[a.result]} · ${res.actualMin} мин` : FIN_LABEL[a.result] };
}

/** «Пауза»: задача уходит в «На паузе» со своим временем, на экране — карточка: продолжить её или начать другую */
async function pauseFocus(on: boolean, id?: number) {
  const st = await currentNow();
  if (!on) return { ok: true, now: st }; // старая кнопка «Продолжить» — теперь у задачи в «На паузе»
  if (id && !(st.mode === "focus" && st.task_id === id)) return pauseParallel(id);
  if (st.mode !== "focus" || !st.started_at) return { ok: false, error: "таймер не идёт", now: st };
  await shelve(st);
  const r = await recompute("web:pause", { fast: true });
  if (r.card.t) await prisma.event.create({ data: { type: "shown", task_id: r.card.t.id, recommendation_id: r.recId } });
  return { ok: true, now: await saveNow(fromRec(r.recId, r.card)) };
}

/** «Продолжить» задачу с паузы: время идёт дальше с того же места, идущая сейчас задача сама встаёт на паузу */
async function resumeTask(id: number) {
  await cleanBusy();
  const item = (await getShelf()).find((x) => x.task_id === id);
  if (!item) return { ok: false, error: "этой задачи нет на паузе", now: await currentNow() };
  const t = await prisma.task.findUniqueOrThrow({ where: { id }, include: { project: true } });
  const st = await getKey("now_web", null);
  if (st?.mode === "focus" && st.task_id !== id) await shelve(st);
  await setKey("now_shelf", (await getShelf()).filter((x) => x.task_id !== id));
  if (t.snoozed_until) await prisma.task.update({ where: { id }, data: { snoozed_until: null } });
  await prisma.event.create({ data: { type: "resumed", task_id: id, recommendation_id: item.rec_id, reason: "web" } });
  const start = unix() - item.worked;
  const card = focusCard(t.id, t.title, t.project?.short ?? null, item.min, start);
  return { ok: true, now: await saveNow({ mode: "focus", rec_id: item.rec_id, task_id: id, started_at: start, card, at: new Date().toISOString() }) };
}

const OwnTask = z.object({
  title: z.string().trim().min(1).max(300),
  project: z.string().max(20).nullable().optional(),
  estimate_min: z.number().int().min(5).max(480).nullable().optional(),
  parallel: z.boolean().optional(), // идущая задача не встаёт на паузу, а идёт дальше
  key: z.string().min(6).max(64),
  skip: z.number().int().positive().optional(), // «есть дело важнее»: задача с карточки, вместо которой начато своё дело
});

/** «+»: своё дело прямо сейчас — задача создаётся, таймер идёт сразу; идущая задача встаёт на паузу или идёт параллельно */
async function startOwn(b: z.infer<typeof OwnTask>) {
  const project = b.project ? await prisma.project.findFirst({ where: { short: b.project } }) : null;
  if (b.project && !project) throw new HttpError(400, "нет такого проекта");
  let t: TaskWithProject;
  try {
    t = await prisma.$transaction(async (tx) => {
      const c = await tx.task.create({
        data: { title: truncate(b.title, 120), raw_input: b.title, project_id: project?.id ?? null, status: "active", estimate_min: b.estimate_min ?? null },
        include: { project: true },
      });
      await tx.event.create({ data: { type: "captured", task_id: c.id, reason: "web:own", idempotency_key: `own:${b.key}` } });
      return c;
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return { ok: true, task: null, now: await currentNow() }; // двойное нажатие
    throw e;
  }
  const st = await getKey("now_web", null);
  if (st?.mode === "focus") await (b.parallel ? toParallel(st) : shelve(st));
  // Своё дело вместо показанного «важнее» — показанная уходит в кулдаун, как при выборе из списка
  if (b.skip && st?.mode !== "focus" && st?.task_id === b.skip) {
    await prisma.event.create({ data: { type: "rejected", reason: "priority", free_text: `pick:${t.id}`, task_id: b.skip, recommendation_id: st.rec_id } });
  }
  await prisma.event.create({ data: { type: "started", task_id: t.id, reason: "web:own" } });
  const s = unix();
  const card = focusCard(t.id, t.title, t.project?.short ?? null, b.estimate_min ?? 30, s);
  markContextDirty();
  scheduleRecompute("web:own");
  return { ok: true, task: taskOut(t), now: await saveNow({ mode: "focus", rec_id: null, task_id: t.id, started_at: s, card, at: new Date().toISOString() }) };
}

/**
 * Время работы по задаче, закрытой не кнопкой фокуса (словами «всё, готово», из списка, задача пропала, забыта на паузе),
 * всё равно записывается: дописывается в её «Готово» или отдельной сессией. since — начало работы (unix), at — конец.
 */
async function settleWork(w: { task_id: number; rec_id: number | null; since: number; sec: number; at?: Date }, reason: string): Promise<number | null> {
  const min = Math.max(1, Math.round(w.sec / 60));
  const fin = await prisma.event.findFirst({
    where: { task_id: w.task_id, type: { in: FIN_TYPES }, ts: { gte: new Date(w.since * 1000) } }, orderBy: { id: "desc" },
  });
  if (fin?.actual_min) return null; // уже записано кнопкой
  if (fin) {
    await prisma.event.update({ where: { id: fin.id }, data: { actual_min: min } });
    return min;
  }
  const t = await prisma.task.findUnique({ where: { id: w.task_id }, select: { status: true } });
  const type = t?.status === "done" ? "completed" : t?.status === "dropped" ? "aborted" : "partial";
  try {
    await prisma.event.create({
      data: {
        type, task_id: w.task_id, recommendation_id: w.rec_id, reason, actual_min: min, idempotency_key: `settle:${w.task_id}:${w.since}`,
        ...(w.at ? { ts: w.at } : {}),
      },
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return null; // параллельный запрос уже записал
    throw e;
  }
  return min;
}

async function settleFocus(st: WebNow | null, reason: string): Promise<number | null> {
  if (st?.mode !== "focus" || !st.task_id || !st.started_at) return null;
  return settleWork({ task_id: st.task_id, rec_id: st.rec_id, since: st.started_at, sec: unix() - workStart(st)! }, reason);
}

/** Задачи на паузе и идущие параллельно, закрытые где-то ещё, — время в статистику; возвращает записанные минуты */
async function cleanBusy(): Promise<number> {
  return (await cleanShelf()) + (await cleanParallel());
}

/** Параллельная задача закрыта где-то ещё (список, бот, словами) — время до этого момента в статистику */
async function cleanParallel(): Promise<number> {
  const par = await getPar();
  if (!par.length) return 0;
  const status = new Map((await prisma.task.findMany({ where: { id: { in: par.map((x) => x.task_id) } }, select: { id: true, status: true } })).map((t) => [t.id, t.status]));
  const gone = par.filter((x) => status.get(x.task_id) !== "active");
  if (!gone.length) return 0;
  await setKey("now_parallel", par.filter((x) => !gone.includes(x)));
  let settled = 0;
  for (const x of gone) settled += (await settleWork({ task_id: x.task_id, rec_id: x.rec_id, since: x.started_at, sec: unix() - x.started_at }, "parallel:closed")) ?? 0;
  return settled;
}

/** Задачи на паузе, закрытые где-то ещё (список, бот, словами) или забытые на 12 часов, — время в статистику, из «На паузе» долой */
async function cleanShelf(): Promise<number> {
  const shelf = await getShelf();
  if (!shelf.length) return 0;
  const status = new Map((await prisma.task.findMany({ where: { id: { in: shelf.map((x) => x.task_id) } }, select: { id: true, status: true } })).map((t) => [t.id, t.status]));
  const now = unix();
  const gone = shelf.filter((x) => status.get(x.task_id) !== "active" || now - x.paused_at >= SHELF_TTL_S);
  if (!gone.length) return 0;
  await setKey("now_shelf", shelf.filter((x) => !gone.includes(x)));
  let settled = 0;
  for (const x of gone) {
    const reason = status.get(x.task_id) === "active" ? "shelf:expired" : "shelf:closed";
    settled += (await settleWork({ task_id: x.task_id, rec_id: x.rec_id, since: x.paused_at - x.worked, sec: x.worked, at: new Date(x.paused_at * 1000) }, reason)) ?? 0;
  }
  return settled;
}

/** План поменялся — карточку пересчитать, но идущий таймер не трогать */
async function resetNow() {
  const st = await getKey("now_web", null);
  if (st?.mode !== "focus") await setKey("now_web", null);
}

async function nowAction(code: string, key: string) {
  const a = parseCode(code);
  if (!a) throw new HttpError(400, "неизвестное действие");
  const st = await currentNow();
  if (a.kind === "fin" && !(st.mode === "focus" && st.task_id === a.taskId)) {
    const x = (await getPar()).find((y) => y.task_id === a.taskId);
    if (x) return finParallel(a, key, x);
  }
  const ns: NowState = { message_id: 0, classic: false, mode: st.mode, rec_id: st.rec_id, task_id: st.task_id, started_at: workStart(st) };
  const res = await commitAction(a, `web:${key}`, ns);
  if (!res.ok) return { ok: false, error: res.err, now: st };
  if (res.duplicate) return { ok: true, now: st };

  if (a.kind === "go" || a.kind === "pri") {
    // «Есть дело важнее» — сразу в работу выбранная задача
    const id = a.kind === "pri" ? a.pickId : a.taskId;
    const t = await prisma.task.findUniqueOrThrow({ where: { id }, include: { project: true } });
    const shown = st.card as CardData;
    // Задача была на паузе — время продолжается с того же места
    const shelf = await getShelf(), parked = shelf.find((x) => x.task_id === id);
    if (parked) await setKey("now_shelf", shelf.filter((x) => x.task_id !== id));
    const min = parked?.min ?? (shown?.t?.id === id ? shown.t.min : t.estimate_min ?? 30);
    const card = focusCard(t.id, t.title, t.project?.short ?? null, min, unix() - (parked?.worked ?? 0));
    return { ok: true, now: await saveNow({ mode: "focus", rec_id: st.rec_id, task_id: t.id, started_at: card.s, card, at: new Date().toISOString() }) };
  }
  if (a.kind === "why") {
    const rec = st.rec_id ? await prisma.recommendation.findUnique({ where: { id: st.rec_id } }) : null;
    return { ok: true, now: st, why: rec?.why ?? null };
  }
  let prev: string | undefined;
  if (a.kind === "fin") {
    const label = FIN_LABEL[a.result];
    prev = res.actualMin ? `${label} · ${res.actualMin} мин` : label;
    // Параллельно идёт другая задача — она и встаёт на экран, таймер не прерывается
    const par = await getPar();
    if (par.length) {
      const x = par[0];
      await setKey("now_parallel", par.slice(1));
      const t = await prisma.task.findUnique({ where: { id: x.task_id }, include: { project: true } });
      const card = focusCard(x.task_id, t?.title ?? x.title, t?.project?.short ?? x.project, x.min, x.started_at);
      scheduleRecompute("web:fin");
      const ch = await cheer(a.taskId, res.actualMin ?? 0).catch(() => null);
      return { ok: true, prev, cheer: ch, now: await saveNow({ mode: "focus", rec_id: x.rec_id, task_id: x.task_id, started_at: x.started_at, card, at: new Date().toISOString() }) };
    }
  }
  const [r, ch] = await Promise.all([
    recompute(`web:${a.kind}`, { forcedTaskId: a.kind === "alt" ? a.taskId : null, prev, fast: true }),
    a.kind === "fin" ? cheer(a.taskId, res.actualMin ?? 0).catch(() => null) : null,
  ]);
  if (r.card.t) await prisma.event.create({ data: { type: "shown", task_id: r.card.t.id, recommendation_id: r.recId } });
  return { ok: true, now: await saveNow(fromRec(r.recId, r.card)), cheer: ch };
}

/**
 * «Есть дело важнее»: чем заняться вместо показанной задачи. Все активные дела, которые можно начать сейчас,
 * по важности (срок, вес проекта) — без учёта отказов «не сейчас»: человек сам решает, что важнее.
 */
async function nowOptions() {
  const now = new Date();
  const cur = await getKey("now_web", null);
  const shown = cur?.mode === "focus" ? null : cur?.task_id ?? null;
  const busy = new Set([...(await getPar()).map((x) => x.task_id), ...(cur?.mode === "focus" && cur.task_id ? [cur.task_id] : [])]);
  const paused = new Set((await getShelf()).map((x) => x.task_id));
  const st = { ...(await loadState(now)), cooldowns: new Map<number, Date>() };
  const list = (await loadActiveTasks())
    .filter((t) => t.id !== shown && !busy.has(t.id) && t.recur !== "daily" && !t.blocked_reason
      && !(t.earliest_start_at && t.earliest_start_at > now) && !(t.snoozed_until && t.snoozed_until > now))
    .map((t) => ({ t, S: score(t, st, "full").S }))
    .sort((a, b) => b.S - a.S || a.t.id - b.t.id)
    .slice(0, 60);
  return list.map(({ t }) => ({
    id: t.id, title: t.title, project: t.project_short, min: estimate(t), due_at: t.due_at?.toISOString() ?? null, due_kind: t.due_kind,
    regular: !!t.slot, paused: paused.has(t.id),
  }));
}

// ---------- «Я работаю» ----------
// Просто таймер, без задачи: человек делает сразу много всего. В конце отмечает, что успел, — проекты, старые задачи,
// новые дела, — и время делится между ними поровну. Доли пишутся обычными сессиями (цель дня, серии, проекты),
// с общим началом в free_text, чтобы статистика показала их одной работой.

export const WORK_MAX_MIN = 960; // больше 16 часов за раз не бывает — значит, забыли остановить

/** Задачу с экрана и идущие параллельно — на паузу: время уже не их, а общей работы */
async function shelveRunning(): Promise<void> {
  const st = await getKey("now_web", null);
  if (st?.mode === "focus") await shelve(st);
  const par = await getPar();
  if (par.length) {
    const t = unix();
    const items: Shelved[] = par.map((x) => ({ task_id: x.task_id, rec_id: x.rec_id, title: x.title, project: x.project, min: x.min, worked: Math.max(0, t - x.started_at), paused_at: t }));
    await setKey("now_parallel", []);
    await setKey("now_shelf", [...items, ...(await getShelf()).filter((y) => !par.some((x) => x.task_id === y.task_id))]);
    for (const x of par) await prisma.event.create({ data: { type: "paused", task_id: x.task_id, recommendation_id: x.rec_id, reason: "web:work" } });
  }
  await setKey("now_web", null);
}

async function startWork() {
  await cleanBusy();
  if (!(await getKey("now_work", null))) {
    await shelveRunning();
    const t = unix();
    await setKey("now_work", { started_at: t, since: t, paused_at: null });
    await prisma.event.create({ data: { type: "started", reason: WORK_REASON } });
  }
  return { ok: true, now: await currentNow() };
}

async function pauseWork(on: boolean) {
  const w = await getKey("now_work", null);
  if (!w) return { ok: false, error: "таймер работы не идёт", now: await currentNow() };
  const t = unix();
  if (on && !w.paused_at) await setKey("now_work", { ...w, paused_at: t });
  // Продолжить: начало сдвигается вперёд на длину паузы — отработанное не растёт за время паузы
  if (!on && w.paused_at) await setKey("now_work", { ...w, started_at: w.started_at + Math.max(0, t - w.paused_at), paused_at: null });
  return { ok: true, now: await currentNow() };
}

/** «Не записывать»: таймер запущен по ошибке — время никуда не идёт */
async function dropWork() {
  if (await getKey("now_work", null)) {
    await setKey("now_work", null);
    await prisma.event.create({ data: { type: "work_dropped", reason: WORK_REASON } });
  }
  return { ok: true, now: await currentNow() };
}

const workedSec = (w: Work, at = unix()) => Math.max(0, (w.paused_at ?? at) - w.started_at);

/**
 * Что предложить в итоге: сделанное за время работы (отмечено в списке или словами) — сверху,
 * дальше все дела в работе, недавно тронутые первыми. timed — у «Готово» уже есть время: сам не выбирается.
 */
async function workOptions() {
  const w = await getKey("now_work", null);
  const since = new Date((w?.since ?? unix() - 12 * 3600) * 1000);
  const s = await getSettings();
  const today = dayKey(new Date(), s.tz);
  const fins = await prisma.event.findMany({ where: { type: "completed", task_id: { not: null }, ts: { gte: since } }, orderBy: { ts: "desc" } });
  const finIds = [...new Set(fins.map((e) => e.task_id!))];
  const doneTasks = finIds.length ? await prisma.task.findMany({ where: { id: { in: finIds }, status: { not: "template" } }, include: { project: true } }) : [];
  const active = await prisma.task.findMany({
    where: { status: { in: ["active", "inbox", "waiting"] }, id: { notIn: finIds }, OR: [{ instance_date: null }, { instance_date: today }] },
    include: { project: true }, orderBy: [{ updated_at: "desc" }, { id: "desc" }], take: 300,
  });
  const out = (t: TaskWithProject, extra: Record<string, unknown> = {}) => ({
    id: t.id, title: t.title, project: t.project?.short ?? null, status: t.status, regular: !!t.instance_date || t.recur === "daily", ...extra,
  });
  const byId = new Map(doneTasks.map((t) => [t.id, t]));
  return {
    worked: w ? workedSec(w) : 0, since: since.toISOString(), max_min: WORK_MAX_MIN,
    tasks: [
      ...finIds.filter((id) => byId.has(id)).map((id) => out(byId.get(id)!, { done_during: true, timed: !!fins.find((e) => e.task_id === id)?.actual_min })),
      ...active.map((t) => out(t)),
    ],
  };
}

const WorkFinish = z.object({
  key: z.string().min(6).max(64),
  min: z.number().int().min(1).max(WORK_MAX_MIN), // сколько работал (человек мог поправить)
  projects: z.array(z.string().min(1).max(20)).max(50).default([]),
  tasks: z.array(z.object({ id: z.number().int().positive(), done: z.boolean() })).max(200).default([]),
  added: z.array(z.object({ title: z.string().trim().min(1).max(300), project: z.string().max(20).nullable().optional(), done: z.boolean() })).max(30).default([]),
});

/** Поровну: остаток — по минуте первым */
export function splitEven(total: number, n: number): number[] {
  const base = Math.floor(total / n), rest = total - base * n;
  return Array.from({ length: n }, (_, i) => base + (i < rest ? 1 : 0));
}

type WorkItem =
  | { kind: "task"; t: TaskWithProject; done: boolean }
  | { kind: "new"; title: string; project_id: number | null; done: boolean }
  | { kind: "project"; project_id: number }
  | { kind: "none" };

/**
 * «Закончил»: доли работы — сделанные и начатые задачи (старые и новые), проекты без выбранной задачи;
 * ничего не выбрано — просто «Работа». Время каждой доли — поровну, все доли кончаются в момент остановки.
 */
async function finishWork(b: z.infer<typeof WorkFinish>) {
  const w = await getKey("now_work", null);
  if (!w) {
    // Двойное нажатие: первое уже всё записало
    if (await prisma.event.findFirst({ where: { idempotency_key: `work:${b.key}` }, select: { id: true } })) return { ok: true, duplicate: true, now: await currentNow() };
    return { ok: false, error: "таймер работы уже остановлен", now: await currentNow() };
  }
  const shorts = [...new Set([...b.projects, ...b.added.map((a) => a.project).filter((x): x is string => !!x)])];
  const projects = shorts.length ? await prisma.project.findMany({ where: { short: { in: shorts } } }) : [];
  const proj = new Map(projects.map((p) => [p.short, p]));
  if (shorts.some((x) => !proj.has(x))) throw new HttpError(400, "нет такого проекта");
  const ids = [...new Set(b.tasks.map((x) => x.id))];
  const tasks = ids.length ? await prisma.task.findMany({ where: { id: { in: ids } }, include: { project: true } }) : [];
  if (tasks.length !== ids.length || tasks.some((t) => t.status === "template")) throw new HttpError(400, "задача не найдена");

  const end = w.paused_at ?? unix();
  const group = `work:${end - b.min * 60}`;
  const endAt = new Date(end * 1000);
  // Задачи, отмеченные «Готово» за время работы: долю пишем в это «Готово», если в нём ещё нет времени
  const doneEvs = ids.length ? await prisma.event.findMany({
    where: { task_id: { in: ids }, type: "completed", ts: { gte: new Date(w.since * 1000) } }, orderBy: { id: "desc" },
  }) : [];
  // Время задач, стоявших на паузе, — отдельно и раньше долей, чтобы оно не потерялось
  const shelf = await getShelf();
  const parked = shelf.filter((x) => ids.includes(x.task_id));
  if (parked.length) {
    await setKey("now_shelf", shelf.filter((x) => !ids.includes(x.task_id)));
    for (const x of parked) await settleWork({ task_id: x.task_id, rec_id: x.rec_id, since: x.paused_at - x.worked, sec: x.worked, at: new Date(x.paused_at * 1000) }, "shelf:work");
  }

  const items: WorkItem[] = [];
  const byId = new Map(tasks.map((t) => [t.id, t]));
  for (const x of b.tasks) if (byId.has(x.id) && !items.some((i) => i.kind === "task" && i.t.id === x.id)) items.push({ kind: "task", t: byId.get(x.id)!, done: x.done });
  for (const a of b.added) items.push({ kind: "new", title: a.title, project_id: a.project ? proj.get(a.project)!.id : null, done: a.done });
  // Проект без выбранной в нём задачи — своя доля
  const covered = new Set(items.map((i) => (i.kind === "task" ? i.t.project_id : i.kind === "new" ? i.project_id : null)).filter((x) => x !== null));
  for (const short of [...new Set(b.projects)]) {
    const id = proj.get(short)!.id;
    if (!covered.has(id)) items.push({ kind: "project", project_id: id });
  }
  if (!items.length) items.push({ kind: "none" });
  const shares = splitEven(b.min, items.length);
  const s = await getSettings();
  const now = new Date();

  let firstDone: number | null = null, doneN = 0;
  const created: TaskWithProject[] = [];
  try {
    await prisma.$transaction(async (tx) => {
      // Метка всей работы: защита от двойного нажатия и общая длительность
      await tx.event.create({ data: { type: "work_logged", reason: WORK_REASON, free_text: group, actual_min: b.min, ts: endAt, idempotency_key: `work:${b.key}` } });
      for (const [i, it] of items.entries()) {
        const slice = { ts: endAt, actual_min: shares[i] || null, reason: WORK_REASON, free_text: group };
        if (it.kind === "task") {
          const t = it.t;
          const prior = it.done ? doneEvs.find((e) => e.task_id === t.id) : undefined;
          if (prior && !prior.actual_min) {
            await tx.event.update({ where: { id: prior.id }, data: slice });
          } else if (it.done && !prior && ["active", "inbox", "waiting"].includes(t.status)) {
            await tx.task.update({ where: { id: t.id }, data: { ...completionData(t, now, s.tz, s.morning), waiting_check_at: null } });
            await tx.event.create({ data: { ...slice, type: "completed", task_id: t.id } });
          } else {
            // Не закончил — «частично»; уже закрытая задача (или «Готово» со своим временем) — просто время на неё
            const open = ["active", "inbox", "waiting"].includes(t.status) && !prior;
            await tx.event.create({ data: { ...slice, type: !it.done && open ? "partial" : "worked", task_id: t.id } });
          }
          if (it.done) { doneN++; firstDone ??= t.id; }
        } else if (it.kind === "new") {
          const c = await tx.task.create({
            data: { title: truncate(it.title, 120), raw_input: it.title, project_id: it.project_id, status: it.done ? "done" : "active" },
            include: { project: true },
          });
          await tx.event.create({ data: { type: "captured", task_id: c.id, reason: WORK_REASON } });
          await tx.event.create({ data: { ...slice, type: it.done ? "completed" : "partial", task_id: c.id } });
          created.push(c);
          if (it.done) { doneN++; firstDone ??= c.id; }
        } else {
          await tx.event.create({ data: { ...slice, type: "worked", project_id: it.kind === "project" ? it.project_id : null } });
        }
      }
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return { ok: true, duplicate: true, now: await currentNow() };
    throw e;
  }
  await setKey("now_work", null);
  await cleanBusy(); // закрытые в итоге задачи с паузы — их время уже записано
  markContextDirty();
  scheduleRecompute("web:work");
  const ch = await cheer(firstDone, b.min).catch(() => null);
  return {
    ok: true, now: await currentNow(), cheer: ch,
    logged: { min: b.min, items: items.length, done: doneN, shares: items.map((_, i) => shares[i]) },
    created: created.map(taskOut),
  };
}

// ---------- Задачи ----------

const TaskOp = z.object({ op: z.enum(["done", "drop", "activate", "inbox", "wait", "snooze_1h", "snooze_2h", "snooze_eve", "snooze_tmr"]) });

async function taskOp(id: number, op: z.infer<typeof TaskOp>["op"]) {
  const t = await prisma.task.findUnique({ where: { id } });
  if (!t) throw new HttpError(404, "задача не найдена");
  const s = await getSettings();
  const now = new Date();
  if (t.status === "template") {
    // Регулярное дело: «удалить» убирает и шаблон, и несделанные повторы на сегодня; остальное к нему не применяется
    if (op !== "drop") throw new HttpError(400, "регулярное дело можно только удалить или поправить словами");
    await prisma.task.update({ where: { id }, data: { status: "dropped" } });
    await prisma.task.updateMany({ where: { parent_id: id, instance_date: { not: null }, status: "active" }, data: { status: "dropped" } });
    await prisma.event.create({ data: { type: "edited", reason: "web:drop-template", task_id: id } });
    await resetNow();
    scheduleRecompute("web:drop-template");
    return taskOut(await prisma.task.findUniqueOrThrow({ where: { id }, include: { project: true } }));
  }
  let data: Record<string, unknown>;
  let event: { type: string; reason: string };
  switch (op) {
    case "done": data = completionData(t, now, s.tz, s.morning); event = { type: "completed", reason: "web" }; break;
    case "drop": data = { status: "dropped" }; event = { type: "edited", reason: "web:drop" }; break;
    case "activate": data = { status: "active", snoozed_until: null, waiting_check_at: null }; event = { type: "edited", reason: "web:activate" }; break;
    case "inbox": data = { status: "inbox" }; event = { type: "edited", reason: "web:inbox" }; break;
    case "wait": data = { status: "waiting", waiting_check_at: new Date(now.getTime() + 2 * 86400_000) }; event = { type: "rejected", reason: "wait" }; break;
    default: {
      const period = op.slice("snooze_".length) as "1h" | "2h" | "eve" | "tmr";
      data = { snoozed_until: snoozeUntil(period, now, s.tz, s.morning) };
      event = { type: "snoozed", reason: period };
    }
  }
  await prisma.task.update({ where: { id }, data });
  await prisma.event.create({ data: { ...event, task_id: id } });
  // Закрыли из списка задачу, по которой идёт таймер, — время в статистику, карточка пересчитается
  let settled = 0;
  const st = await getKey("now_web", null);
  if (op !== "activate" && st?.mode === "focus" && st.task_id === id) {
    settled = (await settleFocus(st, `web:${op}`)) ?? 0;
    await setKey("now_web", null);
  }
  settled += await cleanBusy(); // задачу закрыли, пока она стояла на паузе или шла параллельно
  if (op === "done" || op === "drop" || op === "wait") markContextDirty();
  scheduleRecompute(`web:${op}`);
  const out = taskOut(await prisma.task.findUniqueOrThrow({ where: { id }, include: { project: true } }));
  return { task: out, cheer: op === "done" ? await cheer(id, settled).catch(() => null) : null };
}

function captureOut(r: CaptureResult) {
  return {
    intent: r.intent,
    ids: r.ids,
    tasks: "tasks" in r ? r.tasks.map(taskOut) : [],
    created: "created" in r ? r.created.map(taskOut) : [],
    titles: "titles" in r ? r.titles : [],
    reply: "reply" in r ? r.reply : null,
    note: "note" in r ? r.note ?? null : null,
    facts: "facts" in r ? r.facts : 0,
    logged: ("logged" in r ? r.logged : []).map((l) => ({ id: l.task_id, min: l.min, at: l.at.toISOString() })),
  };
}

/** Текст или голос «по ходу дела»: правка задачи на экране сразу видна в карточке «Сейчас» */
async function captureWithFocus(text: string, focusId: number | null, transcript: boolean) {
  const st = await getKey("now_web", null);
  const focus = focusId && st?.task_id === focusId ? focusId : st?.mode === "focus" ? st.task_id : focusId;
  const before = focus ? await prisma.task.findUnique({ where: { id: focus }, select: { estimate_min: true } }) : null;
  const r = await captureCore(text, { transcript, focusTaskId: focus });
  // «Всё, готово» / «убери» / «на завтра» про задачу с таймером — время работы записывается
  let settled = 0;
  if (st?.mode === "focus" && st.task_id && r.ids.includes(st.task_id)) {
    const t = await prisma.task.findUnique({ where: { id: st.task_id }, select: { status: true, snoozed_until: true } });
    if (!t || t.status !== "active" || (t.snoozed_until && t.snoozed_until > new Date())) settled = (await settleFocus(st, `capture:${r.intent}`)) ?? 0;
  }
  // Закрыли задачу, которая стояла на паузе или шла параллельно, — её время тоже в статистику, экран обновится
  const busyBefore = (await busyIds()).size;
  settled += await cleanBusy();
  const busyChanged = (await busyIds()).size !== busyBefore;
  const now = (await nowAfterCapture(r, before)) ?? (busyChanged ? await currentNow() : null);
  // Сделанное вне плана тоже добирает цель дня — если сессия началась сегодня
  const logged = "logged" in r ? r.logged : [];
  const tz = (await getSettings()).tz, today = dayKey(new Date(), tz);
  const added = logged.reduce((a, l) => a + (l.min && dayKey(new Date(l.at.getTime() - l.min * 60000), tz) === today ? l.min : 0), 0);
  const cheerId = r.intent === "done" && r.ids.length ? r.ids[0] : logged[0]?.task_id;
  const ch = cheerId ? await cheer(cheerId, settled + added).catch(() => null) : null;
  return { ...captureOut(r), now, cheer: ch };
}

async function nowAfterCapture(r: CaptureResult, before: { estimate_min: number | null } | null): Promise<WebNow | null> {
  const st = await getKey("now_web", null);
  if (r.intent === "now") return currentNow();
  if (!st?.task_id || !r.ids.includes(st.task_id)) return null; // карточка на экране не изменилась
  if (r.intent === "update") {
    const t = await prisma.task.findUnique({ where: { id: st.task_id }, include: { project: true } });
    if (st.mode === "focus" && t?.status === "active" && !(t.snoozed_until && t.snoozed_until > new Date())) {
      // Таймер идёт дальше (или стоит на паузе): обновляем название и оценку, не сбрасывая старт
      const shown = st.card as CardData;
      const min = t.estimate_min && t.estimate_min !== before?.estimate_min ? t.estimate_min : shown?.t?.min ?? t.estimate_min ?? 30;
      const card = focusCard(t.id, t.title, t.project?.short ?? null, min, st.started_at ?? Math.floor(Date.now() / 1000));
      return saveNow({ ...st, card, at: new Date().toISOString() });
    }
  }
  // Задачу на экране сделали, удалили или сдвинули («не срочно», «на завтра») — сразу следующая
  const prev = r.intent === "done" ? "Готово" : r.intent === "drop" ? "Убрал" : undefined;
  const rr = await recompute("web:capture", { fast: true, prev });
  if (rr.card.t) await prisma.event.create({ data: { type: "shown", task_id: rr.card.t.id, recommendation_id: rr.recId } });
  return saveNow(fromRec(rr.recId, rr.card));
}

// ---------- «Застрял» ----------

const Unstick = z.object({
  mode: z.enum(["step", "split", "auto", "wait"]),
  note: z.string().max(1000).nullable().optional(),
  key: z.string().min(6).max(64),
});

/**
 * «Застрял»: время работы записывается, дальше — помощь сдвинуться.
 * step — маленькое дело на 10 минут перед задачей; split — разбивка на 2–5 подзадач; wait — ждёт кого-то; auto — решает по ответу LLM.
 */
async function unstick(id: number, b: z.infer<typeof Unstick>) {
  const t = await prisma.task.findUnique({ where: { id }, include: { project: true } });
  if (!t || (t.status !== "active" && t.status !== "inbox")) throw new HttpError(404, "задача не найдена");
  const st = await getKey("now_web", null);
  let prev = "Застрял";
  if (st?.mode === "focus" && st.task_id === id) {
    const ns: NowState = { message_id: 0, classic: false, mode: st.mode, rec_id: st.rec_id, task_id: st.task_id, started_at: workStart(st) };
    const res = await commitAction({ kind: "fin", taskId: id, result: "stuck" }, `web:${b.key}`, ns);
    if (res.ok && res.actualMin) prev = `Застрял · ${res.actualMin} мин`;
  }

  if (b.mode === "wait") {
    await prisma.task.update({ where: { id }, data: { status: "waiting", waiting_check_at: new Date(Date.now() + 2 * 86400_000) } });
    await prisma.event.create({ data: { type: "edited", task_id: id, reason: "unstick:wait", free_text: b.note ?? null } });
    markContextDirty();
    const r = await recompute("web:unstick", { fast: true, prev: `${prev} → жду` });
    return { reply: "Перевёл в «Жду» — напомню проверить через 2 дня.", created: [], now: await saveNow(fromRec(r.recId, r.card)) };
  }

  const s = await getSettings();
  const taskJson = JSON.stringify({
    title: t.title, project: t.project?.short ?? null, estimate_min: t.estimate_min,
    due_at: t.due_at ? isoLocal(t.due_at, s.tz) : null, context: t.context, raw_input: t.raw_input?.slice(0, 1500) ?? null,
  });
  const d = llmEnabled()
    ? await decomposeTask(taskJson, b.note?.trim() || null, { now: isoLocal(new Date(), s.tz), context: ((await getContext())?.text ?? "").slice(0, 8000) })
    : null;
  const small = d?.small?.trim() ? truncate(d.small, 120) : null;
  if (!d || (!small && d.subtasks.length < 2)) {
    // Без LLM — как раньше: время записано, задача вернётся через час, сейчас — следующая
    const r = await recompute("web:unstick", { fast: true, prev });
    return {
      reply: llmEnabled() ? "Не получилось придумать шаг. Задача вернётся через час — или опиши, что мешает, в поле внизу." : "LLM не подключена: задача вернётся через час.",
      created: [], now: await saveNow(fromRec(r.recId, r.card)),
    };
  }
  // Застревание разобрано — задача не должна уходить в кулдаун
  await prisma.event.updateMany({ where: { task_id: id, type: "stuck", ts: { gte: new Date(Date.now() - 86400_000) } }, data: { type: "stuck_resolved" } });

  const subtasks = d.subtasks.filter((x) => x.title.trim()).slice(0, 5);
  const split = !small || (b.mode === "split" ? subtasks.length >= 2 : b.mode === "auto" ? subtasks.length >= 2 && (t.estimate_min ?? 30) > 45 : false);
  let created: TaskWithProject[] = [];
  let first: TaskWithProject | null = null;
  let forced = id;
  if (split) {
    created = await prisma.$transaction(async (tx) => {
      const out: TaskWithProject[] = [];
      for (const x of subtasks) {
        const c = await tx.task.create({
          data: {
            title: truncate(x.title, 120), raw_input: t.raw_input, project_id: t.project_id, status: "active",
            due_at: t.due_at, due_kind: t.due_kind, earliest_start_at: t.earliest_start_at,
            estimate_min: Math.max(5, Math.min(240, Math.round(x.estimate_min || 15))), energy: t.energy, context: t.context,
            parent_id: t.id, plan_date: t.plan_date, plan_order: t.plan_order,
          },
          include: { project: true },
        });
        await tx.event.create({ data: { type: "captured", task_id: c.id, reason: "split" } });
        out.push(c);
      }
      await tx.task.update({ where: { id }, data: { status: "dropped" } });
      await tx.event.create({ data: { type: "edited", task_id: id, reason: "unstick:split", free_text: b.note ?? null } });
      return out;
    });
    forced = created[0].id;
  } else {
    // Маленькое дело — отдельной задачей перед основной; основная остаётся и вернётся после него
    first = await prisma.$transaction(async (tx) => {
      const c = await tx.task.create({
        data: {
          title: small!, raw_input: t.raw_input, project_id: t.project_id, status: "active", due_at: t.due_at, due_kind: t.due_kind,
          estimate_min: 10, energy: "low", context: t.context, parent_id: t.id, plan_date: t.plan_date, plan_order: t.plan_order,
        },
        include: { project: true },
      });
      await tx.event.create({ data: { type: "captured", task_id: c.id, reason: "unstick:small" } });
      await tx.task.update({ where: { id }, data: { status: "active" } });
      await tx.event.create({ data: { type: "edited", task_id: id, reason: "unstick:step", free_text: b.note ?? null } });
      return c;
    });
    forced = first.id;
  }
  markContextDirty();
  const r = await recompute("web:unstick", { fast: true, forcedTaskId: forced, prev: split ? `Разбил на ${created.length}` : "Начни с малого" });
  if (r.card.t) await prisma.event.create({ data: { type: "shown", task_id: r.card.t.id, recommendation_id: r.recId } });
  scheduleRecompute("unstick");
  return { reply: d.reply, created: created.map(taskOut), small: first ? taskOut(first) : null, now: await saveNow(fromRec(r.recId, r.card)) };
}

// ---------- Сессии в статистике ----------

const SessionEdit = z.object({
  min: z.number().int().min(1).max(720).nullable().optional(),
  result: z.enum(["done", "part", "stuck", "abort"]).optional(),
});
const TYPE_OF = { done: "completed", part: "partial", stuck: "stuck", abort: "aborted" } as const;

/**
 * Правка сессии: длительность (начало остаётся на месте), итог или «убрать из статистики» (min = null).
 * Итог «Готово» закрывает задачу; другой итог вместо единственного «Готово» возвращает её в работу.
 */
async function editSession(id: number, b: z.infer<typeof SessionEdit>) {
  const e = await prisma.event.findUnique({ where: { id } });
  if (!e || !FIN_TYPES.includes(e.type) || !e.actual_min) throw new HttpError(404, "сессия не найдена");
  const data: Prisma.EventUpdateInput = {};
  if (b.min === null) data.actual_min = null;
  else if (b.min !== undefined) {
    data.actual_min = b.min;
    // Доля «Я работаю» кончается вместе со всей работой — меняется только её время
    if (e.reason !== WORK_REASON) data.ts = new Date(e.ts.getTime() - e.actual_min * 60000 + b.min * 60000);
  }
  const was = RESULT[e.type];
  // Время без задачи (доля на проект) — итога нет
  if (b.result && (was === "work" || !e.task_id)) throw new HttpError(400, "у этой сессии нет итога по задаче");
  const to = b.result && b.result !== was ? b.result : null;
  if (to) data.type = TYPE_OF[to];
  await prisma.event.update({ where: { id }, data });
  if (!to || !e.task_id) return { ok: true, task_status: null };

  await prisma.event.create({ data: { type: "edited", task_id: e.task_id, reason: `session:${was}->${to}`, free_text: String(id) } });
  const t = await prisma.task.findUnique({ where: { id: e.task_id } });
  if (!t) return { ok: true, task_status: null };
  let status = t.status;
  if (to === "done" && ["active", "inbox", "waiting"].includes(t.status)) {
    const s = await getSettings();
    const upd = await prisma.task.update({ where: { id: t.id }, data: { ...completionData(t, new Date(), s.tz, s.morning), waiting_check_at: null } });
    status = upd.status;
  } else if (was === "done" && t.status === "done") {
    const otherDone = await prisma.event.count({ where: { task_id: t.id, type: "completed", id: { not: id } } });
    if (!otherDone) status = (await prisma.task.update({ where: { id: t.id }, data: { status: "active" } })).status;
  }
  if (status !== t.status) {
    markContextDirty();
    scheduleRecompute("session-edit");
  }
  return { ok: true, task_status: status };
}

// ---------- Неделя ----------

function ptaskOut(t: PTask, extra: Record<string, unknown> = {}) {
  return {
    id: t.id, title: t.title, status: t.status, project: t.project_short, estimate_min: t.estimate_min, context: t.context,
    due_at: t.due_at?.toISOString() ?? null, due_kind: t.due_kind, recur: t.recur ?? null, ...extra,
  };
}

async function week(offset: number) {
  const w = await weekPlan(offset);
  const tpls = new Map((await prisma.task.findMany({ where: { status: "template" }, select: { id: true, recur_times: true, unit_title: true } })).map((t) => [t.id, t]));
  return {
    tz: w.tz,
    days: w.days.map((d) => ({
      key: d.key, date: d.start.toISOString(), free: d.free, capacity: d.capacity, classes: d.classes, blocks: d.blocks, off: d.off,
      used: w.dist.used.get(d.key) ?? 0,
      items: (w.dist.days.get(d.key) ?? []).map((p) => ptaskOut(p.task, { pinned: p.pinned })),
    })),
    daily: w.dist.daily.map((t) => ptaskOut(t, { times: parseTimes(tpls.get(t.id)?.recur_times), unit_title: tpls.get(t.id)?.unit_title ?? null })),
    later: w.dist.later.map((p) => ptaskOut(p.task, { pinned: p.pinned })),
  };
}

// ---------- День ----------

async function dailyFor(day: number, tz: string) {
  const key = dayKey(startOfDay(new Date(), tz, day), tz);
  const inst = await prisma.task.findMany({ where: { instance_date: key, status: { in: ["active", "done"] } }, include: { project: true }, orderBy: [{ due_at: "asc" }, { id: "asc" }] });
  if (inst.length || day === 0) return inst.map((t) => ({ ...taskOut(t), done_today: t.status === "done" }));
  // Будущий день: повторы ещё не созданы — показываем по шаблонам
  const tpls = await prisma.task.findMany({ where: { status: "template" }, include: { project: true }, orderBy: { id: "asc" } });
  return tpls.flatMap((t) => {
    const times = parseTimes(t.recur_times);
    return times.map((tm, i) => ({
      ...taskOut(t), id: -t.id * 10 - i, title: times.length > 1 ? `${(t.unit_title || t.title).trim()} · ${i + 1} из ${times.length}` : (t.unit_title || t.title).trim(),
      due_at: null, time: tm, done_today: false, preview: true,
    }));
  }).sort((x, y) => x.time.localeCompare(y.time));
}

async function today(day: number) {
  const d = await dayData(new Date(), day);
  const commute = d.segments.filter((x) => x.label.startsWith("дорога"));
  const date = startOfDay(new Date(), d.s.tz, day);
  const dk = localDay(date, d.s.tz);
  // Расписания, у которых сегодня есть занятия: для «сегодня из дома» в шторке блока
  const scheds = [...new Set(d.raw.filter((e) => e.kind === "class").map((e) => e.source))].flatMap((source) => {
    const m = d.meta.get(source);
    return m ? [{ source, id: m.id, name: m.name, kind: m.kind, commute: m.commute, home: !!d.marks[homeKey(dk, source)] }] : [];
  });
  return {
    tz: d.s.tz,
    date: date.toISOString(),
    day_key: dk,
    off: (await daysOff()).has(dk),
    items: [
      ...d.raw.map((e) => ({
        kind: e.kind, title: e.kind === "class" ? classShort(e.title) : e.title, key: e.title,
        start: e.start_at.toISOString(), end: e.end_at.toISOString(), busy: e.busy,
        // rating — постоянная оценка (null — без оценки); eff — с учётом исключения на этот день
        rating: e.kind === "class" ? (d.ratings[e.title] ?? null) : null,
        ...(e.kind === "class" ? {
          eff: d.rating(e), mark: d.marks[markKey(localDay(e.start_at, d.s.tz), e.source, e.title)] ?? null,
          // ask — оценку стоит спросить (пары из календаря вуза); работа и ручные расписания по умолчанию «заняты»
          ask: ((m) => !m || (m.ics && (m.kind === "uni" || m.kind === "school")))(d.meta.get(e.source)),
          source: e.source, sched: d.meta.get(e.source)?.kind ?? "uni",
        } : {}),
      })),
      ...commute.map((c) => ({ kind: "commute", title: c.label, key: null, start: c.start.toISOString(), end: c.end.toISOString(), busy: false, rating: null, source: c.source ?? null })),
    ].sort((a, b) => a.start.localeCompare(b.start)),
    scheds,
    unrated_noun: d.unratedNoun,
    slots: d.slots.map((x) => ({ start: x.start.toISOString(), end: x.end.toISOString(), min: Math.round((+x.end - +x.start) / 60000) })),
    top: d.top.map((x) => ({ id: x.task.id, title: x.task.title, project: x.task.project_short, estimate_min: x.task.estimate_min, due_at: x.task.due_at?.toISOString() ?? null, due_kind: x.task.due_kind })),
    deadlines: d.deadlines.map(taskOut),
    // Регулярные дела дня: каждый повтор со своим временем; на будущие дни — по шаблонам
    daily: await dailyFor(day, d.s.tz),
    unrated: d.unrated,
    calendarStaleH: d.calendarStaleH,
  };
}

// ---------- Статистика ----------

async function usage14() {
  const s = await getSettings();
  const evs = await prisma.event.findMany({ where: { ts: { gte: startOfDay(new Date(), s.tz, -13) } }, select: { ts: true, type: true } });
  const days = new Set(evs.filter((e) => e.type === "now_opened").map((e) => dayKey(e.ts, s.tz)));
  const cnt = (t: string) => evs.filter((e) => e.type === t).length;
  return { now_days: days.size, captured: cnt("captured"), rejected: cnt("rejected") };
}

async function statsOut(week: number) {
  const [w, st, est, usage] = await Promise.all([weekStats(week), streaks(), estimateRatio(), usage14()]);
  return { ...w, streaks: st, estimate: est, usage, goal_options: GOAL_OPTIONS, goal_custom: GOAL_CUSTOM };
}

// ---------- Маршруты ----------

const redirect = (res: ServerResponse, to: string) => (res.writeHead(301, { Location: to, ...SEC_HEADERS }), res.end(), true);

/** Как открыто приложение: legacy — старый секретный путь (владелец), иначе /app/ с входом */
interface AppCtx { legacy: boolean; user: User | null }

export async function handleWeb(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
  const url = new URL(req.url ?? "/", "http://x");
  const path = url.pathname;
  // Старый вход по секретному пути — аккаунт владельца, всё как раньше
  const secret = config.webSecret;
  if (secret) {
    const prefix = `/${secret}`;
    if (path === prefix) return redirect(res, `${prefix}/`);
    if (path.startsWith(prefix + "/")) {
      return runAs(OWNER_USER_ID, () => serveApp(req, res, url, path.slice(prefix.length + 1), { legacy: true, user: null }));
    }
  }
  // Приложение для всех: /app/ — вход через Telegram, у каждого свои данные
  if (path === "/app") return redirect(res, "/app/");
  if (path.startsWith("/app/")) return serveMulti(req, res, url, path.slice("/app/".length));
  return serveSite(req, res, url);
}

async function serveMulti(req: IncomingMessage, res: ServerResponse, url: URL, p: string): Promise<boolean> {
  const method = req.method ?? "GET";
  // Статика (оболочка приложения и экран входа) — без данных, сессия не нужна
  if (!p.startsWith("api/")) return serveApp(req, res, url, p, { legacy: false, user: null });
  if (method !== "GET" && method !== "HEAD" && !sameOrigin(req)) return json(res, 403, { error: "запрос с чужого сайта" }), true;
  if (p.startsWith("api/auth/")) return authRoute(req, res, p.slice("api/auth/".length), method);
  const user = await sessionUser(req);
  if (!user) return json(res, 401, { error: "нужно войти" }), true;
  return runAs(user.id, async () => {
    await refreshAiFlag();
    return serveApp(req, res, url, p, { legacy: false, user });
  });
}

/** Вход: start → (бот) → poll; выход; перенос входа в приложение на экране «Домой» */
async function authRoute(req: IncomingMessage, res: ServerResponse, op: string, method: string): Promise<boolean> {
  try {
    const ua = req.headers["user-agent"] ?? null;
    if (method === "POST" && op === "start") {
      const b = await jsonBody(req, z.object({ consent: z.literal(true) }));
      if (rateLimited(`login:${clientIp(req)}`, 20, 3600_000)) return json(res, 429, { error: "слишком много попыток, попробуйте через час" }), true;
      const r = await startLogin({ consent: b.consent, ua });
      if (!r.link) return json(res, 503, { error: "вход через Telegram временно недоступен" }), true;
      return json(res, 200, r), true;
    }
    if (method === "POST" && op === "poll") {
      const b = await jsonBody(req, z.object({ code: z.string().min(16).max(64), poll: z.string().min(16).max(64) }));
      if (rateLimited(`poll:${clientIp(req)}`, 600, 600_000)) return json(res, 429, { error: "слишком часто" }), true;
      const r = await pollLogin(b.code, b.poll, ua);
      if (r.status !== "ok") return json(res, 200, { status: r.status }), true;
      res.setHeader("Set-Cookie", sessionCookie(r.token, isHttps(req)));
      return json(res, 200, { status: "ok" }), true;
    }
    if (method === "POST" && op === "redeem") {
      const b = await jsonBody(req, z.object({ token: z.string().min(16).max(64) }));
      if (rateLimited(`redeem:${clientIp(req)}`, 30, 3600_000)) return json(res, 429, { error: "слишком много попыток" }), true;
      const token = await redeemInstallToken(b.token, ua);
      if (!token) return json(res, 200, { status: "expired" }), true;
      res.setHeader("Set-Cookie", sessionCookie(token, isHttps(req)));
      return json(res, 200, { status: "ok" }), true;
    }
    if (method === "POST" && op === "logout") {
      await endSession(req);
      res.setHeader("Set-Cookie", sessionCookie(null, isHttps(req)));
      return json(res, 200, { ok: true }), true;
    }
    return json(res, 404, { error: "нет такого" }), true;
  } catch (e) {
    if (e instanceof HttpError) return json(res, e.code, { error: e.message }), true;
    log.error({ tag: "auth", op, err: String(e) }, "auth error");
    return json(res, 500, { error: "ошибка сервера" }), true;
  }
}

/** Приложение «Сейчас»: статика и API. Вызывается внутри runAs(пользователь) — все данные только его. */
async function serveApp(req: IncomingMessage, res: ServerResponse, url: URL, p: string, ctx: AppCtx): Promise<boolean> {
  const method = req.method ?? "GET";
  try {
    // Статика
    if ((method === "GET" || method === "HEAD") && !p.startsWith("api/")) {
      if (DEV && (p === "" || p === "index.html")) loadPublic(); // локально правки видны без перезапуска
      // Установка на iPhone: у приложения с экрана «Домой» свои cookie — в start_url кладём одноразовый токен входа
      const t = url.searchParams.get("t");
      if (p === "manifest.webmanifest" && !ctx.legacy && t && /^[A-Za-z0-9_-]{16,40}$/.test(t)) {
        const m = JSON.parse(files.get(p)!.body.toString("utf8")) as Record<string, unknown>;
        return send(res, 200, JSON.stringify({ ...m, start_url: `./?t=${t}` }), TYPES[".webmanifest"], { "Cache-Control": "no-store" }), true;
      }
      const f = files.get(p === "" ? "index.html" : p);
      if (!f) return json(res, 404, { error: "нет такого" }), true;
      if (req.headers["if-none-match"] === f.etag) return res.writeHead(304, SEC_HEADERS), res.end(), true;
      const versioned = url.searchParams.has("v");
      send(res, 200, method === "HEAD" ? "" : f.body, f.type, { ETag: f.etag, "Cache-Control": p === "" || p.endsWith(".html") ? "no-cache" : versioned ? "public, max-age=31536000, immutable" : "no-cache" });
      return true;
    }
    let m: RegExpExecArray | null;
    const route = `${method} ${p}`;

    // ---------- Аккаунт ----------
    if (route === "GET api/me") {
      const u = ctx.user ?? (await unscoped.user.findUnique({ where: { id: OWNER_USER_ID } }));
      const owner = u?.id === OWNER_USER_ID;
      // Владельцу первые шаги не показываются: у него всё уже настроено
      const onboarding: Onboarding = ctx.legacy || owner ? { tour: "done", install: "done", ai: "done", intro: "done" } : await getKey("onboarding", {});
      return json(res, 200, {
        id: u?.id ?? OWNER_USER_ID, name: u?.name ?? null, username: u?.tg_username ?? null, owner, legacy: ctx.legacy,
        onboarding, llm: llmEnabled(), voice: voiceEnabled(), ai_kind: owner ? "server" : userAiKind(), ai_status: owner ? "ok" : userAiStatus(),
      }), true;
    }
    if (route === "POST api/onboarding") {
      const b = await jsonBody(req, z.object({ step: z.enum(["tour", "install", "ai", "intro"]), state: z.enum(["done", "skipped"]) }));
      const ob = { ...(await getKey("onboarding", {})), [b.step]: b.state };
      await setKey("onboarding", ob);
      return json(res, 200, { onboarding: ob }), true;
    }
    if (route === "POST api/install-token") {
      if (!ctx.user) return json(res, 400, { error: "только для входа через аккаунт" }), true;
      return json(res, 200, { token: await createInstallToken(ctx.user.id) }), true;
    }
    // ---------- Свой ИИ (Codex: вход ChatGPT или API-ключ) ----------
    // Лимит ИИ: проверить сейчас, не обновился ли он раньше срока (кнопка в баннере на «Сейчас»)
    if (route === "POST api/ai/recheck") {
      if (rateLimited(`airecheck:${ctx.user?.id ?? "legacy"}`, 3, 60_000)) return json(res, 429, { error: "Проверяю слишком часто — попробуйте через минуту" }), true;
      const back = await probeAiLimit(true);
      if (back) backlogTick(new Date()).catch((e) => log.warn({ tag: "backlog", err: String(e) }, "backlog after recheck failed"));
      return json(res, 200, { back, ai_wait: aiLimitedUntil()?.toISOString() ?? null, ai_backlog: await backlogSize() }), true;
    }
    if (route === "GET api/ai") {
      const owner = ctx.legacy || ctx.user?.id === OWNER_USER_ID;
      return json(res, 200, {
        owner, available: cryptoReady(), kind: owner ? "server" : userAiKind(), status: owner ? "ok" : userAiStatus(), llm: llmEnabled(),
        login: owner ? { state: null } : loginView(),
      }), true;
    }
    if (p.startsWith("api/ai/") && (ctx.legacy || !ctx.user || ctx.user.id === OWNER_USER_ID)) {
      return json(res, 400, { error: "у владельца ИИ — Codex на сервере" }), true;
    }
    if (route === "POST api/ai/chatgpt/start") {
      const b = await jsonBody(req, z.object({ mode: z.enum(["link", "device"]).optional() }));
      if (rateLimited(`ai-login:${ctx.user!.id}`, 10, 3600_000)) return json(res, 429, { error: "слишком много попыток — попробуйте через час" }), true;
      return json(res, 200, { login: await startChatgptLogin(b.mode ?? "link") }), true;
    }
    if (route === "POST api/ai/chatgpt/complete") {
      const b = await jsonBody(req, z.object({ url: z.string().min(10).max(8000) }));
      if (rateLimited(`ai-cb:${ctx.user!.id}`, 20, 3600_000)) return json(res, 429, { error: "слишком много попыток — попробуйте через час" }), true;
      return json(res, 200, { login: await completeChatgptLogin(b.url) }), true;
    }
    if (route === "POST api/ai/chatgpt/cancel") {
      cancelChatgptLogin();
      return json(res, 200, { ok: true }), true;
    }
    if (route === "POST api/ai/apikey") {
      const b = await jsonBody(req, z.object({ key: z.string().min(10).max(300) }));
      if (rateLimited(`ai-key:${ctx.user!.id}`, 10, 3600_000)) return json(res, 429, { error: "слишком много попыток — попробуйте через час" }), true;
      const r = await connectApiKey(b.key);
      return json(res, r.ok ? 200 : 422, r.ok ? { ok: true, kind: "apikey" } : { error: r.error }), true;
    }
    if (route === "POST api/ai/disconnect") {
      await disconnectAi();
      return json(res, 200, { ok: true }), true;
    }

    // ---------- Знакомство: интервью и импорт из ChatGPT ----------
    if (route === "GET api/intro") {
      const s = await getSettings();
      const z0 = isoLocal(new Date(), s.tz).slice(0, 10);
      return json(res, 200, { questions: INTERVIEW, prompt: chatgptPrompt(z0), ai: llmEnabled() }), true;
    }
    if (route === "POST api/intro/analyze") {
      const b = await jsonBody(req, z.object({ answers: AnswersSchema }));
      return json(res, 200, await analyzeInterview(b.answers)), true;
    }
    if (route === "POST api/import/parse") {
      const b = await jsonBody(req, z.object({ text: z.string().min(2).max(60000) }));
      const r = await analyzeImport(b.text);
      if (!r) return json(res, 422, { error: "Не нашёл в тексте ни проектов, ни задач. Вставьте ответ ChatGPT целиком." }), true;
      return json(res, 200, r), true;
    }
    if (route === "POST api/intro/apply") {
      const b = await jsonBody(req, z.object({ draft: DraftSchema }));
      return json(res, 200, await applyDraft(b.draft)), true;
    }
    if (route === "POST api/transcribe") {
      if (!voiceEnabled()) throw new HttpError(503, "распознавание голоса не настроено");
      const audio = await body(req, 25_000_000);
      const ext = String(req.headers["content-type"] ?? "").includes("mp4") ? "m4a" : "webm";
      const text = await transcribe(audio, `voice.${ext}`);
      if (!text) throw new HttpError(422, "не разобрал голос");
      return json(res, 200, { text }), true;
    }
    if (route === "POST api/tz") {
      const b = await jsonBody(req, z.object({ tz: z.string().min(2).max(64) }));
      try { new Intl.DateTimeFormat("ru-RU", { timeZone: b.tz }); } catch { throw new HttpError(400, "неизвестный часовой пояс"); }
      if (ctx.legacy || ctx.user?.id === OWNER_USER_ID) return json(res, 200, { tz: (await getSettings()).tz }), true; // у владельца не трогаем
      await updateSettings({ tz: b.tz });
      return json(res, 200, { tz: b.tz }), true;
    }

    if (route === "POST api/account/delete") {
      await jsonBody(req, z.object({ confirm: z.literal(true) }));
      if (!ctx.user || ctx.user.id === OWNER_USER_ID) return json(res, 400, { error: "этот аккаунт удалить нельзя" }), true;
      await deleteAccount(ctx.user.id);
      res.setHeader("Set-Cookie", sessionCookie(null, isHttps(req)));
      return json(res, 200, { ok: true }), true;
    }

    if (route === "GET api/meta") {
      const s = await getSettings();
      const projects = await prisma.project.findMany({ where: { status: "active" }, orderBy: { weight: "desc" } });
      return json(res, 200, {
        tz: s.tz, projects: projects.map((x) => ({ short: x.short, name: x.name, weight: x.weight })),
        llm: llmEnabled(), voice: voiceEnabled(), morning: s.morning, commute_min: s.commute_min,
      }), true;
    }
    if (route === "GET api/now") return json(res, 200, { now: await currentNow(url.searchParams.get("refresh") === "1") }), true;
    if (route === "POST api/now/action") {
      const b = await jsonBody(req, z.object({ code: z.string().max(64), key: z.string().min(6).max(64) }));
      return json(res, 200, await nowAction(b.code, b.key)), true;
    }
    if (route === "POST api/now/pause") {
      const b = await jsonBody(req, z.object({ on: z.boolean(), id: z.number().int().positive().optional() }));
      return json(res, 200, await pauseFocus(b.on, b.id)), true;
    }
    if (route === "POST api/now/aside") return json(res, 200, await asideFocus()), true;
    if (route === "POST api/now/front") {
      const b = await jsonBody(req, z.object({ id: z.number().int().positive() }));
      return json(res, 200, await frontTask(b.id)), true;
    }
    if (route === "POST api/now/resume") {
      const b = await jsonBody(req, z.object({ id: z.number().int().positive() }));
      return json(res, 200, await resumeTask(b.id)), true;
    }
    if (route === "POST api/now/start") {
      return json(res, 200, await startOwn(await jsonBody(req, OwnTask))), true;
    }
    if (route === "GET api/now/options") return json(res, 200, { tasks: await nowOptions() }), true;
    // «Я работаю»: таймер без задачи, что сделано — в конце
    if (route === "POST api/work/start") return json(res, 200, await startWork()), true;
    if (route === "POST api/work/pause") {
      const b = await jsonBody(req, z.object({ on: z.boolean() }));
      return json(res, 200, await pauseWork(b.on)), true;
    }
    if (route === "GET api/work/options") return json(res, 200, await workOptions()), true;
    if (route === "POST api/work/finish") return json(res, 200, await finishWork(await jsonBody(req, WorkFinish))), true;
    if (route === "POST api/work/drop") return json(res, 200, await dropWork()), true;
    if (route === "POST api/now/reason") {
      const b = await jsonBody(req, z.object({ text: z.string().min(1).max(500) }));
      const ev = await prisma.event.findFirst({ where: { type: "rejected", reason: "other" }, orderBy: { id: "desc" } });
      if (ev) await prisma.event.update({ where: { id: ev.id }, data: { free_text: b.text } });
      return json(res, 200, { ok: true }), true;
    }

    if (route === "GET api/tasks") {
      const tasks = await prisma.task.findMany({
        where: { status: { in: ["active", "waiting", "inbox"] } }, include: { project: true },
        orderBy: [{ due_at: { sort: "asc", nulls: "last" } }, { id: "asc" }],
      });
      const s = await getSettings();
      const templates = await prisma.task.findMany({ where: { status: "template" }, include: { project: true }, orderBy: { id: "asc" } });
      const inst = await prisma.task.findMany({
        where: { parent_id: { in: templates.map((t) => t.id) }, instance_date: dayKey(new Date(), s.tz) },
        select: { id: true, parent_id: true, status: true, due_at: true }, orderBy: { due_at: "asc" },
      });
      return json(res, 200, {
        tasks: tasks.filter((t) => !t.instance_date).map(taskOut),
        templates: templates.map((t) => ({
          ...taskOut(t),
          today: inst.filter((x) => x.parent_id === t.id).map((x) => ({ id: x.id, at: x.due_at?.toISOString() ?? null, status: x.status })),
        })),
      }), true;
    }
    if (method === "POST" && (m = /^api\/tasks\/(\d+)$/.exec(p))) {
      const b = await jsonBody(req, TaskOp);
      return json(res, 200, await taskOp(+m[1], b.op)), true;
    }
    if (method === "POST" && (m = /^api\/tasks\/(\d+)\/edit$/.exec(p))) {
      const b = await jsonBody(req, z.object({ text: z.string().min(1).max(2000) }));
      const r = await editCore([+m[1]], b.text);
      return json(res, r.ok ? 200 : 422, r.ok ? { reply: r.reply, tasks: r.tasks.map(taskOut) } : { error: r.reason }), true;
    }
    if (route === "POST api/capture") {
      const b = await jsonBody(req, z.object({ text: z.string().min(1).max(8000), focus_task_id: z.number().int().positive().nullable().optional() }));
      return json(res, 200, await captureWithFocus(b.text, b.focus_task_id ?? null, false)), true;
    }
    if (route === "POST api/voice") {
      if (!voiceEnabled()) throw new HttpError(503, "распознавание голоса не настроено");
      const audio = await body(req, 25_000_000);
      const ext = String(req.headers["content-type"] ?? "").includes("mp4") ? "m4a" : "webm";
      const text = await transcribe(audio, `voice.${ext}`);
      if (!text) throw new HttpError(422, "не разобрал голос");
      const focus = Number(url.searchParams.get("task")) || null;
      return json(res, 200, { transcript: text, ...(await captureWithFocus(text, focus, true)) }), true;
    }
    if (method === "POST" && (m = /^api\/tasks\/(\d+)\/unstick$/.exec(p))) {
      const b = await jsonBody(req, Unstick);
      return json(res, 200, await unstick(+m[1], b)), true;
    }

    if (route === "GET api/push") {
      return json(res, 200, { enabled: pushEnabled(), key: config.vapidPublic, devices: (await subs()).length }), true;
    }
    if (route === "POST api/push/subscribe") {
      const b = await jsonBody(req, z.object({ endpoint: z.string().url().max(1000), keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }) }));
      if (!pushEnabled()) throw new HttpError(503, "уведомления не настроены на сервере");
      const n = await addSub({ endpoint: b.endpoint, keys: b.keys }, String(req.headers["user-agent"] ?? ""));
      return json(res, 200, { ok: true, devices: n }), true;
    }
    if (route === "POST api/push/unsubscribe") {
      const b = await jsonBody(req, z.object({ endpoint: z.string().max(1000) }));
      await removeSub(b.endpoint);
      return json(res, 200, { ok: true }), true;
    }
    if (route === "POST api/push/test") {
      const n = await notify({ title: "Диспетчер", body: "Уведомления работают ✓", tag: "test" });
      return json(res, 200, { sent: n }), true;
    }

    if (route === "GET api/today") {
      const day = Math.max(0, Math.min(6, Number(url.searchParams.get("day") ?? 0) || 0));
      return json(res, 200, await today(day)), true;
    }

    if (route === "GET api/week") {
      const offset = Math.max(0, Math.min(4, Number(url.searchParams.get("offset") ?? 0) || 0));
      return json(res, 200, await week(offset)), true;
    }
    if (route === "POST api/plan") {
      // Новый порядок дня после перетаскивания; date = null — снять закрепление (в «Позже»)
      const b = await jsonBody(req, z.object({
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
        ids: z.array(z.number().int().positive()).max(200),
      }));
      if (b.date) await pinDay(b.date, b.ids);
      else await prisma.task.updateMany({ where: { id: { in: b.ids } }, data: { plan_date: null, plan_order: null } });
      await resetNow(); // «Сейчас» пересчитается с учётом плана
      scheduleRecompute("plan");
      return json(res, 200, { ok: true }), true;
    }
    if (route === "POST api/plan/move") {
      // Перенос одной задачи на день из шторки (без перетаскивания): встаёт в конец закреплённых
      const b = await jsonBody(req, z.object({ id: z.number().int().positive(), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable() }));
      await prisma.task.update({ where: { id: b.id }, data: b.date ? { plan_date: b.date, plan_order: 999 } : { plan_date: null, plan_order: null } });
      await resetNow();
      scheduleRecompute("plan-move");
      return json(res, 200, { ok: true }), true;
    }
    if (route === "POST api/plan/reset") {
      const s = await getSettings();
      const n = await resetPlan(dayKey(new Date(), s.tz));
      await resetNow();
      scheduleRecompute("plan-reset");
      return json(res, 200, { reset: n }), true;
    }

    if (route === "GET api/pairs") {
      const ratings = await getKey("class_ratings", {});
      const titles = await classTitles();
      return json(res, 200, { pairs: titles.map((t) => ({ key: t, short: classShort(t), rating: ratings[t] ?? null })) }), true;
    }
    if (route === "POST api/pairs") {
      const b = await jsonBody(req, z.object({ key: z.string().min(1).max(300), rating: z.number().int().min(0).max(3).nullable() }));
      const ratings = { ...(await getKey("class_ratings", {})) };
      if (b.rating === null) delete ratings[b.key];
      else ratings[b.key] = b.rating;
      await setKey("class_ratings", ratings);
      scheduleRecompute("pairs");
      return json(res, 200, { ok: true }), true;
    }

    if (route === "GET api/daysoff") {
      const s = await getSettings();
      return json(res, 200, await daysOffView(new Date(), s.tz)), true;
    }
    if (route === "POST api/daysoff") {
      const b = await jsonBody(req, z.object({ day: z.string().max(10), on: z.boolean() }));
      const s = await getSettings();
      try {
        await setDayOff(b.day, b.on, new Date(), s.tz);
      } catch (e) {
        if (e instanceof DayOffError) throw new HttpError(400, e.message);
        throw e;
      }
      await prisma.event.create({ data: { type: "day_off", reason: `${b.on ? "on" : "off"}:${b.day}` } });
      scheduleRecompute("dayoff");
      return json(res, 200, { ok: true, ...(await daysOffView(new Date(), s.tz)) }), true;
    }
    if (route === "POST api/daysoff/limit") {
      const b = await jsonBody(req, z.object({ max: z.number().int().nullable() }));
      try { await setWeekMax(b.max); } catch (e) { if (e instanceof DayOffError) throw new HttpError(400, e.message); throw e; }
      const s = await getSettings();
      return json(res, 200, { ok: true, ...(await daysOffView(new Date(), s.tz)) }), true;
    }
    if (route === "GET api/schedules") return json(res, 200, { schedules: await schedulesView() }), true;
    if (route === "POST api/schedules") {
      // Сохранение качает календари по ссылкам — не чаще 30 раз за 10 минут
      if (rateLimited(`sched:${ctx.user?.id ?? "legacy"}`, 30, 600_000)) return json(res, 429, { error: "слишком часто — попробуйте через несколько минут" }), true;
      const b = await jsonBody(req, SchedInput);
      try {
        const r = await saveSchedule(b);
        await resetNow(); // «Сейчас» пересчитается с новым расписанием
        return json(res, 200, { ...r, schedules: await schedulesView() }), true;
      } catch (e) { if (e instanceof SchedError) throw new HttpError(e.code, e.message); throw e; }
    }
    if (route === "POST api/schedules/delete") {
      const b = await jsonBody(req, z.object({ id: z.string().min(1).max(24) }));
      try { await deleteSchedule(b.id); } catch (e) { if (e instanceof SchedError) throw new HttpError(e.code, e.message); throw e; }
      await resetNow();
      return json(res, 200, { schedules: await schedulesView() }), true;
    }
    if (route === "POST api/schedules/mark") {
      const b = await jsonBody(req, MarkInput);
      try { await markDay(b); } catch (e) { if (e instanceof SchedError) throw new HttpError(e.code, e.message); throw e; }
      await resetNow();
      return json(res, 200, { ok: true }), true;
    }

    if (route === "GET api/context") {
      const doc = await getContext();
      // Google Doc — только у владельца; у остальных контекст живёт в БД и правится в приложении
      const owner = ctx.legacy || ctx.user?.id === OWNER_USER_ID;
      return json(res, 200, {
        text: doc?.text ?? "", updated_at: doc?.updated_at ?? null, curated_at: doc?.curated_at ?? null,
        pushed_at: owner ? doc?.pushed_at ?? null : null, can_write: canWriteDoc(), owner,
        doc_url: owner && config.gdocId ? `https://docs.google.com/document/d/${config.gdocId}/edit` : null,
      }), true;
    }
    if (route === "POST api/context") {
      const b = await jsonBody(req, z.object({ text: z.string().max(30000) }));
      await setContext(b.text);
      const doc = await getContext();
      return json(res, 200, { text: doc?.text ?? "", updated_at: doc?.updated_at ?? null }), true;
    }
    if (route === "POST api/context/curate") {
      const r = await curateContext("manual");
      return json(res, 200, { result: r }), true;
    }

    if (route === "GET api/stats") {
      const w = Math.max(0, Math.min(104, Number(url.searchParams.get("week") ?? 0) || 0));
      return json(res, 200, await statsOut(w)), true;
    }
    if (route === "POST api/stats/goal") {
      const b = await jsonBody(req, z.object({ min: z.number().int().refine(validGoal, "цель — от 10 минут до 16 часов, шаг 5 минут") }));
      await setKey("stats_goal_min", b.min);
      return json(res, 200, await statsOut(0)), true;
    }
    if (method === "POST" && (m = /^api\/sessions\/(\d+)$/.exec(p))) {
      return json(res, 200, await editSession(+m[1], await jsonBody(req, SessionEdit))), true;
    }

    return json(res, 404, { error: "нет такого" }), true;
  } catch (e) {
    if (e instanceof HttpError) return json(res, e.code, { error: e.message }), true;
    log.error({ tag: "web", route: `${method} ${p}`, err: String(e), stack: (e as Error)?.stack?.split("\n").slice(0, 3).join(" | ") }, "web error");
    return json(res, 500, { error: "ошибка сервера" }), true;
  }
}
