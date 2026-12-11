// Знакомство с новым пользователем: интервью (текстом или голосом) и импорт из ChatGPT.
// Оба пути дают «черновик»: проекты с весами, задачи, режим дня и документ контекста. Человек правит его и сохраняет.
// Импорт — строгий JSON-формат now-import/v1: разбирается и без ИИ. Интервью с ИИ разбирает модель, без ИИ — простые правила.
import * as z from "zod/v4";
import { prisma } from "./db.js";
import { getKey, getSettings, setKey, updateSettings } from "./settings.js";
import { setContext } from "./context.js";
import { structured, llmEnabled } from "./llm/llm.js";
import { fromZoned, isoLocal, zoned } from "./time.js";
import { scheduleRecompute } from "./planner/service.js";
import { DEFAULT_NAME, localDay, MAX_SCHED_ITEMS, oddMondayFor, type SchedKind, type Schedule } from "./calendar/schedules.js";
import { syncCalendars } from "./calendar/ics.js";
import { randomBytes } from "node:crypto";
import { log } from "./log.js";

// ---------- Формат импорта (его выдаёт ChatGPT по нашему промпту; его же возвращает разбор интервью) ----------

const hhmm = z.string().regex(/^([01]?\d|2[0-3]):[0-5]\d$/);
export const ImportSchema = z.object({
  format: z.string().optional(),
  about: z.string().max(4000).nullable().optional(),
  day: z.object({ start: hhmm.nullable().optional(), end: hhmm.nullable().optional() }).nullable().optional(),
  projects: z.array(z.object({
    name: z.string().min(1).max(80),
    code: z.string().max(12).nullable().optional(),
    priority: z.number().int().min(1).max(5).nullable().optional(),
    about: z.string().max(3000).nullable().optional(),
  })).max(30).default([]),
  tasks: z.array(z.object({
    title: z.string().min(1).max(300),
    project: z.string().max(80).nullable().optional(),
    due: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    due_time: hhmm.nullable().optional(),
    hard: z.boolean().nullable().optional(),
    minutes: z.number().int().min(1).max(1440).nullable().optional(),
    waiting_for: z.string().max(300).nullable().optional(),
  })).max(200).default([]),
  notes: z.string().max(6000).nullable().optional(),
  // Недельное расписание: пары, уроки, работа. Неверные записи пропускаются, а не ломают весь импорт.
  schedules: z.array(z.unknown()).max(10).nullable().optional(),
});
export type ImportData = z.infer<typeof ImportSchema>;

// ---------- Расписание в импорте и интервью ----------

const DAY_WORDS: Array<[RegExp, number]> = [
  [/^(пн|пон|понед|понедельник\S*|mon\S*)$/i, 1], [/^(вт|втор|вторник\S*|tue\S*)$/i, 2], [/^(ср|сред\S*|wed\S*)$/i, 3],
  [/^(чт|чет|четв|четверг\S*|thu\S*)$/i, 4], [/^(пт|пят|пятниц\S*|fri\S*)$/i, 5], [/^(сб|суб|суббот\S*|sat\S*)$/i, 6], [/^(вс|вос|воскр|воскресень\S*|sun\S*)$/i, 7],
];
const dayNum = (w: string): number | null => (/^[1-7]$/.test(w) ? +w : DAY_WORDS.find(([re]) => re.test(w.trim()))?.[1] ?? null);

const SchedItemIn = z.object({
  day: z.union([z.number().int().min(1).max(7), z.string().max(20)]),
  start: hhmm, end: hhmm,
  title: z.string().trim().min(1).max(80),
  weeks: z.string().max(10).nullable().optional(),
});
const SchedIn = z.object({
  kind: z.string().max(20).nullable().optional(),
  name: z.string().trim().min(1).max(40),
  commute_min: z.number().int().min(0).max(240).nullable().optional(),
  items: z.array(z.unknown()).max(120),
});

export const DraftSched = z.object({
  kind: z.enum(["uni", "school", "work", "other"]),
  name: z.string().min(1).max(40),
  commute_min: z.number().int().min(0).max(240),
  items: z.array(z.object({ wd: z.number().int().min(1).max(7), start: hhmm, end: hhmm, title: z.string().min(1).max(80), parity: z.enum(["odd", "even"]).nullable() })).min(1).max(MAX_SCHED_ITEMS),
});
export type DraftSchedT = z.infer<typeof DraftSched>;

