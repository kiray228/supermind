/**
 * Перегрузка дня: хватит ли оставшегося времени на дела дня. Чистая логика — её используют «Сегодня» и ритуал дня.
 *
 * Считаются невыполненные задачи и дела из карт (без длительности — 30 минут, как в календаре), встречи телефона
 * и события SuperMind (kind 'event'): событие со временем занимает своё время, на весь день (день рождения) — нисколько.
 * Переносить события «Разгрузить» не предлагает: их время назначено.
 * Смена (график смен) — не дело, а занятое время: она уменьшает свободное, а дела внутри неё не считаются дважды.
 * Сегодня — только то, что ещё впереди: прошедшая часть задачи со временем не в счёт, окно — от «сейчас» до конца дня.
 */
import { coveredMinutes } from '../shifts/model';
import { DEFAULT_MINUTES, minutesOf, taskMinutes } from '../tasks/model';
import type { TaskItem } from '../tasks/model';

export { DEFAULT_MINUTES };
/** Начало дня для будущих дней */
export const DAY_START = 8 * 60;
/** Конец дня по умолчанию */
export const DAY_END = '22:00';
/** Меньше этого — не перегрузка, а погрешность оценок */
export const SLACK = 30;

/** Запись дня в том виде, в каком она нужна для подсчёта (подмножество Item календаря) */
export interface LoadItem {
  kind: string;
  /** минуты от полуночи; нет — на весь день */
  start?: number;
  dur: number;
  done: boolean;
  task?: Pick<TaskItem, 'id' | 'duration' | 'priority' | 'time' | 'order' | 'repeat' | 'title'>;
}

/** Дела дня, которым можно поставить время («Разложить по времени») */
export const placeable = <T extends LoadItem>(items: T[]): T[] => items.filter((it) => it.kind === 'task' && !!it.task && !it.done && it.start == null);

export interface DayLoad {
  /** минут дел впереди */
  planned: number;
  /** минут в окне (от начала до конца дня) */
  free: number;
  /** сколько не помещается: planned − free (0 — помещается) */
  over: number;
  /** начало окна, минуты от полуночи */
  from: number;
  /** конец дня, минуты от полуночи */
  end: number;
  /** дел в счёте */
  count: number;
  /** смены, которые ещё впереди в этом окне: их время не свободно */
  shifts: Busy[];
}

/** Промежуток дня, минуты от полуночи */
type Busy = { start: number; end: number };

/** «22:00» → минуты; мусор — конец дня по умолчанию */
export function dayEndMin(pref: string | undefined): number {
  const v = pref && /^\d{1,2}:\d{2}$/.test(pref) ? minutesOf(pref) : minutesOf(DAY_END);
  // конец дня раньше 12:00 — скорее ошибка; после полуночи не считаем
  return Math.min(24 * 60, Math.max(12 * 60, v));
}

const counts = (it: LoadItem) => !it.done && (it.kind === 'task' || it.kind === 'map' || it.kind === 'phone' || it.kind === 'event');

/** Сколько минут занимает дело без времени (встреча или событие на весь день — нисколько) */
export const untimedMinutes = (it: LoadItem) => (it.kind === 'phone' || it.kind === 'event' ? 0 : taskMinutes(it.task ?? {}));

/**
 * Загрузка дня. nowMin — минуты текущего времени для сегодняшнего дня (null — день целиком впереди).
 * Встречи на весь день (события телефона без времени) время не занимают.
 */
export function dayLoad(items: LoadItem[], nowMin: number | null, endPref?: string, shifts: Busy[] = []): DayLoad {
  const end = dayEndMin(endPref);
  const from = nowMin == null ? DAY_START : Math.max(0, Math.min(end, nowMin));
  let planned = 0;
  let count = 0;
  for (const it of items) {
    if (!counts(it)) continue;
    if (it.start == null) {
      const m = untimedMinutes(it);
      if (!m) continue;
      planned += m;
      count++;
      continue;
    }
    // со временем: только часть, которая впереди и до конца дня
    const a = Math.max(it.start, nowMin ?? 0);
    const b = Math.min(it.start + (it.dur || DEFAULT_MINUTES), end);
    // часть, которая идёт во время смены, свободного времени не занимает
    const m = b - a - coveredMinutes(shifts, a, b);
    if (m > 0) {
      planned += m;
      count++;
    }
  }
  const free = Math.max(0, end - from - coveredMinutes(shifts, from, end));
  return { planned, free, over: Math.max(0, planned - free), from, end, count, shifts: shifts.filter((s) => s.end > from && s.start < end) };
}

/** День перегружен: не помещается заметно больше погрешности */
export const isOverloaded = (l: DayLoad) => l.over >= SLACK;

/** Сколько времени освободит перенос: у дела посреди смены — только то, что вне её */
export function movableMinutes(it: LoadItem, shifts: Busy[] = []): number {
  if (it.start == null) return untimedMinutes(it);
  const dur = it.dur || DEFAULT_MINUTES;
  return Math.max(0, dur - coveredMinutes(shifts, it.start, it.start + dur));
}

/** Что предложить перенести: задача, сколько минут освободит */
export interface UnloadPick {
  id: string;
  minutes: number;
}

/**
 * Какие дела перенести, чтобы день поместился: сначала без времени, с низкой важностью, добавленные позже;
 * повторяющиеся и с высокой важностью — в последнюю очередь. Берём, пока не освободим `need` минут.
 */
export function suggestUnload(items: LoadItem[], need: number, nowMin: number | null, shifts: Busy[] = []): UnloadPick[] {
  if (need <= 0) return [];
  const pool = items.filter((it) => counts(it) && it.kind === 'task' && it.task && (it.start == null || it.start >= (nowMin ?? 0)));
  const weight = (it: LoadItem) => {
    const t = it.task!;
    return (t.priority ?? 0) * 10 + (t.repeat ? 15 : 0) + (it.start != null ? 15 : 0);
  };
  const sorted = [...pool].sort((a, b) => weight(a) - weight(b) || (b.task!.order ?? 0) - (a.task!.order ?? 0));
  const out: UnloadPick[] = [];
  let freed = 0;
  for (const it of sorted) {
    if (freed >= need) break;
    const m = movableMinutes(it, shifts);
    if (!m) continue;
    out.push({ id: it.task!.id, minutes: m });
    freed += m;
  }
  return out;
}

/** Минуты от полуночи → «22:00» (конец дня в полночь — «24:00») */
export const clockLabel = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
