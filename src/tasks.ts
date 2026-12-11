// Общие правила жизни задачи
import { atLocalTime } from "./time.js";

/** «Готово»: обычная задача закрывается, ежедневная возвращается завтра утром */
export function completionData(task: { recur: string | null }, now: Date, tz: string, morning: string) {
  if (task.recur === "daily") return { snoozed_until: atLocalTime(now, morning, tz, 1) };
  return { status: "done" };
}