/** Вид расписания по словам: «пары», «школа», «смена». (\\b в JS не работает с кириллицей — границы через (?<![а-яё])) */
export function guessKind(text: string): SchedKind {
  const t = text.toLowerCase();
  if (/(?<![а-яё])пар(а|ы|у|ам|ами|ах)?(?![а-яё])|вуз|универ|институт|колледж|техникум|лекци|семинар/.test(t)) return "uni";
  if (/урок|школ|класс|гимнази|лице[йя]/.test(t)) return "school";
  if (/работ|офис|смен|график|склад/.test(t)) return "work";
  return "other";
}
const pad = (t: string) => t.replace(/^(\d):/, "0$1:");

/** Расписания из импорта (ответ ChatGPT, разбор ИИ): каждое проверяется отдельно, неверное — пропускается */
export function cleanSchedules(raw: unknown[] | null | undefined): DraftSchedT[] {
  const out: DraftSchedT[] = [];
  for (const r of raw ?? []) {
    const p = SchedIn.safeParse(r);
    if (!p.success) continue;
    const kind = (["uni", "school", "work", "other"] as const).find((k) => k === p.data.kind) ?? guessKind(`${p.data.kind ?? ""} ${p.data.name}`);
    const items: DraftSchedT["items"] = [];
    for (const it of p.data.items) {
      const q = SchedItemIn.safeParse(it);
      if (!q.success) continue;
      const wd = typeof q.data.day === "number" ? q.data.day : dayNum(q.data.day);
      if (!wd || q.data.start === q.data.end) continue;
      const weeks = (q.data.weeks ?? "").toLowerCase();
      items.push({ wd, start: pad(q.data.start), end: pad(q.data.end), title: q.data.title, parity: /^(odd|нечет|нечёт)/.test(weeks) ? "odd" : /^(even|чет|чёт)/.test(weeks) ? "even" : null });
    }
    if (items.length) out.push({ kind, name: p.data.name.slice(0, 40), commute_min: p.data.commute_min ?? 0, items: items.slice(0, MAX_SCHED_ITEMS) });
  }
  return out.slice(0, 5);
}

/** Дорога из текста: «дорога 40 минут», «ехать полчаса», «час на дорогу» → минуты в одну сторону */
export function commuteFrom(text: string): number {
  const t = text.toLowerCase();
  const KEY = "(?:дорог[а-яё]*|ехать|еду|езды|добира[а-яё]*|путь|до\\s+(?:школы|работы|вуза|универа|института|офиса|колледжа|универси[а-яё]*))";
  const UNIT = "(минут[а-яё]*|мин|час[а-яё]*|ч)(?![а-яё])";
  const m = new RegExp(`${KEY}[^\\d\\n]{0,25}?(\\d{1,3})\\s*${UNIT}`).exec(t) ?? new RegExp(`(\\d{1,3})\\s*${UNIT}[^\\n]{0,15}${KEY}`).exec(t);
  const back = m ? null : new RegExp(`${KEY}[^\\d\\n]{0,10}?(минут[а-яё]*|час[а-яё]*)\\s*(\\d{1,3})`).exec(t); // «ехать минут 50»
  let n = 0;
  if (m) n = /^ч/.test(m[2]) ? +m[1] * 60 : +m[1];
  else if (back) n = /^ч/.test(back[1]) ? +back[2] * 60 : +back[2];
  else if (new RegExp(`${KEY}[^\\n]{0,20}полчаса|полчаса[^\\n]{0,15}${KEY}`).test(t)) n = 30;
  else if (new RegExp(`${KEY}[^\\n]{0,20}(?<![а-яё])часа?(?![а-яё])|(?<![а-яё])час(?![а-яё])[^\\n]{0,15}${KEY}`).test(t)) n = 60;
  return Math.max(0, Math.min(240, n));
}

const DAY_RE = "(пн|вт|ср|чт|пт|сб|вс|понедельник[а-яё]*|вторник[а-яё]*|сред[а-яё]*|четверг[а-яё]*|пятниц[а-яё]*|суббот[а-яё]*|воскресень[а-яё]*)";
const TIME_RE = /(?:с\s*)?(?<!\d)([01]?\d|2[0-3])(?:[:.]([0-5]\d))?\s*(?:-|–|—|до)\s*([01]?\d|2[0-3]|24)(?:[:.]([0-5]\d))?(?!\d)(?!\s*раз)/g;
/** Слова, которые не идут в название занятия */
const NOT_TITLE = /^(с|до|по|в|во|на|и|а|у|меня|мои|мой|моя|есть|каждую|каждый|кажд[а-яё]*|недел[а-яё]*|нечётн[а-яё]*|нечетн[а-яё]*|чётн[а-яё]*|четн[а-яё]*|будн[а-яё]*|выходн[а-яё]*|ежедневно|утр[а-яё]*|вечер[а-яё]*|днём|ч|час[а-яё]*|мин[а-яё]*|дорог[а-яё]*|ехать|еду|езды|около|примерно|где|то|туда|обратно|одну|сторону|удал[её]нно|из|дома|дом|до|также|ещё|еще|обычно||пар[а-яё]*|вуз[а-яё]*|универ[а-яё]*|институт[а-яё]*|колледж[а-яё]*|урок[а-яё]*|школ[а-яё]*|работ[а-яё]*|офис[а-яё]*|смен[а-яё]*|учусь|хожу|работаю|занятия|занятие|расписани[а-яё]*)$/;

