// Маршрутизация апдейтов: владелец, widget_query, callback-кнопки, текст и голос.
import type { Context } from "grammy";
import { config } from "../config.js";
import { prisma } from "../db.js";
import { OWNER_USER_ID, runAs } from "../user.js";
import { bot, tg, type WidgetQuery } from "../tg.js";
import { getKey, getSettings, setKey, updateSettings } from "../settings.js";
import { commitAction, followUp, parseCode } from "./actions.js";
import { classicKeyboard, markStale } from "./present.js";
import { captureText, editByReply, type CaptureOutcome } from "./capture.js";
import type { Message } from "grammy/types";
import { transcribe, voiceEnabled } from "../llm/transcribe.js";
import { scheduleRecompute } from "../planner/service.js";
import { captureCard } from "../views/rich.js";
import { cyclePair, pairsView, registerCommands, sendNowCommand, sendTasksList, settingsView } from "./commands.js";
import { curateContext, getContext } from "../context.js";
import { InputFile } from "grammy";
import { md } from "../tg.js";
import type { CardData } from "../widget/card.js";
import { log } from "../log.js";
import { LOGIN_CALLBACK, LOGIN_START, onLoginAnswer, onLoginStart, onStrangerStart } from "./login.js";

export const ALLOWED_UPDATES = ["message", "callback_query", "widget_query", "shared_widget_query"];

/** Тяжёлое — в фоне, чтобы не держать очередь апдейтов (виджету нужен ack ≤ 1 с) */
export function bg(p: Promise<unknown>, tag: string): void {
  p.catch((e) => log.error({ tag, err: String(e), stack: (e as Error)?.stack?.split("\n").slice(0, 4).join(" | ") }, "background task failed"));
}

export function isOwner(id: number | undefined): boolean {
  return config.ownerId !== null && id === config.ownerId;
}

// ---------- widget_query ----------

export async function onWidgetQuery(q: WidgetQuery): Promise<void> {
  const t0 = Date.now();
  if (!isOwner(q.from?.id)) {
    // Чужой user_id: игнор без обработки, запись в лог (приёмка №11)
    log.warn({ tag: "auth", from: q.from?.id, kind: "widget_query" }, "foreign widget query ignored");
    return;
  }
  const chatId = q.chat?.id ?? q.from.id;
  const a = parseCode(q.data);
  if (!a) {
    log.warn({ tag: "widget", data: String(q.data).slice(0, 64) }, "bad widget data");
    await tg.answerWidgetQuery(q.id, JSON.stringify({ ok: 0, e: "неизвестная команда" }));
    return;
  }
  const st = await getKey("now_widget", null);
  if (!st || st.classic || st.message_id !== q.message_id) {
    await tg.answerWidgetQuery(q.id, JSON.stringify({ ok: 0, e: "устарело — /now" }));
    if (q.message_id) bg(markStale(chatId, { message_id: q.message_id, classic: false }), "stale");
    return;
  }
  const res = await commitAction(a, `wq:${q.id}`, st);
  await tg.answerWidgetQuery(q.id, JSON.stringify(res.ok ? { ok: 1 } : { ok: 0, e: res.err }));
  log.info({ tag: "widget", data: q.data, ok: res.ok, err: res.err, ack_ms: Date.now() - t0 }, "widget query");
  if (res.ok) bg(followUp(a, chatId, st, res), "followup");
}

// ---------- callback-кнопки ----------

