/** Занятость дней: дела по дням (точки в календаре) и занятые промежутки выбранного дня. Чистая логика */
import type { ID } from '../types';
import { addDaysYmd, todayYmd } from '../utils/mapTasks';
import { busyBooks, shiftBusy, type ShiftData } from '../shifts/model';
import { daysBetween, DEFAULT_MINUTES, forMe, isLive, minutesOf, occurrences, taskMinutes, type TaskItem } from './model';

export interface BusyOptions {
  today?: string;
  /** задача, которую сейчас меняют: сама себе она не мешает */
  exclude?: ID;
  /** графики смен: смена — занятое время, пока человек не выключил это в графике */
  shifts?: ShiftData | null;
}

/**
 * Серия, начатая давно, листается не с первого дня: дата сдвигается к from на целое число шагов.
 * Сдвинутая дата всегда раньше from — в ответ попадают только настоящие повторы.
 */
function nearer(task: TaskItem, from: string): TaskItem {
  const r = task.repeat;
  if (!r || r.count || r.fromCompletion || (r.freq !== 'daily' && r.freq !== 'weekly')) return task;
  const step = Math.max(1, r.interval || 1) * (r.freq === 'weekly' ? 7 : 1);
  const k = Math.floor((daysBetween(task.date!, from) - 1) / step);
  return k > 0 ? { ...task, date: addDaysYmd(task.date!, k * step) } : task;
}

/**
 * Дни невыполненной задачи в [from, to] — как в календаре: прошедшие дни просроченной серии не копятся.
 * События тоже занимают день и время (встреча в 15:00 — это занятое время)
 */
export function taskDays(task: TaskItem, from: string, to: string, today = todayYmd()): string[] {
  const date = task.date;
  if (!date || date > to || !isLive(task) || !forMe(task)) return [];
  if (!task.repeat) return date >= from ? [date] : [];
  const base = date >= from ? occurrences(task, date, date) : [];
  const lo = today > from ? today : from;
  if (lo > to) return base;
  return [...base, ...occurrences(nearer(task, lo), lo, to).filter((d) => d !== date)];
}

/** Сколько невыполненных дел в каждом дне [from, to]; дней без дел в ответе нет */
export function dayLoad(tasks: TaskItem[], from: string, to: string, o: BusyOptions = {}): Map<string, number> {
  const today = o.today ?? todayYmd();
  const out = new Map<string, number>();
  for (const x of tasks) {
    if (x.id === o.exclude) continue;
    for (const d of taskDays(x, from, to, today)) out.set(d, (out.get(d) ?? 0) + 1);
  }
  return out;
}

/** Занятый промежуток дня: минуты от полуночи, 0…1440 */
export interface BusyInterval {
  id: ID;
  title: string;
  start: number;
  end: number;
  /** цвет графика у смены */
  color?: string;
}

/** Промежутки дня, занятые сменами и задачами со временем (и тем, что началось накануне и идёт через полночь), по порядку */
export function busyIntervals(tasks: TaskItem[], date: string, o: BusyOptions = {}): BusyInterval[] {
  const today = o.today ?? todayYmd();
  const out: BusyInterval[] = [];
  for (const x of tasks) {
    if (!x.time || x.id === o.exclude) continue;
    const at = minutesOf(x.time);
    const dur = taskMinutes(x);
    const back = Math.floor((at + dur - 1) / 1440);
    // то, что началось вчера, ещё идёт — даже если сам вчерашний день уже прошёл
    const alive = back ? addDaysYmd(today, -back) : today;
    for (const d of taskDays(x, addDaysYmd(date, -back), date, alive)) {
      const start = at - daysBetween(d, date) * 1440;
      const end = Math.min(1440, start + dur);
      if (end > 0) out.push({ id: x.id, title: x.title, start: Math.max(0, start), end });
    }
  }
  for (const b of busyBooks(o.shifts)) for (const p of shiftBusy([b], date)) out.push({ id: `shift:${b.id}`, title: b.name, start: p.start, end: p.end, color: b.color });
  return out.sort((a, b) => a.start - b.start || a.end - b.end);
}

/** Что уже стоит на это время */
export function clashes(busy: BusyInterval[], time: string, duration = DEFAULT_MINUTES): BusyInterval[] {
  const a = minutesOf(time);
  return busy.filter((b) => b.start < a + duration && b.end > a);
}