/** Дни недели в куске текста: «пн–пт», «с понедельника по пятницу», «пн, ср, пт», «по будням», «выходные», «каждый день» */
export function daysIn(text: string): number[] {
  const t = text.toLowerCase();
  if (/кажд[а-яё]*\s+день|ежедневн|без выходных/.test(t)) return [1, 2, 3, 4, 5, 6, 7];
  const days = new Set<number>();
  if (/будн/.test(t)) [1, 2, 3, 4, 5].forEach((d) => days.add(d));
  if (/выходн/.test(t)) [6, 7].forEach((d) => days.add(d));
  const range = new RegExp(`(?<![а-яё])(?:с\\s+)?${DAY_RE}(?![а-яё])\\s*(?:-|–|—|по)\\s*${DAY_RE}(?![а-яё])`).exec(t);
  if (range) {
    const a = dayNum(range[1]), b = dayNum(range[2]);
    if (a && b) for (let d = a, n = 0; n < 7; d = (d % 7) + 1, n++) { days.add(d); if (d === b) break; }
  }
  for (const m of t.matchAll(new RegExp(`(?<![а-яё])${DAY_RE}(?![а-яё])`, "g"))) { const d = dayNum(m[1]); if (d) days.add(d); }
  return [...days].sort((x, y) => x - y);
}

/**
 * Расписание из ответа своими словами, без ИИ: «работа пн–пт 9–18, дорога 40 минут», «пары по будням с 9 до 14, сб 10–12».
 * Строка делится по запятым; куски без времени («пн, ср,») присоединяются к следующему.
 */
export function parseScheduleText(text: string): DraftSchedT[] {
  const t = text.trim();
  if (!t) return [];
  const byKind = new Map<SchedKind, DraftSchedT>();
  const commute = commuteFrom(t);
  const KIND_WORDS = /пар|вуз|универ|институт|колледж|лекци|урок|школ|работ|офис|смен/;
  let lastDays: number[] = [];
  let lastKind: SchedKind | null = null;
  for (const line of t.split(/[\n;]+|\.(?!\d)/)) {
    const chunks: string[] = [];
    let carry = "";
    for (const c of line.split(",")) {
      const cur = carry ? `${carry},${c}` : c;
      if ([...cur.matchAll(TIME_RE)].length) { chunks.push(cur); carry = ""; } else carry = cur;
    }
    if (carry && chunks.length) chunks[chunks.length - 1] += `,${carry}`;
    for (const chunk of chunks) {
      const seg = chunk.toLowerCase();
      if (/\d\s*(через|\/)\s*\d/.test(seg)) continue; // «2 через 2» неделей не описать — добавят вручную
      const kindHere: SchedKind = KIND_WORDS.test(seg) ? guessKind(seg) : lastKind ?? guessKind(t);
      let days = daysIn(seg);
      if (!days.length) days = lastDays.length ? lastDays : kindHere === "work" || kindHere === "school" ? [1, 2, 3, 4, 5] : [];
      if (!days.length) continue;
      lastDays = days;
      lastKind = kindHere;
      const parity: "odd" | "even" | null = /нечёт|нечет/.test(seg) ? "odd" : /(^|[^а-яё])(чёт|чет)/.test(seg) ? "even" : null;
      // Название — оставшиеся слова («английский», «бассейн», «матан»); у работы — «Работа»
      const rest = seg.replace(TIME_RE, " ").replace(new RegExp(`(?<![а-яё])${DAY_RE}(?![а-яё])`, "g"), " ")
        .split(/[^a-zа-яё]+/i).filter((w) => w.length > 1 && !NOT_TITLE.test(w));
      const own = kindHere !== "work" && rest.length && rest.length <= 4 ? rest.join(" ") : null;
      const title = own ? own[0].toUpperCase() + own.slice(1) : { uni: "Пары", school: "Уроки", work: "Работа", other: "Занятия" }[kindHere];
      const sch: DraftSchedT = byKind.get(kindHere) ?? { kind: kindHere, name: DEFAULT_NAME[kindHere], commute_min: 0, items: [] };
      for (const m of seg.matchAll(TIME_RE)) {
        const start = `${m[1].padStart(2, "0")}:${m[2] ?? "00"}`;
        const end = `${m[3] === "24" ? "00" : m[3].padStart(2, "0")}:${m[4] ?? "00"}`;
        if (start === end || (!m[2] && !m[4] && +m[1] < 5)) continue; // «1-2» без минут — не время
        for (const wd of days) if (!sch.items.some((x) => x.wd === wd && x.start === start)) sch.items.push({ wd, start, end, title, parity });
      }
      byKind.set(kindHere, sch);
    }
  }
  const list = [...byKind.values()].filter((x) => x.items.length).map((x) => ({ ...x, items: x.items.slice(0, MAX_SCHED_ITEMS) }));
  if (list.length && commute) list[0].commute_min = commute;
  return list;
}

