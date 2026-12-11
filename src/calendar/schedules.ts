// Расписания: вуз, школа, работа, другое. У человека их может быть несколько.
// Источник — ссылка-календарь (ICS) или ручная неделя (день, время, название; чётные/нечётные недели; даты действия).
// Блоки расписаний лежат в calendar_events с kind "class" — как пары владельца, поэтому окно «Сейчас», план дня,
// неделя и утро учитывают их без отдельного кода. Оценка блока — по названию, постоянно (class_ratings);
// исключения на конкретный день («сегодня не иду», «сегодня из дома») — в schedule_marks.
// Пары владельца (classes_url + commute_min из настроек) — первое расписание «Вуз»: хранятся по-старому, бот работает как раньше.
import { fromZoned, zoned } from "../time.js";
import type { UserSettings } from "../settings.js";

export type SchedKind = "uni" | "school" | "work" | "other";
export const SCHED_KINDS: SchedKind[] = ["uni", "school", "work", "other"];

export interface SchedItem {
  id: string;
  wd: number; // 1 — понедельник … 7 — воскресенье
  start: string; // ЧЧ:ММ
  end: string;
  title: string;
  parity: "odd" | "even" | null; // только нечётные / чётные недели
}

export interface Schedule {
  id: string;
  kind: SchedKind;
  name: string;
  commute_min: number; // дорога в одну сторону; 0 — удалённо
  url: string | null; // ссылка-календарь (секрет: наружу — только адрес сайта)
  items: SchedItem[]; // ручная неделя
  odd_monday: string | null; // понедельник нечётной недели — от него считается чётность
  from: string | null; // действует с (ГГГГ-ММ-ДД)
  to: string | null; // действует по
}

export const MAX_SCHED_ITEMS = 120;

/** Пары владельца из старых настроек */
export const LEGACY_ID = "classes";

export interface SchedMeta { id: string; kind: SchedKind; name: string; commute: number; source: string; ics: boolean }

export const DEFAULT_NAME: Record<SchedKind, string> = { uni: "Вуз", school: "Школа", work: "Работа", other: "Занятия" };

/** Ключ источника без секретной части ссылки (в логах и БД не храним полный URL) */
export function sourceKey(url: string): string {
  try {
    const u = new URL(url.replace(/^webcal:/, "https:"));
    let h = 0;
    for (const ch of url) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return `${u.hostname}#${h.toString(36)}`;
  } catch {
    return `bad#${url.length}`;
  }
}

export const sourceOf = (s: Pick<Schedule, "id" | "url">): string => (s.url ? sourceKey(s.url) : `manual#${s.id}`);

/** Все расписания человека: пары из старых настроек (если подключены) и добавленные в приложении */
export function allSchedules(s: Pick<UserSettings, "classes_url" | "commute_min">, list: Schedule[] | null | undefined): Schedule[] {
  const legacy: Schedule[] = s.classes_url
    ? [{ id: LEGACY_ID, kind: "uni", name: "Вуз", commute_min: s.commute_min, url: s.classes_url, items: [], odd_monday: null, from: null, to: null }]
    : [];
  return [...legacy, ...(list ?? [])];
}

export function metaMap(all: Schedule[]): Map<string, SchedMeta> {
  const m = new Map<string, SchedMeta>();
  for (const x of all) {
    const source = sourceOf(x);
    if (!m.has(source)) m.set(source, { id: x.id, kind: x.kind, name: x.name, commute: x.commute_min, source, ics: !!x.url });
  }
  return m;
}

// ---------- Дни и недели ----------

const p2 = (n: number) => String(n).padStart(2, "0");

/** ГГГГ-ММ-ДД в часовом поясе */
export function localDay(d: Date, tz: string): string {
  const z = zoned(d, tz);
  return `${z.y}-${p2(z.m)}-${p2(z.d)}`;
}

const ymd = (key: string) => key.split("-").map(Number) as [number, number, number];
const utcDays = (key: string) => { const [y, m, d] = ymd(key); return Date.UTC(y, m - 1, d) / 86400_000; };
const keyOfUtcDays = (n: number) => { const d = new Date(n * 86400_000); return `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}`; };

/** День недели 1 (пн) … 7 (вс) для даты ГГГГ-ММ-ДД */
export function weekdayOf(key: string): number {
  const wd = new Date(utcDays(key) * 86400_000).getUTCDay();
  return wd === 0 ? 7 : wd;
}

