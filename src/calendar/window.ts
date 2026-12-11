// Свободное окно с учётом календаря, расписаний (пары, уроки, работа) с оценками 0–3 и дороги.
import { atLocalTime, hhmm, inLocalRange, minutesBetween } from "../time.js";
import { BLOCK_NOUN, COMMUTE_LABEL, effectiveRating, homeKey, localDay, type SchedMeta } from "./schedules.js";

export interface BusyEvent {
  start_at: Date;
  end_at: Date;
  title: string;
  busy: boolean;
  kind?: string; // event | class (блок расписания)
  source?: string | null;
}

/**
 * Оценка пары: 0 — не иду; 1 — могу работать на паре; 2 — только мелкие задачи; 3 — не могу работать.
 * Пара без оценки считается 3 — безопасно.
 */
export type ClassRating = 0 | 1 | 2 | 3;
export const RATING_LABEL: Record<ClassRating, string> = { 0: "⚪ не иду", 1: "🟢 работаю", 2: "🟡 мелочи", 3: "🔴 не могу" };

export type SegKind = "busy" | "small";
export interface Segment { start: Date; end: Date; kind: SegKind; label: string; source?: string }

export const WINDOW_CAP_MIN = 240;
export const SMALL_TASK_MIN = 15;

export interface WindowInfo {
  windowMin: number;
  windowEndsAt: Date;
  windowNote: string | null;
  smallOnly: boolean; // на паре с оценкой 2 и в дороге — только мелкие задачи с телефона
  startsAt: Date; // > now, если сейчас занято и окно — после
}

function short(s: string): string {
  const c = [...s];
  return c.length > 24 ? c.slice(0, 23).join("") + "…" : s;
}

