/** Создать выбранное из «системы жизни»: цель, привычки, задачи (привязаны к цели) и карту */
import type { Habit } from '../types';
import { loadPlanner, savePlanner, saveDoc } from '../store/db';
import { ensureTasks, addTask } from '../tasks/store';
import { syncSoon } from '../tasks/sync';
import { addGoal, ensureGoals, linkHabit, linkTask } from '../goals/store';
import { presetFromTemplate } from '../goals/templates';
import { docFromMarkdown } from '../templates';
import { newHabitsOnly, systemGoal, type LifeSystem } from './systems';

export interface SystemPick {
  goal: boolean;
  habits: Habit[];
  tasks: string[];
  map: boolean;
}

export interface SystemResult {
  goalId?: string;
  habits: number;
  tasks: number;
  map: boolean;
}

export async function applySystem(s: LifeSystem, pick: SystemPick): Promise<SystemResult> {
  const out: SystemResult = { habits: 0, tasks: 0, map: false };

  // цель
  const tpl = systemGoal(s);
  if (pick.goal && tpl) {
    const data = await ensureGoals();
    const g = addGoal(presetFromTemplate(tpl, data.areas.map((a) => a.id)));
    if (g) out.goalId = g.id;
  }

  // задачи: без даты, привязаны к цели — видны в «Без даты» и в карточке цели
  if (pick.tasks.length) {
    await ensureTasks();
    for (const title of pick.tasks) {
      const task = addTask({ title });
      if (!task) continue;
      out.tasks++;
      if (out.goalId) linkTask(out.goalId, task.id);
    }
  }

  // привычки: только тех, что ещё нет
  if (pick.habits.length) {
    const p = await loadPlanner();
    const fresh = newHabitsOnly(pick.habits, p.habits ?? []);
    if (fresh.length) {
      const habits = [...(p.habits ?? []), ...fresh];
      await savePlanner({ ...p, days: p.days ?? {}, habits });
      window.dispatchEvent(new Event('sm-planner-changed'));
      // напоминания новых привычек
      syncSoon(1500);
      out.habits = fresh.length;
    }
    // привычки системы — в карточке цели: их видно там и можно отметить прямо из цели
    if (out.goalId) {
      const all = [...(p.habits ?? []), ...fresh].filter((h) => !h.deleted);
      const key = (h: Habit) => h.name.trim().toLowerCase();
      for (const h of pick.habits) {
        const found = all.find((x) => key(x) === key(h));
        if (found) linkHabit(out.goalId, found.id);
      }
    }
  }

  // карта — в список карт, не открывая
  if (pick.map && s.map) {
    await saveDoc(docFromMarkdown(s.map.md, s.map.title, 'map'));
    out.map = true;
  }
  return out;
}