/** Понедельник недели, в которую входит дата */
export function mondayOf(key: string): string {
  return keyOfUtcDays(utcDays(key) - (weekdayOf(key) - 1));
}

export function addDaysKey(key: string, n: number): string {
  return keyOfUtcDays(utcDays(key) + n);
}

/** Чётность недели: от понедельника нечётной недели. Без него — null (все недели одинаковые). */
export function parityOf(key: string, oddMonday: string | null): "odd" | "even" | null {
  if (!oddMonday) return null;
  const weeks = Math.round((utcDays(mondayOf(key)) - utcDays(mondayOf(oddMonday))) / 7);
  return ((weeks % 2) + 2) % 2 === 0 ? "odd" : "even";
}

/** Понедельник нечётной недели по ответу «эта неделя — чётная/нечётная» */
export function oddMondayFor(today: string, thisWeek: "odd" | "even"): string {
  const mon = mondayOf(today);
  return thisWeek === "odd" ? mon : addDaysKey(mon, -7);
}

// ---------- Ручная неделя → блоки календаря ----------

export interface GenRow { uid: string; start_at: Date; end_at: Date; title: string; busy: boolean; kind: string; source: string }

/** Блоки ручного расписания на дни [from; to): по дням недели, чётности и датам действия */
export function generateManual(s: Schedule, tz: string, now: Date, fromDays = -1, toDays = 35): GenRow[] {
  const rows: GenRow[] = [];
  const source = sourceOf(s);
  const today = localDay(now, tz);
  for (let i = fromDays; i < toDays; i++) {
    const key = addDaysKey(today, i);
    if (s.from && key < s.from) continue;
    if (s.to && key > s.to) continue;
    const wd = weekdayOf(key);
    const parity = parityOf(key, s.odd_monday);
    const [y, m, d] = ymd(key);
    for (const it of s.items) {
      if (it.wd !== wd) continue;
      if (it.parity && parity && it.parity !== parity) continue;
      const [sh, sm] = it.start.split(":").map(Number);
      const [eh, em] = it.end.split(":").map(Number);
      const start_at = fromZoned(y, m, d, sh, sm, tz);
      // Конец раньше начала — блок через полночь (ночная смена)
      const end_at = fromZoned(y, m, d + (eh * 60 + em <= sh * 60 + sm ? 1 : 0), eh, em, tz);
      rows.push({ uid: `m:${it.id}`, start_at, end_at, title: it.title, busy: true, kind: "class", source });
    }
  }
  return rows;
}

// ---------- Оценки и исключения на день ----------

/** Исключение на день: «ГГГГ-ММ-ДД|источник|название» → оценка 0–3; «ГГГГ-ММ-ДД|источник|~home» → без дороги */
export const markKey = (day: string, source: string, title: string) => `${day}|${source}|${title}`;
export const homeKey = (day: string, source: string) => `${day}|${source}|~home`;

/** Оценка блока: исключение на этот день → постоянная по названию → 3 («занят», безопасно) */
export function effectiveRating(
  e: { title: string; source?: string | null; start_at: Date }, ratings: Record<string, number>, marks: Record<string, number> | undefined, tz: string,
): number {
  if (marks && e.source) {
    const m = marks[markKey(localDay(e.start_at, tz), e.source, e.title)];
    if (m !== undefined) return m;
  }
  return ratings[e.title] ?? 3;
}

/** Старые исключения не копятся: держим с позавчера и не больше 400 */
export function pruneMarks(marks: Record<string, number>, today: string): Record<string, number> {
  const since = addDaysKey(today, -2);
  const entries = Object.entries(marks).filter(([k]) => k.slice(0, 10) >= since);
  return Object.fromEntries(entries.slice(-400));
}

// ---------- Подписи ----------

export const COMMUTE_LABEL: Record<SchedKind, [string, string]> = {
  uni: ["дорога в вуз", "дорога из вуза"],
  school: ["дорога в школу", "дорога из школы"],
  work: ["дорога на работу", "дорога с работы"],
  other: ["дорога туда", "дорога обратно"],
};
/** Как называть блок в подсказках: «пара «Базы данных»», «урок «Алгебра»», «Работа» */
export const BLOCK_NOUN: Record<SchedKind, string | null> = { uni: "пара", school: "урок", work: null, other: null };
