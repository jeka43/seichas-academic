// Первичная загрузка: проекты и веса, задачи по проектам (через LLM), документ контекста, настройки пар.
// docker compose exec bot npx tsx scripts/import.ts <projects.txt> <tasks.md> <context.md> [--classes URL] [--tz Europe/Moscow]
import { readFileSync } from "node:fs";
import { prisma } from "../src/db.js";
import { currentUserId, OWNER_USER_ID, setFallbackUser } from "../src/user.js";
import { config } from "../src/config.js";
import { getSettings, seedIfNeeded, updateSettings } from "../src/settings.js";
import { parseTasks } from "../src/llm/prompts.js";
import { probeLlm } from "../src/llm/llm.js";
import { taskDataFromParsed } from "../src/bot/capture.js";
import { setContext } from "../src/context.js";
import { syncCalendars } from "../src/calendar/ics.js";
import { isoLocal, weekdayRu } from "../src/time.js";
import { pairsView, sendTasksList } from "../src/bot/commands.js";
import { tg } from "../src/tg.js";

const [projectsFile, tasksFile, contextFile] = process.argv.slice(2).filter((a, i, all) => !a.startsWith("--") && !all[i - 1]?.startsWith("--"));
const flag = (name: string) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : undefined; };

setFallbackUser(OWNER_USER_ID); // первичная загрузка — данные владельца
await seedIfNeeded();
console.log(await probeLlm());

// 1. Настройки
const tz = flag("tz");
const classes = flag("classes");
if (tz || classes) await updateSettings({ ...(tz ? { tz } : {}), ...(classes ? { classes_url: classes, commute_min: 40 } : {}) });
const s = await getSettings();

// 2. Проекты и веса
for (const line of readFileSync(projectsFile, "utf8").split("\n").map((l) => l.trim()).filter(Boolean)) {
  let m = /^\/project\s+(\S+)\s+([\d.,]+)\s+(.+)$/.exec(line);
  if (m) {
    const short = m[1].toUpperCase();
    const weight = Number(m[2].replace(",", "."));
    await prisma.project.upsert({ where: { user_id_short: { user_id: currentUserId(), short } }, create: { short, name: m[3], weight }, update: { name: m[3], weight, status: "active" } });
    continue;
  }
  m = /^\/weight\s+(\S+)\s+([\d.,]+)$/.exec(line);
  if (m) await prisma.project.updateMany({ where: { short: m[1].toUpperCase() }, data: { weight: Number(m[2].replace(",", ".")) } });
}
const projects = await prisma.project.findMany({ where: { status: "active" }, orderBy: { weight: "desc" } });
const byShort = new Map(projects.map((p) => [p.short.toUpperCase(), p.id]));
const projText = projects.map((p) => `${p.short} — ${p.name} — ${p.weight}`).join("\n");
console.log("projects:", projects.map((p) => `${p.short}=${p.weight}`).join(" "));

// 3. Документ контекста (до задач — разбор задач его использует)
const context = readFileSync(contextFile, "utf8");
const { pushed } = await setContext(context);
console.log(`context: ${context.length} chars, pushed to Google Doc: ${pushed}`);

// 4. Задачи — по блоку «Проект КОД:» за раз
const blocks = readFileSync(tasksFile, "utf8").split(/\n(?=Проект [A-Z]+:)/).map((b) => b.trim()).filter((b) => b && !/Активных задач нет/.test(b));
const summary: string[] = [];
for (const block of blocks) {
  const code = /^Проект ([A-Z]+):/.exec(block)?.[1] ?? "?";
  const now = new Date();
  let parsed = null;
  for (let attempt = 0; attempt < 2 && !parsed; attempt++) {
    parsed = await parseTasks(block, {
      now: isoLocal(now, s.tz), weekday: weekdayRu(now, s.tz), tz: s.tz, projects: projText, current: "", context: context.slice(0, 12000),
    });
  }
  if (!parsed) { console.log(`${code}: LLM не ответила — пропуск`); summary.push(`${code}: ⚠ не разобрано`); continue; }
  let n = 0;
  for (const p of parsed.tasks) {
    const data = taskDataFromParsed({ ...p, project: p.project ?? code }, block, byShort);
    const t = await prisma.task.create({ data });
    await prisma.event.create({ data: { type: "captured", task_id: t.id, reason: "import" } });
    n++;
  }
  const waiting = parsed.tasks.filter((t) => t.waiting).length;
  const daily = parsed.tasks.filter((t) => t.daily).length;
  console.log(`${code}: ${n} задач (ожидание ${waiting}, ежедневных ${daily})`);
  summary.push(`${code}: ${n}${waiting ? ` · ждут ответа ${waiting}` : ""}${daily ? ` · ежедневных ${daily}` : ""}`);
}

// 5. Пары
const sync = classes ? await syncCalendars() : [];
const cls = sync.find((r) => r.kind === "class");
console.log("classes:", cls ? (cls.error ?? `${cls.events} занятий`) : "—");

// 6. Сводка в чат
const chat = config.ownerId!;
await tg.sendRich(chat, [
  "## 📥 Загрузил контекст",
  `**Проекты:** ${projects.map((p) => `\`${p.short}\` ${p.weight}`).join(" · ")}`,
  `**Задачи по проектам:**\n${summary.map((l) => `- ${l}`).join("\n")}`,
  `**Контекст:** ${context.length} символов${pushed ? ", записан в Google Doc" : " — в Google Doc запишу, когда подключишь Apps Script"} · /context`,
  cls && !cls.error ? `**Пары:** ${cls.events} занятий на месяц — оцени их ниже, без оценки считаю 🔴 «не могу работать».` : "",
].filter(Boolean).join("\n\n"));
await sendTasksList(chat);
if (cls && !cls.error) {
  const v = await pairsView();
  await tg.sendRich(chat, v.markdown, { reply_markup: v.keyboard });
}
await prisma.$disconnect();
