// Push-уведомления веб-приложения (Web Push / VAPID). На iPhone работают, когда сайт добавлен на экран «Домой».
import { sendNotification, setVapidDetails, WebPushError, type PushSubscription } from "web-push";
import { prisma } from "./db.js";
import { config } from "./config.js";
import { busyTaskIds, getKey, getSettings, setKey } from "./settings.js";
import { atLocalTime, inLocalRange, hhmm } from "./time.js";
import { dayKey } from "./planner/core.js";
import { daysRu, minRu, streaks } from "./stats.js";
import { cooldownsFromEvents } from "./planner/load.js";
import { log } from "./log.js";
import { perUser } from "./user.js";
import { isDayOff } from "./dayoff.js";

export interface StoredSub extends PushSubscription { ua?: string; at: string }

export const pushEnabled = () => !!(config.vapidPublic && config.vapidPrivate);
if (pushEnabled()) setVapidDetails(config.vapidSubject, config.vapidPublic!, config.vapidPrivate!);

export async function subs(): Promise<StoredSub[]> {
  return getKey("push_subs", []);
}

export async function addSub(sub: PushSubscription, ua?: string): Promise<number> {
  const list = (await subs()).filter((s) => s.endpoint !== sub.endpoint);
  list.push({ ...sub, ua: ua?.slice(0, 200), at: new Date().toISOString() });
  await setKey("push_subs", list.slice(-10));
  return list.length;
}

export async function removeSub(endpoint: string): Promise<void> {
  await setKey("push_subs", (await subs()).filter((s) => s.endpoint !== endpoint));
}

export interface PushMsg { title: string; body: string; tag?: string; url?: string }

/** Отправить на все устройства. key — защита от повторов (одно уведомление на событие). */
export async function notify(msg: PushMsg, key?: string): Promise<number> {
  if (!pushEnabled()) return 0;
  const list = await subs();
  if (!list.length) return 0;
  if (key && (await prisma.event.findFirst({ where: { idempotency_key: key } }))) return 0;
  let sent = 0;
  for (const s of list) {
    try {
      await sendNotification({ endpoint: s.endpoint, keys: s.keys }, JSON.stringify(msg), { TTL: 3600, urgency: "high" });
      sent++;
    } catch (e) {
      const code = e instanceof WebPushError ? e.statusCode : 0;
      if (code === 404 || code === 410) await removeSub(s.endpoint); // подписка отозвана
      log.warn({ tag: "push", code, err: String(e).slice(0, 200) }, "push failed");
    }
  }
  if (key) await prisma.event.create({ data: { type: "notified", idempotency_key: key, reason: msg.tag ?? null } }).catch(() => undefined);
  return sent;
}

/** Серии, которые прервутся сегодня, если ничего не сделать (только от 2 дней — единичный день терять не обидно) */
export async function streakRisk(now: Date): Promise<string[]> {
  const st = await streaks(now);
  const lines: string[] = [];
  if (st.off_today) return lines; // выходной серию не прерывает — и напоминать незачем
  // Идёт «Я работаю» — человек и так работает, не дёргаем
  const w = await getKey("now_work", null);
  if (st.work.current >= 2 && !st.work.today && !(w && !w.paused_at)) {
    lines.push(`Фокус ${daysRu(st.work.current)} подряд — сегодня ещё ${minRu(Math.max(1, st.goal_min - st.work.today_min))}`);
  }
  for (const r of st.regular) {
    if (r.current >= 2 && !r.today) lines.push(`${r.title}: ${daysRu(r.current)} подряд — осталось ${Math.max(1, r.today_total - r.today_done)} из ${r.today_total}`);
  }
  return lines;
}

export const NAG_EVERY_MIN = 5;

/**
 * Повторы регулярных дел на сегодня, время которых наступило и о которых надо напоминать:
 * не сделаны, не отложены («Не сейчас» с причиной или «Отложить»), и таймер не идёт по ним.
 */
