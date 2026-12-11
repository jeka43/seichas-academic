// Telegram Bot API: grammY + сырые вызовы методов 10.4, которых ещё нет в типах grammY.
import { Bot, GrammyError, type Context } from "grammy";
import type { InlineKeyboardMarkup, Message } from "grammy/types";
import { config } from "./config.js";
import { log } from "./log.js";

export const bot = new Bot<Context>(config.botToken);

type RawFn = (payload: Record<string, unknown>) => Promise<unknown>;
const raw = bot.api.raw as unknown as Record<string, RawFn>;

export interface WidgetMessage extends Message {
  widget?: { html?: string; chat_data?: string; public_data?: string; id?: string };
}

export interface WidgetQuery {
  id: string;
  from: { id: number; first_name?: string; username?: string };
  chat?: { id: number; type: string };
  message_id?: number;
  inline_message_id?: string;
  chat_instance?: string;
  data: string;
  widget_id?: string;
}

const isNotModified = (e: unknown) => e instanceof GrammyError && /not modified/i.test(e.description);

export const tg = {
  async sendWidget(p: {
    chat_id: number; html: string; chat_data?: string; caption?: string; allow_queries?: boolean;
    reply_markup?: InlineKeyboardMarkup; disable_notification?: boolean;
  }): Promise<WidgetMessage> {
    return (await raw.sendWidget(p)) as WidgetMessage;
  },

  async editWidgetData(chat_id: number, message_id: number, chat_data: string): Promise<void> {
    try {
      await raw.editMessageWidgetData({ chat_id, message_id, chat_data });
    } catch (e) {
      if (!isNotModified(e)) throw e; // «не изменилось» считаем успехом
    }
  },

  async answerWidgetQuery(widget_query_id: string, data?: string): Promise<void> {
    try {
      await raw.answerWidgetQuery(data ? { widget_query_id, data } : { widget_query_id });
    } catch (e) {
      log.warn({ tag: "widget", err: String(e) }, "answerWidgetQuery failed");
    }
  },

  async editCaption(chat_id: number, message_id: number, caption: string): Promise<void> {
    try {
      await bot.api.editMessageCaption(chat_id, message_id, { caption });
    } catch (e) {
      if (!isNotModified(e)) log.warn({ tag: "tg", err: String(e) }, "editMessageCaption failed");
    }
  },

  /** Rich message (markdown) с запасным вариантом обычным текстом */
  async sendRich(chat_id: number, markdown: string, extra: { reply_markup?: InlineKeyboardMarkup; reply_to?: number; silent?: boolean } = {}): Promise<Message> {
    const reply_parameters = extra.reply_to ? { message_id: extra.reply_to, allow_sending_without_reply: true } : undefined;
    try {
      return (await raw.sendRichMessage({
        chat_id,
        rich_message: { markdown, skip_entity_detection: true },
        reply_markup: extra.reply_markup,
        reply_parameters,
        disable_notification: extra.silent || undefined,
      })) as Message;
    } catch (e) {
      log.warn({ tag: "tg", err: String(e) }, "sendRichMessage failed, falling back to plain text");
      return bot.api.sendMessage(chat_id, stripMd(markdown), { reply_markup: extra.reply_markup, reply_parameters, disable_notification: extra.silent });
    }
  },

  async editRich(chat_id: number, message_id: number, markdown: string, reply_markup?: InlineKeyboardMarkup): Promise<void> {
    try {
      await raw.editMessageText({ chat_id, message_id, rich_message: { markdown, skip_entity_detection: true }, reply_markup });
    } catch (e) {
      if (isNotModified(e)) return;
      log.warn({ tag: "tg", err: String(e) }, "edit rich failed, trying plain");
      try {
        await bot.api.editMessageText(chat_id, message_id, stripMd(markdown), { reply_markup });
      } catch (e2) {
        if (!isNotModified(e2)) throw e2;
      }
    }
  },
};

/** Грубое снятие разметки для запасного текстового варианта */
export function stripMd(md: string): string {
  return md
    .replace(/^#{1,6}\s*/gm, "")
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/(^|\s)_(.+?)_(?=\s|$)/g, "$1$2")
    .replace(/^\|?[-:| ]+\|?$/gm, "")
    .replace(/^\|\s?|\s?\|$/gm, "")
    .replace(/\s\|\s/g, " · ")
    .replace(/\n{3,}/g, "\n\n");
}

/** Экранирование пользовательского текста для rich markdown */
export function md(s: string): string {
  return s.replace(/([\\`*_~|[\]<>#=])/g, "\\$1");
}
