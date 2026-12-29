/** Чистая логика календаря на «Сегодня»: неделя, сетка месяца, точки дня, разбивка плана дня */
import { addMonthsClamped, mondayOf } from '../../tasks/model';
import { addDaysYmd } from '../../utils/mapTasks';

/** 7 дней недели (с понедельника), в которую входит день */
export function weekOf(ymd: string): string[] {
  const m = mondayOf(ymd);
  return Array.from({ length: 7 }, (_, i) => addDaysYmd(m, i));
}

/** Сетка месяца: 6 недель с понедельника недели, где 1-е число */
export function monthGrid(ymd: string): string[] {
  const m = mondayOf(ymd.slice(0, 8) + '01');
  return Array.from({ length: 42 }, (_, i) => addDaysYmd(m, i));
}

/** Шаг ‹ ›: неделя или (при раскрытой сетке) месяц; день недели/число сохраняются */
export function shiftDay(ymd: string, dir: number, byMonth: boolean, today?: string): string {
  if (byMonth) return addMonthsClamped(ymd, dir);
  // другая неделя открывается с понедельника (№31), а своя — с сегодняшнего дня
  const monday = mondayOf(addDaysYmd(ymd, 7 * dir));
  return today && mondayOf(today) === monday ? today : monday;
}

/** Цвета точек дня: до max первых невыполненных дел */
export function dayDots(list: { color: string; done: boolean }[] | undefined, max = 3): string[] {
  const out: string[] = [];
  for (const it of list ?? []) {
    if (it.done) continue;
    out.push(it.color);
    if (out.length >= max) break;
  }
  return out;
}

/** «Сделано из всего»: только то, что можно выполнить (задачи и дела из карт) */
export function dayProgress(list: { kind: string; done: boolean }[] | undefined): { total: number; done: number } {
  const own = (list ?? []).filter((it) => it.kind === 'task' || it.kind === 'map');
  return { total: own.length, done: own.filter((it) => it.done).length };
}

export interface DaySplit<T> {
  timed: T[];
  untimed: T[];
  /** перед каким элементом timed рисуется «сейчас»; -1 — не рисовать */
  nowAt: number;
}

/** Дела по времени и без времени; nowMin — минуты текущего времени (только для сегодняшнего дня) */
export function splitDay<T extends { start?: number }>(list: T[], nowMin: number | null): DaySplit<T> {
  const timed = list.filter((x) => x.start != null).sort((a, b) => a.start! - b.start!);
  const untimed = list.filter((x) => x.start == null);
  let nowAt = -1;
  if (nowMin != null && timed.length) {
    nowAt = timed.findIndex((x) => x.start! > nowMin);
    if (nowAt < 0) nowAt = timed.length;
  }
  return { timed, untimed, nowAt };
}

/** Активные задачи без даты, новые сверху (createdAt, при равенстве — order); их видно только отдельным списком */
export function datelessActive<T extends { date?: string; deleted?: unknown; done?: unknown; wontDo?: unknown; createdAt?: number; order?: number }>(tasks: T[]): T[] {
  return tasks
    .filter((x) => !x.date && !x.deleted && !x.done && !x.wontDo)
    .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0) || (b.order ?? 0) - (a.order ?? 0));
}
