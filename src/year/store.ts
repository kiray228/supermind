/** «Готово» в «Плане на год»: настоящие цели, шаги и привычки */
import { loadPlanner, savePlanner } from '../store/db';
import { toast } from '../store/appStore';
import { useTasks, ensureTasks } from '../tasks/store';
import { syncSoon } from '../tasks/sync';
import { ensureGoalPlanner, ensureGoals, flushGoals, linkHabit, mutateGoals, unlinkHabit } from '../goals/store';
import { makeTaskLookup } from '../goals/model';
import { habitFromPreset } from '../habits/library';
import { cleanHabit } from '../habits/model';
import { todayYmd } from '../utils/mapTasks';
import { uid } from '../utils/tree';
import type { Habit } from '../types';
import { t } from '../i18n/index';
import { applyPlan, type HabitTask } from './apply';
import { presetOf } from './ideas';
import { sameText, type YearHabit, type YearPlan } from './plan';
import { patchPlan, planNow } from './state';

/** Привычка для плана: из библиотеки (с расписанием) или простая ежедневная */
function habitOf(h: YearHabit): Habit {
  const p = presetOf(h.name);
  return p ? habitFromPreset(p) : cleanHabit({ id: uid(), name: h.name, icon: h.icon ?? '🌱', color: '#22c55e', createdAt: Date.now() } as Habit);
}

/** Завести недостающие привычки и связать их с целями. Возвращает id привычек по пунктам плана */
async function applyHabits(tasks: HabitTask[]): Promise<Map<string, YearHabit>> {
  const out = new Map<string, YearHabit>();
  for (const x of tasks) if (x.drop) unlinkHabit(x.goalId, x.drop);
  const want = tasks.filter((x) => x.habit);
  if (!want.length) return out;
  const p = await loadPlanner();
  const habits = [...(p.habits ?? [])];
  const live = (h: Habit) => !h.deleted && !h.archived;
  let added = 0;
  for (const x of want) {
    const w = x.habit!;
    let h = habits.find((y) => live(y) && y.id === w.id) ?? habits.find((y) => live(y) && sameText(y.name, w.name));
    if (!h) {
      h = habitOf(w);
      habits.push(h);
      added++;
    }
    out.set(x.itemId, { name: h.name, ...(h.icon ? { icon: h.icon } : {}), id: h.id });
  }
  if (added) {
    await savePlanner({ ...p, days: p.days ?? {}, habits });
    window.dispatchEvent(new Event('sm-planner-changed'));
    // напоминания новых привычек
    syncSoon(1500);
  }
  for (const x of want) linkHabit(x.goalId, out.get(x.itemId)!.id!);
  return out;
}

/** «Готово»: создать цели, шаги и привычки (у готового плана — внести правки) */
export async function finishPlan(year: number, draft: YearPlan): Promise<void> {
  await Promise.all([ensureGoals(), ensureTasks()]);
  const tasks: HabitTask[] = [];
  mutateGoals((d) => {
    tasks.push(...applyPlan(d, year, draft, { today: todayYmd(), now: Date.now(), look: makeTaskLookup(useTasks.getState().data?.tasks) }));
  });
  // цели уже записаны; привычки — отдельные данные: не вышло — план всё равно готов
  await flushGoals();
  try {
    const habits = await applyHabits(tasks);
    const p = planNow(year);
    if (p && habits.size) patchPlan(year, { items: p.items.map((x) => (habits.has(x.id) ? { ...x, habit: habits.get(x.id)! } : x)) });
    if (tasks.length) ensureGoalPlanner();
  } catch {
    toast(t('Цели созданы, а привычку добавить не удалось. Добавьте её в карточке цели'));
  }
}
