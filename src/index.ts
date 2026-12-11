// Точка входа: один процесс — бот, планировщик, расписание.
import http from "node:http";
import cron from "node-cron";
import { webhookCallback } from "grammy";
import { config } from "./config.js";
import { prisma, unscoped } from "./db.js";
import { OWNER_USER_ID, runAs } from "./user.js";
import { bot } from "./tg.js";
import { seedIfNeeded } from "./settings.js";
import { ALLOWED_UPDATES, setupBot } from "./bot/handlers.js";
import { COMMANDS } from "./bot/commands.js";
import { tickAll } from "./morning.js";
import { probeLlm, serverLlmReady } from "./llm/llm.js";
import { probeVoice } from "./llm/transcribe.js";
import { log } from "./log.js";
import { handleWeb } from "./web/api.js";
import { cleanupAuth, setBotUsername } from "./auth.js";

// Владелец — аккаунт 1 (создан миграцией): его Telegram id для входа через бота
if (config.ownerId !== null) {
  await unscoped.user.updateMany({ where: { id: OWNER_USER_ID, tg_id: null }, data: { tg_id: BigInt(config.ownerId) } });
}
await runAs(OWNER_USER_ID, () => seedIfNeeded());
setupBot();
await bot.api.setMyCommands(COMMANDS);

const [llmInfo, voiceInfo] = await Promise.all([probeLlm(), probeVoice()]);

let minute = 0;
const task = cron.schedule("* * * * *", () => {
  tickAll().catch((e) => log.error({ tag: "tick", err: String(e) }, "tick failed"));
  if (minute % 60 === 0) cleanupAuth().catch((e) => log.warn({ tag: "auth", err: String(e) }, "cleanup failed"));
  // LLM включится сама после `codex login`, без перезапуска
  if (++minute % 5 === 0 && !serverLlmReady()) probeLlm().then((s) => serverLlmReady() && log.info({ tag: "llm", s }, "llm became available"));
});
// Первый тик сразу: синк календаря и пропущенное утро
setTimeout(() => tickAll().catch((e) => log.error({ tag: "tick", err: String(e) }, "tick failed")), 3000);

const me = await bot.api.getMe();
setBotUsername(me.username); // ссылка входа в веб-приложение t.me/<бот>?start=login_…
log.info({
  tag: "start", bot: me.username, owner: config.ownerId, llm: llmInfo, voice: voiceInfo,
  mode: config.webhookUrl ? "webhook" : "polling",
}, "dispatcher starting");
if (config.ownerId === null) log.warn({ tag: "auth" }, "OWNER_ID пуст: бот только сообщит user_id в ответ на /start");

// HTTP: веб-приложение под секретным путём, вебхук (если включён) и /health. Всё остальное — пустой 404.
const webhookHandle = config.webhookUrl
  ? webhookCallback(bot, "http", { secretToken: config.webhookSecret ?? undefined, onTimeout: "return" })
  : null;
const webhookPath = config.webhookUrl ? new URL(config.webhookUrl).pathname : null;
const server = http.createServer((req, res) => {
  if (webhookHandle && req.method === "POST" && req.url === webhookPath) return void webhookHandle(req, res);
  if (req.url === "/health") return void res.end("ok");
  handleWeb(req, res)
    .then((handled) => {
      if (!handled) {
        res.writeHead(404, { "Content-Type": "text/plain", "X-Robots-Tag": "noindex, nofollow" });
        res.end();
      }
    })
    .catch((e) => {
      log.error({ tag: "web", err: String(e) }, "web handler crashed");
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
});
server.listen(config.port, () => log.info({ tag: "start", port: config.port, web: !!config.webSecret, webhook: webhookPath }, "http server listening"));

if (config.webhookUrl) {
  await bot.api.setWebhook(config.webhookUrl, {
    secret_token: config.webhookSecret ?? undefined,
    allowed_updates: ALLOWED_UPDATES as never,
  });
} else {
  await bot.api.deleteWebhook();
  void bot.start({ allowed_updates: ALLOWED_UPDATES as never, onStart: () => log.info({ tag: "start" }, "long polling started") });
}

async function shutdown(sig: string) {
  log.info({ tag: "stop", sig }, "shutting down");
  task.stop();
  server.close();
  if (!config.webhookUrl) await bot.stop();
  await prisma.$disconnect();
  process.exit(0);
}
process.once("SIGINT", () => void shutdown("SIGINT"));
process.once("SIGTERM", () => void shutdown("SIGTERM"));
