// Команды бота. Ввод — только текстом и голосом, без форм.
import { InlineKeyboard, InputFile } from "grammy";
import type { InlineKeyboardMarkup } from "grammy/types";
import { bot, tg, md } from "../tg.js";
import { prisma } from "../db.js";
import { currentUserId } from "../user.js";
import { getKey, getSettings, setKey, updateSettings, type Modes } from "../settings.js";
import { getRecommendation, scheduleRecompute } from "../planner/service.js";
import { sendNow } from "./present.js";
import { focusCard } from "../widget/card.js";
import { tasksList } from "../views/rich.js";
import { buildMorning } from "../morning.js";
import { syncCalendars } from "../calendar/ics.js";
import { llmEnabled } from "../llm/llm.js";
import { voiceEnabled } from "../llm/transcribe.js";
import { startOfDay, zoned } from "../time.js";
import { log } from "../log.js";
import { completionData } from "../tasks.js";
import { canWriteDoc, getContext, markContextDirty } from "../context.js";
import { classShort, RATING_LABEL, type ClassRating } from "../calendar/window.js";
import { config } from "../config.js";
import { humanDue } from "../time.js";
import { createHash } from "node:crypto";

const bg = (p: Promise<unknown>, tag: string) => p.catch((e) => log.error({ tag, err: String(e) }, "command failed"));

export const COMMANDS = [
  { command: "now", description: "Что делать сейчас" },
  { command: "tasks", description: "Список задач (/tasks vpnf — по проекту)" },
  { command: "inbox", description: "Входящие: непонятое" },
  { command: "plan", description: "План дня" },
  { command: "pairs", description: "Пары: оценка 0–3" },
  { command: "context", description: "Контекст по проектам" },
  { command: "settings", description: "Настройки" },
  { command: "stats", description: "Метрики гейта P0" },
  { command: "export", description: "Выгрузка всех данных файлом" },
];

export async function sendNowCommand(chatId: number): Promise<void> {
  await prisma.event.create({ data: { type: "now_opened" } });
  const s = await getSettings();
  const st = await getKey("now_widget", null);
  // Во время фокуса ничего не меняется: показываем ту же задачу
  if (st?.mode === "focus" && st.task_id) {
    const t = await prisma.task.findUnique({ where: { id: st.task_id }, include: { project: true } });
    if (t && t.status === "active") {
      const rec = st.rec_id ? await prisma.recommendation.findUnique({ where: { id: st.rec_id } }) : null;
      const shown = rec?.card as { t?: { id: number; min: number } } | null;
      const min = shown?.t?.id === t.id ? shown.t.min : t.estimate_min ?? 30;
      const card = focusCard(t.id, t.title, t.project?.short ?? null, min, st.started_at ?? Math.floor(Date.now() / 1000));
      const next = await sendNow(chatId, card, s.classic, st.rec_id);
      await setKey("now_widget", { ...next, mode: "focus", task_id: t.id, started_at: card.s });
      return;
    }
  }
  const r = await getRecommendation("now");
  const next = await sendNow(chatId, r.card, s.classic, r.recId);
  await prisma.recommendation.update({ where: { id: r.recId }, data: { message_id: next.message_id } });
  if (r.card.t) await prisma.event.create({ data: { type: "shown", task_id: r.card.t.id, recommendation_id: r.recId } });
}

export async function sendTasksList(chatId: number, filter = "", inboxOnly = false): Promise<void> {
  const s = await getSettings();
  const where = filter
    ? { OR: [{ project: { short: { startsWith: filter, mode: "insensitive" as const } } }, { title: { contains: filter, mode: "insensitive" as const } }] }
    : {};
  const statuses = inboxOnly ? ["inbox"] : ["active", "waiting", "inbox"];
  const tasks = await prisma.task.findMany({
    where: { status: { in: statuses }, ...where },
    include: { project: true },
    orderBy: [{ due_at: { sort: "asc", nulls: "last" } }, { id: "asc" }],
    take: 120,
  });
  const groups = statuses.map((st) => ({
    title: { active: "Активные", waiting: "Ждут ответа", inbox: "Входящие" }[st]!,
    tasks: tasks.filter((t) => t.status === st),
  }));
  await tg.sendRich(chatId, tasksList(groups, new Date(), s.tz, filter || undefined));
}

// ---------- Пары: оценка 0–3 ----------

export const pairHash = (title: string) => createHash("sha1").update(title).digest("hex").slice(0, 10);

