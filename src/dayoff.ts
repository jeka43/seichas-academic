// Выходной: в этот день серии не прерываются (и не растут), уведомлений почти нет —
// по регулярным делам только одно «Пора» без повторов каждые 5 минут, без утренней сводки и напоминания о серии.
// Жёсткий срок через 2 часа по-прежнему напоминается: его пропуск дороже тишины.
import { getKey, setKey } from "./settings.js";
import { addDaysKey, localDay } from "./calendar/schedules.js";

export const DAYOFF_AHEAD_DAYS = 60; // выходной можно взять на 2 месяца вперёд
export const WEEK_MAX_OPTIONS = [1, 2, 3]; // лимит выходных в неделю; без лимита — null
const KEEP_DAYS = 400; // прошлые выходные нужны сериям (история — 400 дней)
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function daysOff(): Promise<Set<string>> {
  return new Set((await getKey("days_off", [])) ?? []);
}

export async function isDayOff(now: Date, tz: string): Promise<boolean> {
  return (await daysOff()).has(localDay(now, tz));
}

/** Без повторов, по порядку, без слишком старых */
export function pruneDaysOff(list: string[], today: string): string[] {
  const since = addDaysKey(today, -KEEP_DAYS);
  return [...new Set(list.filter((d) => DAY_RE.test(d) && d >= since))].sort();
}

export class DayOffError extends Error {}

/** Понедельник недели, в которую попадает день (ключи ГГГГ-ММ-ДД) */
export function weekStart(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  return addDaysKey(day, -((new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7));
}

/** Лимит выходных в неделю: null — без ограничений */
export async function weekMax(): Promise<number | null> {
  const v = await getKey("days_off_week_max", null);
  return typeof v === "number" && WEEK_MAX_OPTIONS.includes(v) ? v : null;
}

export async function setWeekMax(max: number | null): Promise<void> {
  if (max !== null && !WEEK_MAX_OPTIONS.includes(max)) throw new DayOffError("такого лимита нет");
  await setKey("days_off_week_max", max);
}

const MONTHS = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];
function weekName(ws: string, today: string): string {
  const cur = weekStart(today);
  if (ws === cur) return "На этой неделе";
  if (ws === addDaysKey(cur, 7)) return "На следующей неделе";
  const [, m, d] = ws.split("-").map(Number);
  return `На неделе с ${d} ${MONTHS[m - 1]}`;
}

/** Взять или отменить выходной. Задним числом нельзя: выходной — не способ спасти пропущенный день. */
export async function setDayOff(day: string, on: boolean, now: Date, tz: string): Promise<string[]> {
  if (!DAY_RE.test(day) || Number.isNaN(Date.parse(day))) throw new DayOffError("неверная дата");
  const today = localDay(now, tz);
  if (day < today) throw new DayOffError("прошедший день не сделать выходным");
  if (day > addDaysKey(today, DAYOFF_AHEAD_DAYS)) throw new DayOffError("выходной — не дальше чем на 2 месяца вперёд");
  const cur = (await getKey("days_off", [])) ?? [];
  const max = on && !cur.includes(day) ? await weekMax() : null;
  if (max) {
    // Лимит считает все выходные недели, и прошедшие тоже; уже взятые при снижении лимита не отменяются
    const ws = weekStart(day), used = cur.filter((d) => d !== day && weekStart(d) === ws).length;
    if (used >= max) {
      throw new DayOffError(`${weekName(ws, today)} уже ${used} ${used === 1 ? "выходной" : "выходных"} — это ваш лимит (${max} в неделю). Поменять: «Ещё» → «Выходной».`);
    }
  }
  const next = pruneDaysOff(on ? [...cur, day] : cur.filter((d) => d !== day), today);
  await setKey("days_off", next);
  return next;
}

/** Для экрана «Выходной»: ближайшие, взятые с начала этой недели (для лимита) и сам лимит */
export async function daysOffView(now: Date, tz: string) {
  const today = localDay(now, tz), ws = weekStart(today), all = [...(await daysOff())].sort();
  return {
    today, list: all.filter((d) => d >= today), taken: all.filter((d) => d >= ws),
    ahead: DAYOFF_AHEAD_DAYS, week_max: await weekMax(), week_max_options: WEEK_MAX_OPTIONS,
  };
}

/** Ближайшие выходные начиная с сегодня — для экрана */
export async function upcomingDaysOff(now: Date, tz: string): Promise<string[]> {
  const today = localDay(now, tz);
  return [...(await daysOff())].filter((d) => d >= today).sort();
}
