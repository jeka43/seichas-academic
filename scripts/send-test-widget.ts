// P0, шаг 1: тестовый виджет на все свои устройства — до остального кода.
// Отправляет боевой шаблон «Сейчас» с примером данных из ТЗ. Запуск: npm run send:test-widget [chat_id]
import { readFileSync } from "node:fs";
import { config } from "../src/config.js";
import { tg } from "../src/tg.js";
import { captionFor, type CardData } from "../src/widget/card.js";

const chatId = Number(process.argv[2] || config.ownerId);
if (!chatId) throw new Error("Укажи chat_id аргументом или OWNER_ID в .env");

const html = readFileSync(new URL("../src/widget/now.html", import.meta.url), "utf8");
const card: CardData = {
  v: 1, m: "rec",
  t: {
    id: 0, ti: "Рекуррентные платежи Учебный проект", p: "VPNF",
    min: 45,
    why: "Срок в пятницу; влезает в окно до пары; Учебный проект — приоритет №1", c: 0.7, f: 1,
  },
  alt: [[0, "Ответить клиенту по КП", 10], [0, "Отчёт по ИСТ", 30]],
  win: 50,
  note: "тестовый виджет: кнопки пока ни к чему не подключены",
};

const msg = await tg.sendWidget({
  chat_id: chatId,
  html,
  chat_data: JSON.stringify(card),
  caption: `🧪 Тест виджета\n${captionFor(card)}`,
  allow_queries: true,
});
console.log("sent message_id", msg.message_id, "widget:", JSON.stringify(msg.widget ? { id: msg.widget.id, has_html: !!msg.widget.html } : null));
