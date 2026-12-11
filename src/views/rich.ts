// Rich messages: карточка распознанного, список задач, план дня.
import { InlineKeyboard } from "grammy";
import type { InlineKeyboardMarkup } from "grammy/types";
import type { Task, Project } from "../db.js";
import { md } from "../tg.js";
import { hhmm, humanDate, humanDue, minutesBetween } from "../time.js";
import type { Scored } from "../planner/types.js";

type TaskP = Task & { project: Project | null };

const STATUS_RU: Record<string, string> = { inbox: "📥 входящие", active: "активна", waiting: "📨 ждёт ответа", done: "✓ сделано", dropped: "🗑 удалена" };
const CTX_RU: Record<string, string> = { pc: "💻", outside: "🚶", any: "" };

export function dueLabel(t: Pick<Task, "due_at" | "due_kind">, now: Date, tz: string): string | null {
  if (!t.due_at) return null;
  return `${t.due_kind === "hard" ? "⚠ до" : "до"} ${humanDue(t.due_at, now, tz)}`;
}

/** Две строки: заголовок и «чипы» — проект, время, срок, контекст, статус */
export function taskLine(t: TaskP, now: Date, tz: string): string {
  const chips = [
    t.project?.short ? `\`${t.project.short}\`` : null,
    t.estimate_min ? `◷ ${t.estimate_min} мин` : null,
    t.due_at ? `${t.due_kind === "hard" ? "🔴 до" : "до"} ${humanDue(t.due_at, now, tz)}` : null,
    CTX_RU[t.context] || null,
    t.recur === "daily" ? "🔁 ежедневно" : null,
    t.status !== "active" ? STATUS_RU[t.status] : null,
  ].filter(Boolean);
  return `**${md(t.title)}**  _#${t.id}_${chips.length ? `\n${chips.join("   ")}` : ""}`;
}

export function captureCard(tasks: TaskP[], now: Date, tz: string, opts: { transcript?: string; facts?: number; note?: string; heading?: string } = {}): { markdown: string; keyboard: InlineKeyboardMarkup | undefined } {
  const lines: string[] = [];
  if (opts.transcript) lines.push(`🎙 _«${md(opts.transcript.length > 300 ? opts.transcript.slice(0, 299) + "…" : opts.transcript)}»_`);
  const n = tasks.length;
  lines.push(opts.heading ?? (n === 1 ? "✅ **ЗАПИСАЛ**" : `✅ **Записал задач: ${n}**`));
  lines.push(tasks.map((t, i) => (n === 1 ? "" : `${i + 1}. `) + taskLine(t, now, tz)).join("\n\n"));
  if (opts.facts) lines.push(`🧠 Запомнил фактов: ${opts.facts}`);
  if (opts.note) lines.push(`_${md(opts.note)}_`);
  lines.push("_Поправить — ответь на это сообщение: «не завтра, а в пятницу»._");

  let keyboard: InlineKeyboardMarkup | undefined;
  if (n <= 10) {
    const kb = new InlineKeyboard();
    tasks.forEach((t, i) => {
      const label = n === 1 ? "" : ` ${i + 1}`;
      if (t.status === "inbox") kb.text(`В активные${label}`, `act:${t.id}`).success();
      else if (t.status === "active") kb.text(`📥 Во входящие${label}`, `inb:${t.id}`);
      if (t.status !== "dropped") kb.text(`Удалить${label}`, `del:${t.id}`).danger();
      kb.row();
    });
    keyboard = kb;
  }
  return { markdown: lines.join("\n\n"), keyboard };
}

export function taskTable(title: string, tasks: TaskP[], now: Date, tz: string): string {
  if (tasks.length === 0) return "";
  const rows = tasks.map((t) => {
    const due = t.due_at ? `${t.due_kind === "hard" ? "⚠ " : ""}${humanDue(t.due_at, now, tz)}` : "";
    return `| ${t.id} | ${md(t.title)} ${CTX_RU[t.context] ?? ""} | ${t.project?.short ?? ""} | ${due} | ${t.estimate_min ?? ""} |`;
  });
  return [`### ${title} (${tasks.length})`, "| # | Задача | Проект | Срок | Мин |", "|--:|:--|:--|:--|--:|", ...rows].join("\n");
}

export function tasksList(groups: Array<{ title: string; tasks: TaskP[] }>, now: Date, tz: string, filter?: string): string {
  const parts = groups.map((g) => taskTable(g.title, g.tasks, now, tz)).filter(Boolean);
  if (parts.length === 0) return filter ? `Нет задач по фильтру «${md(filter)}».` : "Задач пока нет. Напиши или надиктуй что угодно — я разберу.";
  parts.push("_/done N — сделано · /drop N — удалить · ответь на карточку задачи, чтобы поправить_");
  return parts.join("\n\n");
}

export interface MorningInput {
  now: Date;
  tz: string;
  events: Array<{ start_at: Date; end_at: Date; title: string; busy: boolean }>;
  slots: Array<{ start: Date; end: Date }>;
  top: Scored[];
  deadlines: TaskP[];
  calendarNote: string | null;
}

export function morningPlan(i: MorningInput): string {
  const L: string[] = [`## ☀️ ${humanDate(i.now, i.tz)}`];
  if (i.events.length) {
    L.push("**Календарь**\n" + i.events.map((e) => `- ${hhmm(e.start_at, i.tz)}–${hhmm(e.end_at, i.tz)} ${md(e.title)}${e.busy ? "" : " _(свободно)_"}`).join("\n"));
  } else {
    L.push("**Календарь:** событий нет");
  }
  if (i.slots.length) {
    L.push("**Свободные окна:** " + i.slots.map((s) => `${hhmm(s.start, i.tz)}–${hhmm(s.end, i.tz)} (${minutesBetween(s.start, s.end)} мин)`).join(", "));
  }
  if (i.top.length) {
    L.push("**Три главные задачи**\n" + i.top.map((s, n) => {
      const t = s.task;
      const bits = [t.project_short, t.due_at ? `до ${humanDue(t.due_at, i.now, i.tz)}` : null, `~${t.estimate_min ?? 30} мин`].filter(Boolean);
      return `${n + 1}. **${md(t.title)}** — ${bits.join(" · ")}`;
    }).join("\n"));
  } else {
    L.push("**Задач на сегодня нет.** Надиктуй, что в голове, — я разберу.");
  }
  if (i.deadlines.length) {
    L.push("**Сроки сегодня–завтра**\n" + i.deadlines.map((t) => `- ${t.due_kind === "hard" ? "⚠ " : ""}${md(t.title)} — ${humanDue(t.due_at!, i.now, i.tz)}`).join("\n"));
  }
  if (i.calendarNote) L.push(`_${md(i.calendarNote)}_`);
  L.push("_/now — что делать прямо сейчас_");
  return L.join("\n\n");
}
