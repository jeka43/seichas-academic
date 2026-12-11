// Часовые пояса без внешних библиотек: всё хранится в UTC, показывается в TZ владельца.

export interface ZonedParts {
  y: number; m: number; d: number; h: number; min: number; s: number; wd: number; // wd: 0=вс
}

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function fmt(tz: string): Intl.DateTimeFormat {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: tz, hourCycle: "h23", weekday: "short",
      year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
    });
    fmtCache.set(tz, f);
  }
  return f;
}

const WD: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

export function zoned(date: Date, tz: string): ZonedParts {
  const p: Record<string, string> = {};
  for (const part of fmt(tz).formatToParts(date)) p[part.type] = part.value;
  return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour, min: +p.minute, s: +p.second, wd: WD[p.weekday] ?? 0 };
}

/** Смещение TZ относительно UTC в минутах для момента date */
export function tzOffsetMin(date: Date, tz: string): number {
  const z = zoned(date, tz);
  const asUtc = Date.UTC(z.y, z.m - 1, z.d, z.h, z.min, z.s);
  return Math.round((asUtc - Math.floor(date.getTime() / 1000) * 1000) / 60000);
}

/** Локальное время в TZ → момент UTC */
export function fromZoned(y: number, m: number, d: number, h: number, min: number, tz: string): Date {
  const guess = Date.UTC(y, m - 1, d, h, min);
  const off1 = tzOffsetMin(new Date(guess), tz);
  let t = guess - off1 * 60000;
  const off2 = tzOffsetMin(new Date(t), tz);
  if (off2 !== off1) t = guess - off2 * 60000;
  return new Date(t);
}

export function startOfDay(date: Date, tz: string, addDays = 0): Date {
  const z = zoned(date, tz);
  const base = new Date(Date.UTC(z.y, z.m - 1, z.d + addDays));
  return fromZoned(base.getUTCFullYear(), base.getUTCMonth() + 1, base.getUTCDate(), 0, 0, tz);
}

/** «HH:MM» сегодня (+addDays) в TZ */
export function atLocalTime(date: Date, hhmm: string, tz: string, addDays = 0): Date {
  const [h, mi] = hhmm.split(":").map(Number);
  const z = zoned(date, tz);
  const base = new Date(Date.UTC(z.y, z.m - 1, z.d + addDays));
  return fromZoned(base.getUTCFullYear(), base.getUTCMonth() + 1, base.getUTCDate(), h, mi, tz);
}

export function isoLocal(date: Date, tz: string): string {
  const z = zoned(date, tz);
  const off = tzOffsetMin(date, tz);
  const sign = off >= 0 ? "+" : "-";
  const a = Math.abs(off);
  const p2 = (n: number) => String(n).padStart(2, "0");
  return `${z.y}-${p2(z.m)}-${p2(z.d)}T${p2(z.h)}:${p2(z.min)}${sign}${p2(Math.floor(a / 60))}:${p2(a % 60)}`;
}

const WD_RU = ["вс", "пн", "вт", "ср", "чт", "пт", "сб"];
const WD_RU_FULL = ["Воскресенье", "Понедельник", "Вторник", "Среда", "Четверг", "Пятница", "Суббота"];
const MONTHS_RU = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];

export function hhmm(date: Date, tz: string): string {
  const z = zoned(date, tz);
  return `${String(z.h).padStart(2, "0")}:${String(z.min).padStart(2, "0")}`;
}

/** «сегодня 18:00», «завтра 18:00», «пт 18:00», «25.11 18:00» */
export function humanDue(date: Date, now: Date, tz: string): string {
  const dayDiff = Math.round((startOfDay(date, tz).getTime() - startOfDay(now, tz).getTime()) / 86400000);
  const t = hhmm(date, tz);
  const time = t === "23:59" || t === "00:00" ? "" : ` ${t}`;
  if (dayDiff === 0) return `сегодня${time}`;
  if (dayDiff === 1) return `завтра${time}`;
  if (dayDiff === -1) return `вчера${time}`;
  if (dayDiff > 1 && dayDiff < 7) return `${WD_RU[zoned(date, tz).wd]}${time}`;
  const z = zoned(date, tz);
  return `${String(z.d).padStart(2, "0")}.${String(z.m).padStart(2, "0")}${time}`;
}

export function humanDate(date: Date, tz: string): string {
  const z = zoned(date, tz);
  return `${WD_RU_FULL[z.wd]}, ${z.d} ${MONTHS_RU[z.m - 1]}`;
}

export function weekdayRu(date: Date, tz: string): string {
  return WD_RU_FULL[zoned(date, tz).wd];
}

export function minutesBetween(a: Date, b: Date): number {
  return Math.round((b.getTime() - a.getTime()) / 60000);
}

/** Попадает ли локальное время в интервал «HH:MM–HH:MM» (может переходить через полночь) */
export function inLocalRange(date: Date, from: string, to: string, tz: string): boolean {
  const z = zoned(date, tz);
  const cur = z.h * 60 + z.min;
  const [fh, fm] = from.split(":").map(Number);
  const [th, tm] = to.split(":").map(Number);
  const f = fh * 60 + fm, t = th * 60 + tm;
  return f <= t ? cur >= f && cur < t : cur >= f || cur < t;
}