export async function dueInstances(now: Date, tz: string) {
  const list = await prisma.task.findMany({
    where: {
      status: "active", instance_date: dayKey(now, tz), due_at: { lte: now },
      OR: [{ snoozed_until: null }, { snoozed_until: { lte: now } }],
    },
    orderBy: { due_at: "asc" },
  });
  if (!list.length) return [];
  const evs = await prisma.event.findMany({
    where: { ts: { gte: new Date(now.getTime() - 24 * 3600_000) }, type: { in: ["rejected", "aborted", "stuck", "alt_skipped"] }, task_id: { in: list.map((t) => t.id) } },
    orderBy: { ts: "asc" },
  });
  const cooldown = cooldownsFromEvents(evs);
  const busy = await busyTaskIds();
  return list.filter((t) => !busy.has(t.id) && !((cooldown.get(t.id)?.getTime() ?? 0) > now.getTime()));
}

/**
 * Напоминание о повторе: в своё время — «Пора», дальше каждые 5 минут — «Напоминаю»; key — одно на 5-минутку.
 * В выходной — только «Пора», один раз (ключ первого напоминания: если оно уже было, второго не будет).
 */
export function instanceReminder(t: { id: number; title: string; due_at: Date | null }, now: Date, tz: string, off = false): { msg: PushMsg; key: string } {
  const due = t.due_at ?? now;
  const n = off ? 0 : Math.max(0, Math.floor((now.getTime() - due.getTime()) / (NAG_EVERY_MIN * 60000)));
  const msg: PushMsg = n === 0
    ? { title: `Пора: ${t.title}`, body: `Лучшее время — ${hhmm(due, tz)}. Открой, чтобы начать, отметить или отложить.`, tag: `inst-${t.id}`, url: "./#now" }
    : { title: `Напоминаю: ${t.title}`, body: `Время было в ${hhmm(due, tz)}. Отметь «Уже сделал» или отложи — тогда перестану.`, tag: `inst-${t.id}`, url: "./#now" };
  return { msg, key: `push:inst:${t.id}:${n}` };
}

const streakCheckedOn = perUser(() => ""); // день, когда серии уже проверены

/**
 * Ежеминутно: время регулярного дела (с повтором каждые 5 минут), жёсткий срок через 2 часа. Тихие часы — молчим.
 * Выходной: по регулярному делу одно «Пора» без повторов, о серии не напоминаем.
 */
export async function pushTick(now = new Date()): Promise<void> {
  if (!pushEnabled() || !(await subs()).length) return;
  const s = await getSettings();
  if (inLocalRange(now, s.quiet_from, s.quiet_to, s.tz)) return;
  const off = await isDayOff(now, s.tz);

  // Наступило время повтора регулярного дела («Выложить Reels · 1 из 2» в 12:30) — и дальше каждые 5 минут,
  // пока не отмечено «сделано», не отложено и не начата работа
  for (const t of await dueInstances(now, s.tz)) {
    const { msg, key } = instanceReminder(t, now, s.tz, off);
    await notify(msg, key);
  }

  // Жёсткий срок через ≤ 2 часа, задача не сделана
  const hard = await prisma.task.findMany({
    where: { status: "active", due_kind: "hard", due_at: { gt: now, lte: new Date(now.getTime() + 2 * 3600_000) } },
  });
  for (const t of hard) {
    await notify({ title: `⚑ Срок в ${hhmm(t.due_at!, s.tz)}`, body: t.title, tag: `due-${t.id}` }, `push:due2h:${t.id}`);
  }

  // Серии: раз в день, за 2 часа до тихих часов (по умолчанию в 21:00). Позже риск только меньше — проверяем один раз.
  const at = new Date(atLocalTime(now, s.quiet_from, s.tz).getTime() - 2 * 3600_000);
  const today = dayKey(now, s.tz);
  if (!off && streakCheckedOn.get() !== today && now >= at && now.getTime() - at.getTime() < 3600_000) {
    streakCheckedOn.set(today);
    const lines = await streakRisk(now);
    if (lines.length) await notify({ title: "🔥 Не прерви серию", body: lines.join("\n"), tag: "streak" }, `push:streak:${today}`);
  }
}
