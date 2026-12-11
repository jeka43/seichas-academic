// Три работы LLM: разбор входящего текста, правка задач ответом, выбор из шорт-листа.
import * as z from "zod/v4";
import { structured } from "./llm.js";
import { config } from "../config.js";
import type { Chooser, LlmChoiceInput } from "../planner/types.js";
import { LIMITS } from "../planner/types.js";

// ---------- 1. Разбор входящего текста в задачи ----------

export const ParsedTaskSchema = z.object({
  title: z.string().describe("Короткая формулировка действия, до 60 символов, по-русски, с глагола"),
  project: z.string().nullable().describe("Код проекта из списка или null"),
  due_at: z.string().nullable().describe("Срок в ISO 8601 со смещением, например 2026-11-18T18:00:00+03:00, или null"),
  due_kind: z.enum(["hard", "soft"]).nullable(),
  earliest_start_at: z.string().nullable().describe("Не раньше этого момента, ISO 8601, или null"),
  estimate_min: z.number().int().nullable().describe("Оценка в минутах: названная или твоя прикидка"),
  energy: z.enum(["low", "med", "high"]).nullable(),
  context: z.enum(["any", "pc", "outside"]),
  clear: z.boolean().describe("false, если непонятно, что именно сделать — задача уйдёт во входящие"),
  waiting: z.boolean().describe("true, если задача ждёт ответа или действия другого человека"),
  daily: z.boolean().describe("true, если это регулярное дело на каждый день («ежедневно», «каждый день»)"),
  times: z.array(z.string()).describe("Для daily: время каждого повтора за день, HH:MM; сколько раз в день — столько времён. Иначе []"),
  unit_title: z.string().nullable().describe("Для daily: одно действие одного повтора («Выложить Reels»). Иначе null"),
  done: z.boolean().describe("true — владелец сообщает, что это уже сделал, а такого дела нет в списке текущих; запишется в статистику"),
  spent_min: z.number().int().nullable().describe("Для done: сколько минут заняло — названное или твоя реалистичная прикидка. Иначе null"),
  done_at: z.string().nullable().describe("Для done: когда закончил, ISO 8601 со смещением; не сказано — null (только что). Иначе null"),
});

export const INTENTS = ["add", "update", "done", "drop", "now", "list", "chat"] as const;

export const ParseResultSchema = z.object({
  intent: z.enum(INTENTS).describe("add — по умолчанию; остальное только если явно подразумевается"),
  target_task_ids: z.array(z.number().int()).describe("Для update/done/drop — id задач из списка текущих, иначе []"),
  tasks: z.array(ParsedTaskSchema),
  facts: z.array(z.object({
    text: z.string(),
    sensitive: z.boolean().describe("true, если суммы денег, персональные данные клиентов, реквизиты, пароли"),
  })),
  reply: z.string().nullable().describe("Если задач нет — короткий ответ пользователю, иначе null"),
  spent_min: z.number().int().nullable().describe("Для intent=done: сколько минут заняло, только если названо; иначе null"),
  done_at: z.string().nullable().describe("Для intent=done: когда закончил, ISO 8601, только если названо; иначе null"),
});
export type ParseResult = z.infer<typeof ParseResultSchema>;
export type ParsedTask = z.infer<typeof ParsedTaskSchema>;

