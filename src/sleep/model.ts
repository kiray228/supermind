/** «Режим сна» (№33): во сколько ложиться и вставать, и как было на самом деле. Чистая логика */
import type { PlannerDay } from '../types';
import { minutesOf, timeOf, type RepeatRule, type TaskItem } from '../tasks/model';
import { firstRepeatDay } from '../tasks/when';
import { addDaysYmd, toYmd } from '../utils/mapTasks';

export interface SleepPlan {
  /** отбой HH:MM */
  bed: string;
  /** подъём HH:MM */
  up: string;
  /** дни подъёма: 0 — воскресенье */
  days: number[];
  /** за сколько минут напомнить об отбое */
  before: number;
  /** подъём — будильником */
  alarm: boolean;
}

export const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];
export const SLEEP_DEFAULT: SleepPlan = { bed: '23:00', up: '07:00', days: ALL_DAYS, before: 15, alarm: true };

/** Отбой после полудня — это вечер накануне подъёма, раньше — та же ночь */
const eve = (bed: string) => minutesOf(bed) >= 720;

/** Сколько длится сон по плану, минут */
export const planned = (p: Pick<SleepPlan, 'bed' | 'up'>) => (minutesOf(p.up) - minutesOf(p.bed) + 1440) % 1440 || 1440;

const ruleFor = (days: number[]): RepeatRule => (days.length === 7 ? { freq: 'daily', interval: 1 } : { freq: 'weekly', interval: 1, weekdays: [...days].sort((a, b) => a - b) });

/** Повторяющиеся события: отбой с напоминанием и подъём с будильником */
export function sleepEvents(p: SleepPlan, today: string, now: number, words: { bed: string; up: string; note: string }): { bed: Partial<TaskItem>; up: Partial<TaskItem> } {
  const bedRule = ruleFor(eve(p.bed) ? p.days.map((d) => (d + 6) % 7) : p.days);
  const upRule = ruleFor(p.days);
  return {
    bed: { title: words.bed, notes: words.note, date: firstRepeatDay(bedRule, today, minutesOf(p.bed) <= now), time: p.bed, repeat: bedRule, reminders: [p.before ? -p.before : 0] },
    up: { title: words.up, date: firstRepeatDay(upRule, today, minutesOf(p.up) <= now), time: p.up, repeat: upRule, reminders: [0], alarm: p.alarm || undefined },
  };
}

/** План из событий: время и дни могли поменять прямо в календаре — верим событиям */
export function planOf(bed: TaskItem | undefined, up: TaskItem | undefined): SleepPlan | null {
  if (!bed?.time || !up?.time) return null;
  return {
    bed: bed.time,
    up: up.time,
    days: up.repeat?.freq === 'weekly' && up.repeat.weekdays?.length ? [...up.repeat.weekdays] : ALL_DAYS,
    before: Math.max(0, -(bed.reminders[0] ?? 0)),
    alarm: !!up.alarm,
  };
}

/** Ночь записывается в день подъёма: легли вечером — это уже завтрашний день */
export const nightDay = (now: Date): string => (now.getHours() >= 15 ? addDaysYmd(toYmd(now), 1) : toYmd(now));

/** Время «23:10» для ночи, которая кончается в ymd: вечер — накануне */
export function atNight(ymd: string, hm: string, what: 'bed' | 'up'): number {
  const m = minutesOf(hm);
  const day = what === 'bed' && m >= 900 ? addDaysYmd(ymd, -1) : ymd;
  return new Date(`${day}T${timeOf(m)}:00`).getTime();
}

/** Больше 20 часов — забыли отметить подъём или отбой: такую ночь не считаем */
const MAX_NIGHT = 20 * 60;

/** Сколько спали, минут; нет одной из отметок или они не сходятся — undefined */
export function slept(s: PlannerDay['sleep']): number | undefined {
  if (!s?.bed || !s.up) return;
  const m = Math.round((s.up - s.bed) / 60_000);
  return m > 0 && m <= MAX_NIGHT ? m : undefined;
}

export interface Night {
  date: string;
  min?: number;
}

/** Последние n ночей и среднее по записанным */
export function nights(days: Record<string, PlannerDay | undefined>, today: string, n = 7): { list: Night[]; avg?: number } {
  const list = Array.from({ length: n }, (_, i) => addDaysYmd(today, i - n + 1)).map((date) => ({ date, min: slept(days[date]?.sleep) }));
  const known = list.flatMap((x) => (x.min ? [x.min] : []));
  return { list, avg: known.length ? Math.round(known.reduce((a, b) => a + b, 0) / known.length) : undefined };
}