/** Предмет без типа занятия — для подписей: «Базы данных (Лабораторная работа)» → «Базы данных» */
export function subject(title: string): string {
  return title.replace(/\s*\(.*$/, "").trim();
}

/** Расписания человека и исключения на день. Без них — как раньше: все блоки — пары вуза с общей дорогой. */
export interface SegCtx { meta?: Map<string, SchedMeta>; marks?: Record<string, number> }

export function buildSegments(events: BusyEvent[], ratings: Record<string, number>, commuteMin: number, tz: string, ctx: SegCtx = {}): Segment[] {
  const segs: Segment[] = [];
  // Посещаемые блоки по расписанию и дню: дорога — до первого и после последнего
  const attended = new Map<string, { first: Date; last: Date; meta: SchedMeta; day: string }>();
  for (const e of events) {
    if (e.kind === "class") {
      const meta: SchedMeta = (e.source && ctx.meta?.get(e.source)) || { id: "", kind: "uni", name: "Вуз", commute: commuteMin, source: e.source ?? "", ics: true };
      const r = effectiveRating(e, ratings, ctx.marks, tz) as ClassRating;
      if (r === 0) continue;
      const day = localDay(e.start_at, tz);
      const k = `${meta.source}|${day}`;
      const d = attended.get(k);
      if (!d) attended.set(k, { first: e.start_at, last: e.end_at, meta, day });
      else {
        if (e.start_at < d.first) d.first = e.start_at;
        if (e.end_at > d.last) d.last = e.end_at;
      }
      const noun = BLOCK_NOUN[meta.kind];
      const label = noun ? `${noun} «${short(subject(e.title))}»` : `«${short(e.title)}»`;
      if (r === 2) segs.push({ start: e.start_at, end: e.end_at, kind: "small", label, source: meta.source });
      if (r === 3) segs.push({ start: e.start_at, end: e.end_at, kind: "busy", label, source: meta.source });
      continue;
    }
    if (e.busy) segs.push({ start: e.start_at, end: e.end_at, kind: "busy", label: `«${short(e.title)}»` });
  }
  for (const { first, last, meta, day } of attended.values()) {
    if (meta.commute <= 0 || ctx.marks?.[homeKey(day, meta.source)]) continue; // удалённо или «сегодня из дома»
    const [to, back] = COMMUTE_LABEL[meta.kind];
    segs.push({ start: new Date(first.getTime() - meta.commute * 60000), end: first, kind: "small", label: to, source: meta.source });
    segs.push({ start: last, end: new Date(last.getTime() + meta.commute * 60000), kind: "small", label: back, source: meta.source });
  }
  return segs.sort((a, b) => +a.start - +b.start);
}

/** Конец непрерывной цепочки сегментов данного вида, начиная с момента t */
function runEnd(t: Date, segs: Segment[], kind: SegKind): { end: Date; label: string } {
  let end = t;
  let label = "";
  for (let changed = true; changed;) {
    changed = false;
    for (const s of segs) {
      if (s.kind === kind && s.start <= end && s.end > end) {
        if (!label) label = s.label;
        end = s.end;
        changed = true;
      }
    }
  }
  return { end, label };
}

export function computeWindow(
  now: Date, segments: Segment[], tz: string, quietFrom: string, quietTo: string, depth = 0,
): WindowInfo {
  const segs = segments.filter((s) => s.end > now);
  const at = (t: Date, kind: SegKind) => segs.some((s) => s.kind === kind && s.start <= t && s.end > t);

  // Сейчас нельзя работать: планируем на время после
  if (at(now, "busy") && depth < 5) {
    const { end, label } = runEnd(now, segs, "busy");
    const after = computeWindow(end, segs, tz, quietFrom, quietTo, depth + 1);
    return {
      ...after,
      windowNote: `сейчас ${label} до ${hhmm(end, tz)} — это на после${after.windowNote ? ` · ${after.windowNote}` : ""}`,
    };
  }

  // На паре с оценкой 2 или в дороге: только мелочи
  if (at(now, "small")) {
    let { end, label } = runEnd(now, segs, "small");
    const nextBusy = segs.find((s) => s.kind === "busy" && s.start > now && s.start < end);
    if (nextBusy) end = nextBusy.start;
    return {
      windowMin: Math.max(0, minutesBetween(now, end)), windowEndsAt: end, startsAt: now, smallOnly: true,
      windowNote: `${label} до ${hhmm(end, tz)} — только мелкие задачи с телефона`,
    };
  }

  let end = new Date(now.getTime() + WINDOW_CAP_MIN * 60000);
  let note: string | null = null;
  const next = segs.find((s) => s.start > now);
  if (next && next.start < end) {
    end = next.start;
    note = `до ${next.label} в ${hhmm(next.start, tz)}`;
  }
  if (!inLocalRange(now, quietFrom, quietTo, tz)) {
    let q = atLocalTime(now, quietFrom, tz);
    if (q <= now) q = atLocalTime(now, quietFrom, tz, 1);
    if (q < end) {
      end = q;
      note = `до отбоя в ${quietFrom}`;
    }
  }
  return { windowMin: Math.max(0, minutesBetween(now, end)), windowEndsAt: end, windowNote: note, smallOnly: false, startsAt: now };
}

/** Свободные окна дня между from и to (для утреннего плана): без занятых и «мелких» отрезков */
export function freeSlots(from: Date, to: Date, segments: Segment[], minLen = 15): Array<{ start: Date; end: Date }> {
  const blocks = segments.filter((s) => s.end > from && s.start < to).sort((a, b) => +a.start - +b.start);
  const slots: Array<{ start: Date; end: Date }> = [];
  let cur = from;
  for (const b of blocks) {
    if (b.start > cur && minutesBetween(cur, b.start) >= minLen) slots.push({ start: cur, end: b.start });
    if (b.end > cur) cur = b.end;
  }
  if (to > cur && minutesBetween(cur, to) >= minLen) slots.push({ start: cur, end: to });
  return slots;
}

/** Нормализация названия пары из фида: «Базы данных (Лабораторная работа) [pleh.tech]» */
export function classKey(summary: string): string {
  return summary.replace(/\\,/g, ",").replace(/\s*\[[^\]]*\]\s*$/g, "").replace(/\s+/g, " ").trim();
}

/** Коротко для кнопки: «Базы данных · лаб», «Иностранный язык · практ · пг1» */
export function classShort(key: string): string {
  const m = /^(.*?)\s*\((.*?)\)\s*(?:,\s*подгруппа\s*(\d+))?$/.exec(key);
  if (!m) return key;
  const type = m[2]
    .replace(/^Лекция$/i, "лек").replace(/^Практическое занятие$/i, "практ").replace(/^Лабораторная работа$/i, "лаб")
    .replace(/^Диф\. зачет.*$/i, "зачёт");
  return [m[1], type, m[3] ? `пг${m[3]}` : null].filter(Boolean).join(" · ");
}