const PARSE_SYSTEM = `Ты разбираешь сообщения владельца личного таск-бота в структурированные задачи.
Сообщение может быть расшифровкой голосового: с оговорками, повторами и несколькими делами подряд, или пересланным сообщением от другого человека.

Намерение (intent). Любой текст — это добавление задач (add), если явно не подразумевается другое:
- update — уточняет уже существующую задачу из списка текущих, а не добавляет новое дело: время, срок, длительность, дорогу, подробности («в 16:00 начало, а ехать туда час», «КП нужно до пятницы, не до четверга»). Чаще всего это одна из последних задач в списке. target_task_ids — её id.
- done — сообщает, что уже сделал существующую задачу («сделал КП», «отправил клиенту»). target_task_ids — её id из списка текущих.
  Если сказано, сколько заняло или когда закончил, — spent_min и done_at; иначе null.
- drop — просит удалить или отменить существующую задачу. target_task_ids — id.
- now — спрашивает, что делать сейчас («что дальше?», «чем заняться»); новых дел и правок в сообщении нет.
- list — просит показать задачи.
- chat — приветствие, благодарность, вопрос о боте; задач нет, ответ в reply.
Если сомневаешься — add. Пересланное сообщение с просьбой или поручением — это add.
Уже сделанное дело, которого НЕТ в списке текущих («внезапно созвонился с Артёмом минут на 20», «утром час чинил сервер»), — это add:
задача с done = true, чтобы она попала в статистику. spent_min — сколько заняло (названное или реалистичная прикидка),
done_at — когда закончил («с 14 до 15» → 15:00, «утром» → около 10:00 сегодня); не сказано — null. Проект определяй, как обычно.
Для done/drop, если не уверен, какая задача из списка имеется в виду, ставь add.

Текущая задача. Если указана «задача на экране» — владелец смотрит на неё или работает над ней прямо сейчас.
Всё, что похоже на уточнение без явного названия другой задачи, относится к ней: время, длительность, срок, нужность и срочность,
подробности («это на два часа», «не срочно, можно на следующей неделе», «там ещё надо скачать исходники»).
Тогда intent = update и target_task_ids = [её id]. «Уже не нужно / отменили» — drop, «сделал» — done.
Одно сообщение может одновременно править текущую задачу и добавлять новые дела, всплывшие по ходу работы
(«это займёт час, и ещё надо написать Артёму про сервер»): intent = update, а новые дела — в tasks.

Правила для задач (intent = add):
- Каждое отдельное дело — отдельная задача. Одно сообщение может содержать много задач, а может ни одной.
- title: действие с глагола, до 60 символов, без срока и оценки внутри.
- project: только код из списка проектов. Если не подходит ни один — null.
- due_at: переводи «завтра до 18», «в пятницу», «к концу недели» в абсолютное время по текущей дате и часовому поясу. «До 18» — 18:00. Только дата без времени — 23:59 этого дня. Нет срока — null.
- due_kind: hard — внешний дедлайн, встреча, обещание другому человеку, «крайний срок», «обязательно». soft — «желательно», «ориентир», «на неделе», «когда-нибудь». Нет срока — null.
- earliest_start_at: если сказано «не раньше», «после 15:00», «с понедельника».
- estimate_min: если названо («час», «минут 20») — переведи в минуты; иначе дай свою реалистичную оценку (5, 10, 15, 30, 45, 60, 90, 120…).
- energy: low — механика и мелочи (ответить, оплатить, переслать); high — глубокая работа (написать код, текст, разобраться); иначе med.
- context: pc — нужен компьютер (код, документы, таблицы, админки); outside — нужно выйти из дома (магазин, банк, почта); иначе any.
- clear: false, если неясно, что именно сделать.
- waiting: true, если сказано «жду ответа», «ждёт подтверждения от…», «мяч на стороне X»; иначе false.
- daily: true для регулярных ежедневных дел («ежедневно публиковать», «каждый день», «два ролика в день»); иначе false.
- times (для daily): по одному времени на каждый повтор за день. «Два ролика в день» — два времени, первый раньше второго, разнеси минимум на 3 часа.
  Если время не названо — выбери оптимальное для этого дела: публикации в соцсетях по Москве — около 12:30–13:30 и 19:00–21:00;
  спорт и привычки — утро или вечер; учёба — после пар. unit_title — одно действие одного повтора, с глагола («Выложить Reels в Instagram»).
- Сообщение может быть большой выгрузкой («Проект КОД:» и задачи построчно через «|»): разбери каждую строку в задачу, код проекта бери из заголовка блока.
- facts: долгоживущие факты, полезные для планирования (кто есть кто, договорённости, предпочтения). Не дублируй задачи. sensitive = true для денег, реквизитов, персональных данных клиентов.
- reply: для chat — короткий дружелюбный ответ на русском; для done/drop — короткое подтверждение; иначе null.
- done, spent_min, done_at — только для уже сделанного (см. выше); для обычных новых дел done = false, остальное null.
- tasks — только НОВЫЕ дела. При update/done/drop они тоже возможны, если в сообщении есть новые дела; для now/list/chat — пусто.`;

export async function parseTasks(text: string, ctx: { now: string; weekday: string; tz: string; projects: string; current: string; context?: string; focus?: string }): Promise<ParseResult | null> {
  const user = `Сейчас: ${ctx.now} (${ctx.weekday}), часовой пояс ${ctx.tz}.
Проекты (код — название — вес):
${ctx.projects}
${ctx.context ? `\nКонтекст владельца (люди, проекты, договорённости — помогает понять, к какому проекту относится дело):\n${ctx.context}\n` : ""}
Текущие задачи (id — название):
${ctx.current || "нет"}
${ctx.focus ? `\nЗадача на экране: ${ctx.focus}\n` : ""}
Сообщение:
<<<
${text}
>>>`;
  return structured(ParseResultSchema, PARSE_SYSTEM, user, { timeoutMs: config.llmParseTimeoutMs, maxTokens: 16000, retries: 1, tag: "parse" });
}

// ---------- 2. Правка задач ответом на карточку ----------

export const PatchSchema = z.object({
  patches: z.array(z.object({
    task_id: z.number().int(),
    title: z.string().nullable(),
    project: z.string().nullable(),
    due_at: z.string().nullable(),
    clear_due: z.boolean().describe("true — убрать срок совсем"),
    due_kind: z.enum(["hard", "soft"]).nullable(),
    estimate_min: z.number().int().nullable(),
    energy: z.enum(["low", "med", "high"]).nullable(),
    context: z.enum(["any", "pc", "outside"]).nullable(),
    status: z.enum(["active", "inbox", "dropped", "done"]).nullable(),
    times: z.array(z.string()).nullable().describe("Только для регулярных (recur=daily): новое время повторов HH:MM; иначе null"),
    unit_title: z.string().nullable().describe("Только для регулярных: новое название одного повтора; иначе null"),
  })),
  reply: z.string().describe("Короткое подтверждение, что изменено, по-русски"),
});
export type PatchResult = z.infer<typeof PatchSchema>;