// Строгая версия для ответа модели: все поля обязательны (structured outputs)
const LlmImport = z.object({
  about: z.string().describe("Кратко о человеке: чем занимается, цели, ограничения — 2–5 предложений"),
  day: z.object({ start: z.string().describe("Начало дня ЧЧ:ММ или пустая строка"), end: z.string().describe("Конец дня ЧЧ:ММ или пустая строка") }),
  projects: z.array(z.object({
    name: z.string(), code: z.string().describe("2–5 латинских заглавных букв"), priority: z.number().int().describe("1 — самое важное … 5 — фон"),
    about: z.string().describe("Что за проект, статус, люди, договорённости"),
  })),
  tasks: z.array(z.object({
    title: z.string().describe("Конкретное действие, начинается с глагола"), project: z.string().describe("Код проекта или пустая строка"),
    due: z.string().describe("Срок ГГГГ-ММ-ДД или пустая строка"), due_time: z.string().describe("ЧЧ:ММ или пустая строка"),
    hard: z.boolean().describe("Жёсткий срок (дедлайн), а не пожелание"), minutes: z.number().int().describe("Оценка в минутах"),
    waiting_for: z.string().describe("Если ждёт кого-то/чего-то — кого; иначе пустая строка"),
  })),
  notes: z.string().describe("Что ещё важно знать о человеке и проектах; пустая строка, если нечего"),
  schedules: z.array(z.object({
    kind: z.string().describe("uni — вуз/колледж, school — школа, work — работа, other — другое"),
    name: z.string().describe("Короткое название: «Вуз», «Офис», «Бассейн»"),
    commute_min: z.number().int().describe("Дорога в одну сторону в минутах; 0 — удалённо или неизвестно"),
    items: z.array(z.object({
      day: z.number().int().describe("День недели: 1 — понедельник … 7 — воскресенье"),
      start: z.string().describe("ЧЧ:ММ"), end: z.string().describe("ЧЧ:ММ"),
      title: z.string().describe("Предмет или «Работа»"), weeks: z.string().describe("all, odd — нечётные, even — чётные"),
    })),
  })).describe("Регулярное расписание по дням недели: пары, уроки, смены. Пустой список, если не названо"),
});

/** Промпт для ChatGPT человека: там есть память о нём, он выдаёт всё в нашем формате */
export function chatgptPrompt(today: string): string {
  return `Ты знаешь меня по нашим разговорам. Я перехожу в приложение-планировщик «Сейчас» — помоги перенести туда мои дела.

Собери всё, что знаешь обо мне из памяти и прошлых чатов:
— чем я занимаюсь и какие у меня цели;
— мои текущие проекты и направления (работа, учёба, свои проекты, личное) и насколько каждый важен;
— режим дня: когда обычно начинаю и заканчиваю;
— конкретные текущие задачи и сроки: что нужно сделать, к какому числу, жду ли я кого-то;
— регулярное расписание, если есть: пары в вузе, уроки, работа по графику — дни недели, время, дорога в минутах.

Не выдумывай: если чего-то не знаешь — пропусти. Задачи формулируй как конкретные действия, начиная с глагола. Сегодня ${today}.

Ответь ОДНИМ блоком кода JSON строго в таком формате, без пояснений до и после:

\`\`\`json
{
  "format": "now-import/v1",
  "about": "Кратко обо мне: чем занимаюсь, цели, ограничения",
  "day": { "start": "09:00", "end": "23:00" },
  "projects": [
    { "name": "Название проекта", "code": "ABC", "priority": 1, "about": "Что за проект, статус, люди, договорённости" }
  ],
  "tasks": [
    { "title": "Отправить КП клиенту", "project": "ABC", "due": "2026-12-01", "due_time": "12:00", "hard": true, "minutes": 60, "waiting_for": null }
  ],
  "notes": "Что ещё важно знать",
  "schedules": [
    { "kind": "work", "name": "Офис", "commute_min": 40, "items": [
      { "day": 1, "start": "09:00", "end": "18:00", "title": "Работа", "weeks": "all" }
    ] }
  ]
}
\`\`\`

Правила: code — 2–5 латинских заглавных букв; priority — от 1 (самое важное) до 5 (фон); due — дата ГГГГ-ММ-ДД или null; due_time — ЧЧ:ММ или null; hard — true, если это жёсткий дедлайн; minutes — примерная длительность; waiting_for — кого жду, или null. schedules — только регулярное недельное расписание (иначе пустой список): kind — uni (вуз), school (школа), work (работа) или other; day — 1 (понедельник) … 7 (воскресенье), по записи на каждый день; weeks — all, odd (нечётные) или even (чётные недели); commute_min — дорога в одну сторону в минутах.`;
}

