// Расписания в приложении: список для экрана «Ещё → Расписание», сохранение, удаление, исключения на день.
// Вызывается внутри runAs — у каждого свои расписания. Ссылка-календарь наружу не отдаётся: только адрес сайта.
import { randomBytes } from "node:crypto";
import * as z from "zod/v4";
import { prisma } from "../db.js";
import { getKey, getSettings, setKey, updateSettings } from "../settings.js";
import { classShort } from "./window.js";
import { syncCalendars, type SyncResult } from "./ics.js";
import { checkUrl } from "./fetch.js";
import {
  allSchedules, homeKey, LEGACY_ID, localDay, markKey, metaMap, oddMondayFor, parityOf, pruneMarks, SCHED_KINDS, sourceOf,
  type Schedule, type SchedItem,
} from "./schedules.js";
import { scheduleRecompute } from "../planner/service.js";
import { log } from "../log.js";

export class SchedError extends Error {
  constructor(public code: number, msg: string) { super(msg); }
}

export const MAX_SCHEDULES = 8;
const newId = () => randomBytes(6).toString("hex");
const hostOf = (url: string) => { try { return new URL(url.replace(/^webcal:/i, "https:")).hostname; } catch { return "ссылка"; } };

/** Расписания для экрана: без ссылок, с числом занятий, ошибкой синка и оценками предметов */
export async function schedulesView(now = new Date()) {
  const s = await getSettings();
  const list = await getKey("schedules", []);
  const all = allSchedules(s, list);
  const [sync, ratings, synced] = await Promise.all([getKey("schedule_sync", {}), getKey("class_ratings", {}), getKey("calendar_synced_at", null)]);
  const rows = await prisma.calendarEvent.groupBy({
    by: ["source", "title"], where: { kind: "class", end_at: { gt: new Date(now.getTime() - 86400_000) } },
    _count: { title: true }, orderBy: { _count: { title: "desc" } },
  });
  const today = localDay(now, s.tz);
  return all.map((x) => {
    const source = sourceOf(x);
    const mine = rows.filter((r) => r.source === source);
    const st = sync[x.id];
    return {
      id: x.id, kind: x.kind, name: x.name, commute_min: x.commute_min, legacy: x.id === LEGACY_ID, source,
      type: x.url ? "ics" : "manual", host: x.url ? hostOf(x.url) : null,
      items: x.items, from: x.from, to: x.to, this_week: parityOf(today, x.odd_monday),
      events: mine.reduce((m, r) => m + r._count.title, 0),
      error: st?.error ?? null, synced_at: x.id === LEGACY_ID ? synced : st?.at ?? null,
      subjects: mine.slice(0, 60).map((r) => ({ key: r.title, short: classShort(r.title), rating: ratings[r.title] ?? null })),
    };
  });
}

const Hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const DateKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const Id = z.string().regex(/^[a-z0-9]{1,24}$/);

export const SchedInput = z.object({
  id: Id.nullable(),
  kind: z.enum(SCHED_KINDS as [string, ...string[]]),
  name: z.string().trim().min(1).max(40),
  commute_min: z.number().int().min(0).max(240),
  url: z.string().trim().max(2000).nullable().optional(), // не передана — не менять; null — ручная неделя
  items: z.array(z.object({
    id: Id.nullable().optional(), wd: z.number().int().min(1).max(7), start: Hhmm, end: Hhmm,
    title: z.string().trim().min(1).max(80), parity: z.enum(["odd", "even"]).nullable().optional(),
  })).max(120).default([]),
  this_week: z.enum(["odd", "even"]).nullable().optional(),
  from: DateKey.nullable().optional(),
  to: DateKey.nullable().optional(),
});
export type SchedInputT = z.infer<typeof SchedInput>;

function cleanItems(items: SchedInputT["items"]): SchedItem[] {
  const out: SchedItem[] = [];
  for (const it of items) {
    if (it.start === it.end) throw new SchedError(422, `«${it.title}»: начало и конец совпадают`);
    out.push({ id: it.id || newId(), wd: it.wd, start: it.start, end: it.end, title: it.title.replace(/\s+/g, " "), parity: it.parity ?? null });
  }
  return out.sort((a, b) => a.wd - b.wd || a.start.localeCompare(b.start));
}

/** Синк после изменения: результат для этого расписания (сколько занятий, ошибка ссылки) */
async function resync(id: string): Promise<SyncResult | undefined> {
  const res = await syncCalendars().catch((e) => { log.warn({ tag: "schedule", err: String(e) }, "sync failed"); return [] as SyncResult[]; });
  scheduleRecompute("schedules");
  return res.find((r) => r.schedule === id);
}