async function onCallback(ctx: Context): Promise<void> {
  const cq = ctx.callbackQuery!;
  const data = cq.data ?? "";
  const chatId = ctx.chat?.id ?? ctx.from!.id;
  const msgId = cq.message?.message_id;
  let m: RegExpExecArray | null;

  if (data === "now") {
    await ctx.answerCallbackQuery();
    bg(sendNowCommand(chatId), "now");
    return;
  }

  // Карточка распознанного
  if ((m = /^(inb|act|del):(\d+)$/.exec(data))) {
    const id = +m[2];
    const status = { inb: "inbox", act: "active", del: "dropped" }[m[1]]!;
    await prisma.task.update({ where: { id }, data: { status } });
    await prisma.event.create({ data: { type: "edited", task_id: id, reason: `status:${status}` } });
    await ctx.answerCallbackQuery({ text: { inbox: "Во входящих", active: "В активных", dropped: "Удалено" }[status] });
    if (msgId) {
      const tasks = await prisma.task.findMany({ where: { card_message_id: msgId }, include: { project: true }, orderBy: { id: "asc" } });
      if (tasks.length) {
        const s = await getSettings();
        const card = captureCard(tasks, new Date(), s.tz);
        await tg.editRich(chatId, msgId, card.markdown, card.keyboard);
      }
    }
    scheduleRecompute("card");
    return;
  }

  // «Неактуально» и «Жду ответа»
  if ((m = /^(idel|keep|wact|wext|wdel):(\d+)$/.exec(data))) {
    const id = +m[2];
    const now = new Date();
    const patch = {
      idel: { status: "dropped" },
      keep: {},
      wact: { status: "active", waiting_check_at: null },
      wext: { waiting_check_at: new Date(now.getTime() + 2 * 86400_000) },
      wdel: { status: "dropped", waiting_check_at: null },
    }[m[1]]!;
    if (Object.keys(patch).length) await prisma.task.update({ where: { id }, data: patch });
    await prisma.event.create({ data: { type: "edited", task_id: id, reason: m[1] } });
    const text = { idel: "Удалено", keep: "Оставил", wact: "Вернул в работу", wext: "Спрошу через 2 дня", wdel: "Удалено" }[m[1]];
    await ctx.answerCallbackQuery({ text });
    await ctx.editMessageReplyMarkup({ reply_markup: { inline_keyboard: [] } }).catch(() => undefined);
    scheduleRecompute("card");
    return;
  }

  // Пары: тап меняет оценку по кругу
  if ((m = /^cr:([0-9a-f]{10})$/.exec(data))) {
    const text = await cyclePair(m[1]);
    await ctx.answerCallbackQuery({ text: text ?? "Пара не найдена — /pairs" });
    if (text && msgId) {
      const v = await pairsView();
      await ctx.editMessageReplyMarkup({ reply_markup: v.keyboard }).catch(() => undefined);
    }
    return;
  }

  // Контекст
  if (data === "ctx:cur") {
    await ctx.answerCallbackQuery({ text: "Актуализирую… до пары минут" });
    bg((async () => {
      const r = await curateContext("manual");
      await tg.sendRich(chatId, r ? (r.changed ? `🧠 Обновил контекст: ${md(r.summary)}` : `🧠 Без изменений: ${md(r.summary)}`) : "Не получилось: LLM недоступна или ответ отклонён.");
    })(), "curate");
    return;
  }
  if (data === "ctx:file") {
    await ctx.answerCallbackQuery();
    const doc = await getContext();
    await ctx.replyWithDocument(new InputFile(Buffer.from(doc?.text || "(пусто)", "utf8"), "context.md"));
    return;
  }

  // Настройки
  if ((m = /^set:(classic|morning)$/.exec(data))) {
    const s = await getSettings();
    const next = m[1] === "classic" ? await updateSettings({ classic: !s.classic }) : await updateSettings({ morning_on: !s.morning_on });
    await ctx.answerCallbackQuery({ text: m[1] === "classic" ? `Классика: ${next.classic ? "вкл" : "выкл"}` : `Утро: ${next.morning_on ? "вкл" : "выкл"}` });
    if (msgId) {
      const v = await settingsView();
      await tg.editRich(chatId, msgId, v.markdown, v.keyboard).catch(() => undefined);
    }
    return;
  }

  // «Классика»: локальные экраны карточки «Сейчас»
  if ((m = /^(rjm|bk):(\d+)$/.exec(data))) {
    const st = await getKey("now_widget", null);
    if (!st || !st.classic || st.message_id !== msgId || !st.rec_id) {
      await ctx.answerCallbackQuery({ text: "Устарело — /now" });
      return;
    }
    const rec = await prisma.recommendation.findUnique({ where: { id: st.rec_id } });
    const card = rec?.card as unknown as CardData | undefined;
    await ctx.answerCallbackQuery();
    if (card) await ctx.editMessageReplyMarkup({ reply_markup: classicKeyboard(card, m[1] === "rjm" ? "reasons" : "main") }).catch(() => undefined);
    return;
  }

  // «Классика»: те же коды, что у виджета
  const a = parseCode(data);
  if (a) {
    const st = await getKey("now_widget", null);
    if (!st || !st.classic || st.message_id !== msgId) {
      await ctx.answerCallbackQuery({ text: "Устарело — /now" });
      return;
    }
    const res = await commitAction(a, `cb:${cq.id}`, st);
    await ctx.answerCallbackQuery(res.ok ? undefined : { text: res.err });
    if (res.ok) bg(followUp(a, chatId, st, res), "followup");
    return;
  }
  await ctx.answerCallbackQuery();
}

