// Показ карточки «Сейчас»: HTML-виджет или «классика» (rich message + inline-кнопки).
import { readFileSync } from "node:fs";
import { InlineKeyboard } from "grammy";
import type { InlineKeyboardMarkup } from "grammy/types";
import { tg, md } from "../tg.js";
import { captionFor, STALE, type CardData } from "../widget/card.js";
import { getKey, setKey, type NowState } from "../settings.js";
import { log } from "../log.js";

export const NOW_HTML = readFileSync(new URL("../widget/now.html", import.meta.url), "utf8");

export const REASONS: Array<[string, string]> = [
  ["time", "⏳ Мало времени"], ["energy", "🪫 Нет сил"], ["notready", "🤔 Не готов"], ["nopc", "💻 Нет ПК"],
  ["wait", "📨 Жду ответа"], ["irrelevant", "🗑 Неактуально"], ["nowant", "🙅 Не хочу"], ["other", "✍️ Другое"],
];
export const SNOOZE: Array<[string, string]> = [["1h", "1 ч"], ["2h", "2 ч"], ["eve", "вечер"], ["tmr", "завтра"]];

export function modeOf(card: CardData): NowState["mode"] {
  return card.m === "stale" ? "rec" : card.m;
}

// Если Telegram не даёт слать виджеты этому чату (раскатка API), час не пробуем и сразу показываем «классику»
let widgetBlockedUntil = 0;
const WIDGET_RETRY_MS = 3600_000;

/** Отправить новую карточку; старую перевести в «Устарело» */
export async function sendNow(chatId: number, card: CardData, classic: boolean, recId: number | null): Promise<NowState> {
  const prev = await getKey("now_widget", null);
  let state: NowState | null = null;
  if (!classic && Date.now() >= widgetBlockedUntil) {
    try {
      const m = await tg.sendWidget({
        chat_id: chatId, html: NOW_HTML, chat_data: JSON.stringify(card), caption: captionFor(card), allow_queries: true,
      });
      state = { message_id: m.message_id, classic: false, mode: modeOf(card), rec_id: recId, task_id: card.t?.id ?? null, started_at: card.s };
    } catch (e) {
      if (/WIDGET_NOT_ALLOWED/.test(String(e))) widgetBlockedUntil = Date.now() + WIDGET_RETRY_MS;
      log.warn({ tag: "widget", err: String(e), retry_in_min: widgetBlockedUntil > Date.now() ? 60 : 0 }, "sendWidget failed — falling back to classic");
    }
  }
  if (!state) {
    const m = await tg.sendRich(chatId, classicMarkdown(card), { reply_markup: classicKeyboard(card) });
    state = { message_id: m.message_id, classic: true, mode: modeOf(card), rec_id: recId, task_id: card.t?.id ?? null, started_at: card.s };
  }
  await setKey("now_widget", state);
  if (prev && prev.message_id !== state.message_id) await markStale(chatId, prev);
  return state;
}

export async function markStale(chatId: number, st: Pick<NowState, "message_id" | "classic">): Promise<void> {
  try {
    if (st.classic) await tg.editRich(chatId, st.message_id, "_Устарело — нажми /now_", { inline_keyboard: [] });
    else {
      await tg.editWidgetData(chatId, st.message_id, JSON.stringify(STALE));
      await tg.editCaption(chatId, st.message_id, captionFor(STALE));
    }
  } catch (e) {
    log.warn({ tag: "widget", err: String(e) }, "markStale failed");
  }
}

/** Обновить показанную карточку на месте */
export async function updateNow(chatId: number, st: NowState, card: CardData, recId?: number | null): Promise<NowState> {
  if (st.classic) {
    await tg.editRich(chatId, st.message_id, classicMarkdown(card), classicKeyboard(card));
  } else {
    await tg.editWidgetData(chatId, st.message_id, JSON.stringify(card));
    if (card.m !== "think") await tg.editCaption(chatId, st.message_id, captionFor(card));
  }
  if (card.m === "think") return st;
  const next: NowState = {
    ...st, mode: modeOf(card), task_id: card.t?.id ?? null,
    rec_id: recId === undefined ? st.rec_id : recId, started_at: card.s,
  };
  await setKey("now_widget", next);
  return next;
}

