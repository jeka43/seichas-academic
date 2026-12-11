// LLM через Codex CLI: `codex exec` со схемой ответа. Модель и вход — те, что настроены в `codex login` на сервере.
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import * as z from "zod/v4";
import { config } from "../config.js";
import { log } from "../log.js";
import { noteRunFailure, noteRunOk } from "./limit.js";

export interface RunResult { code: number | null; stdout: string; stderr: string; timedOut: boolean }

/** Запуск процесса с таймаутом и вводом в stdin */
export function run(bin: string, args: string[], opts: { input?: string; timeoutMs: number; cwd?: string; env?: NodeJS.ProcessEnv }): Promise<RunResult> {
  return new Promise((resolve) => {
    const child = spawn(bin, args, { cwd: opts.cwd, stdio: ["pipe", "pipe", "pipe"], env: opts.env ?? process.env });
    let stdout = "", stderr = "", timedOut = false;
    const timer = setTimeout(() => { timedOut = true; child.kill("SIGKILL"); }, opts.timeoutMs);
    child.stdout.on("data", (d) => { if (stdout.length < 1_000_000) stdout += d; });
    child.stderr.on("data", (d) => { if (stderr.length < 200_000) stderr += d; });
    child.on("error", (e) => { clearTimeout(timer); resolve({ code: -1, stdout, stderr: stderr + String(e), timedOut }); });
    child.on("close", (code) => { clearTimeout(timer); resolve({ code, stdout, stderr, timedOut }); });
    child.stdin.on("error", () => undefined);
    child.stdin.end(opts.input ?? "");
  });
}

/** JSON Schema в строгой форме для structured outputs: все поля обязательны, лишних нет */
export function strictSchema(schema: z.ZodType): Record<string, unknown> {
  const js = z.toJSONSchema(schema) as Record<string, unknown>;
  const walk = (n: unknown): unknown => {
    if (Array.isArray(n)) return n.map(walk);
    if (!n || typeof n !== "object") return n;
    const o: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(n as Record<string, unknown>)) {
      if (k === "$schema") continue;
      // safe-integer границы zod не нужны и не везде поддерживаются
      if ((k === "minimum" || k === "maximum") && Math.abs(v as number) >= Number.MAX_SAFE_INTEGER) continue;
      o[k] = walk(v);
    }
    if (o.type === "object" && o.properties && typeof o.properties === "object") {
      o.required = Object.keys(o.properties as object);
      o.additionalProperties = false;
    }
    return o;
  };
  return walk(js) as Record<string, unknown>;
}

// Не больше двух процессов codex одновременно (на весь сервер, вместе с Codex пользователей)
let active = 0;
const queue: Array<() => void> = [];
export async function slot<T>(fn: () => Promise<T>): Promise<T> {
  if (active >= 2) await new Promise<void>((r) => queue.push(r));
  active++;
  try { return await fn(); } finally { active--; queue.shift()?.(); }
}

export const GUARD = `Это не задача по коду. Не запускай команды, не читай и не создавай файлы, не ищи в интернете.
Просто прочитай вход и верни ответ строго в виде JSON по заданной схеме.`;

export async function codexStructured<S extends z.ZodType>(
  schema: S, system: string, user: string, opts: { timeoutMs: number; tag: string },
): Promise<z.infer<S> | null> {
  return slot(async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "dispatcher-codex-"));
    const started = Date.now();
    try {
      const schemaFile = path.join(dir, "schema.json");
      const outFile = path.join(dir, "out.json");
      await writeFile(schemaFile, JSON.stringify(strictSchema(schema)));
      const args = [
        "exec", "--skip-git-repo-check", "--ephemeral", "--sandbox", "read-only", "--color", "never",
        "-C", dir, "--output-schema", schemaFile, "-o", outFile,
        "-c", `model_reasoning_effort="${config.codexEffort}"`,
        ...(config.codexModel ? ["-m", config.codexModel] : []),
        "-",
      ];
      const r = await run(config.codexBin, args, { input: `${system}\n\n${GUARD}\n\n${user}`, timeoutMs: opts.timeoutMs, cwd: dir });
      return readStructured(schema, outFile, r, { tag: opts.tag, started, logErr: true });
    } catch (e) {
      log.warn({ tag: opts.tag, err: String(e) }, "codex error");
      return null;
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
}

/** Ответ codex exec из файла -o: JSON по схеме или null. logErr — писать ли хвост stderr в журнал (у пользователей — нет). */
export async function readStructured<S extends z.ZodType>(
  schema: S, outFile: string, r: RunResult, opts: { tag: string; started: number; logErr: boolean; user?: number },
): Promise<z.infer<S> | null> {
  const ms = Date.now() - opts.started;
  const who = opts.user ? { user: opts.user } : {};
  if (r.timedOut) { log.warn({ tag: opts.tag, ms, ...who }, "codex timeout"); return null; }
  if (r.code === 0) noteRunOk(); // Codex отработал — лимита нет, даже если ответ потом не разберётся
  let raw = "";
  try { raw = (await readFile(outFile, "utf8")).trim(); } catch { /* нет файла — смотрим stderr */ }
  if (r.code !== 0 || !raw) {
    // Лимит подписки — ИИ на паузе до его обновления (иначе Codex запускался бы каждую минуту впустую)
    if (r.code !== 0) noteRunFailure(r.stderr + r.stdout);
    log.warn({ tag: opts.tag, ms, code: r.code, ...who, ...(opts.logErr ? { err: (r.stderr || r.stdout).slice(-600) } : {}) }, "codex failed");
    return null;
  }
  const json = raw.replace(/^```(?:json)?\s*|\s*```$/g, "");
  let data: unknown;
  try { data = JSON.parse(json); } catch { log.warn({ tag: opts.tag, ms, ...who }, "codex answer is not JSON"); return null; }
  const parsed = schema.safeParse(data);
  if (!parsed.success) {
    log.warn({ tag: opts.tag, ms, ...who, issues: parsed.error.issues.slice(0, 3) }, "codex answer does not match schema");
    return null;
  }
  log.info({ tag: opts.tag, ms, ...who }, "codex ok");
  return parsed.data;
}

/** Проверка при старте: codex установлен и вошёл в аккаунт */
export async function codexStatus(): Promise<{ ok: boolean; detail: string }> {
  const v = await run(config.codexBin, ["--version"], { timeoutMs: 15000 });
  if (v.code !== 0) return { ok: false, detail: `codex не найден (${config.codexBin})` };
  const s = await run(config.codexBin, ["login", "status"], { timeoutMs: 15000 });
  const out = (s.stdout + s.stderr).trim();
  return { ok: s.code === 0, detail: `${v.stdout.trim()}; ${out.split("\n").pop()}` };
}
