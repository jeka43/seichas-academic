export type Energy = "low" | "med" | "high";
export type Ctx = "any" | "pc" | "outside";

/** Задача в том виде, в каком её видит планировщик */
export interface PTask {
  id: number;
  title: string;
  project_id: number | null;
  project_short: string | null;
  weight: number; // вес проекта; без проекта — 1
  status: string;
  due_at: Date | null;
  due_kind: "hard" | "soft" | null;
  earliest_start_at: Date | null;
  estimate_min: number | null;
  energy: Energy | null;
  context: Ctx;
  blocked_reason: string | null;
  reject_count: number;
  snoozed_until: Date | null;
  started: boolean; // была начата и не доделана
  recur?: string | null; // daily — регулярное дело на каждый день
  slot?: boolean; // повтор регулярного дела на сегодня со своим временем («Выложить Reels · 1 из 2» в 12:30)
  plan_date?: string | null; // YYYY-MM-DD: вручную закреплено на день в плане недели
  plan_order?: number | null;
}

export interface PlannerState {
  now: Date;
  tz: string;
  windowMin: number; // свободное окно до следующего события
  windowEndsAt: Date | null;
  windowNote: string | null; // «до пары 20 мин», «идёт: Пара до 11:30»
  energyLow: boolean; // «нет сил» действует
  noPc: boolean; // «нет ПК» действует
  fullFitOnly: boolean; // «мало времени»: только задачи, влезающие целиком
  smallOnly?: boolean; // на паре с оценкой 2 и в дороге: ≤ 15 мин и без ПК
  lastProjectId: number | null;
  cooldowns: Map<number, Date>; // задача → до какого момента не предлагать
  calendarStaleH: number | null;
  forcedTaskId?: number | null; // выбор альтернативы
}

export interface ScoreParts {
  S: number; U: number; W: number; F: number; B: number; P: number;
}

export interface Scored {
  task: PTask;
  fit: "full" | "step";
  parts: ScoreParts;
  protected: boolean;
}

export interface LlmChoiceInput {
  now: string;
  window_min: number;
  window_note: string | null;
  modes: { energy_low: boolean; no_pc: boolean };
  shortlist: Array<{
    id: number; title: string; project: string | null; due: string | null; due_kind: string | null;
    est: number | null; energy: string | null; ctx: string;
    started: boolean; fit: "full" | "step"; S: number;
  }>;
  facts: string[];
}

export interface LlmChoice {
  task_id: number;
  why: string;
  confidence: number;
  question: string | null;
}

export type Chooser = (input: LlmChoiceInput) => Promise<LlmChoice | null>;

export interface Decision {
  mode: "rec" | "brk" | "empty";
  chosen: Scored | null;
  why: string | null;
  confidence: number | null;
  source: "llm" | "fallback" | "none";
  fallbackReason: string | null;
  alts: Scored[];
  red: string | null; // защищённая задача, которая не влезает
  note: string | null;
  shortlist: Scored[];
  windowMin: number;
}

export const LIMITS = { why: 120, title: 60, alt_title: 40 };
export const DEFAULT_ESTIMATE = 30;
export const PART_MIN = 15; // окно короче — большую задачу не начинаем частью
export const PROTECT_HOURS = 36;
export const OVERDUE_PROTECT_HOURS = 12; // дольше просроченный жёсткий срок — уже не «защищён»
export const SLOT_LATE_HOURS = 3; // повтор регулярного дела держится первым ещё 3 ч после своего времени
