/**
 * Привычки двигают цель (как в Griply и GoalsOnTrack): к цели привязываются привычки (goal.habitIds) —
 * они видны в карточке цели и отмечаются прямо из неё. Числовая цель может считаться сама по привычке
 * (target.habitId): «Медитировать 60 дней» — дни с отметкой, у привычки-счётчика («8 стаканов») — сумма за дни.
 * Модуль без состояния: данные привычек подставляет хранилище целей (setHabitSource), тесты — напрямую.
 */
import type { Habit, PlannerData } from '../types';
import { activeHabits, completion, countOn, currentStreak, doneOn, isCounter, type Streak } from '../habits/model';
import type { Goal } from './model';

type Days = PlannerData['days'];

let source: () => PlannerData | null = () => null;

/** Откуда брать привычки (регистрирует хранилище целей) */
export function setHabitSource(fn: () => PlannerData | null) {
  source = fn;
}

export const habitData = () => source();

/** Привычка по id (удалённые не считаются; архивные — да: история у них есть) */
export function findHabit(p: PlannerData | null | undefined, id: string | undefined): Habit | undefined {
  return id ? p?.habits?.find((h) => h.id === id && !h.deleted) : undefined;
}

/** Привычки, которые можно привязать к цели: обычные активные (у «бросить» — другой смысл отметки) */
export function linkableHabits(p: PlannerData | null | undefined): Habit[] {
  return activeHabits(p?.habits);
}

/** Привязанные к цели привычки, которые ещё есть */
export function goalHabits(g: Pick<Goal, 'habitIds'>, p: PlannerData | null | undefined = source()): Habit[] {
  const out: Habit[] = [];
  for (const id of g.habitIds ?? []) {
    const h = findHabit(p, id);
    if (h) out.push(h);
  }
  return out;
}

/** Сколько засчитано привычкой за дни [from, to] по дням: у счётчика — сколько раз, иначе 1 за выполненный день */
export function habitEvents(days: Days, h: Habit, from: string, to: string): { d: string; v: number }[] {
  const out: { d: string; v: number }[] = [];
  const counter = isCounter(h);
  for (const [d, day] of Object.entries(days)) {
    if (d < from || d > to || !day) continue;
    const v = counter ? countOn(day, h) : doneOn(days, h, d) ? 1 : 0;
    if (v > 0) out.push({ d, v });
  }
  return out.sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0));
}

/** Итог привычки за дни [from, to] */
export function habitTally(days: Days, h: Habit, from: string, to = '9999-12-31'): number {
  return habitEvents(days, h, from, to).reduce((s, e) => s + e.v, 0);
}

/**
 * Значение числовой цели, которая считается по привычке: начальное + засчитанное с начала цели.
 * null — цель не связана с привычкой, привычки нет или данные ещё не загружены (тогда — сохранённое значение).
 */
export function habitTargetValue(g: Pick<Goal, 'target' | 'start'>, p: PlannerData | null | undefined = source()): number | null {
  const tg = g.target;
  if (!tg?.habitId || !p) return null;
  const h = findHabit(p, tg.habitId);
  if (!h) return null;
  const n = habitTally(p.days ?? {}, h, g.start);
  // цель «вниз» (с 80 до 70 кг) привычкой не считается — только «вверх»
  return tg.target >= tg.start ? tg.start + n : null;
}

/** Строка привычки в карточке цели: отмечена ли сегодня, серия и процент за 30 дней */
export interface HabitStat {
  done: boolean;
  streak: Streak;
  /** 0..100 за последние 30 дней */
  rate: number;
}

export function habitStat(p: PlannerData, h: Habit, today: string): HabitStat {
  const days = p.days ?? {};
  return { done: doneOn(days, h, today), streak: currentStreak(days, h, today), rate: Math.round(completion(days, h, today, 30).rate * 100) };
}
