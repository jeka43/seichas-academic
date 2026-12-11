// Шифрование доступов к ИИ пользователей: AES-256-GCM, ключ — AI_TOKENS_KEY (32 байта, base64) из .env.
// В базе — только base64(iv | tag | шифротекст). Без ключа расшифровать нельзя, ключ в базу и в бэкапы не попадает.
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { config } from "./config.js";

function key(): Buffer {
  if (!config.aiKey) throw new Error("не задан AI_TOKENS_KEY");
  const k = Buffer.from(config.aiKey, "base64");
  if (k.length !== 32) throw new Error("AI_TOKENS_KEY должен быть 32 байта в base64");
  return k;
}

export const cryptoReady = (): boolean => {
  try { key(); return true; } catch { return false; }
};

export function seal(plain: string, aad: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  c.setAAD(Buffer.from(aad));
  const body = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString("base64");
}

/**
 * Расшифровывает данные в формате base64(iv | tag | шифротекст).
 * aad связывает данные с пользователем; неверные данные или повреждённый тег вызывают ошибку.
 * Буфер должен содержать как минимум 12 байт IV и 16 байт тега.
 */
export function open(sealed: string, aad: string): string {
  const b = Buffer.from(sealed, "base64");
  if (b.length < 28) throw new Error("некорректный формат зашифрованных данных");
  const d = createDecipheriv("aes-256-gcm", key(), b.subarray(0, 12));
  d.setAAD(Buffer.from(aad));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8");
}
