import { prisma } from "./db.js";
import { config } from "./config.js";
import { currentUserId, isOwnerUser } from "./user.js";

/** Пользовательские настройки (/settings) */
export interface UserSettings {
  tz: string;
  morning: string; // «HH:MM»
  morning_on: boolean;
  quiet_from: string;
  quiet_to: string;
  ics: string[];
  classes_url: string | null; // расписание пар (ICS); у каждой пары оценка 0–3
  commute_min: number; // дорога до вуза в одну сторону
  classic: boolean; // режим «классика»: rich message + inline-кнопки вместо виджета
}

export const DEFAULT_SETTINGS: UserSettings = {
  tz: config.tz,
  morning: "08:30",
  morning_on: true,
  quiet_from: "23:00",
  quiet_to: "08:00",
  ics: [],
  classes_url: null,
  commute_min: 40,
  classic: false,
};

/** Документ контекста по проектам (Markdown). Источник правды — Google Doc, бот читает и сам актуализирует. */
export interface ContextDoc {
  text: string;
  updated_at: string;
  pulled_hash?: string | null; // хэш последней версии, прочитанной из Google Doc
  pushed_at?: string | null;
  curated_at?: string | null;
}

/** Состояние текущей карточки «Сейчас» */
export interface NowState {
  message_id: number;
  classic: boolean;
  mode: "rec" | "focus" | "brk" | "empty" | "think";
  rec_id: number | null;
  task_id: number | null;
  started_at?: number; // unix, только в focus
}

/** Карточка «Сейчас» на сайте: та же модель, что у бота, но без сообщения в Telegram */
export interface WebNow {
  mode: NowState["mode"];
  rec_id: number | null;
  task_id: number | null;
  started_at?: number; // на паузе не двигается; после паузы сдвигается вперёд на её длину
  paused_at?: number | null; // unix: таймер стоит на паузе с этого момента
  card: unknown; // CardData
  at: string; // ISO: когда карточка построена
}

/** Задача на паузе: поставлена кнопкой «Пауза» или переключением на другую. К ней можно вернуться — время продолжится. */
export interface Shelved {
  task_id: number;
  rec_id: number | null;
  title: string;
  project: string | null;
  min: number; // оценка на карточке фокуса
  worked: number; // отработано секунд до паузы
  paused_at: number; // unix
}

/** Задача, которая идёт параллельно с той, что на экране: свой таймер, своё время */
export interface Running {
  task_id: number;
  rec_id: number | null;
  title: string;
  project: string | null;
  min: number; // оценка на карточке фокуса
  started_at: number; // unix: начало за вычетом пауз — «сейчас − начало» = отработано
}

/**
 * Таймер «Я работаю»: просто идёт время, без задачи. Что сделано, человек отмечает в конце —
 * проекты, старые задачи, новые дела; время делится между ними поровну.
 */
export interface Work {
  started_at: number; // unix: начало за вычетом пауз — «сейчас − начало» = отработано
  since: number; // unix: когда нажал «Я работаю» (сделанное с этого момента предлагается в итоге)
  paused_at?: number | null; // unix: на паузе с этого момента
}

/** Временные режимы после отказов */
export interface Modes {
  energy_low_until?: string | null; // ISO
  no_pc_until?: string | null;
  full_fit_until?: string | null; // «мало времени»: только задачи, влезающие целиком
}

/** Первые шаги нового пользователя: done — пройдено, skipped — пропущено */
export type StepState = "done" | "skipped";
export interface Onboarding {
  tour?: StepState; // обучение карточками
  install?: StepState; // экран «Домой»
  ai?: StepState; // подключение ИИ
  intro?: StepState; // интервью или импорт из ChatGPT
}

export interface PendingReason {
  event_id: number;
  prompt_message_id: number;
}

