// Записи, сохранённые без ИИ: лимит подписки исчерпан или ИИ не ответил. Каждая лежит задачей «как есть».
// Когда ИИ снова доступен, запись разбирается заново — как если бы ИИ ответил сразу: сроки считаются от момента записи,
// задача «как есть» заменяется разобранными делами (тот же id) или убирается, если это была правка / «сделал».
// Если человек уже начал задачу, поправил или отложил её — не трогаем: его решение главнее.
import { prisma } from "./db.js";
import { getKey, setKey } from "./settings.js";
import { llmEnabled } from "./llm/llm.js";
import { log } from "./log.js";
import { perUser } from "./user.js";

export interface BacklogEntry {
  task_id: number;
  title: string; // название задачи «как есть»: поменялось — человек её уже поправил
  text: string;
  at: string; // момент записи
  voice: boolean;
  tries: number;
  next_at?: string | null; // ИИ не ответил — следующая попытка не раньше
}

const MAX_ENTRIES = 50;
const MAX_TRIES = 4; // ИИ работает, но эту запись не разбирает — после 4 попыток оставляем как есть
const RETRY_MS = 10 * 60_000;
const MAX_AGE_MS = 14 * 86400_000; // старше двух недель — уже неактуально переразбирать
const PER_TICK = 3;
// Человек уже что-то сделал с задачей — переразбор не нужен
const TOUCHED = ["started", "completed", "partial", "stuck", "aborted", "edited", "snoozed"];

export async function addToBacklog(e: BacklogEntry): Promise<void> {
  const list = (await getKey("ai_backlog", [])) ?? [];
  await setKey("ai_backlog", [...list.filter((x) => x.task_id !== e.task_id), e].slice(-MAX_ENTRIES));
}

export async function backlogSize(): Promise<number> {
  return ((await getKey("ai_backlog", [])) ?? []).length;
}

const same = (a: BacklogEntry, b: BacklogEntry) => a.task_id === b.task_id && a.at === b.at;

/** Убрать запись или отложить следующую попытку (список перечитывается: пока шёл разбор, могли добавиться новые) */
async function settle(e: BacklogEntry, patch: Partial<BacklogEntry> | null): Promise<void> {
  const list = (await getKey("ai_backlog", [])) ?? [];
  await setKey("ai_backlog", patch ? list.map((x) => (same(x, e) ? { ...x, ...patch } : x)) : list.filter((x) => !same(x, e)));
}

type Outcome = "done" | "skip" | "retry";

async function processEntry(e: BacklogEntry, now: Date): Promise<Outcome> {
  if (now.getTime() - Date.parse(e.at) > MAX_AGE_MS) return "skip";
  const t = await prisma.task.findUnique({ where: { id: e.task_id }, select: { status: true, title: true } });
  if (!t || !["active", "inbox"].includes(t.status) || t.title !== e.title) return "skip";
  if (await prisma.event.count({ where: { task_id: e.task_id, type: { in: TOUCHED } } })) return "skip";
  const { captureCore, AiUnavailable } = await import("./bot/capture.js");
  try {
    await captureCore(e.text, { transcript: e.voice, at: new Date(e.at), replaceTaskId: e.task_id });
    return "done";
  } catch (err) {
    if (err instanceof AiUnavailable) return "retry";
    throw err;
  }
}

const busy = perUser(() => false);

/** Ежеминутно: ИИ доступен — разобрать до трёх записей. Возвращает, сколько разобрано. */
export async function backlogTick(now = new Date()): Promise<number> {
  if (busy.get() || !llmEnabled()) return 0;
  const list = (await getKey("ai_backlog", [])) ?? [];
  const ready = list.filter((e) => !e.next_at || Date.parse(e.next_at) <= now.getTime()).slice(0, PER_TICK);
  if (!ready.length) return 0;
  busy.set(true);
  let done = 0;
  try {
    for (const e of ready) {
      if (!llmEnabled()) break; // лимит снова кончился — подождём
      let out: Outcome;
      try {
        out = await processEntry(e, now);
      } catch (err) {
        log.warn({ tag: "backlog", task: e.task_id, err: String(err).slice(0, 200) }, "backlog entry failed");
        out = "retry";
      }
      if (out === "retry" && e.tries + 1 < MAX_TRIES) {
        await settle(e, { tries: e.tries + 1, next_at: new Date(Date.now() + RETRY_MS).toISOString() });
      } else {
        await settle(e, null);
        if (out === "done") done++;
      }
      log.info({ tag: "backlog", task: e.task_id, out, tries: e.tries + 1 }, "backlog entry");
    }
  } finally {
    busy.set(false);
  }
  return done;
}