// ---------- текст и голос ----------

async function onText(chatId: number, text: string, messageId: number, replyToId: number | undefined): Promise<void> {
  if (replyToId) {
    const pending = await getKey("pending_reason", null);
    if (pending && pending.prompt_message_id === replyToId) {
      await prisma.event.update({ where: { id: pending.event_id }, data: { free_text: text.slice(0, 500) } });
      await setKey("pending_reason", null);
      await tg.sendRich(chatId, "✍️ Записал причину.", { reply_to: messageId });
      return;
    }
    if (await editByReply(chatId, replyToId, text, messageId)) return;
  }
  const stop = keepTyping(chatId);
  try {
    const st = await getKey("now_widget", null);
    await dispatch(chatId, await captureText(chatId, text, { replyTo: messageId, focusTaskId: st?.task_id ?? null }));
  } finally {
    stop();
  }
}

/** «печатает…» держится ~5 с — обновляем, пока идут расшифровка и разбор */
function keepTyping(chatId: number): () => void {
  const ping = () => void bot.api.sendChatAction(chatId, "typing").catch(() => undefined);
  ping();
  const t = setInterval(ping, 4500);
  const limit = setTimeout(() => clearInterval(t), 180000);
  return () => { clearInterval(t); clearTimeout(limit); };
}

/** «Что сейчас?» и «покажи задачи», сказанные словами */
async function dispatch(chatId: number, out: CaptureOutcome): Promise<void> {
  if (out.intent === "now") await sendNowCommand(chatId);
  if (out.intent === "list") await sendTasksList(chatId);
}

/** Пересланное из другого чата: сохраняем, от кого — это контекст задачи */
function forwardPrefix(m: Message): string {
  const o = m.forward_origin;
  if (!o) return "";
  const name =
    o.type === "user" ? [o.sender_user.first_name, o.sender_user.last_name].filter(Boolean).join(" ")
    : o.type === "hidden_user" ? o.sender_user_name
    : o.type === "chat" ? o.sender_chat.title ?? "чат"
    : o.chat.title ?? "канал";
  return `Переслано от ${name}:\n`;
}

