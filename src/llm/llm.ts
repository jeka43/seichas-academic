// Адаптер LLM с одним интерфейсом. По умолчанию — Codex CLI на сервере; Claude API — запасной вариант.
// Если LLM недоступна, возвращается null и вызывающий код идёт в fallback.
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import * as z from "zod/v4";
import { config } from "../config.js";
import { log } from "../log.js";
import { codexStatus, codexStructured } from "./codex.js";
import { isOwnerUser } from "../user.js";
import { userAiReady, userCodexStructured } from "./userCodex.js";
import { aiLimitedUntil, markProbe, probeDue } from "./limit.js";
export { aiLimitedUntil } from "./limit.js";

const anthropic = config.llmBackend === "anthropic" && config.anthropicKey
  ? new Anthropic({ apiKey: config.anthropicKey, authToken: null, baseURL: config.anthropicBaseUrl, maxRetries: 0 })
  : null;

let codexReady = false;

/** Вызывается при старте и периодически: включает LLM, когда codex залогинен */
export async function probeLlm(): Promise<string> {
  if (config.llmBackend === "codex") {
    const s = await codexStatus();
    codexReady = s.ok;
    return `codex: ${s.ok ? "ok" : "недоступен"} — ${s.detail}`;
  }
  if (config.llmBackend === "anthropic") return anthropic ? `anthropic: ${config.llmModel}` : "anthropic: нет ключа";
  return "LLM выключена";
}

/** LLM на сервере готова (Codex залогинен / есть ключ) — не зависит от пользователя */
export const serverLlmReady = () => (config.llmBackend === "codex" ? codexReady : anthropic !== null);

/**
 * LLM для текущего пользователя. Codex на сервере залогинен под владельцем — его подписка только для его данных.
 * Остальные — со своим Codex (вход ChatGPT или API-ключ), а без него работают без ИИ (fallback).
 */
export const llmEnabled = () => !aiLimitedUntil() && aiConnected();

/** ИИ подключён (может быть на паузе из-за лимита) */
export const aiConnected = () => (isOwnerUser() ? serverLlmReady() : userAiReady());

export interface LlmCallOpts {
  timeoutMs: number;
  maxTokens: number;
  retries?: number;
  tag: string;
}

/** Один вызов с JSON-схемой. null — отказ, таймаут или ошибка. */
export async function structured<S extends z.ZodType>(
  schema: S, system: string, user: string, opts: LlmCallOpts,
): Promise<z.infer<S> | null> {
  if (!llmEnabled()) return null;
  return callLlm(schema, system, user, opts);
}

const PROBE = z.object({ ok: z.boolean() });

/**
 * ИИ на паузе из-за лимита: не обновился ли лимит раньше названного срока? Раз в 20 минут (force — сразу,
 * по кнопке) один короткий вызов. Лимит всё ещё есть — Codex сразу отвечает отказом и токены не тратятся.
 * true — пауза снята, ИИ снова работает.
 */
export async function probeAiLimit(force = false, now = Date.now()): Promise<boolean> {
  if (!aiLimitedUntil(now) || !aiConnected()) return false;
  if (!force && !probeDue(now)) return false;
  markProbe(now);
  await callLlm(PROBE, "Проверка связи с моделью.", "Верни ok = true.", { timeoutMs: 120_000, maxTokens: 50, tag: "ai-probe" });
  return !aiLimitedUntil();
}

async function callLlm<S extends z.ZodType>(
  schema: S, system: string, user: string, opts: LlmCallOpts,
): Promise<z.infer<S> | null> {
  if (!isOwnerUser()) return userCodexStructured(schema, system, user, { timeoutMs: opts.timeoutMs, tag: opts.tag });
  if (config.llmBackend === "codex") {
    return codexStructured(schema, system, user, { timeoutMs: opts.timeoutMs, tag: opts.tag });
  }
  if (!anthropic) return null;
  const started = Date.now();
  try {
    const res = await anthropic.messages.parse(
      {
        model: config.llmModel,
        max_tokens: opts.maxTokens,
        system,
        messages: [{ role: "user", content: user }],
        output_config: { effort: "low", format: zodOutputFormat(schema) },
      },
      { timeout: opts.timeoutMs, maxRetries: opts.retries ?? 0 },
    );
    const ms = Date.now() - started;
    if (res.stop_reason === "refusal" || res.stop_reason === "max_tokens") {
      log.warn({ tag: opts.tag, ms, stop: res.stop_reason }, "llm stopped");
      return null;
    }
    log.info({ tag: opts.tag, ms, in: res.usage.input_tokens, out: res.usage.output_tokens }, "llm ok");
    return (res.parsed_output ?? null) as z.infer<S> | null;
  } catch (e) {
    const ms = Date.now() - started;
    if (e instanceof Anthropic.APIConnectionTimeoutError) log.warn({ tag: opts.tag, ms }, "llm timeout");
    else if (e instanceof Anthropic.RateLimitError) log.warn({ tag: opts.tag, ms }, "llm rate limited");
    else if (e instanceof Anthropic.APIError) log.warn({ tag: opts.tag, ms, status: e.status, msg: e.message }, "llm api error");
    else log.warn({ tag: opts.tag, ms, err: String(e) }, "llm error");
    return null;
  }
}
