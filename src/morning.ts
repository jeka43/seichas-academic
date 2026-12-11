// Утреннее сообщение и минутный тик расписания (node-cron): утро, синк календаря, напоминания по waiting.
import { InlineKeyboard } from "grammy";
import { prisma, unscoped } from "./db.js";
import { getKey, getSettings, setKey } from "./settings.js";
import { atLocalTime, inLocalRange, startOfDay, zoned } from "./time.js";
import { classShort, freeSlots, RATING_LABEL, type ClassRating } from "./calendar/window.js";
import { hasCalendars, syncCalendars } from "./calendar/ics.js";
import { effectiveRating, type SchedMeta } from "./calendar/schedules.js";
import { loadActiveTasks, loadSchedCtx, loadSegments, loadState } from "./planner/load.js";
import { contextTick } from "./context.js";
import { ensureDailyInstances } from "./recur.js";
import { notify, pushTick } from "./push.js";
import { isDayOff } from "./dayoff.js";
import { backlogTick } from "./aiBacklog.js";
import { rank } from "./planner/core.js";
import { morningPlan } from "./views/rich.js";
import { scheduleRecompute } from "./planner/service.js";
import { tg, md } from "./tg.js";
import { log } from "./log.js";
import { config } from "./config.js";
import { OWNER_USER_ID, perUser, runAs } from "./user.js";
import { refreshAiFlag } from "./llm/userCodex.js";
import { probeAiLimit } from "./llm/llm.js";

/** Данные дня: события и пары с оценками, отрезки, свободные окна, топ-3, сроки. Общие для утра и сайта. */
export async function dayData(now = new Date(), addDays = 0) {
  const s = await getSettings();
  const dayStart = startOfDay(now, s.tz, addDays);
  const dayEnd = startOfDay(now, s.tz, addDays + 1);
  const raw = await prisma.calendarEvent.findMany({
    where: { start_at: { lt: dayEnd }, end_at: { gt: dayStart } },
    orderBy: { start_at: "asc" },
  });
  const { ratings, marks, meta } = await loadSchedCtx();
  const segments = await loadSegments(new Date(dayStart.getTime() - 3 * 3600_000), new Date(dayEnd.getTime() + 3 * 3600_000));
  const ref = addDays === 0 ? now : dayStart;
  const from = new Date(Math.max(ref.getTime(), atLocalTime(ref, s.morning, s.tz).getTime()));
  const to = atLocalTime(ref, s.quiet_from, s.tz);
  const slots = to > from ? freeSlots(from, to, segments) : [];

  const longest = slots.reduce((m, x) => Math.max(m, (x.end.getTime() - x.start.getTime()) / 60000), 0);
  const tasks = await loadActiveTasks();
  const state = await loadState(now);
  const dayState = {
    ...state, windowMin: Math.max(60, Math.min(240, Math.round(longest) || 240)), windowNote: null, smallOnly: false,
    energyLow: false, noPc: false, fullFitOnly: false, cooldowns: new Map<number, Date>(), lastProjectId: null,
  };
  const { ranked } = rank(tasks, dayState);
  const deadlines = await prisma.task.findMany({
    where: { status: { in: ["active", "waiting", "inbox"] }, due_at: { not: null, lt: startOfDay(now, s.tz, addDays + 2) } },
    include: { project: true },
    orderBy: { due_at: "asc" },
  });
  // Без оценки — только занятия из календарей вуза и школы: там названия пришли из ссылки, человек их ещё не видел.
  // Ручные расписания и работа по умолчанию «заняты».
  const metaOf = (e: { source: string }): SchedMeta | undefined => meta.get(e.source);
  const needsRating = (e: { kind: string; source: string; title: string }) => {
    if (e.kind !== "class" || ratings[e.title] !== undefined) return false;
    const m = metaOf(e);
    return !m || (m.ics && (m.kind === "uni" || m.kind === "school"));
  };
  const unratedRows = raw.filter(needsRating);
  return {
    s, raw, ratings, marks, meta, segments: segments.filter((x) => x.end > dayStart && x.start < dayEnd), slots,
    top: ranked.slice(0, 3), deadlines, calendarStaleH: state.calendarStaleH,
    unrated: new Set(unratedRows.map((e) => e.title)).size,
    unratedNoun: unratedRows.every((e) => (metaOf(e)?.kind ?? "uni") === "uni") ? "пар" : "занятий",
    rating: (e: { title: string; source: string; start_at: Date }) => effectiveRating(e, ratings, marks, s.tz),
  };
}

export async function buildMorning(now = new Date()): Promise<string> {
  const { s, raw, slots, top, deadlines, calendarStaleH, unrated, rating } = await dayData(now);
  // Пары и другие расписания — с оценкой на сегодня: ⚪ не иду, 🟢 работаю, 🟡 мелочи, 🔴 не могу
  const events = raw.map((e) => e.kind === "class"
    ? { ...e, title: `${RATING_LABEL[rating(e) as ClassRating].split(" ")[0]} ${classShort(e.title)}` }
    : e);
  return morningPlan({
    now, tz: s.tz, events, slots, top, deadlines,
    calendarNote: [
      calendarStaleH !== null ? `календарь не обновлялся ${calendarStaleH} ч` : null,
      unrated ? `пар без оценки: ${unrated} — /pairs` : null,
    ].filter(Boolean).join(" · ") || null,
  });
}

