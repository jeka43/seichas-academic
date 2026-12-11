// CI-проверка из ТЗ: размер виджета после zlib level 9 ≤ 4096 байт (считаем как сервер — Python zlib).
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { deflateSync } from "node:zlib";

const file = new URL("../src/widget/now.html", import.meta.url);
const html = readFileSync(file);
let compressed: number;
let how = "python zlib";
try {
  compressed = Number(execFileSync("python3", ["-c", "import sys,zlib; print(len(zlib.compress(sys.stdin.buffer.read(), 9)))"], { input: html }).toString());
} catch {
  compressed = deflateSync(html, { level: 9 }).length; // Node zlib может отличаться на десятки байт
  how = "node zlib (±)";
}
const ok = html.length <= 32768 && compressed <= 4096 && !html.includes(0);
console.log(`now.html: ${html.length} B raw, ${compressed} B compressed (${how}) — ${ok ? "OK" : "TOO LARGE"}`);
process.exit(ok ? 0 : 1);
