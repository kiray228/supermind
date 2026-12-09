/**
 * Привычки «бросить» (курение, сахар, соцсети): счётчик дней без срыва, рекорд, вехи, сэкономленное.
 * Только чистые функции.
 *
 * Данные: Habit.kind = 'quit', Habit.quitFrom — с какого дня «не делаю» (нет — с дня создания),
 * срыв — id привычки в PlannerDay.slips. Отметки habits/habitCounts для такой привычки не учитываются.
 *
 * «N дней без» — полные дни без срыва: от quitFrom (или дня после последнего срыва) до сегодня.
 * Сегодня счётчик ещё не набрал день: начали сегодня — 0, завтра — 1. Срыв сегодня или вчера — 0.
 * Рекорд — самый длинный такой промежуток за всё время; срыв счётчик обнуляет, рекорд сохраняет.
 */
import type { Habit, PlannerData, PlannerDay } from '../types';
import { addDaysYmd, fromYmd, toYmd } from '../utils/mapTasks';
import { doneOn, isQuit, memo, withDone } from './model';

type Days = PlannerData['days'];

const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Вехи, дней */
export const QUIT_MILESTONES = [1, 3, 7, 14, 30, 60, 90, 180, 365];

const diffDays = (a: string, b: string) => Math.round((fromYmd(b).getTime() - fromYmd(a).getTime()) / 86400000);

/** С какого дня «не делаю»: заданный, иначе день создания, иначе сегодня */
export function quitFromOf(h: Habit, today: string): string {
  if (h.quitFrom && YMD_RE.test(h.quitFrom)) return h.quitFrom;
  return h.createdAt ? toYmd(new Date(h.createdAt)) : today;
}

/** Срыв отмечен в этот день */
export const slipOn = (day: PlannerDay | undefined, h: Pick<Habit, 'id'>) => !!day?.slips?.includes(h.id);

/** Отметить / снять срыв за день */
export function withSlip(day: PlannerDay, h: Pick<Habit, 'id'>, on: boolean): PlannerDay {
  const rest = (day.slips ?? []).filter((x) => x !== h.id);
  const out: PlannerDay = { ...day };
  const list = on ? [...rest, h.id] : rest;
  if (list.length) out.slips = list;
  else delete out.slips;
  return out;
}

/** Дни срывов от начала до сегодня включительно, по возрастанию */
export function slipDays(days: Days, h: Habit, today: string): string[] {
  return memo(days, h, 'slips|' + today, () => {
    const from = quitFromOf(h, today);
    const out: string[] = [];
    for (const [k, d] of Object.entries(days)) if (k >= from && k <= today && d?.slips?.includes(h.id)) out.push(k);
    return out.sort();
  });
}

export interface QuitNext {
  /** веха, дней */
  at: number;
  /** сколько дней осталось */
  left: number;
}

/** Следующая веха для счётчика n: после года — каждый следующий год */
export function nextMilestone(n: number): QuitNext {
  const at = QUIT_MILESTONES.find((m) => m > n) ?? (Math.floor(n / 365) + 1) * 365;
  return { at, left: at - n };
}

export interface QuitStats {
  /** с какого дня считаем */
  from: string;
  /** полных дней без срыва (счётчик) */
  days: number;
  /** самый длинный промежуток без срыва */
  record: number;
  /** сколько было срывов */
  slips: number;
  /** день последнего срыва */
  lastSlip?: string;
  /** всего дней без срыва за всё время (для «сэкономлено») */
  cleanTotal: number;
  next: QuitNext;
  /** сэкономлено ≈ (в основной валюте); нет — «сколько тратили» не задано */
  saved?: number;
}

export function quitStats(days: Days, h: Habit, today: string): QuitStats {
  return memo(days, h, 'quit|' + today, () => calcQuit(days, h, today));
}

function calcQuit(days: Days, h: Habit, today: string): QuitStats {
  const from = quitFromOf(h, today);
  const slips = slipDays(days, h, today);
  let start = from;
  let record = 0;
  let clean = 0;
  for (const s of slips) {
    const len = Math.max(0, diffDays(start, s));
    record = Math.max(record, len);
    clean += len;
    start = addDaysYmd(s, 1);
  }
  const current = Math.max(0, diffDays(start, today));
  record = Math.max(record, current);
  clean += current;
  const out: QuitStats = { from, days: current, record, slips: slips.length, cleanTotal: clean, next: nextMilestone(current) };
  if (slips.length) out.lastSlip = slips[slips.length - 1];
  if (h.quitCost && h.quitCost > 0) out.saved = Math.round(h.quitCost * clean * 100) / 100;
  return out;
}

// ---------- Годовая карта и месяцы: день без срыва / срыв ----------

export type QuitCellState = 'clean' | 'slip' | 'before' | 'future';

export interface QuitCell {
  ymd: string;
  state: QuitCellState;
}

const mondayOf = (ymd: string) => addDaysYmd(ymd, -((fromYmd(ymd).getDay() + 6) % 7));

/** Карта дней: `weeks` столбцов (недели с понедельника) по 7 дней. До начала — «before», после сегодня — «future» */
export function quitHeat(days: Days, h: Habit, today: string, weeks = 12): QuitCell[][] {
  const start = addDaysYmd(mondayOf(today), -(weeks - 1) * 7);
  const from = quitFromOf(h, today);
  const cols: QuitCell[][] = [];
  for (let w = 0; w < weeks; w++) {
    const col: QuitCell[] = [];
    for (let i = 0; i < 7; i++) {
      const ymd = addDaysYmd(start, w * 7 + i);
      col.push({ ymd, state: ymd > today ? 'future' : ymd < from ? 'before' : slipOn(days[ymd], h) ? 'slip' : 'clean' });
    }
    cols.push(col);
  }
  return cols;
}

/** Доля дней без срыва за месяц (для «бросить» в «% по месяцам»): считаются дни от начала до сегодня */
export function quitMonthRate(days: Days, h: Habit, today: string, from: string, to: string): { done: number; expected: number } {
  const start = quitFromOf(h, today);
  const a = from < start ? start : from;
  const b = to > today ? today : to;
  if (a > b) return { done: 0, expected: 0 };
  let slips = 0;
  for (let d = a; d <= b; d = addDaysYmd(d, 1)) if (slipOn(days[d], h)) slips++;
  const expected = diffDays(a, b) + 1;
  return { done: expected - slips, expected };
}

/** Привычка «бросить» уже идёт к этому дню (до начала срывы не отмечаются) */
export const quitStartedOn = (h: Habit, ymd: string, today: string) => isQuit(h) && ymd >= quitFromOf(h, today);

/** День можно отметить с тепловой карты: не будущий, а у «бросить» — ещё и не раньше начала */
export const canMarkDay = (h: Habit, ymd: string, today: string) => ymd <= today && (!isQuit(h) || ymd >= quitFromOf(h, today));

/** Отметка дня с тепловой карты: обычная — выполнено / нет, «бросить» — срыв / нет */
export const toggleHeatDay = (d: PlannerDay, h: Habit, ymd: string): PlannerDay =>
  isQuit(h) ? withSlip(d, h, !slipOn(d, h)) : withDone(d, h, !doneOn({ [ymd]: d }, h, ymd));
