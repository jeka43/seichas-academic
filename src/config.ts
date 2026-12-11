import "dotenv/config";
import os from "node:os";
import path from "node:path";

function req(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Не задана переменная окружения ${name}`);
  return v;
}

export const config = {
  botToken: req("BOT_TOKEN"),
  ownerId: process.env.OWNER_ID ? Number(process.env.OWNER_ID) : null,
  databaseUrl: req("DATABASE_URL"),
  tz: process.env.TZ_NAME || "Europe/Moscow",

  // LLM: codex (Codex CLI на сервере) | anthropic | none
  llmBackend: (process.env.LLM_BACKEND || "codex") as "codex" | "anthropic" | "none",
  codexBin: process.env.CODEX_BIN || "codex",
  codexModel: process.env.CODEX_MODEL || "", // пусто — модель по умолчанию из ~/.codex/config.toml
  codexEffort: process.env.CODEX_EFFORT || "low",
  llmChooseTimeoutMs: Number(process.env.LLM_CHOOSE_TIMEOUT_MS || 30000),
  llmParseTimeoutMs: Number(process.env.LLM_PARSE_TIMEOUT_MS || 120000),

  anthropicKey: process.env.ANTHROPIC_API_KEY || null,
  // Своё имя переменной, чтобы не унаследовать ANTHROPIC_BASE_URL из чужого окружения
  anthropicBaseUrl: process.env.LLM_BASE_URL || "https://api.anthropic.com",
  llmModel: process.env.LLM_MODEL || "claude-haiku-5-5",

  // Голос: whisper (whisper.cpp локально) | openai
  transcribeBackend: (process.env.TRANSCRIBE_BACKEND || "whisper") as "whisper" | "openai",
  whisperBin: process.env.WHISPER_BIN || "whisper-cli",
  whisperModel: process.env.WHISPER_MODEL || "/models/ggml-small.bin",
  whisperThreads: Number(process.env.WHISPER_THREADS || 4),
  whisperBeam: Number(process.env.WHISPER_BEAM || 1),
  ffmpegBin: process.env.FFMPEG_BIN || "ffmpeg",
  openaiKey: process.env.OPENAI_API_KEY || null,
  transcribeModel: process.env.TRANSCRIBE_MODEL || "gpt-4o-transcribe",

  // Контекст по проектам в Google Doc: читаем экспортом (документ открыт по ссылке),
  // пишем через Apps Script веб-приложение с токеном
  gdocId: process.env.GDOC_ID || null,
  gdocScriptUrl: process.env.GDOC_SCRIPT_URL || null,
  gdocToken: process.env.GDOC_TOKEN || null,

  // Веб-приложение: доступно только по секретному пути https://домен/<WEB_SECRET>/
  webSecret: process.env.WEB_SECRET && process.env.WEB_SECRET.length >= 24 ? process.env.WEB_SECRET : null,

  // Push-уведомления веб-приложения (VAPID; subject — адрес сайта, не почта)
  vapidPublic: process.env.VAPID_PUBLIC_KEY || null,
  vapidPrivate: process.env.VAPID_PRIVATE_KEY || null,
  vapidSubject: process.env.VAPID_SUBJECT || (process.env.DOMAIN ? `https://${process.env.DOMAIN}` : "https://localhost"),

  // Адрес сайта для ссылок (бот, письма): https://DOMAIN; локально — dev-сервер
  publicUrl: process.env.PUBLIC_URL || (process.env.DOMAIN ? `https://${process.env.DOMAIN}` : "http://localhost:8090"),
  // Имя бота для ссылки входа t.me/<бот>?start=login_…; при старте бота берётся из getMe()
  botUsername: process.env.BOT_USERNAME || null,
  // Ключ шифрования доступов к ИИ пользователей (32 байта в base64). Без него подключить свой ИИ нельзя.
  aiKey: process.env.AI_TOKENS_KEY || null,
  // Каталог CODEX_HOME пользователей (у каждого свой, права 700). Не в /tmp: там Codex не создаёт служебные файлы
  codexUsersDir: process.env.CODEX_USERS_DIR || path.join(os.tmpdir(), "dispatcher-codex-users"),
  // Codex пользователя запускается от отдельного системного uid = база + id пользователя (в Docker — 10000).
  // Пусто — от текущего пользователя процесса (локальная разработка и тесты).
  codexUidBase: process.env.CODEX_UID_BASE ? Number(process.env.CODEX_UID_BASE) : null,
  // Проверка API-ключа пользователя (GET /models); в тестах — локальный сервер
  openaiApiBase: process.env.OPENAI_API_BASE || "https://api.openai.com/v1",

  webhookUrl: process.env.WEBHOOK_URL || null,
  webhookSecret: process.env.WEBHOOK_SECRET || null,
  port: Number(process.env.PORT || 8080),
};

export const PLANNER_VERSION = "p0.1";