export async function classTitles(): Promise<string[]> {
  const rows = await prisma.calendarEvent.groupBy({
    by: ["title"], where: { kind: "class", end_at: { gt: new Date(Date.now() - 86400_000) } },
    _count: { title: true }, orderBy: { _count: { title: "desc" } },
  });
  return rows.map((r) => r.title);
}

export async function pairsView(): Promise<{ markdown: string; keyboard: InlineKeyboardMarkup }> {
  const ratings = await getKey("class_ratings", {});
  const titles = await classTitles();
  const md_ = [
    "## 🎓 Пары",
    "Насколько можно работать на паре:\n⚪ 0 — не иду · 🟢 1 — могу работать · 🟡 2 — только мелкие задачи · 🔴 3 — не могу",
    titles.length ? "_Нажми на пару, чтобы сменить оценку по кругу. Без оценки считаю 🔴 3. Дорога туда и обратно — мелочи с телефона._" : "Пар нет. Подключить расписание: /classes <ссылка>",
  ].join("\n\n");
  const kb = new InlineKeyboard();
  for (const t of titles) {
    const r = ratings[t];
    const label = r === undefined ? `🔴 ${classShort(t)} · ?` : `${RATING_LABEL[r as ClassRating].split(" ")[0]} ${classShort(t)}`;
    kb.text(label, `cr:${pairHash(t)}`).row();
  }
  return { markdown: md_, keyboard: kb };
}

/** Тап по паре: следующая оценка по кругу */
export async function cyclePair(hash: string): Promise<string | null> {
  const titles = await classTitles();
  const title = titles.find((t) => pairHash(t) === hash);
  if (!title) return null;
  const ratings = await getKey("class_ratings", {});
  const next = ratings[title] === undefined ? 0 : (ratings[title] + 1) % 4;
  await setKey("class_ratings", { ...ratings, [title]: next });
  scheduleRecompute("pairs");
  return `${classShort(title)}: ${RATING_LABEL[next as ClassRating]}`;
}

// ---------- Контекст ----------

export async function contextView(): Promise<{ markdown: string; keyboard: InlineKeyboardMarkup }> {
  const doc = await getContext();
  const s = await getSettings();
  const t = (iso?: string | null) => (iso ? `${humanDue(new Date(iso), new Date(), s.tz)}` : "—");
  const lines = [
    "## 🧠 Контекст по проектам",
    doc?.text ? `Документ: ${doc.text.length} символов · ${doc.text.split("\n").filter((l) => l.startsWith("## ")).length} разделов` : "Документ пуст.",
    `Прочитан из Google Doc: ${t(doc?.pulled_hash ? doc.updated_at : null)} · записан: ${t(doc?.pushed_at)} · актуализирован: ${t(doc?.curated_at)}`,
    canWriteDoc() ? "Запись в Google Doc: подключена." : "Запись в Google Doc: _не подключена_ — нужен Apps Script (см. README).",
    config.gdocId ? `[Открыть документ](https://docs.google.com/document/d/${config.gdocId}/edit)` : "",
    "_Бот сам дополняет контекст по новым фактам, завершениям и ожиданиям; правки в документе — главнее._",
  ].filter(Boolean);
  const kb = new InlineKeyboard().text("🧠 Актуализировать", "ctx:cur").text("📄 Файлом", "ctx:file");
  return { markdown: lines.join("\n\n"), keyboard: kb };
}

