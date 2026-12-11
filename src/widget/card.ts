// Данные карточки «Сейчас» (chat_data ≤ 1024 байта) — протокол из ТЗ.
import { LIMITS, type Decision } from "../planner/types.js";
import { truncate, estimate } from "../planner/core.js";
import { humanDue } from "../time.js";
import { config } from "../config.js";

export const CHAT_DATA_LIMIT = 1024;

export type CardMode = "rec" | "think" | "focus" | "stale" | "brk" | "empty";

export interface CardTask {
  id: number;
  ti: string; // название ≤ 60
  p: string | null; // проект
  min: number; // сколько займёт: задача целиком или часть, которая влезает в окно
  why?: string; // ≤ 120
  c?: number | null; // уверенность
  f?: 0 | 1; // 1 — влезает целиком, 0 — только часть
  d?: string; // срок: «пт 18:00»
  h?: 1; // жёсткий срок
  r?: 1; // ежедневная
}

export interface CardData {
  v: 1;
  m: CardMode;
  t?: CardTask;
  alt?: Array<[number, string, number]>;
  win?: number;
  exp?: number; // unix: когда карточка устаревает
  red?: string; // защищённая задача, которая не влезает
  note?: string; // «календарь не обновлялся 3 ч», окно
  s?: number; // unix-время старта фокуса
  prev?: string; // «✓ 35 мин» после завершения
}

export function bytes(s: string): number {
  return Buffer.byteLength(s, "utf8");
}

export function cardFromDecision(d: Decision, now: Date, windowEndsAt: Date | null, prev?: string, tz = config.tz): CardData {
  const exp = windowEndsAt ? Math.floor(windowEndsAt.getTime() / 1000) : undefined;
  if (d.mode !== "rec" || !d.chosen) {
    return clean({ v: 1, m: d.mode, red: d.red ?? undefined, note: d.note ?? undefined, win: d.windowMin, prev });
  }
  const t = d.chosen.task;
  const card: CardData = {
    v: 1,
    m: "rec",
    t: {
      id: t.id,
      ti: truncate(t.title, LIMITS.title),
      p: t.project_short,
      min: d.chosen.fit === "full" ? estimate(t) : Math.min(estimate(t), d.windowMin),
      why: d.why ? truncate(d.why, LIMITS.why) : undefined,
      c: d.confidence !== null ? Math.round(d.confidence * 10) / 10 : undefined,
      f: d.chosen.fit === "full" ? 1 : 0,
      d: t.due_at ? humanDue(t.due_at, now, tz) : undefined,
      h: t.due_at && t.due_kind === "hard" ? 1 : undefined,
      r: t.recur === "daily" || t.slot ? 1 : undefined,
    },
    alt: d.alts.map((a) => [a.task.id, truncate(a.task.title, LIMITS.alt_title), estimate(a.task)] as [number, string, number]),
    win: d.windowMin,
    exp,
    red: d.red ?? undefined,
    note: d.note ?? undefined,
    prev,
  };
  return fitCard(clean(card));
}

export function focusCard(taskId: number, title: string, project: string | null, min: number, startedAt: number): CardData {
  return fitCard({
    v: 1, m: "focus", s: startedAt,
    t: { id: taskId, ti: truncate(title, LIMITS.title), p: project, min },
  });
}

/** Ужимает карточку до 1024 байт: сначала why, потом альтернативы, потом остальное */
export function fitCard(card: CardData): CardData {
  const c: CardData = JSON.parse(JSON.stringify(card));
  const size = () => bytes(JSON.stringify(c));
  if (size() <= CHAT_DATA_LIMIT) return c;
  if (c.t?.why) {
    for (const n of [90, 60, 40]) {
      c.t.why = truncate(c.t.why, n);
      if (size() <= CHAT_DATA_LIMIT) return c;
    }
    delete c.t.why;
    if (size() <= CHAT_DATA_LIMIT) return c;
  }
  while (c.alt && c.alt.length > 0) {
    c.alt.pop();
    if (c.alt.length === 0) delete c.alt;
    if (size() <= CHAT_DATA_LIMIT) return c;
  }
  delete c.note;
  if (size() <= CHAT_DATA_LIMIT) return c;
  if (c.red) c.red = truncate(c.red, 30);
  if (c.t) c.t.ti = truncate(c.t.ti, 40);
  if (size() <= CHAT_DATA_LIMIT) return c;
  if (c.t) delete c.t.d;
  delete c.red;
  delete c.prev;
  return c;
}

function clean<T extends object>(o: T): T {
  for (const k of Object.keys(o) as Array<keyof T>) if (o[k] === undefined) delete o[k];
  return o;
}

/** caption: строка в списке чатов, уведомлении и на клиентах без виджетов */
export function captionFor(c: CardData): string {
  const t = c.t;
  switch (c.m) {
    case "rec":
      return t ? `▶ Сейчас: ${t.ti} (~${t.min} мин)` : "Сейчас";
    case "focus":
      return t ? `⏱ В работе: ${t.ti}` : "В работе";
    case "think":
      return "Пересчитываю…";
    case "brk":
      return "☕ Перерыв 15 минут — потом /now";
    case "empty":
      return "Нет подходящих задач — напиши новую или /tasks";
    case "stale":
      return "Устарело — /now";
  }
}

export const STALE: CardData = { v: 1, m: "stale" };
export const THINK = (prev?: CardData): CardData => clean({ v: 1, m: "think", t: prev?.t, prev: undefined }) as CardData;
