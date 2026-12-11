// Сделать задачу регулярным делом с повторами: tsx scripts/set-template.ts <id> "12:30,19:00" "Выложить ролик"
// Сегодняшние несделанные повторы пересоздаются под новое время.
import { prisma } from "../src/db.js";
import { OWNER_USER_ID, setFallbackUser } from "../src/user.js";
import { parseTimes, regenerateToday } from "../src/recur.js";

const [idArg, timesArg, unitArg] = process.argv.slice(2);
const id = Number(idArg);
if (!id || !timesArg) {
  console.error('usage: tsx scripts/set-template.ts <id> "HH:MM,HH:MM" "название одного повтора"');
  process.exit(1);
}
setFallbackUser(OWNER_USER_ID); // разовый скрипт — данные владельца
const t = await prisma.task.findUniqueOrThrow({ where: { id } });
const times = parseTimes(timesArg).join(",");
await prisma.task.update({
  where: { id },
  data: { status: "template", recur: "daily", recur_times: times, unit_title: unitArg?.trim() || null, due_at: null, due_kind: null, snoozed_until: null },
});
await prisma.event.create({ data: { type: "edited", task_id: id, reason: "set-template", free_text: `${times} · ${unitArg ?? ""}` } });
await regenerateToday(id);
const inst = await prisma.task.findMany({ where: { parent_id: id }, orderBy: { due_at: "asc" }, select: { id: true, title: true, due_at: true, status: true } });
console.log(JSON.stringify({ id, was: t.status, title: t.title, times, instances: inst }, null, 1));
await prisma.$disconnect();