export async function settingsView(): Promise<{ markdown: string; keyboard: InlineKeyboardMarkup }> {
  const s = await getSettings();
  const projects = await prisma.project.findMany({ where: { status: "active" }, orderBy: { weight: "desc" } });
  const modes = await getKey("modes", {} as Modes);
  const now = new Date();
  const activeModes = [
    modes.energy_low_until && new Date(modes.energy_low_until) > now ? "🪫 нет сил" : null,
    modes.no_pc_until && new Date(modes.no_pc_until) > now ? "💻 нет ПК" : null,
  ].filter(Boolean);
  const md_ = [
    "## ⚙️ Настройки",
    "**Веса проектов**\n" + projects.map((p) => `- \`${p.short}\` ${md(p.name)} — **${p.weight}**`).join("\n"),
    `**Утро:** ${s.morning_on ? s.morning : "выкл"} · **Тихие часы:** ${s.quiet_from}–${s.quiet_to} · **Часовой пояс:** ${s.tz}`,
    `**Календари (ICS):** ${s.ics.length || "нет"} · **Режим:** ${s.classic ? "классика" : "виджет"}`,
    `**LLM:** ${llmEnabled() ? "подключена" : "нет ключа (fallback)"} · **Голос:** ${voiceEnabled() ? "да" : "нет ключа"}`,
    activeModes.length ? `**Действуют режимы:** ${activeModes.join(", ")} — /reset сбросить` : "",
    "_Команды: /weight VPNF 3 · /project CODE 1.5 Название · /morning 08:30 | off · /quiet 23:00-08:00 · /ics add <ссылка> · /ics del 1 · /tz Europe/Moscow · /classic on|off_",
  ].filter(Boolean).join("\n\n");
  const kb = new InlineKeyboard()
    .text(s.classic ? "Режим: классика → виджет" : "Режим: виджет → классика", "set:classic").row()
    .text(s.morning_on ? "Утро: выключить" : "Утро: включить", "set:morning");
  return { markdown: md_, keyboard: kb };
}

const HELP = `## AI-диспетчер

**Пиши или говори** что угодно: «завтра до 18 скинуть клиенту КП, час». Я сразу сохраню и покажу, что понял. Исправить — ответом на карточку.

**/now** — одно дело на сейчас и почему именно оно.
**/tasks** — список · **/inbox** — непонятое · **/plan** — план дня
**/done N** · **/drop N** · **/act N** — сделано, удалить, в активные
**/settings** — веса, утро, тихие часы, календарь, режим «классика»
**/stats** — метрики гейта · **/export** — все данные файлом`;

function arg(text: string | undefined): string {
  return (text ?? "").replace(/^\/\S+\s*/, "").trim();
}