// ---------- «Классика» ----------

/** Полоска прогресса из 10 делений: ▰▰▰▱▱▱▱▱▱▱ */
export function bar(done: number, total: number): string {
  const n = Math.max(0, Math.min(10, Math.round((done / Math.max(1, total)) * 10)));
  return "▰".repeat(n) + "▱".repeat(10 - n);
}

/** Карточка в духе виджета: шапка, крупный заголовок, строка-чипы, почему */
export function classicMarkdown(c: CardData, nowSec = Math.floor(Date.now() / 1000)): string {
  const t = c.t;
  const L: string[] = [];
  if (c.prev) L.push(`✅ ${md(c.prev)}`);
  if (c.red) L.push(`🔴 **${md(c.red)}**`);
  switch (c.m) {
    case "rec": {
      if (!t) break;
      L.push(`**СЕЙЧАС**${c.win ? `  ·  ◷ ${c.win} мин свободно` : ""}`);
      L.push(`## ${md(t.ti)}`);
      const chips = [
        t.p ? `\`${t.p}\`` : null,
        `◷ ${t.min} мин`,
        t.d ? `${t.h ? "🔴 до" : "до"} ${md(t.d)}` : null,
      ].filter(Boolean);
      if (t.f === 0) chips.push("часть — целиком не влезет");
      L.push(chips.join("   "));
      if (t.why) L.push(`✦ _${md(t.why)}_`);
      break;
    }
    case "focus": {
      if (!t) break;
      const m = c.s ? Math.max(0, Math.floor((nowSec - c.s) / 60)) : 0;
      L.push("**В РАБОТЕ**");
      L.push(`## ${md(t.ti)}`);
      L.push(`\`${bar(m, t.min)}\`  ${m} из ~${t.min} мин`);
      break;
    }
    case "think":
      L.push("◌ _Подбираю задачу…_");
      break;
    case "brk":
      L.push("## ☕ Перерыв 15 минут", "Лёгких задач нет. Вода, пройтись, без экрана.");
      break;
    case "empty":
      L.push("## ✓ Всё разобрано", "Напиши или надиктуй новую задачу.");
      break;
    case "stale":
      L.push("_Карточка устарела · /now_");
      break;
  }
  if (c.note) L.push(`_${md(c.note)}_`);
  return L.join("\n\n");
}

export function classicKeyboard(c: CardData, screen: "main" | "reasons" = "main"): InlineKeyboardMarkup {
  const kb = new InlineKeyboard();
  const t = c.t;
  if (c.m === "rec" && t && screen === "reasons") {
    REASONS.forEach(([code, label], i) => {
      kb.text(label, `rej:${t.id}:${code}`);
      if (i % 2 === 1) kb.row();
    });
    SNOOZE.forEach(([code, label]) => kb.text(`💤 ${label}`, `snz:${t.id}:${code}`));
    kb.row().text("← Назад", `bk:${t.id}`);
    return kb;
  }
  if (c.m === "rec" && t) {
    kb.text("▶ Начать", `go:${t.id}`).primary().text("Не сейчас", `rjm:${t.id}`).row();
    for (const [id, ti, min] of c.alt ?? []) kb.text(`${ti} · ${min} мин ›`, `alt:${id}`).row();
    kb.text("↻ Пересчитать", "ref");
  } else if (c.m === "focus" && t) {
    kb.text("✓ Готово", `fin:${t.id}:done`).success().text("◐ Частично", `fin:${t.id}:part`).row()
      .text("■ Застрял", `fin:${t.id}:stuck`).text("✕ Прервал", `fin:${t.id}:abort`).danger();
  } else if (c.m === "brk") {
    kb.text("Я готов", "ref").primary();
  } else if (c.m === "empty") {
    kb.text("↻ Пересчитать", "ref");
  }
  return kb;
}
