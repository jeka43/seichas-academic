// Вход в веб-приложение через бота. Работает для всех, не только для владельца: это единственное,
// что бот делает для других людей. Данные пользователей здесь не читаются — только запросы на вход.
import { InlineKeyboard, type Context } from "grammy";
import { botAnswerLogin, botSawLogin } from "../auth.js";
import { config } from "../config.js";
import { log } from "../log.js";

export const LOGIN_START = /^\/start\s+login_([A-Za-z0-9_-]{16,40})$/;
export const LOGIN_CALLBACK = /^lg:(ok|no):(\d+)$/;

export async function onLoginStart(ctx: Context, code: string): Promise<void> {
  const from = ctx.from!;
  const r = await botSawLogin(code, from.id);
  if (!r) {
    await ctx.reply("Ссылка для входа устарела. Откройте приложение и нажмите «Войти через Telegram» ещё раз.");
    return;
  }
  const kb = new InlineKeyboard().text("✅ Войти", `lg:ok:${r.id}`).text("Это не я", `lg:no:${r.id}`);
  await ctx.reply(
    `🔐 Вход в «Сейчас»\n\nУстройство: ${r.device}\n\nЕсли вход начали вы — нажмите «Войти». Если нет — «Это не я»: никто не получит доступ.`,
    { reply_markup: kb },
  );
}

export async function onLoginAnswer(ctx: Context, ok: boolean, id: number): Promise<void> {
  const from = ctx.from!;
  const r = await botAnswerLogin(id, { id: from.id, first_name: from.first_name, last_name: from.last_name, username: from.username }, ok);
  await ctx.answerCallbackQuery(r === "ok" ? "Готово" : undefined).catch(() => undefined);
  const text = {
    ok: "✅ Вход подтверждён. Вернитесь в приложение — оно откроется само.",
    rejected: "Вход отменён. Если это были не вы — ничего делать не нужно.",
    expired: "Ссылка для входа устарела. Откройте приложение и нажмите «Войти через Telegram» ещё раз.",
    blocked: "Этот аккаунт заблокирован.",
  }[r];
  await ctx.editMessageText(text).catch(() => ctx.reply(text));
  log.info({ tag: "auth", result: r }, "login answered in bot");
}

/** /start без кода от другого человека: бот только для входа, само приложение — на сайте */
export async function onStrangerStart(ctx: Context): Promise<void> {
  await ctx.reply(`Это бот приложения «Сейчас». Само приложение — на сайте: ${config.publicUrl}/app/\n\nТам нажмите «Войти через Telegram».`);
}
