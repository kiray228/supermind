/** Ритуал дня и план недели: запись в ежедневник (правила — ritual/model.ts) */
import type { PlannerData, PlannerDay, WeekGoal } from '../types';
import { loadPlanner, savePlanner } from '../store/db';
import { withRitual, withWeekGoalDone, type RitualPart } from './model';

// ---------- Запись ----------

const emptyDay = (): PlannerDay => ({ journal: '', tasks: [] });

/** Изменить день ежедневника на свежих данных и сообщить разделам */
export async function updatePlannerDay(ymd: string, fn: (d: PlannerDay) => PlannerDay): Promise<PlannerData> {
  const p = await loadPlanner();
  const days = { ...(p.days ?? {}) };
  days[ymd] = fn({ ...(days[ymd] ?? emptyDay()) });
  const next = await savePlanner({ ...p, days, habits: p.habits ?? [] });
  window.dispatchEvent(new Event('sm-planner-changed'));
  return next;
}

export function markRitual(ymd: string, part: RitualPart): Promise<PlannerData> {
  return updatePlannerDay(ymd, (d) => withRitual(d, part, Date.now()));
}

/** Сохранить план недели (в понедельник этой недели); пустой план убирает поле */
export function saveWeekPlan(monday: string, list: WeekGoal[]): Promise<PlannerData> {
  return updatePlannerDay(monday, (d) => {
    const out = { ...d };
    if (list.length) out.week = list;
    else delete out.week;
    return out;
  });
}

export function toggleWeekGoal(monday: string, id: string, done: boolean): Promise<PlannerData> {
  return updatePlannerDay(monday, (d) => ({ ...d, week: withWeekGoalDone(d.week ?? [], id, done) }));
}

