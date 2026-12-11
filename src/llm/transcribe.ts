// Голос → текст. По умолчанию whisper.cpp на сервере (CLI, без внешних API); OpenAI — запасной вариант.
import { access, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import OpenAI, { toFile } from "openai";
import { config } from "../config.js";
import { log } from "../log.js";
import { run } from "./codex.js";

const openai = config.transcribeBackend === "openai" && config.openaiKey
  ? new OpenAI({ apiKey: config.openaiKey, timeout: 60000, maxRetries: 1 })
  : null;

let whisperReady = false;

/** Проверка при старте: есть ли whisper-cli, ffmpeg и модель */
export async function probeVoice(): Promise<string> {
  if (config.transcribeBackend === "openai") return openai ? "openai" : "openai: нет ключа";
  const missing: string[] = [];
  if ((await run(config.ffmpegBin, ["-version"], { timeoutMs: 10000 })).code !== 0) missing.push("ffmpeg");
  if ((await run(config.whisperBin, ["--help"], { timeoutMs: 10000 })).code === -1) missing.push("whisper-cli");
  try { await access(config.whisperModel); } catch { missing.push(`модель ${config.whisperModel}`); }
  whisperReady = missing.length === 0;
  return whisperReady ? `whisper: ${path.basename(config.whisperModel)}` : `whisper: нет ${missing.join(", ")}`;
}

export const voiceEnabled = () => (config.transcribeBackend === "openai" ? openai !== null : whisperReady);

export async function transcribe(audio: Buffer, filename = "voice.ogg"): Promise<string | null> {
  const started = Date.now();
  if (config.transcribeBackend === "openai") {
    if (!openai) return null;
    try {
      const res = await openai.audio.transcriptions.create({ file: await toFile(audio, filename), model: config.transcribeModel, language: "ru" });
      log.info({ tag: "transcribe", ms: Date.now() - started, chars: res.text.length }, "transcribed (openai)");
      return res.text.trim() || null;
    } catch (e) {
      log.warn({ tag: "transcribe", err: String(e) }, "transcription failed");
      return null;
    }
  }
  const dir = await mkdtemp(path.join(tmpdir(), "dispatcher-voice-"));
  try {
    const input = path.join(dir, filename.replace(/[^\w.-]/g, "_") || "voice.ogg");
    const wav = path.join(dir, "voice.wav");
    await writeFile(input, audio);
    const ff = await run(config.ffmpegBin, ["-nostdin", "-loglevel", "error", "-y", "-i", input, "-ar", "16000", "-ac", "1", "-c:a", "pcm_s16le", wav], { timeoutMs: 60000 });
    if (ff.code !== 0) {
      log.warn({ tag: "transcribe", err: ff.stderr.slice(-300) }, "ffmpeg failed");
      return null;
    }
    // Жадное декодирование (beam 1) на 1 vCPU на ~30% быстрее при том же качестве
    const beam = String(config.whisperBeam);
    const w = await run(config.whisperBin, ["-m", config.whisperModel, "-l", "ru", "-t", String(config.whisperThreads), "-bs", beam, "-bo", beam, "-nt", "-np", "-f", wav], { timeoutMs: 300000 });
    const text = w.stdout.replace(/\[[^\]]*\]/g, " ").replace(/\s+/g, " ").trim();
    log.info({ tag: "transcribe", ms: Date.now() - started, code: w.code, chars: text.length }, "transcribed (whisper)");
    if (w.code !== 0) log.warn({ tag: "transcribe", err: w.stderr.slice(-300) }, "whisper failed");
    return w.code === 0 && text ? text : null;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
