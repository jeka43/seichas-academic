// Минимальный структурированный лог в stdout (JSON-строки)
type Fields = Record<string, unknown>;

function out(level: string, fields: Fields | string, msg?: string) {
  const f = typeof fields === "string" ? { msg: fields } : { ...fields, msg };
  process.stdout.write(JSON.stringify({ t: new Date().toISOString(), level, ...f }) + "\n");
}

export const log = {
  info: (f: Fields | string, m?: string) => out("info", f, m),
  warn: (f: Fields | string, m?: string) => out("warn", f, m),
  error: (f: Fields | string, m?: string) => out("error", f, m),
};