async function onVoice(chatId: number, fileId: string, messageId: number): Promise<void> {
  if (!voiceEnabled()) {
    await tg.sendRich(chatId, "🎙 Распознавание голоса ещё не настроено на сервере. Пока напиши текстом.", { reply_to: messageId });
    return;
  }
  const stop = keepTyping(chatId);
  try {
    const file = await bot.api.getFile(fileId);
    if (!file.file_path) throw new Error("no file_path");
    const res = await fetch(`https://api.telegram.org/file/bot${config.botToken}/${file.file_path}`);
    if (!res.ok) throw new Error(`download failed: ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    const text = await transcribe(buf, file.file_path.split("/").pop() || "voice.ogg");
    if (!text) {
      await tg.sendRich(chatId, "Не разобрал голосовое. Попробуй ещё раз или напиши текстом.", { reply_to: messageId });
      return;
    }
    const st = await getKey("now_widget", null);
    await dispatch(chatId, await captureText(chatId, text, { replyTo: messageId, transcript: true, focusTaskId: st?.task_id ?? null }));
  } finally {
    stop();
  }
}

export function setupBot(): void {
  // widget_query не известен типам grammY — ловим сырой апдейт до остальных обработчиков
  bot.use(async (ctx, next) => {
    const upd = ctx.update as unknown as Record<string, unknown>;
    // Бот — только владельца: всё, что он делает, — с данными аккаунта 1 (чужие апдейты отсекаются до данных)
    if (upd.widget_query) return bg(runAs(OWNER_USER_ID, () => onWidgetQuery(upd.widget_query as WidgetQuery)), "widget_query");
    if (upd.shared_widget_query) return; // в продакшене пересылки виджетов нет
    return next();
  });

  // Вход в веб-приложение — для всех (в том числе владельца): /start login_<код> и кнопки «Войти» / «Это не я»
  bot.use(async (ctx, next) => {
    if (!ctx.from || (ctx.chat && ctx.chat.type !== "private")) return next();
    const text = ctx.message?.text?.trim();
    const m = text ? LOGIN_START.exec(text) : null;
    if (m) return bg(onLoginStart(ctx, m[1]), "login");
    const c = ctx.callbackQuery?.data ? LOGIN_CALLBACK.exec(ctx.callbackQuery.data) : null;
    if (c) return bg(onLoginAnswer(ctx, c[1] === "ok", Number(c[2])), "login");
    if (!isOwner(ctx.from.id) && config.ownerId !== null && text?.startsWith("/start")) return bg(onStrangerStart(ctx), "login");
    return next();
  });

  // Проверка владельца по user_id
  bot.use(async (ctx, next) => {
    const id = ctx.from?.id;
    if (config.ownerId === null) {
      if (ctx.message?.text?.startsWith("/start") && id) {
        log.warn({ tag: "auth", from: id }, "OWNER_ID not set — reporting id");
        await ctx.reply(`Твой user_id: ${id}\nДобавь OWNER_ID=${id} в .env и перезапусти бота.`);
      }
      return;
    }
    if (!isOwner(id)) {
      log.warn({ tag: "auth", from: id, kind: Object.keys(ctx.update).filter((k) => k !== "update_id")[0] }, "foreign user ignored");
      return;
    }
    return runAs(OWNER_USER_ID, () => next());
  });

  registerCommands();

  bot.on("callback_query:data", (ctx) => onCallback(ctx));
  // Голосовые, аудио и кружочки — всё через транскрипцию
  bot.on(["message:voice", "message:audio", "message:video_note"], (ctx) => {
    const f = ctx.message.voice ?? ctx.message.audio ?? ctx.message.video_note!;
    bg(onVoice(ctx.chat.id, f.file_id, ctx.message.message_id), "voice");
  });
  // Любой текст в чате — задача, если явно не подразумевается другое (в т.ч. пересланное и подписи к фото/файлам)
  bot.on(["message:text", "message:caption"], (ctx) => {
    const m = ctx.message;
    const body = m.text ?? m.caption ?? "";
    if (m.text?.startsWith("/")) return ctx.reply("Не знаю такой команды. /start — справка.");
    bg(onText(ctx.chat.id, forwardPrefix(m) + body, m.message_id, m.reply_to_message?.message_id), "text");
  });

  bot.catch((err) => log.error({ tag: "bot", err: String(err.error), update: err.ctx?.update?.update_id }, "handler error"));
}
