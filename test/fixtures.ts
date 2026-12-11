import type { PTask, PlannerState, LlmChoice, Chooser } from "../src/planner/types.js";

export const TZ = "Europe/Istanbul";
// Вторник, 17 ноября 2026, 14:00 по Стамбулу (UTC+3)
export const NOW = new Date("2026-11-17T11:00:00Z");

let seq = 1;
export function task(p: Partial<PTask> = {}): PTask {
  return {
    id: p.id ?? seq++,
    title: "Задача",
    project_id: null,
    project_short: null,
    weight: 1,
    status: "active",
    due_at: null,
    due_kind: null,
    earliest_start_at: null,
    estimate_min: 30,
    energy: "med",
    context: "any",
    blocked_reason: null,
    reject_count: 0,
    snoozed_until: null,
    started: false,
    ...p,
  };
}

export const VPNF = { project_id: 1, project_short: "VPNF", weight: 3 };
export const MISC = { project_id: 5, project_short: "MISC", weight: 1 };

export function state(p: Partial<PlannerState> = {}): PlannerState {
  return {
    now: NOW,
    tz: TZ,
    windowMin: 120,
    windowEndsAt: new Date(NOW.getTime() + 120 * 60000),
    windowNote: null,
    energyLow: false,
    noPc: false,
    fullFitOnly: false,
    lastProjectId: null,
    cooldowns: new Map(),
    calendarStaleH: null,
    ...p,
  };
}

export function chooser(fn: (ids: number[]) => LlmChoice | null): Chooser {
  return async (input) => fn(input.shortlist.map((s) => s.id));
}

export const hours = (h: number) => new Date(NOW.getTime() + h * 3600_000);
