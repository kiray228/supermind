/** Отметки привычек вне Ежедневника (из Календаря): читаем свежие данные, меняем день, сохраняем */
import type { Habit, PlannerData, PlannerDay } from '../types';
import { loadPlanner, savePlanner } from '../store/db';
import { syncSoon } from '../tasks/sync';
import { rateHabitStreak } from '../native/rateApp';
import { todayYmd } from '../utils/mapTasks';
import { countOn, currentStreak, doneOn, withCount, withDone } from './model';

const emptyDay = (): PlannerDay => ({ journal: '', tasks: [] });

/** Правки идут по одной: два быстрых касания «+1» читают день по очереди, и ни одно не теряется */
let tail: Promise<unknown> = Promise.resolve();

/** Изменить день ежедневника на свежих данных, сообщить разделам и пересчитать напоминания */
export function editDay(ymd: string, fn: (d: PlannerDay) => PlannerDay): Promise<PlannerData> {
  const job = tail.then(() => writeDay(ymd, fn));
  tail = job.catch(() => undefined);
  return job;
}

async function writeDay(ymd: string, fn: (d: PlannerDay) => PlannerDay): Promise<PlannerData> {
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

/** «Отменить» сразу после добавления: привычка уходит, как при удалении (след — чтобы не вернулась с другого устройства) */
export async function dropNewHabit(id: string) {
  const p = await loadPlanner();
  const now = Date.now();
  const habits = (p.habits ?? []).map((h): Habit => (h.id === id ? { id: h.id, name: h.name, color: h.color, deleted: true, archived: true, updatedAt: now } : h));
  await savePlanner({ ...p, days: p.days ?? {}, habits });
  window.dispatchEvent(new Event('sm-planner-changed'));
  syncSoon(300);
}

/** Событие «открыть карточку привычки» (detail — id): из «Здоровья» и поиска; раздел «Привычки» его слушает */
export const OPEN_HABIT_EVENT = 'sm-open-habit';

/** Перейти в «Привычки» и открыть карточку */
export async function openHabit(id: string) {
  const { nav, whenShown } = await import('../search/sources');
  await nav('habits');
  whenShown('.hp-page', () => window.dispatchEvent(new CustomEvent(OPEN_HABIT_EVENT, { detail: id })));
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
  const p = await editDay(ymd, (d) => {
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
  const p = await editDay(ymd, (d) => {
    n = countOn(d, h) + delta;
    const next = withCount(d, h, n);
    became = !doneOn({ [ymd]: d }, h, ymd) && doneOn({ [ymd]: next }, h, ymd);
    return next;
  });
  if (became && !opts.auto) noteHabitDone(p.days, h, ymd);
  return n;
}
