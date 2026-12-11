// Регулярные дела. Шаблон (status=template, recur=daily, recur_times «12:30,19:00») каждый день
// порождает отдельные задачи — по одной на каждое время, со своим мягким сроком.
// Невыполненные экземпляры прошлых дней сгорают, чтобы не копились.
import { prisma } from "./db.js";
import { getSettings } from "./settings.js";
import { atLocalTime } from "./time.js";
import { dayKey } from "./planner/core.js";
import { log } from "./log.js";
import { perUser } from "./user.js";

export const DEFAULT_TIMES = ["20:00"];
export const LEAD_MIN = 90; // экземпляр появляется в «Сейчас» за полтора часа до своего времени

/** «12:30, 19:00» → ["12:30","19:00"]; пусто или мусор → время по умолчанию */
export function parseTimes(s: string | string[] | null | undefined): string[] {
  const raw = Array.isArray(s) ? s : (s ?? "").split(/[,;\s]+/);
  const ok = raw.map((x) => x.trim()).filter((x) => /^\d{1,2}:\d{2}$/.test(x))
    .map((x) => x.padStart(5, "0")).filter((x) => +x.slice(0, 2) < 24 && +x.slice(3) < 60);
  return ok.length ? [...new Set(ok)].sort() : DEFAULT_TIMES;
}

export interface TemplateLike {
  id: number; title: string; unit_title: string | null; estimate_min: number | null; recur_times: string | null;
}

export interface InstanceSpec { key: string; title: string; due_at: Date; earliest_start_at: Date; estimate_min: number; idx: number }

/** Какие задачи нужны шаблону на дату (чистая функция) */
export function instanceSpecs(tpl: TemplateLike, ref: Date, tz: string, opts: { notBefore?: Date } = {}): InstanceSpec[] {
  const times = parseTimes(tpl.recur_times);
  const n = times.length;
  const date = dayKey(ref, tz);
  const each = Math.max(5, Math.round((tpl.estimate_min ?? 20 * n) / n));
  const base = (tpl.unit_title || tpl.title).trim();
  return times.map((t, idx) => {
    const due = atLocalTime(ref, t, tz);
    return {
      key: `${tpl.id}:${date}:${idx}`, idx, due_at: due, estimate_min: each,
      title: n > 1 ? `${base} · ${idx + 1} из ${n}` : base,
      earliest_start_at: new Date(due.getTime() - LEAD_MIN * 60000),
    };
  }).filter((x) => !opts.notBefore || x.due_at >= opts.notBefore);
}

// День, на который экземпляры уже созданы — у каждого пользователя свой
const lastDay = perUser(() => "");
export function markTemplatesDirty(): void {
  lastDay.set("");
}

/** Раз в день (и после изменений шаблонов): старые экземпляры сгорают, сегодняшние создаются */
export async function ensureDailyInstances(now = new Date(), force = false): Promise<number> {
  const s = await getSettings();
  const today = dayKey(now, s.tz);
  if (!force && lastDay.get() === today) return 0;
  lastDay.set(today);

  // Старые ежедневные задачи (до шаблонов) становятся шаблонами
  await prisma.task.updateMany({ where: { recur: "daily", parent_id: null, status: { in: ["active", "inbox"] } }, data: { status: "template" } });

  const stale = await prisma.task.findMany({ where: { instance_date: { lt: today }, status: "active" }, select: { id: true } });
  for (const t of stale) {
    await prisma.task.update({ where: { id: t.id }, data: { status: "dropped" } });
    await prisma.event.create({ data: { type: "edited", task_id: t.id, reason: "expired" } });
  }

  const tpls = await prisma.task.findMany({ where: { status: "template", recur: "daily" } });
  let created = 0;
  for (const tpl of tpls) {
    // Шаблон создан только что — не плодим уже прошедшие сегодня повторы
    const fresh = now.getTime() - tpl.created_at.getTime() < 3600_000;
    const specs = instanceSpecs(tpl, now, s.tz, fresh ? { notBefore: new Date(now.getTime() - 30 * 60000) } : {});
    if (!specs.length) continue;
    const existing = new Set((await prisma.task.findMany({ where: { recur_key: { in: specs.map((x) => x.key) } }, select: { recur_key: true } })).map((x) => x.recur_key));
    for (const sp of specs) {
      if (existing.has(sp.key)) continue;
      const t = await prisma.task.create({
        data: {
          title: sp.title, raw_input: tpl.raw_input, project_id: tpl.project_id, status: "active",
          due_at: sp.due_at, due_kind: "soft", earliest_start_at: sp.earliest_start_at, estimate_min: sp.estimate_min,
          energy: tpl.energy, context: tpl.context,
          parent_id: tpl.id, instance_date: today, recur_key: sp.key,
        },
      });
      await prisma.event.create({ data: { type: "captured", task_id: t.id, reason: "recur" } });
      created++;
    }
  }
  if (created || stale.length) log.info({ tag: "recur", created, expired: stale.length, templates: tpls.length }, "daily instances");
  return created;
}

/** Шаблон поменялся (время, число раз) — сегодняшние невыполненные экземпляры пересоздаются */
export async function regenerateToday(templateId: number, now = new Date()): Promise<void> {
  const s = await getSettings();
  await prisma.task.deleteMany({ where: { parent_id: templateId, instance_date: dayKey(now, s.tz), status: "active" } });
  await ensureDailyInstances(now, true);
}