// ---------- Черновик: что увидит человек на экране «Вот что я понял» ----------

export const DraftSchema = z.object({
  projects: z.array(z.object({ short: z.string().regex(/^[A-Z0-9]{2,6}$/), name: z.string().min(1).max(80), weight: z.number().min(0.5).max(3) })).max(30),
  tasks: z.array(z.object({
    title: z.string().min(1).max(300), project: z.string().nullable(), due_at: z.string().nullable(), due_kind: z.enum(["hard", "soft"]).nullable(),
    estimate_min: z.number().int().min(1).max(1440).nullable(), waiting: z.boolean(),
  })).max(200),
  settings: z.object({ morning: hhmm.nullable(), quiet_from: hhmm.nullable(), quiet_to: hhmm.nullable() }),
  context: z.string().max(30000),
  schedules: z.array(DraftSched).max(5).default([]),
});
export type Draft = z.infer<typeof DraftSchema>;

const PRIORITY_WEIGHT: Record<number, number> = { 1: 3, 2: 2, 3: 1.5, 4: 1.2, 5: 1 };
const TRANSLIT: Record<string, string> = {
  а: "A", б: "B", в: "V", г: "G", д: "D", е: "E", ё: "E", ж: "Z", з: "Z", и: "I", й: "I", к: "K", л: "L", м: "M", н: "N", о: "O", п: "P",
  р: "R", с: "S", т: "T", у: "U", ф: "F", х: "H", ц: "C", ч: "C", ш: "S", щ: "S", ы: "Y", э: "E", ю: "U", я: "A",
};

/** Код проекта: из предложенного или из названия (латиница, 2–5 символов), без повторов */
export function projectCode(name: string, wanted: string | null | undefined, taken: Set<string>): string {
  const clean = (s: string) => s.toUpperCase().split("").map((ch) => TRANSLIT[ch.toLowerCase()] ?? ch).join("").replace(/[^A-Z0-9]/g, "");
  let base = clean(wanted ?? "").slice(0, 5);
  if (base.length < 2) {
    const words = name.split(/\s+/).filter(Boolean);
    base = words.length > 1 ? words.map((w) => clean(w)[0] ?? "").join("").slice(0, 4) : clean(name).slice(0, 4);
  }
  if (base.length < 2) base = "PR";
  let code = base, n = 2;
  while (taken.has(code)) code = `${base.slice(0, 4)}${n++}`;
  taken.add(code);
  return code;
}

const nonEmpty = (s: string | null | undefined) => (s && s.trim() ? s.trim() : null);

