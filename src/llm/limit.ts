// Лимит подписки ChatGPT/Codex исчерпан: Codex пишет «You've hit your usage limit … try again at 5:32 PM».
// До этого времени ИИ у человека выключен (без лишних запусков Codex каждую минуту), записи сохраняются как есть
// и разбираются, когда лимит обновится (src/aiBacklog.ts). Названному времени верим не слепо: лимит бывает
// сброшен раньше (OpenAI, докупленные кредиты, другой аккаунт) — раз в 20 минут одна короткая проверка
// (probeAiLimit в llm.ts), и любой успешный запуск Codex снимает паузу. Состояние — в памяти: после перезапуска
// первый же вызов снова наткнётся на лимит и запомнит его.
import { maybeUserId, OWNER_USER_ID } from "../user.js";
import { log } from "../log.js";

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const UNKNOWN_RETRY_MS = 30 * 60_000; // время не названо — пробуем снова через полчаса
const MAX_WAIT_MS = 8 * 86400_000;
const SLACK_MS = 60_000; // минута запаса после обновления лимита
export const PROBE_EVERY_MS = 20 * 60_000; // на паузе — проверять, не обновился ли лимит раньше

export const isUsageLimit = (out: string): boolean => /usage limit|quota exceeded|insufficient_quota/i.test(out);

/**
 * Когда лимит обновится. Codex печатает время в часовом поясе своего процесса (TZ контейнера — тот же, что у нас):
 * «try again at 5:32 PM» (сегодня) или «try again at Nov 28th, 2026 3:00 PM». Не нашли — через полчаса.
 */
export function resetAt(out: string, now = new Date()): Date {
  const m = /try again at (?:([A-Za-z]{3})[a-z]* (\d{1,2})(?:st|nd|rd|th)?,? (\d{4}),? )?(\d{1,2}):(\d{2})\s*([AP]M)?/i.exec(out);
  if (m) {
    let h = +m[4];
    const min = +m[5];
    const ap = m[6]?.toUpperCase();
    if (ap === "PM" && h < 12) h += 12;
    if (ap === "AM" && h === 12) h = 0;
    let d: Date;
    if (m[1]) {
      const mon = MONTHS.indexOf(m[1].toLowerCase());
      d = new Date(+m[3], mon < 0 ? now.getMonth() : mon, +m[2], h, min);
    } else {
      d = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, min);
      if (d.getTime() <= now.getTime() - 60_000) d = new Date(d.getTime() + 86400_000); // «5:32 PM» уже прошло — значит завтра
    }
    const t = d.getTime() + SLACK_MS;
    if (Number.isFinite(t) && t > now.getTime()) return new Date(Math.min(t, now.getTime() + MAX_WAIT_MS));
  }
  const inH = /try again in (\d{1,3})\s*(minute|min|hour|h|day|d)/i.exec(out);
  if (inH) {
    const n = +inH[1], u = inH[2].toLowerCase();
    const ms = u.startsWith("d") ? n * 86400_000 : u.startsWith("h") ? n * 3600_000 : n * 60_000;
    return new Date(now.getTime() + Math.min(ms, MAX_WAIT_MS) + SLACK_MS);
  }
  return new Date(now.getTime() + UNKNOWN_RETRY_MS);
}

const until = new Map<number, number>();
const probeAt = new Map<number, number>(); // когда можно следующую проверку
const who = () => maybeUserId() ?? OWNER_USER_ID;

/** ИИ этого человека упёрся в лимит — до какого момента ждать (null — лимита нет) */
export function aiLimitedUntil(now = Date.now()): Date | null {
  const t = until.get(who());
  if (!t) return null;
  if (t <= now) { until.delete(who()); probeAt.delete(who()); return null; }
  return new Date(t);
}

/** На паузе и пора проверить, не обновился ли лимит раньше срока */
export function probeDue(now = Date.now()): boolean {
  return aiLimitedUntil(now) !== null && now >= (probeAt.get(who()) ?? 0);
}

/** Проверка началась: следующая — не раньше чем через 20 минут */
export function markProbe(now = Date.now()): void { probeAt.set(who(), now + PROBE_EVERY_MS); }

/** Codex отработал — значит, лимита уже нет: снять паузу */
export function noteRunOk(): boolean {
  if (!until.has(who())) return false;
  until.delete(who());
  probeAt.delete(who());
  log.info({ tag: "ai", user: who() }, "ai usage limit lifted — AI is back");
  return true;
}

/** Вывод Codex после неудачного запуска: если это лимит — запомнить, до какого времени не запускать */
export function noteRunFailure(out: string, now = new Date()): boolean {
  if (!isUsageLimit(out)) return false;
  const at = resetAt(out, now);
  const prev = until.get(who());
  until.set(who(), at.getTime());
  probeAt.set(who(), Math.max(probeAt.get(who()) ?? 0, now.getTime() + PROBE_EVERY_MS)); // уже назначенную проверку не приближаем
  if (!prev || Math.abs(prev - at.getTime()) > 60_000) log.warn({ tag: "ai", user: who(), until: at.toISOString() }, "ai usage limit — paused until reset");
  return true;
}

/** Для тестов */
export function clearLimits(): void { until.clear(); probeAt.clear(); }