export function registerCommands(): void {
  bot.command("start", async (ctx) => {
    await tg.sendRich(ctx.chat.id, HELP);
  });

  bot.command("now", (ctx) => { bg(sendNowCommand(ctx.chat.id), "now"); });

  bot.command(["tasks", "inbox"], async (ctx) => {
    await sendTasksList(ctx.chat.id, arg(ctx.message!.text), ctx.message!.text.startsWith("/inbox"));
  });

  bot.command(["done", "drop", "act"], async (ctx) => {
    const cmd = ctx.message!.text.split(/[\s@]/)[0].slice(1);
    const ids = arg(ctx.message!.text).split(/[\s,]+/).map(Number).filter((n) => Number.isInteger(n) && n > 0);
    if (!ids.length) return void ctx.reply(`Укажи номер: /${cmd} 42`);
    const s = await getSettings();
    const tasks = await prisma.task.findMany({ where: { id: { in: ids } }, select: { id: true, recur: true } });
    for (const t of tasks) {
      const data = cmd === "done" ? completionData(t, new Date(), s.tz, s.morning)
        : cmd === "drop" ? { status: "dropped" } : { status: "active", snoozed_until: null };
      await prisma.task.update({ where: { id: t.id }, data });
      await prisma.event.create({ data: { type: cmd === "done" ? "completed" : "edited", task_id: t.id, reason: `cmd:${cmd}` } });
    }
    await ctx.reply(tasks.length ? `Готово: ${tasks.length}` : "Таких задач нет");
    if (cmd !== "act") markContextDirty();
    scheduleRecompute(`cmd:${cmd}`);
  });

  bot.command("settings", async (ctx) => {
    const v = await settingsView();
    await tg.sendRich(ctx.chat.id, v.markdown, { reply_markup: v.keyboard });
  });

  bot.command("weight", async (ctx) => {
    const [code, w] = arg(ctx.message!.text).split(/\s+/);
    const weight = Number(String(w).replace(",", "."));
    if (!code || !Number.isFinite(weight)) return void ctx.reply("Формат: /weight VPNF 3");
    const p = await prisma.project.updateMany({ where: { short: { equals: code, mode: "insensitive" } }, data: { weight } });
    await ctx.reply(p.count ? `Вес ${code.toUpperCase()} = ${weight}` : "Нет такого проекта. Добавить: /project CODE 1.5 Название");
    scheduleRecompute("weight");
  });

  bot.command("project", async (ctx) => {
    const m = /^(\S+)\s+([\d.,]+)\s+(.+)$/.exec(arg(ctx.message!.text));
    if (!m) return void ctx.reply("Формат: /project CODE 1.5 Название проекта");
    const short = m[1].toUpperCase().slice(0, 8);
    const weight = Number(m[2].replace(",", "."));
    await prisma.project.upsert({ where: { user_id_short: { user_id: currentUserId(), short } }, create: { short, name: m[3], weight }, update: { name: m[3], weight, status: "active" } });
    await ctx.reply(`Проект ${short} — ${m[3]}, вес ${weight}`);
  });

  bot.command("morning", async (ctx) => {
    const a = arg(ctx.message!.text);
    if (a === "off") await updateSettings({ morning_on: false });
    else if (a === "on") await updateSettings({ morning_on: true });
    else if (/^\d{1,2}:\d{2}$/.test(a)) await updateSettings({ morning: a.padStart(5, "0"), morning_on: true });
    else return void ctx.reply("Формат: /morning 08:30 | on | off");
    const s = await getSettings();
    await ctx.reply(`Утро: ${s.morning_on ? s.morning : "выкл"}`);
  });

  bot.command("quiet", async (ctx) => {
    const m = /^(\d{1,2}:\d{2})\s*[-–]\s*(\d{1,2}:\d{2})$/.exec(arg(ctx.message!.text));
    if (!m) return void ctx.reply("Формат: /quiet 23:00-08:00");
    await updateSettings({ quiet_from: m[1].padStart(5, "0"), quiet_to: m[2].padStart(5, "0") });
    await ctx.reply(`Тихие часы: ${m[1]}–${m[2]}`);
  });

  bot.command("tz", async (ctx) => {
    const tz = arg(ctx.message!.text);
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: tz });
    } catch {
      return void ctx.reply("Не знаю такой зоны. Пример: /tz Europe/Moscow");
    }
    await updateSettings({ tz });
    await ctx.reply(`Часовой пояс: ${tz}`);
  });

  bot.command("classic", async (ctx) => {
    const on = arg(ctx.message!.text) !== "off";
    await updateSettings({ classic: on });
    await ctx.reply(`Режим «классика»: ${on ? "вкл" : "выкл"}. /now — показать карточку.`);
  });

  bot.command("ics", async (ctx) => {
    const a = arg(ctx.message!.text);
    const s = await getSettings();
    if (a.startsWith("add ")) {
      const url = a.slice(4).trim();
      if (!/^(https|webcal):\/\//.test(url)) return void ctx.reply("Нужна ссылка https:// или webcal://");
      await updateSettings({ ics: [...s.ics, url] });
      // Ссылка на календарь — секрет: убираем сообщение из чата
      await ctx.deleteMessage().catch(() => undefined);
      await ctx.reply(`Календарь добавлен (всего ${s.ics.length + 1}). Сообщение со ссылкой удалил. Синхронизирую…`);
      const res = await syncCalendars();
      await ctx.reply(res.map((r, i) => `${i + 1}. ${r.error ? `ошибка: ${r.error}` : `событий: ${r.events}`}`).join("\n"));
      scheduleRecompute("calendar");
      return;
    }
    if (a.startsWith("del ")) {
      const n = Number(a.slice(4));
      if (!Number.isInteger(n) || n < 1 || n > s.ics.length) return void ctx.reply("Формат: /ics del 1");
      await updateSettings({ ics: s.ics.filter((_, i) => i !== n - 1) });
      await syncCalendars();
      return void ctx.reply("Календарь удалён");
    }
    const list = s.ics.map((u, i) => `${i + 1}. ${new URL(u.replace(/^webcal:/, "https:")).hostname}/…`).join("\n");
    await ctx.reply(`${list || "Календарей нет."}\n\n/ics add <ссылка> — добавить (read-only ICS из iCloud или Google)\n/ics del N — удалить`);
  });

  bot.command("pairs", async (ctx) => {
    const v = await pairsView();
    await tg.sendRich(ctx.chat.id, v.markdown, { reply_markup: v.keyboard });
  });

  bot.command("classes", async (ctx) => {
    const a = arg(ctx.message!.text);
    if (a === "off") {
      await updateSettings({ classes_url: null });
      await syncCalendars();
      return void ctx.reply("Расписание пар отключено");
    }
    if (!/^(https|webcal):\/\//.test(a)) return void ctx.reply("Формат: /classes <ссылка на ICS расписания> | off");
    await updateSettings({ classes_url: a });
    await ctx.deleteMessage().catch(() => undefined);
    const res = (await syncCalendars()).find((r) => r.kind === "class");
    await ctx.reply(res?.error ? `Не получилось: ${res.error}` : `Расписание подключено: занятий ${res?.events ?? 0}. Оцени пары:`);
    const v = await pairsView();
    await tg.sendRich(ctx.chat.id, v.markdown, { reply_markup: v.keyboard });
  });

  bot.command("commute", async (ctx) => {
    const n = Number(arg(ctx.message!.text));
    if (!Number.isInteger(n) || n < 0 || n > 240) return void ctx.reply("Формат: /commute 40 — минут дороги до вуза в одну сторону");
    await updateSettings({ commute_min: n });
    scheduleRecompute("commute");
    await ctx.reply(`Дорога: ${n} мин в одну сторону`);
  });

  bot.command("context", async (ctx) => {
    const v = await contextView();
    await tg.sendRich(ctx.chat.id, v.markdown, { reply_markup: v.keyboard });
  });

  bot.command("sync", async (ctx) => {
    const res = await syncCalendars();
    await ctx.reply(res.length ? res.map((r, i) => `${i + 1}. ${r.error ? `ошибка: ${r.error}` : `событий: ${r.events}`}`).join("\n") : "Календарей нет: /ics add <ссылка>");
    scheduleRecompute("calendar");
  });

  bot.command(["pc", "reset"], async (ctx) => {
    const modes = await getKey("modes", {} as Modes);
    const isPc = ctx.message!.text.startsWith("/pc");
    await setKey("modes", isPc ? { ...modes, no_pc_until: null } : {});
    await ctx.reply(isPc ? "💻 ПК снова доступен" : "Режимы сброшены");
    scheduleRecompute("reset");
  });

  bot.command("plan", async (ctx) => {
    await tg.sendRich(ctx.chat.id, await buildMorning());
  });

  bot.command("stats", async (ctx) => {
    const s = await getSettings();
    const now = new Date();
    const from = startOfDay(now, s.tz, -13);
    const evs = await prisma.event.findMany({ where: { ts: { gte: from } }, select: { ts: true, type: true, reason: true } });
    const days = new Set(evs.filter((e) => e.type === "now_opened").map((e) => { const z = zoned(e.ts, s.tz); return `${z.m}-${z.d}`; }));
    const cnt = (t: string) => evs.filter((e) => e.type === t).length;
    const reasons = new Map<string, number>();
    for (const e of evs) if (e.type === "rejected") reasons.set(e.reason ?? "?", (reasons.get(e.reason ?? "?") ?? 0) + 1);
    const recs = await prisma.recommendation.groupBy({ by: ["source"], where: { created_at: { gte: from } }, _count: true });
    const lines = [
      "## 📊 14 дней",
      `**/now открыт:** ${days.size} из 14 дней (гейт: ≥ 10)`,
      `**Захвачено задач:** ${cnt("captured")} · **сделано:** ${cnt("completed")} · **начато:** ${cnt("started")}`,
      `**Отказы:** ${[...reasons].map(([r, n]) => `${r} ${n}`).join(", ") || "нет"}`,
      `**Рекомендации:** ${recs.map((r) => `${r.source} ${r._count}`).join(", ") || "нет"}`,
    ];
    await tg.sendRich(ctx.chat.id, lines.join("\n\n"));
  });

  bot.command("export", async (ctx) => {
    const [projects, tasks, recommendations, events, facts, calendar_events, settings] = await Promise.all([
      prisma.project.findMany(), prisma.task.findMany(), prisma.recommendation.findMany(), prisma.event.findMany(),
      prisma.fact.findMany(), prisma.calendarEvent.findMany(), prisma.setting.findMany(),
    ]);
    // ICS-ссылки — секрет, в выгрузку не кладём
    const safeSettings = settings.map((r) => r.key === "user" ? { ...r, value: { ...(r.value as object), ics: `[${(r.value as { ics?: string[] }).ics?.length ?? 0} ссылок скрыто]` } } : r);
    const json = JSON.stringify({ exported_at: new Date().toISOString(), projects, tasks, recommendations, events, facts, calendar_events, settings: safeSettings }, null, 2);
    const z = zoned(new Date(), (await getSettings()).tz);
    await ctx.replyWithDocument(new InputFile(Buffer.from(json, "utf8"), `dispatcher-${z.y}-${String(z.m).padStart(2, "0")}-${String(z.d).padStart(2, "0")}.json`));
  });
}
