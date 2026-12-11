// Протокол виджет ↔ бот и ограничения виджета
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { parseCode } from "../src/bot/actions.js";

describe("Коды запросов виджета (недоверенный ввод)", () => {
  it.each([
    ["go:42", { kind: "go", taskId: 42 }],
    ["rej:42:energy", { kind: "rej", taskId: 42, reason: "energy" }],
    ["snz:42:2h", { kind: "snz", taskId: 42, period: "2h" }],
    ["alt:17", { kind: "alt", taskId: 17 }],
    ["fin:42:part", { kind: "fin", taskId: 42, result: "part" }],
    ["why:42", { kind: "why", taskId: 42 }],
    ["ref", { kind: "ref" }],
    ["pri:42:17", { kind: "pri", taskId: 42, pickId: 17 }],
  ])("%s", (code, expected) => {
    expect(parseCode(code)).toEqual(expected);
  });

  it.each(["", "go", "go:", "go:abc", "rej:42:lazy", "snz:42:3h", "fin:42:win", "ref ", "go:42;drop", "go:1234567890", "x".repeat(65), "rej:42:energy\n", "pri:42:42", "pri:42", "pri:42:x"])(
    "отклоняет %j",
    (code) => {
      expect(parseCode(code)).toBeNull();
    },
  );
});

describe("Виджет «Сейчас»: лимиты", () => {
  const html = readFileSync(new URL("../src/widget/now.html", import.meta.url));

  it("HTML ≤ 32768 байт", () => {
    expect(html.length).toBeLessThanOrEqual(32768);
  });

  it("после zlib level 9 ≤ 4096 байт (считаем как сервер — Python zlib)", () => {
    const n = Number(execFileSync("python3", ["-c", "import sys,zlib; print(len(zlib.compress(sys.stdin.buffer.read(), 9)))"], { input: html }).toString());
    expect(n).toBeLessThanOrEqual(4096);
  });

  it("нет NUL, внешних ресурсов и запрещённых элементов", () => {
    const s = html.toString("utf8");
    expect(s.includes("\u0000")).toBe(false);
    expect(s).not.toMatch(/<(input|select|textarea|iframe|video|audio)\b/);
    expect(s).not.toMatch(/fetch\(|XMLHttpRequest|WebSocket|@import|@font-face|<script\s+src/);
    expect(s).not.toMatch(/\bvh\b|overflow:\s*(auto|scroll)/);
  });
});