/** Создать или изменить расписание. Пары владельца (classes) — только ссылка и дорога, как в боте. */
export async function saveSchedule(b: SchedInputT, now = new Date()): Promise<{ id: string; events: number; error: string | null }> {
  const s = await getSettings();
  const list = [...(await getKey("schedules", []))];
  const today = localDay(now, s.tz);
  const url = b.url === undefined ? undefined : b.url ? b.url.trim() : null;

  if (b.id === LEGACY_ID) {
    if (!s.classes_url) throw new SchedError(404, "расписание не найдено");
    if (url !== undefined && url !== null && !/^(https|webcal):\/\//i.test(url)) throw new SchedError(422, "нужна ссылка https:// или webcal://");
    await updateSettings({ commute_min: b.commute_min, ...(url ? { classes_url: url } : {}) });
    const r = await resync(LEGACY_ID);
    return { id: LEGACY_ID, events: r?.events ?? 0, error: r?.error ?? null };
  }

  const prev = b.id ? list.find((x) => x.id === b.id) : undefined;
  if (b.id && !prev) throw new SchedError(404, "расписание не найдено");
  if (!prev && list.length >= MAX_SCHEDULES) throw new SchedError(422, `Больше ${MAX_SCHEDULES} расписаний не добавить`);

  const finalUrl = url === undefined ? prev?.url ?? null : url;
  if (finalUrl && url !== undefined) {
    try { checkUrl(finalUrl); } catch (e) { throw new SchedError(422, `Ссылка не подходит: ${(e as Error).message}`); }
    const taken = allSchedules(s, list).some((x) => x.id !== b.id && x.url && sourceOf(x) === sourceOf({ id: "", url: finalUrl }));
    if (taken) throw new SchedError(422, "Это расписание уже добавлено");
  }
  const items = finalUrl ? [] : cleanItems(b.items);
  if (!finalUrl && !items.length) throw new SchedError(422, "Добавьте хотя бы одно занятие или ссылку на календарь");
  if (b.from && b.to && b.from > b.to) throw new SchedError(422, "Дата начала позже даты окончания");

  const usesParity = items.some((x) => x.parity);
  const odd_monday = !usesParity ? null : b.this_week ? oddMondayFor(today, b.this_week) : prev?.odd_monday ?? oddMondayFor(today, "odd");
  const next: Schedule = {
    id: prev?.id ?? newId(), kind: b.kind as Schedule["kind"], name: b.name.trim(), commute_min: b.commute_min,
    url: finalUrl, items, odd_monday, from: finalUrl ? null : b.from ?? null, to: finalUrl ? null : b.to ?? null,
  };
  await setKey("schedules", prev ? list.map((x) => (x.id === prev.id ? next : x)) : [...list, next]);
  log.info({ tag: "schedule", id: next.id, kind: next.kind, type: finalUrl ? "ics" : "manual", items: items.length }, prev ? "schedule updated" : "schedule added");
  const r = await resync(next.id);
  return { id: next.id, events: r?.events ?? 0, error: r?.error ?? null };
}

export async function deleteSchedule(id: string): Promise<void> {
  if (id === LEGACY_ID) {
    const s = await getSettings();
    if (!s.classes_url) throw new SchedError(404, "расписание не найдено");
    await updateSettings({ classes_url: null });
  } else {
    const list = await getKey("schedules", []);
    if (!list.some((x) => x.id === id)) throw new SchedError(404, "расписание не найдено");
    await setKey("schedules", list.filter((x) => x.id !== id));
  }
  log.info({ tag: "schedule", id }, "schedule deleted");
  await resync(id);
}

export const MarkInput = z.object({
  date: DateKey,
  source: z.string().min(1).max(200),
  title: z.string().min(1).max(300).nullable().optional(),
  rating: z.number().int().min(0).max(3).nullable().optional(), // null — как обычно
  home: z.boolean().optional(), // true — сегодня из дома, без дороги
});

/** Исключение на день: «сегодня не иду / иду / только мелочи», «сегодня из дома» */
export async function markDay(b: z.infer<typeof MarkInput>, now = new Date()): Promise<Record<string, number>> {
  const s = await getSettings();
  const meta = metaMap(allSchedules(s, await getKey("schedules", [])));
  if (!meta.has(b.source)) throw new SchedError(404, "расписание не найдено");
  const marks = { ...(await getKey("schedule_marks", {})) };
  if (b.title && b.rating !== undefined) {
    const k = markKey(b.date, b.source, b.title);
    if (b.rating === null) delete marks[k];
    else marks[k] = b.rating;
  }
  if (b.home !== undefined) {
    const k = homeKey(b.date, b.source);
    if (b.home) marks[k] = 1;
    else delete marks[k];
  }
  const next = pruneMarks(marks, localDay(now, s.tz));
  await setKey("schedule_marks", next);
  scheduleRecompute("schedule-mark");
  return next;
}
