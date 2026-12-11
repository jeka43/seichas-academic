import { createCipheriv } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";

let seal: typeof import("../src/crypto.js").seal;
let open: typeof import("../src/crypto.js").open;

beforeAll(async () => {
  // Исключительно тестовый ключ; сетевые подключения и база для этих проверок не нужны.
  process.env.AI_TOKENS_KEY = Buffer.alloc(32, 7).toString("base64");
  ({ seal, open } = await import("../src/crypto.js"));
});

describe("Проверка формата зашифрованных данных", () => {
  it.each([0, 1, 11, 12, 27])("отклоняет короткий буфер длиной %i байт", (length) => {
    const input = Buffer.alloc(length).toString("base64");
    expect(() => open(input, "ai:test")).toThrow("некорректный формат зашифрованных данных");
  });

  it("не включает переданный текст в сообщение об ошибке", () => {
    const input = Buffer.from("private-test").toString("base64");
    expect(() => open(input, "ai:test")).toThrowError(/^некорректный формат зашифрованных данных$/);
  });

  it("передаёт буфер минимальной длины на проверку подлинности", () => {
    const input = Buffer.alloc(28).toString("base64");
    expect(() => open(input, "ai:test")).toThrow();
    try {
      open(input, "ai:test");
    } catch (error) {
      expect((error as Error).message).not.toBe("некорректный формат зашифрованных данных");
    }
  });
});

describe("Совместная работа шифрования и расшифровки", () => {
  it("сохраняет пустую строку в минимальном корректном формате", () => {
    const encrypted = seal("", "ai:test");
    expect(Buffer.from(encrypted, "base64")).toHaveLength(28);
    expect(open(encrypted, "ai:test")).toBe("");
  });

  it("восстанавливает непустые данные и использует случайный IV", () => {
    const first = seal("учебные данные", "ai:test");
    const second = seal("учебные данные", "ai:test");
    expect(first).not.toBe(second);
    expect(open(first, "ai:test")).toBe("учебные данные");
    expect(open(second, "ai:test")).toBe("учебные данные");
  });

  it("читает ранее сохранённый формат iv, tag и ciphertext", () => {
    const iv = Buffer.alloc(12, 3);
    const cipher = createCipheriv("aes-256-gcm", Buffer.alloc(32, 7), iv);
    cipher.setAAD(Buffer.from("ai:test"));
    const body = Buffer.concat([cipher.update("старый формат", "utf8"), cipher.final()]);
    const existing = Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64");
    expect(open(existing, "ai:test")).toBe("старый формат");
  });

  it("отклоняет другие дополнительные данные", () => {
    const encrypted = seal("учебные данные", "ai:test");
    expect(() => open(encrypted, "ai:other")).toThrow();
  });

  it.each([0, 12, 28])("отклоняет изменение байта %i", (offset) => {
    const bytes = Buffer.from(seal("тест", "ai:test"), "base64");
    bytes[offset] ^= 1;
    expect(() => open(bytes.toString("base64"), "ai:test")).toThrow();
  });
});
