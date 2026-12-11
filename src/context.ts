// Контекст по проектам: Markdown-документ. Источник правды — Google Doc; бот его читает, сам актуализирует
// по новым фактам и событиям и записывает обратно (через Apps Script веб-приложение).
import { createHash } from "node:crypto";
import * as z from "zod/v4";
import { prisma } from "./db.js";
import { config } from "./config.js";
import { getKey, getSettings, setKey, type ContextDoc } from "./settings.js";
import { structured, llmEnabled } from "./llm/llm.js";
import { atLocalTime, zoned } from "./time.js";
import { tg, md } from "./tg.js";
import { log } from "./log.js";
import { isOwnerUser, perUser } from "./user.js";

const hash = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 16);
const norm = (s: string) => s.replace(/^﻿/, "").replace(/\r\n?/g, "\n").replace(/\n{3,}/g, "\n\n").trim();

export async function getContext(): Promise<ContextDoc | null> {
  return getKey("context_doc", null);
}

async function save(text: string, patch: Partial<ContextDoc> = {}): Promise<ContextDoc> {
  const prev = (await getContext()) ?? { text: "", updated_at: new Date().toISOString() };
  const doc: ContextDoc = { ...prev, ...patch, text, updated_at: new Date().toISOString() };
  await setKey("context_doc", doc);
  return doc;
}

// ---------- Google Doc ----------