/** Формат импорта → черновик (часовой пояс — для сроков) */
export function draftFromImport(d: ImportData, tz: string, existing: Array<{ short: string; name: string }> = []): Draft {
  const taken = new Set(existing.map((p) => p.short));
  const byName = new Map<string, string>(); // название/код из ответа → наш код
  const projects: Draft["projects"] = [];
  for (const p of d.projects) {
    const known = existing.find((x) => x.name.toLowerCase() === p.name.trim().toLowerCase());
    const short = known?.short ?? projectCode(p.name, p.code, taken);
    projects.push({ short, name: p.name.trim().slice(0, 80), weight: PRIORITY_WEIGHT[p.priority ?? 3] ?? 1.5 });
    byName.set(p.name.trim().toLowerCase(), short);
    if (p.code) byName.set(p.code.trim().toLowerCase(), short);
  }
  for (const p of existing) { byName.set(p.short.toLowerCase(), p.short); byName.set(p.name.toLowerCase(), p.short); }
  const tasks: Draft["tasks"] = d.tasks.map((t) => {
    let due_at: string | null = null;
    if (t.due) {
      const [y, m, dd] = t.due.split("-").map(Number);
      const [h, mi] = (nonEmpty(t.due_time) ?? "23:59").split(":").map(Number);
      const at = fromZoned(y, m, dd, h, mi, tz);
      if (!Number.isNaN(at.getTime())) due_at = at.toISOString();
    }
    return {
      title: t.title.trim().slice(0, 300), project: t.project ? byName.get(t.project.trim().toLowerCase()) ?? null : null,
      due_at, due_kind: due_at ? (t.hard ? "hard" : "soft") : null, estimate_min: t.minutes ?? null, waiting: !!nonEmpty(t.waiting_for),
    };
  });
  const lines = ["# Контекст", "", "## Общее"];
  if (nonEmpty(d.about)) lines.push(d.about!.trim());
  if (d.day?.start || d.day?.end) lines.push(`- Режим дня: ${d.day?.start ?? "?"}–${d.day?.end ?? "?"}`);
  for (const t of d.tasks) if (nonEmpty(t.waiting_for)) lines.push(`- «${t.title.trim()}» — жду: ${t.waiting_for!.trim()}`);
  for (const p of d.projects) {
    lines.push("", `## ${byName.get(p.name.trim().toLowerCase())} — ${p.name.trim()}`);
    if (nonEmpty(p.about)) lines.push(...p.about!.trim().split(/\n+/).map((x) => (x.startsWith("- ") ? x : `- ${x}`)));
  }
  if (nonEmpty(d.notes)) lines.push("", "## Заметки", d.notes!.trim());
  return {
    projects, tasks,
    settings: { morning: nonEmpty(d.day?.start) ?? null, quiet_from: nonEmpty(d.day?.end) ?? null, quiet_to: nonEmpty(d.day?.start) ?? null },
    context: lines.join("\n").trim(),
    schedules: cleanSchedules(d.schedules),
  };
}

/** Текст ответа ChatGPT → данные импорта (JSON может быть в блоке кода) */
export function parseImportText(text: string): ImportData | null {
  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(text)?.[1];
  const candidates = [fence, text, text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)].filter((x): x is string => !!x && x.includes("{"));
  for (const c of candidates) {
    try {
      const r = ImportSchema.safeParse(JSON.parse(c.trim()));
      if (r.success && (r.data.projects.length || r.data.tasks.length || r.data.about || r.data.schedules?.length)) return r.data;
    } catch { /* следующий вариант */ }
  }
  return null;
}

// ---------- Интервью ----------

export const INTERVIEW = [
  { key: "about", q: "Чем вы занимаетесь? Работа, учёба, свои проекты — в двух словах." },
  { key: "projects", q: "Какие у вас сейчас проекты или направления? Перечислите через запятую." },
  { key: "priorities", q: "Что из этого важнее всего прямо сейчас? Назовите по порядку." },
  { key: "routine", q: "Как устроен ваш день: во сколько начинаете, во сколько заканчиваете, когда вас лучше не беспокоить?" },
  { key: "schedule", q: "Есть ли у вас расписание — пары, уроки, работа по графику? Дни, время и сколько занимает дорога. Например: «работа пн–пт 9–18, дорога 40 минут»." },
  { key: "urgent", q: "Что горит? Дела со сроками: что и к какому числу." },
  { key: "other", q: "Что ещё висит в голове? Любые дела — большие и маленькие, можно списком." },
] as const;
export const AnswersSchema = z.object(Object.fromEntries(INTERVIEW.map((x) => [x.key, z.string().max(4000).default("")])) as Record<(typeof INTERVIEW)[number]["key"], z.ZodDefault<z.ZodString>>);
export type Answers = z.infer<typeof AnswersSchema>;

const INTRO_SYSTEM = `Ты помогаешь новому пользователю приложения-планировщика «Сейчас» разложить его дела.
По ответам на интервью собери: кратко о человеке, режим дня, проекты (код, название, приоритет 1–5, описание),
задачи (только конкретные действия, начиная с глагола, с проектом, сроком и оценкой в минутах), заметки.
Не выдумывай того, чего нет в ответах. Проекты бери из ответов; если человек назвал важность — отрази её в приоритете.
Сроки «завтра», «в пятницу», «до конца месяца» переводи в даты относительно сегодняшнего дня.
Если человек назвал регулярное расписание (пары, уроки, работа по дням), разложи его по дням недели в schedules; иначе schedules — пустой список.`;

function answersText(a: Answers): string {
  return INTERVIEW.map((x) => `${x.q}\nОтвет: ${a[x.key]?.trim() || "—"}`).join("\n\n");
}

