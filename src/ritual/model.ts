/**
 * Ритуал дня и план недели: чистые правила (запись в ежедневник — ritual/day.ts).
 * Отметки ритуала (PlannerDay.ritual) и план недели (PlannerDay.week у понедельника) живут в дне ежедневника —
 * синхронизируются вместе с днём. Старые версии эти поля не знают и сохраняют день с ними как есть.
 */
import type { PlannerData, PlannerDay, WeekGoal } from '../types';
import { addDaysYmd, fromYmd } from '../utils/mapTasks';
import { uid } from '../utils/tree';

export type RitualPart = 'am' | 'pm';

/** Утро — с 4:00 до полудня, вечер — с 18:00 до полуночи; днём ритуал не предлагается */
export function ritualPart(d: Date): RitualPart | null {
  const h = d.getHours();
  if (h >= 4 && h < 12) return 'am';
  if (h >= 18) return 'pm';
  return null;
}

export const ritualDone = (day: PlannerDay | undefined, part: RitualPart) => !!day?.ritual?.[part];

export function withRitual(day: PlannerDay, part: RitualPart, at: number): PlannerDay {
  return { ...day, ritual: { ...(day.ritual ?? {}), [part]: at } };
}

// ---------- План недели ----------

export const WEEK_GOALS_MAX = 3;

export function mondayOfYmd(ymd: string): string {
  return addDaysYmd(ymd, -((fromYmd(ymd).getDay() + 6) % 7));
}

/** План недели, в которую входит день */
export function weekPlanOf(days: PlannerData['days'] | undefined, ymd: string): WeekGoal[] {
  const list = days?.[mondayOfYmd(ymd)]?.week;
  return Array.isArray(list) ? list.filter((g) => g && typeof g.text === 'string' && g.text.trim()) : [];
}

/** Строка плана в окне: текст и шаг цели, из которого она взята */
export interface PlanDraft {
  text: string;
  goalId?: string;
  stepId?: string;
}

/**
 * Новый план из строк: пустые прочь, не больше трёх. Строка, которая уже была в плане, сохраняет id и отметку —
 * правка плана посреди недели не сбрасывает «получилось». Связь с шагом цели берётся из черновика.
 */
export function planFromDrafts(drafts: PlanDraft[], prev: WeekGoal[]): WeekGoal[] {
  const byText = new Map(prev.map((g) => [g.text.trim().toLowerCase(), g]));
  const out: WeekGoal[] = [];
  for (const d of drafts) {
    const text = d.text.trim().replace(/\s+/g, ' ').slice(0, 140);
    if (!text) continue;
    if (out.some((g) => g.text.toLowerCase() === text.toLowerCase())) continue;
    const old = byText.get(text.toLowerCase());
    const link = d.goalId && d.stepId ? { goalId: d.goalId, stepId: d.stepId, ...(old?.viaStep && old.done ? { viaStep: true } : {}) } : {};
    out.push({ id: old?.id ?? uid(), text, ...(old?.done ? { done: true } : {}), ...link });
    if (out.length >= WEEK_GOALS_MAX) break;
  }
  return out;
}

/** То же из одних строк: связь с целью остаётся у строк, которые уже были в плане */
export function planFromTexts(texts: string[], prev: WeekGoal[]): WeekGoal[] {
  const key = (x: string) => x.trim().replace(/\s+/g, ' ').toLowerCase();
  return planFromDrafts(
    texts.map((text) => {
      const old = prev.find((g) => key(g.text) === key(text));
      return { text, goalId: old?.goalId, stepId: old?.stepId };
    }),
    prev,
  );
}

export function withWeekGoalDone(list: WeekGoal[], id: string, done: boolean): WeekGoal[] {
  return list.map((g) => {
    if (g.id !== id) return g;
    const { done: _d, viaStep: _v, ...rest } = g;
    // результат из шага цели отмечается вместе с шагом
    return done ? { ...rest, done: true, ...(g.goalId && g.stepId ? { viaStep: true } : {}) } : rest;
  });
}

/** Сколько из плана получилось */
export const weekPlanScore = (list: WeekGoal[]) => ({ done: list.filter((g) => g.done).length, total: list.length });

/**
 * Дописать в запись дня: с пустой строкой перед, если запись уже есть. Тот же текст второй раз не дописывается.
 */
export function appendText(journal: string, text: string): string {
  const add = text.trim();
  if (!add) return journal;
  const cur = journal ?? '';
  if (cur.includes(add)) return cur;
  return cur.trim() ? `${cur.trimEnd()}\n\n${add}` : add;
}
