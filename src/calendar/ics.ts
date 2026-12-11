// Синк read-only ICS-ссылок (iCloud/Google), пар и расписаний в calendar_events раз в 15 минут.
// Ручные расписания (неделя по дням) разворачиваются в блоки здесь же — на 5 недель вперёд.
import ical, { type VEvent, type ParameterValue, type CalendarResponse } from "node-ical";
import { prisma } from "../db.js";
import { getKey, getSettings, setKey } from "../settings.js";
import { classKey } from "./window.js";
import { allSchedules, generateManual, LEGACY_ID, sourceKey, sourceOf, type Schedule } from "./schedules.js";
import { safeGetText } from "./fetch.js";
import { log } from "../log.js";

export { sourceKey };

const LOOKBACK_MS = 24 * 3600_000;
const LOOKAHEAD_MS = 35 * 24 * 3600_000;
// Некоторые фиды (расписание вуза) отдают 403 без браузерного User-Agent
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";

function text(v: ParameterValue | undefined): string {
  if (!v) return "";
  return typeof v === "string" ? v : String((v as { val?: unknown }).val ?? "");
}

/** safe — ссылка из приложения (её ввёл пользователь): без внутренней сети, с лимитами размера */
export async function fetchIcs(url: string, safe = false): Promise<CalendarResponse> {
  if (safe) {
    const text = await safeGetText(url);
    if (!/BEGIN:VCALENDAR/i.test(text.slice(0, 2000))) throw new Error("по ссылке не календарь (нужен формат iCal / ICS)");
    return ical.sync.parseICS(text);
  }
  const res = await fetch(url.replace(/^webcal:/, "https:"), {
    headers: { "User-Agent": UA, Accept: "text/calendar, */*" },
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return ical.sync.parseICS(await res.text());
}

type Row = { uid: string; start_at: Date; end_at: Date; title: string; busy: boolean; kind: string; source: string };

/** Лимиты для календарей из приложения: повторы чаще раза в день и гигантские файлы не разворачиваем */
const SAFE_MAX_ROWS = 3000;
const SAFE_MAX_EVENTS = 5000;

export function expand(data: CalendarResponse, source: string, kind: "event" | "class", now: Date, safe = false): Row[] {
  const from = new Date(now.getTime() - LOOKBACK_MS);
  const to = new Date(now.getTime() + LOOKAHEAD_MS);
  const rows: Row[] = [];
  let seen = 0;
  for (const comp of Object.values(data)) {
    if (!comp || (comp as { type?: string }).type !== "VEVENT") continue;
    const ev = comp as VEvent;
    if (ev.status === "CANCELLED") continue;
    if (safe) {
      if (++seen > SAFE_MAX_EVENTS || rows.length >= SAFE_MAX_ROWS) break;
      // Повторы чаще раза в день (каждый час, минуту, секунду) — не расписание; rrule отдаёт частоту строкой или числом 4–6
      const freq = (ev.rrule as unknown as { options?: { freq?: number | string } } | undefined)?.options?.freq;
      if (typeof freq === "number" ? freq >= 4 : /^(HOURLY|MINUTELY|SECONDLY)$/i.test(String(freq ?? ""))) continue;
    }
    for (const inst of ical.expandRecurringEvent(ev, { from, to, expandOngoing: true })) {
      const start = new Date(inst.start);
      const end = inst.end ? new Date(inst.end) : new Date(start.getTime() + 30 * 60000);
      if (end <= from || start >= to) continue;
      const title = text(inst.summary) || "Событие";
      rows.push({
        uid: ev.uid, start_at: start, end_at: end, source, kind,
        title: kind === "class" ? classKey(title) : title,
        // Весь день и «свободно» не блокируют окно
        busy: !inst.isFullDay && inst.event.transparency !== "TRANSPARENT",
      });
    }
  }
  return rows;
}

export interface SyncResult { source: string; kind: string; events: number; error?: string; schedule?: string }

/** Есть что синхронизировать: календари, пары, расписания (ручные — чтобы неделя сдвигалась вперёд) */
export function hasCalendars(s: { ics: string[]; classes_url: string | null }, list: Schedule[] | null | undefined): boolean {
  return s.ics.length > 0 || !!s.classes_url || !!list?.length;
}

/** Есть ли календари по ссылкам — их свежесть показываем («не обновлялся N ч») */
export function hasIcsCalendars(s: { ics: string[]; classes_url: string | null }, list: Schedule[] | null | undefined): boolean {
  return s.ics.length > 0 || !!s.classes_url || !!list?.some((x) => x.url);
}

export async function syncCalendars(now = new Date()): Promise<SyncResult[]> {
  const s = await getSettings();
  const list = await getKey("schedules", []);
  const scheds = allSchedules(s, list);
  // Ссылки из старых настроек (бот владельца) — как раньше; добавленные в приложении — с защитой
  const sources: Array<{ url: string; kind: "event" | "class"; safe: boolean; schedule?: string }> = [
    ...s.ics.map((url) => ({ url, kind: "event" as const, safe: false })),
    ...scheds.filter((x) => x.url).map((x) => ({ url: x.url!, kind: "class" as const, safe: x.id !== LEGACY_ID, schedule: x.id })),
  ];
  const out: SyncResult[] = [];
  let anyOk = false;
  for (const { url, kind, safe, schedule } of sources) {
    const source = sourceKey(url);
    try {
      const rows = expand(await fetchIcs(url, safe), source, kind, now, safe);
      await prisma.$transaction([
        prisma.calendarEvent.deleteMany({ where: { source } }),
        prisma.calendarEvent.createMany({ data: rows, skipDuplicates: true }),
      ]);
      out.push({ source, kind, events: rows.length, schedule });
      anyOk = true;
    } catch (e) {
      const err = e instanceof Error ? e.message : String(e);
      log.warn({ tag: "calendar", source, err }, "ics sync failed");
      out.push({ source, kind, events: 0, error: err.slice(0, 200), schedule });
    }
  }
  // Ручные расписания: блоки по дням недели на 5 недель вперёд
  for (const x of scheds.filter((y) => !y.url)) {
    const source = sourceOf(x);
    const rows = generateManual(x, s.tz, now);
    await prisma.$transaction([
      prisma.calendarEvent.deleteMany({ where: { source } }),
      prisma.calendarEvent.createMany({ data: rows, skipDuplicates: true }),
    ]);
    out.push({ source, kind: "class", events: rows.length, schedule: x.id });
  }
  // Удалить события источников, которых больше нет в настройках
  const keep = [...sources.map((x) => sourceKey(x.url)), ...scheds.filter((y) => !y.url).map(sourceOf)];
  await prisma.calendarEvent.deleteMany({ where: { source: { notIn: keep.length ? keep : ["-"] } } });
  if (anyOk) await setKey("calendar_synced_at", now.toISOString());
  if (list.length) {
    const st: Record<string, { at: string; events: number; error: string | null }> = {};
    for (const r of out) if (r.schedule) st[r.schedule] = { at: now.toISOString(), events: r.events, error: r.error ?? null };
    await setKey("schedule_sync", st);
  }
  log.info({ tag: "calendar", results: out.map(({ source, ...r }) => ({ ...r, source: source.split("#")[0] })) }, "calendar synced");
  return out;
}