/** Простые правила без ИИ: проекты списком, важность по порядку, время дня по числам, задачи по строкам */
export function draftFromAnswersPlain(a: Answers, tz: string, existing: Array<{ short: string; name: string }> = []): Draft {
  const split = (s: string) => s.split(/[\n;,]|\s+и\s+/).map((x) => x.replace(/^[-–—•*\d.)\s]+/, "").trim()).filter((x) => x.length > 1);
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  const names = split(a.projects).slice(0, 10).map(cap);
  // Сопоставление по основам слов: «студия йоги» ↔ «Сайт для студии йоги», «магазин» ↔ «магазина»
  const stems = (name: string) => name.toLowerCase().split(/[^a-zа-яё0-9]+/i).filter((w) => w.length >= 4).map((w) => w.slice(0, 5));
  const firstMention = (name: string, text: string) => {
    const t = text.toLowerCase();
    const idx = stems(name).map((s) => t.indexOf(s)).filter((i) => i >= 0);
    return idx.length ? Math.min(...idx) : -1;
  };
  const ranked = [...names].sort((x, y) => {
    const ix = firstMention(x, a.priorities), iy = firstMention(y, a.priorities);
    return (ix < 0 ? 1e6 + names.indexOf(x) : ix) - (iy < 0 ? 1e6 + names.indexOf(y) : iy);
  });
  const times = [...a.routine.matchAll(/(?:^|[^\d])([01]?\d|2[0-3])(?:[:.]([0-5]\d))?(?!\d)/g)].map((m) => `${m[1].padStart(2, "0")}:${m[2] ?? "00"}`);
  const tasks = [...split(a.urgent).map((t) => ({ t, urgent: true })), ...split(a.other).map((t) => ({ t, urgent: false }))].slice(0, 60);
  const data: ImportData = {
    about: a.about.trim() || null,
    day: times.length ? { start: times[0], end: times.length > 1 ? times[times.length - 1] : null } : null,
    projects: ranked.map((name, i) => ({ name, code: null, priority: Math.min(5, i + 1), about: null })),
    tasks: tasks.map(({ t }) => ({ title: cap(t), project: names.find((n) => firstMention(n, t) >= 0) ?? null })),
    notes: [a.urgent && `Горит: ${a.urgent.trim()}`, a.routine && `Режим: ${a.routine.trim()}`, a.schedule && `Расписание: ${a.schedule.trim()}`].filter(Boolean).join("\n") || null,
  };
  return { ...draftFromImport(data, tz, existing), schedules: parseScheduleText(a.schedule ?? "") };
}

function fromLlm(r: z.infer<typeof LlmImport>): ImportData {
  const e = (s: string) => (s.trim() ? s.trim() : null);
  return {
    about: e(r.about), day: { start: /^\d{1,2}:\d{2}$/.test(r.day.start) ? r.day.start : null, end: /^\d{1,2}:\d{2}$/.test(r.day.end) ? r.day.end : null },
    projects: r.projects.slice(0, 20).map((p) => ({ name: p.name, code: e(p.code), priority: Math.min(5, Math.max(1, p.priority || 3)), about: e(p.about) })),
    tasks: r.tasks.slice(0, 150).map((t) => ({
      title: t.title, project: e(t.project), due: /^\d{4}-\d{2}-\d{2}$/.test(t.due) ? t.due : null, due_time: /^\d{1,2}:\d{2}$/.test(t.due_time) ? t.due_time : null,
      hard: t.hard, minutes: t.minutes > 0 ? Math.min(1440, t.minutes) : null, waiting_for: e(t.waiting_for),
    })),
    notes: e(r.notes),
    schedules: r.schedules.map((x) => ({ ...x, items: x.items.map((i) => ({ ...i, weeks: i.weeks || null })) })),
  };
}

const today = (tz: string) => {
  const z0 = zoned(new Date(), tz);
  return `${z0.y}-${String(z0.m).padStart(2, "0")}-${String(z0.d).padStart(2, "0")}`;
};

/** Ответы интервью → черновик (с ИИ, если он подключён; иначе — правила) */
export async function analyzeInterview(a: Answers): Promise<{ draft: Draft; ai: boolean }> {
  const s = await getSettings();
  const existing = await prisma.project.findMany({ where: { status: "active" }, select: { short: true, name: true } });
  if (llmEnabled()) {
    const r = await structured(LlmImport, INTRO_SYSTEM, `Сегодня ${today(s.tz)} (${isoLocal(new Date(), s.tz)}), часовой пояс ${s.tz}.\n\n${answersText(a)}`,
      { timeoutMs: 180000, maxTokens: 8000, tag: "intro" });
    if (r) return { draft: draftFromImport(fromLlm(r), s.tz, existing), ai: true };
    log.warn({ tag: "intro" }, "llm intro failed — plain rules");
  }
  return { draft: draftFromAnswersPlain(a, s.tz, existing), ai: false };
}

