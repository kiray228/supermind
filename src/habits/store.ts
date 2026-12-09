/** Отметки привычек вне Ежедневника (из Календаря): читаем свежие данные, меняем день, сохраняем */
import type { Habit, PlannerData, PlannerDay } from '../types';
import { loadPlanner, savePlanner } from '../store/db';
import { syncSoon } from '../tasks/sync';
import { rateHabitStreak } from '../native/rateApp';
import { todayYmd } from '../utils/mapTasks';
import { countOn, currentStreak, doneOn, withCount, withDone } from './model';

const emptyDay = (): PlannerDay => ({ journal: '', tasks: [] });

async function updateDay(ymd: string, fn: (d: PlannerDay) => PlannerDay): Promise<PlannerData> {
  const p = await loadPlanner();
  const days = { ...(p.days ?? {}) };
  days[ymd] = fn({ ...(days[ymd] ?? emptyDay()) });
  const next = { ...p, days, habits: p.habits ?? [] };
  await savePlanner(next);
  window.dispatchEvent(new Event('sm-planner-changed'));
  // выполненная сегодня привычка больше не напоминает
  syncSoon(1500);
  return next;
}

/**
 * Человек сам отметил привычку, и она выполнена сегодня: серия 7, 14… дней — повод попросить оценку
 * (только приложения для iPhone и Android — src/native/rateApp.ts)
 */
export function noteHabitDone(days: PlannerData['days'], h: Habit, ymd: string) {
  if (ymd === todayYmd()) rateHabitStreak(() => currentStreak(days, h, ymd));
}

/** auto — отметил не человек (данные «Здоровья», виджет при запуске): оценку не просим */
interface MarkOpts {
  auto?: boolean;
}

/** Переключить выполнение привычки за день; возвращает новое состояние (выполнена ли) */
export async function toggleHabitOn(h: Habit, ymd: string, opts: MarkOpts = {}): Promise<boolean> {
  let done = false;
  const p = await updateDay(ymd, (d) => {
    done = !doneOn({ [ymd]: d }, h, ymd);
    return withDone(d, h, done);
  });
  if (done && !opts.auto) noteHabitDone(p.days, h, ymd);
  return done;
}

/** +1 к счётчику привычки за день */
export async function bumpHabitOn(h: Habit, ymd: string, delta = 1, opts: MarkOpts = {}): Promise<number> {
  let n = 0;
  let became = false;
  const p = await updateDay(ymd, (d) => {
    n = countOn(d, h) + delta;
    const next = withCount(d, h, n);
    became = !doneOn({ [ymd]: d }, h, ymd) && doneOn({ [ymd]: next }, h, ymd);
    return next;
  });
  if (became && !opts.auto) noteHabitDone(p.days, h, ymd);
  return n;
}