const lastSync = perUser(() => 0); // у каждого свой календарь
const SYNC_EVERY_MS = 15 * 60000;

/** Минутный тик для всех активных пользователей по очереди. Сообщения в Telegram — только владельцу (бот только его). */
export async function tickAll(now = new Date()): Promise<void> {
  const users = await unscoped.user.findMany({ where: { status: "active" }, select: { id: true }, orderBy: { id: "asc" } });
  for (const u of users) {
    await runAs(u.id, async () => { await refreshAiFlag(); await tick(u.id === OWNER_USER_ID ? config.ownerId : null, now); })
      .catch((e) => log.error({ tag: "tick", user: u.id, err: String(e) }, "tick failed"));
  }
}

/** Тик одного пользователя (вызывается внутри runAs). chatId — чат в Telegram, null — только push. */
export async function tick(chatId: number | null, now = new Date()): Promise<void> {
  const s = await getSettings();
  const quiet = inLocalRange(now, s.quiet_from, s.quiet_to, s.tz);

  // Синк календаря и пар раз в 15 минут
  if (hasCalendars(s, await getKey("schedules", [])) && now.getTime() - lastSync.get() >= SYNC_EVERY_MS) {
    lastSync.set(now.getTime());
    syncCalendars(now).then(() => scheduleRecompute("calendar")).catch((e) => log.warn({ tag: "calendar", err: String(e) }, "sync error"));
  }
  // Контекст: чтение Google Doc и самоактуализация
  contextTick(chatId, now).catch((e) => log.warn({ tag: "context", err: String(e) }, "context tick failed"));
  // Записи, сохранённые без ИИ (лимит подписки, сбой), — разобрать, когда он снова доступен.
  // Лимит мог обновиться раньше названного срока — раз в 20 минут проверяем
  probeAiLimit(false, now.getTime())
    .then(() => backlogTick(now))
    .then(async (n) => { if (n && chatId) await tg.sendRich(chatId, `🧠 ИИ снова работает — разобрал записанное без него: ${n}.`, { silent: true }); })
    .catch((e) => log.warn({ tag: "backlog", err: String(e) }, "backlog tick failed"));
  // Регулярные дела: задачи на сегодня (раз в день и после изменений шаблонов)
  await ensureDailyInstances(now).catch((e) => log.warn({ tag: "recur", err: String(e) }, "instances failed"));
  // Push: время регулярного дела, жёсткий срок через 2 часа
  await pushTick(now).catch((e) => log.warn({ tag: "push", err: String(e) }, "push tick failed"));

  // Утро: в Telegram (если есть чат) и push
  const z = zoned(now, s.tz);
  const today = `${z.y}-${String(z.m).padStart(2, "0")}-${String(z.d).padStart(2, "0")}`;
  const mt = atLocalTime(now, s.morning, s.tz);
  // Выходной: без утренней сводки и без «Пришёл ответ?» (спросим на следующий день)
  const off = await isDayOff(now, s.tz);
  if (s.morning_on && !off && now >= mt && now.getTime() - mt.getTime() < 3 * 3600_000 && (await getKey("morning_sent_on", null)) !== today) {
    await setKey("morning_sent_on", today);
    try {
      if (chatId) {
        const text = await buildMorning(now);
        const kb = new InlineKeyboard().text("▶ Что сейчас?", "now").text("Выключить утро", "set:morning");
        await tg.sendRich(chatId, text, { reply_markup: kb });
      }
      await prisma.event.create({ data: { type: "morning_sent" } });
      const { top } = await dayData(now);
      await notify({
        title: "Доброе утро ☀️",
        body: top.length ? `Главное на сегодня: ${top.map((x) => x.task.title).join(" · ")}`.slice(0, 180) : "Задач на сегодня нет — надиктуй, что в голове",
        tag: "morning",
      }, `push:morning:${today}`);
    } catch (e) {
      log.error({ tag: "morning", err: String(e) }, "morning failed");
    }
  }

  // «Жду ответа»: через 2 дня спросить, пришёл ли ответ
  if (!quiet && !off) {
    const due = await prisma.task.findMany({ where: { status: "waiting", waiting_check_at: { lte: now } }, take: 3 });
    for (const t of due) {
      await prisma.task.update({ where: { id: t.id }, data: { waiting_check_at: null } });
      if (chatId) {
        const kb = new InlineKeyboard().text("✅ Да, вернуть в работу", `wact:${t.id}`).row()
          .text("⏳ Ещё жду", `wext:${t.id}`).text("🗑 Удалить", `wdel:${t.id}`);
        await tg.sendRich(chatId, `📨 Пришёл ответ по «${md(t.title)}»?`, { reply_markup: kb });
      }
      await notify({ title: "📨 Пришёл ответ?", body: t.title, tag: `wait-${t.id}` }, `push:wait:${t.id}:${today}`);
    }
  }
}