type Keys = {
  user: UserSettings;
  now_widget: NowState | null;
  modes: Modes;
  pending_reason: PendingReason | null;
  calendar_synced_at: string | null;
  morning_sent_on: string | null; // YYYY-MM-DD
  seeded: boolean;
  class_ratings: Record<string, number>; // название пары → 0..3
  now_web: WebNow | null; // текущая карточка «Сейчас» на сайте
  now_shelf: Shelved[]; // задачи на паузе (сайт)
  now_parallel: Running[]; // задачи, идущие параллельно с той, что на экране (сайт)
  now_work: Work | null; // таймер «Я работаю» (сайт)
  push_subs: import("./push.js").StoredSub[]; // подписки на push-уведомления
  context_doc: ContextDoc | null;
  curated_on: string | null; // YYYY-MM-DD ночной актуализации
  stats_goal_min: number; // цель дня по фокусу для серии, минут
  onboarding: Onboarding; // первые шаги в приложении (у владельца не показываются)
  schedules: import("./calendar/schedules.js").Schedule[]; // расписания из приложения (пары владельца — в user.classes_url)
  schedule_marks: Record<string, number>; // исключения на день: «сегодня не иду», «сегодня из дома»
  schedule_sync: Record<string, { at: string; events: number; error: string | null }>; // последний синк расписаний
  days_off: string[]; // выходные (ГГГГ-ММ-ДД): серии не прерываются, уведомлений почти нет
  days_off_week_max: number | null; // не больше стольких выходных в неделю (пн–вс); null — без ограничений
  ai_backlog: import("./aiBacklog.js").BacklogEntry[]; // записи, сохранённые без ИИ (лимит, сбой) — разобрать, когда ИИ вернётся
};

export async function getKey<K extends keyof Keys>(key: K, fallback: Keys[K]): Promise<Keys[K]> {
  const row = await prisma.setting.findUnique({ where: { user_id_key: { user_id: currentUserId(), key } } });
  return row ? (row.value as unknown as Keys[K]) : fallback;
}

export async function setKey<K extends keyof Keys>(key: K, value: Keys[K]): Promise<void> {
  const v = (value ?? null) as never;
  await prisma.setting.upsert({ where: { user_id_key: { user_id: currentUserId(), key } }, create: { key, value: v }, update: { value: v } });
}

/** Задачи уже в работе: идёт таймер (сайт, Telegram, параллельно) или стоят на паузе. О них не напоминают. */
export async function busyTaskIds(): Promise<Set<number>> {
  const [web, widget, shelf, par] = await Promise.all([getKey("now_web", null), getKey("now_widget", null), getKey("now_shelf", []), getKey("now_parallel", [])]);
  const out = new Set<number>([...(shelf ?? []), ...(par ?? [])].map((x) => x.task_id));
  for (const st of [web, widget]) if (st?.mode === "focus" && st.task_id) out.add(st.task_id);
  return out;
}

export async function getSettings(): Promise<UserSettings> {
  const s = await getKey("user", DEFAULT_SETTINGS);
  return { ...DEFAULT_SETTINGS, ...s };
}

export async function updateSettings(patch: Partial<UserSettings>): Promise<UserSettings> {
  const s = { ...(await getSettings()), ...patch };
  await setKey("user", s);
  return s;
}

/** Проекты и веса владельца по умолчанию из ТЗ */
export const DEFAULT_PROJECTS = [
  { short: "VPNF", name: "Учебный проект", weight: 3 },
  { short: "STOL", name: "Клиент / Проект", weight: 2 },
  { short: "DEV", name: "Заказная разработка", weight: 1.5 },
  { short: "EDU", name: "Учёба", weight: 1.5 },
  { short: "MISC", name: "Остальное", weight: 1 },
];

/** Новому пользователю — один проект «Разное»; свои проекты он соберёт в знакомстве или импортом */
export const NEW_USER_PROJECTS = [{ short: "MISC", name: "Разное", weight: 1 }];

export async function seedIfNeeded(): Promise<void> {
  if (await getKey("seeded", false)) return;
  for (const p of isOwnerUser() ? DEFAULT_PROJECTS : NEW_USER_PROJECTS) {
    await prisma.project.upsert({ where: { user_id_short: { user_id: currentUserId(), short: p.short } }, create: p, update: {} });
  }
  await setKey("seeded", true);
}
