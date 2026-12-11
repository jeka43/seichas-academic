// Адаптер Codex CLI: строгая схема и разбор ответа; быстрые намерения без LLM
import { describe, expect, it } from "vitest";
import { strictSchema } from "../src/llm/codex.js";
import { ChoiceSchema, ParseResultSchema } from "../src/llm/prompts.js";
import { quickIntent } from "../src/bot/capture.js";

function objects(n: unknown, out: Array<Record<string, unknown>> = []): Array<Record<string, unknown>> {
  if (Array.isArray(n)) n.forEach((x) => objects(x, out));
  else if (n && typeof n === "object") {
    const o = n as Record<string, unknown>;
    if (o.type === "object") out.push(o);
    Object.values(o).forEach((x) => objects(x, out));
  }
  return out;
}

describe("strictSchema для --output-schema", () => {
  it.each([["parse", ParseResultSchema], ["choose", ChoiceSchema]])("%s: все поля обязательны, лишних нет", (_n, schema) => {
    const js = strictSchema(schema);
    expect(js.$schema).toBeUndefined();
    for (const o of objects(js)) {
      expect(o.additionalProperties).toBe(false);
      expect(o.required).toEqual(Object.keys(o.properties as object));
    }
    expect(JSON.stringify(js)).not.toMatch(/9007199254740991/);
  });

  it("nullable поля остаются допускающими null", () => {
    const js = strictSchema(ChoiceSchema) as { properties: Record<string, unknown> };
    expect(JSON.stringify(js.properties.question)).toMatch(/"null"/);
  });
});

describe("Быстрые намерения без LLM", () => {
  it.each([
    ["Что сейчас?", "now"], ["что делать", "now"], ["чем заняться", "now"], ["что дальше?", "now"],
    ["покажи задачи", "list"], ["мои задачи", "list"],
  ])("%s → %s", (t, intent) => expect(quickIntent(t)).toBe(intent));

  it.each(["что сейчас купить в магазине", "сделать задачи по ИСТ", "завтра до 18 скинуть КП"])("%s — не команда", (t) => {
    expect(quickIntent(t)).toBeNull();
  });
});