/** Текст документа: через Apps Script (с заголовками #/##) или экспортом txt по ссылке */
export async function readDoc(): Promise<string | null> {
  if (!isOwnerUser()) return null; // Google Doc подключён только у владельца; у остальных контекст живёт в БД
  try {
    if (config.gdocScriptUrl && config.gdocToken) {
      const u = new URL(config.gdocScriptUrl);
      u.searchParams.set("token", config.gdocToken);
      const r = await fetch(u, { redirect: "follow", signal: AbortSignal.timeout(30000) });
      const j = (await r.json()) as { ok?: boolean; text?: string };
      if (!j.ok || typeof j.text !== "string") throw new Error("script answered not ok");
      return norm(j.text);
    }
    if (config.gdocId) {
      const r = await fetch(`https://docs.google.com/document/d/${config.gdocId}/export?format=txt`, { redirect: "follow", signal: AbortSignal.timeout(30000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return norm(await r.text());
    }
    return null;
  } catch (e) {
    log.warn({ tag: "context", err: String(e) }, "read doc failed");
    return null;
  }
}

export const canWriteDoc = () => isOwnerUser() && !!(config.gdocScriptUrl && config.gdocToken);

export async function writeDoc(text: string): Promise<boolean> {
  if (!canWriteDoc()) return false;
  try {
    const r = await fetch(config.gdocScriptUrl!, {
      method: "POST", redirect: "follow", signal: AbortSignal.timeout(60000),
      headers: { "Content-Type": "text/plain;charset=utf-8" }, // без preflight; Apps Script читает e.postData.contents
      body: JSON.stringify({ token: config.gdocToken, text }),
    });
    const j = (await r.json()) as { ok?: boolean };
    if (!j.ok) throw new Error("script answered not ok");
    return true;
  } catch (e) {
    log.warn({ tag: "context", err: String(e) }, "write doc failed");
    return false;
  }
}

/** Синхронизация: правки в документе главнее; пустой документ заполняем своим контекстом */
export async function pullDoc(): Promise<"updated" | "same" | "seeded" | "empty" | "off"> {
  const text = await readDoc();
  if (text === null) return "off";
  const cur = await getContext();
  if (!text) {
    if (cur?.text && (await writeDoc(cur.text))) {
      await save(cur.text, { pulled_hash: hash(norm(cur.text)), pushed_at: new Date().toISOString() });
      return "seeded";
    }
    return "empty";
  }
  const h = hash(text);
  if (cur?.pulled_hash === h) return "same";
  await save(text, { pulled_hash: h });
  log.info({ tag: "context", chars: text.length }, "context pulled from doc");
  return "updated";
}

/** Сохранить контекст и выгрузить в документ */
export async function setContext(text: string): Promise<{ pushed: boolean }> {
  const t = norm(text);
  const pushed = await writeDoc(t);
  // После записи документ вернётся в том же виде — помечаем его как прочитанный, чтобы не крутиться
  await save(t, pushed ? { pushed_at: new Date().toISOString(), pulled_hash: hash(t) } : {});
  return { pushed };
}

// ---------- Самоактуализация ----------

const dirtySince = perUser<number | null>(() => null);

/** Что-то поменялось: новые факты, задача закрыта, ушла в ожидание */
export function markContextDirty(): void {
  if (dirtySince.get() === null) dirtySince.set(Date.now());
}

const CurateSchema = z.object({
  changed: z.boolean(),
  text: z.string().describe("Новый документ целиком (Markdown), если changed; иначе пустая строка"),
  summary: z.string().describe("Что изменено, одной короткой фразой по-русски"),
});

const CURATE_SYSTEM = `Ты ведёшь документ контекста владельца личного таск-бота: общие сведения и разделы по проектам.
Обнови документ по новым сведениям:
- добавь новые факты в нужный раздел (проект определяй по смыслу и коду);
- исправь устаревшее (например «жду материалы от клиента» → «материалы получены 18.11»), ставь даты в формате ДД.ММ;
- удаляй только то, что явно стало неверным;
- всё остальное оставь дословно, не переписывай и не сокращай.
Это не список задач: задачи живут в трекере. Здесь только контекст — люди, договорённости, статусы, цели, ограничения.
Формат: Markdown, «# » заголовок документа, «## КОД — Название» для проектов, факты строками «- ».
Если новые сведения ничего не меняют — changed=false, text пустой.`;

async function newsSince(since: Date): Promise<string[]> {
  const lines: string[] = [];
  const facts = await prisma.fact.findMany({ where: { created_at: { gt: since } }, orderBy: { id: "asc" }, take: 60 });
  for (const f of facts) lines.push(`факт: ${f.text}`);
  const events = await prisma.event.findMany({
    where: { ts: { gt: since }, type: { in: ["completed", "rejected", "captured", "edited"] }, task_id: { not: null } },
    orderBy: { id: "asc" }, take: 120,
  });
  const ids = [...new Set(events.map((e) => e.task_id!))];
  const tasks = await prisma.task.findMany({ where: { id: { in: ids } }, include: { project: true } });
  const byId = new Map(tasks.map((t) => [t.id, t]));
  for (const e of events) {
    const t = byId.get(e.task_id!);
    if (!t) continue;
    const p = t.project?.short ?? "без проекта";
    if (e.type === "completed") lines.push(`${p}: сделано «${t.title}»`);
    else if (e.type === "rejected" && e.reason === "wait") lines.push(`${p}: «${t.title}» — жду ответа`);
    else if (e.type === "rejected" && e.reason === "irrelevant") lines.push(`${p}: «${t.title}» — стало неактуально`);
    else if (e.type === "captured") lines.push(`${p}: новая задача «${t.title}»`);
    else if (e.type === "edited" && e.free_text) lines.push(`${p}: правка «${t.title}»: ${e.free_text.slice(0, 200)}`);
    else if (e.type === "edited" && e.reason) lines.push(`${p}: «${t.title}» → ${e.reason}`);
  }
  return lines;
}

export async function curateContext(reason: "auto" | "nightly" | "manual"): Promise<{ changed: boolean; summary: string } | null> {
  if (!llmEnabled()) return null;
  await pullDoc();
  const cur = await getContext();
  const base = cur?.text ?? "";
  const since = cur?.curated_at ? new Date(cur.curated_at) : new Date(Date.now() - 7 * 86400_000);
  const news = await newsSince(since);
  if (!news.length && reason !== "manual") {
    await save(base, { curated_at: new Date().toISOString() });
    return { changed: false, summary: "нового нет" };
  }
  const projects = await prisma.project.findMany({ where: { status: "active" }, orderBy: { weight: "desc" } });
  const user = `Проекты: ${projects.map((p) => `${p.short} — ${p.name} (вес ${p.weight})`).join("; ")}

Текущий документ:
<<<
${base || "(пусто — создай документ с разделом «## Общее» и разделами проектов)"}
>>>

Новые сведения с ${since.toISOString().slice(0, 10)}:
${news.map((l) => `- ${l}`).join("\n") || "- нет"}`;
  const res = await structured(CurateSchema, CURATE_SYSTEM, user, { timeoutMs: 240000, maxTokens: 16000, tag: "curate" });
  if (!res) return null;
  const stamp = { curated_at: new Date().toISOString() };
  if (!res.changed || !res.text.trim()) {
    await save(base, stamp);
    return { changed: false, summary: res.summary || "без изменений" };
  }
  // Защита от потери контекста: модель не должна резко «ужать» документ
  if (base.length > 500 && res.text.length < base.length * 0.6) {
    log.warn({ tag: "context", before: base.length, after: res.text.length }, "curate result too short — rejected");
    await save(base, stamp);
    return null;
  }
  const { pushed } = await setContext(res.text);
  await save(norm(res.text), stamp);
  dirtySince.set(null);
  log.info({ tag: "context", reason, pushed, chars: res.text.length, summary: res.summary }, "context curated");
  return { changed: true, summary: res.summary };
}

const lastPull = perUser(() => 0);
const PULL_EVERY_MS = 15 * 60000;
const DIRTY_DELAY_MS = 20 * 60000;
const busy = perUser(() => false);

export async function contextTick(chatId: number | null, now = new Date()): Promise<void> {
  if (busy.get()) return;
  busy.set(true);
  try {
    if (now.getTime() - lastPull.get() >= PULL_EVERY_MS) {
      lastPull.set(now.getTime());
      await pullDoc();
    }
    const s = await getSettings();
    const z = zoned(now, s.tz);
    const today = `${z.y}-${z.m}-${z.d}`;
    const nightly = now >= atLocalTime(now, "03:00", s.tz) && (await getKey("curated_on", null)) !== today;
    const since = dirtySince.get();
    const due = since !== null && now.getTime() - since >= DIRTY_DELAY_MS;
    if (!nightly && !due) return;
    if (nightly) await setKey("curated_on", today);
    const r = await curateContext(nightly ? "nightly" : "auto");
    if (r?.changed && chatId) {
      await tg.sendRich(chatId, `🧠 Обновил контекст: ${md(r.summary)}${canWriteDoc() ? "" : "\n\n_В Google Doc не записано: не подключён Apps Script._"}`, { silent: true });
    }
  } finally {
    busy.set(false);
  }
}