/** Ответ ChatGPT → черновик; не JSON — разбираем как свободный текст (ИИ или по строкам) */
export async function analyzeImport(text: string): Promise<{ draft: Draft; ai: boolean } | null> {
  const s = await getSettings();
  const existing = await prisma.project.findMany({ where: { status: "active" }, select: { short: true, name: true } });
  const data = parseImportText(text);
  if (data) return { draft: draftFromImport(data, s.tz, existing), ai: false };
  if (llmEnabled()) {
    const r = await structured(LlmImport, INTRO_SYSTEM, `Сегодня ${today(s.tz)}, часовой пояс ${s.tz}.\n\nВот всё, что человек рассказал о себе:\n${text.slice(0, 20000)}`,
      { timeoutMs: 180000, maxTokens: 8000, tag: "import" });
    if (r) return { draft: draftFromImport(fromLlm(r), s.tz, existing), ai: true };
  }
  const lines = text.split("\n").map((x) => x.replace(/^[-–—•*\d.)\s]+/, "").trim()).filter((x) => x.length > 2 && x.length < 300);
  if (!lines.length) return null;
  return { draft: draftFromImport({ projects: [], tasks: lines.slice(0, 100).map((title) => ({ title })) } as ImportData, s.tz, existing), ai: false };
}

/** Сохранить черновик: проекты, задачи, режим дня, контекст. Повторное применение не плодит одинаковые задачи. */
export async function applyDraft(d: Draft): Promise<{ projects: number; tasks: number; schedules: number }> {
  const s = await getSettings();
  for (const p of d.projects) {
    const ex = await prisma.project.findFirst({ where: { short: p.short } });
    if (ex) await prisma.project.update({ where: { id: ex.id }, data: { name: p.name, weight: p.weight, status: "active" } });
    else await prisma.project.create({ data: { short: p.short, name: p.name, weight: p.weight } });
  }
  const projects = new Map((await prisma.project.findMany({ select: { id: true, short: true } })).map((p) => [p.short, p.id]));
  const open = new Set((await prisma.task.findMany({ where: { status: { in: ["active", "inbox", "waiting"] } }, select: { title: true } })).map((t) => t.title.toLowerCase()));
  let tasks = 0;
  const now = new Date();
  for (const t of d.tasks) {
    if (open.has(t.title.toLowerCase())) continue;
    open.add(t.title.toLowerCase());
    const task = await prisma.task.create({
      data: {
        title: t.title, raw_input: t.title, project_id: t.project ? projects.get(t.project) ?? null : null,
        status: t.waiting ? "waiting" : "active", due_at: t.due_at ? new Date(t.due_at) : null, due_kind: t.due_at ? t.due_kind ?? "soft" : null,
        estimate_min: t.estimate_min, waiting_check_at: t.waiting ? new Date(now.getTime() + 2 * 86400_000) : null,
      },
    });
    await prisma.event.create({ data: { type: "captured", task_id: task.id, reason: "intro" } });
    tasks++;
  }
  const patch: Partial<typeof s> = {};
  if (d.settings.morning) patch.morning = d.settings.morning;
  if (d.settings.quiet_from) patch.quiet_from = d.settings.quiet_from;
  if (d.settings.quiet_to) patch.quiet_to = d.settings.quiet_to;
  if (Object.keys(patch).length) await updateSettings(patch);
  if (d.context.trim()) await setContext(d.context);
  // Расписания — ручной неделей; одноимённое не дублируем (повторное сохранение черновика)
  const list = await getKey("schedules", []);
  let schedules = 0;
  for (const x of d.schedules ?? []) {
    if (list.length >= 8 || list.some((y) => y.name.toLowerCase() === x.name.toLowerCase())) continue;
    const usesParity = x.items.some((i) => i.parity);
    const sched: Schedule = {
      id: randomBytes(6).toString("hex"), kind: x.kind, name: x.name, commute_min: x.commute_min, url: null,
      items: x.items.map((i) => ({ ...i, id: randomBytes(6).toString("hex") })), odd_monday: null, from: null, to: null,
    };
    if (usesParity) sched.odd_monday = oddMondayFor(localDay(new Date(), s.tz), "odd");
    list.push(sched);
    schedules++;
  }
  if (schedules) {
    await setKey("schedules", list);
    await syncCalendars().catch((e) => log.warn({ tag: "intro", err: String(e) }, "schedule sync failed"));
  }
  scheduleRecompute("intro");
  log.info({ tag: "intro", projects: d.projects.length, tasks, schedules }, "intro applied");
  return { projects: d.projects.length, tasks, schedules };
}