const PATCH_SYSTEM = `Пользователь правит задачи ответом на карточку распознанного. Верни патчи только для задач из списка.
Поле null означает «не менять». Чтобы убрать срок, ставь clear_due = true. Даты — ISO 8601 со смещением, относительно текущего времени.
Если правка относится к одной задаче, а в карточке несколько, выбери подходящую по смыслу.
«Не срочно», «можно позже» — мягкий срок или clear_due; «это важно, обязательно к …» — жёсткий срок.
У регулярных дел (recur = daily) меняй times и unit_title: «два раза в день, в 11 и в 18» → times ["11:00","18:00"].`;

export async function patchTasks(text: string, tasksJson: string, ctx: { now: string; weekday: string; projects: string }): Promise<PatchResult | null> {
  const user = `Сейчас: ${ctx.now} (${ctx.weekday}).
Проекты: ${ctx.projects}
Задачи в карточке:
${tasksJson}

Правка пользователя:
<<<
${text}
>>>`;
  return structured(PatchSchema, PATCH_SYSTEM, user, { timeoutMs: config.llmParseTimeoutMs, maxTokens: 6000, retries: 1, tag: "patch" });
}

// ---------- 2б. «Застрял»: маленькое дело на 10 минут или разбивка ----------

export const DecomposeSchema = z.object({
  small: z.string().describe("Самое маленькое конкретное дело на 5–10 минут, с глагола, до 60 символов"),
  subtasks: z.array(z.object({
    title: z.string().describe("Подзадача с глагола, до 60 символов"),
    estimate_min: z.number().int(),
  })).describe("2–5 подзадач по порядку выполнения: первая ≤ 15 мин, каждая ≤ 60 мин; вместе покрывают задачу"),
  reply: z.string().describe("Одна короткая фраза: что поменял и почему так легче начать"),
});
export type DecomposeResult = z.infer<typeof DecomposeSchema>;

const DECOMPOSE_SYSTEM = `Владелец застрял на задаче: не может начать или сдвинуться. Помоги сдвинуться.
- small — настолько маленькое и конкретное дело, что его невозможно не сделать за 5–10 минут
  («Выписать 3 позиции цены из прошлого КП», а не «Подумать над КП»).
- subtasks — разбей задачу на 2–5 последовательных частей, каждая с понятным результатом; первая — самая простая.
- Учитывай пояснение владельца, что именно мешает, если оно есть.
Пиши по-русски.`;

export async function decomposeTask(taskJson: string, note: string | null, ctx: { now: string; context?: string }): Promise<DecomposeResult | null> {
  const user = `Сейчас: ${ctx.now}.
${ctx.context ? `Контекст владельца:\n${ctx.context}\n` : ""}
Задача:
${taskJson}
${note ? `\nЧто мешает (со слов владельца): ${note}` : ""}`;
  return structured(DecomposeSchema, DECOMPOSE_SYSTEM, user, { timeoutMs: config.llmParseTimeoutMs, maxTokens: 6000, retries: 1, tag: "decompose" });
}

// ---------- 3. Выбор одной задачи из шорт-листа ----------

export const ChoiceSchema = z.object({
  task_id: z.number().int(),
  why: z.string(),
  confidence: z.number().describe("0..1"),
  question: z.string().nullable().describe("Один уточняющий вопрос, только если ответ поменяет выбор, иначе null"),
});

const CHOOSE_SYSTEM = `Ты личный диспетчер задач. Код уже отсеял невыполнимое и посчитал скор S. Из шорт-листа выбери ОДНУ задачу на ближайшее свободное окно.

Правила:
- task_id — строго из шорт-листа. Шорт-лист уже упорядочен: сначала горящие сроки и регулярные дела, время которых наступило, потом план дня, который владелец расставил сам. Бери первую задачу; отклоняйся, только если есть явная причина (окно, режим «нет сил»).
- fit = "step" — задача целиком в окно не влезет, её начнут и поработают, сколько есть времени.
- why — почему именно это сейчас, не длиннее ${LIMITS.why} символов: срок, окно, приоритет проекта. Без воды, через точку с запятой.
- confidence — 0..1, насколько выбор очевиден.
- question — null почти всегда.
- facts — контекст владельца (проекты, люди, договорённости, режим); учитывай его в выборе и в why.
- window_note — что происходит сейчас (пара, дорога): «только мелкие задачи» значит дело с телефона и ≤ 15 мин.
Пиши по-русски.`;

export const llmChooser: Chooser = async (input: LlmChoiceInput) => {
  const res = await structured(ChoiceSchema, CHOOSE_SYSTEM, JSON.stringify(input), {
    timeoutMs: config.llmChooseTimeoutMs, maxTokens: 4000, retries: 0, tag: "choose",
  });
  return res;
};
