// Диагностика LLM: разбор фразы и выбор задачи через настроенный бэкенд (codex). БД не трогает.
// Запуск в контейнере: docker compose exec bot npx tsx scripts/llm-smoke.ts "текст"
import { probeLlm } from "../src/llm/llm.js";
import { OWNER_USER_ID, setFallbackUser } from "../src/user.js";
import { llmChooser, parseTasks } from "../src/llm/prompts.js";
import { isoLocal, weekdayRu } from "../src/time.js";
import { config } from "../src/config.js";

const text = process.argv[2] || "завтра до 18 скинуть клиенту КП, час. И оплатить хостинг Учебный проект";
setFallbackUser(OWNER_USER_ID); // проверка Codex владельца
console.log(await probeLlm());
const now = new Date();
let t0 = Date.now();
const parsed = await parseTasks(text, {
  now: isoLocal(now, config.tz), weekday: weekdayRu(now, config.tz), tz: config.tz,
  projects: "VPNF — Учебный проект — 3\nSTOL — Клиент / Проект — 2\nDEV — Заказная разработка — 1.5\nEDU — Учёба — 1.5\nMISC — Остальное — 1",
  current: "7 — Отчёт по ИСТ",
});
console.log(`parse: ${Date.now() - t0} ms`, JSON.stringify(parsed, null, 1));

t0 = Date.now();
const choice = await llmChooser({
  now: isoLocal(now, config.tz), window_min: 40, window_note: "до «Пара» в 15:30", modes: { energy_low: false, no_pc: false },
  shortlist: [
    { id: 1, title: "Скинуть клиенту КП", project: "STOL", due: isoLocal(new Date(now.getTime() + 86400_000), config.tz), due_kind: "hard", est: 60, energy: "med", ctx: "pc", started: false, fit: "step", S: 6.1 },
    { id: 2, title: "Оплатить хостинг", project: "VPNF", due: null, due_kind: null, est: 5, energy: "low", ctx: "any", started: false, fit: "full", S: 4.5 },
  ],
  facts: [],
});
console.log(`choose: ${Date.now() - t0} ms`, JSON.stringify(choice));
