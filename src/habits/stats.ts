/**
 * Привычки: «сила» и процент выполнения по месяцам. Только чистые функции.
 *
 * Сила (как у приложения Loop): score = score·m + value·(1−m), m = 0.5^(√f / 13), f — частота (раз в день):
 * ежедневная — 1, «N раз в неделю» — N/7. Каждая отметка поднимает силу, каждый пропуск опускает плавно:
 * один пропуск после месяца отметок не обнуляет привычку, как обнулил бы он серию.
 * Для «по дням недели» и «раз в N дней» шаги — только по запланированным дням (f = 1).
 * Замороженные дни (пропуск, пауза) и сегодняшний неотмеченный день силу не меняют.
 */
import type { Habit, PlannerData } from '../types';
import { addDaysYmd, toYmd } from '../utils/mapTasks';
import { countOn, doneOn, firstMark, freqOf, frozenOn, isQuit, memo, perWeekOf, scheduledOn, targetOf } from './model';
import { quitMonthRate } from './quit';

type Days = PlannerData['days'];

/** Дальше этого окна назад давние дни на силу уже не влияют (m^400 ≈ 0) */
const STRENGTH_WINDOW = 420;

const createdYmd = (h: Habit) => (h.createdAt ? toYmd(new Date(h.createdAt)) : undefined);

/** Первый день истории: создание или первая отметка — что раньше */
function bornOf(days: Days, h: Habit): string | undefined {
  return [createdYmd(h), firstMark(days, h)].filter((x): x is string => !!x).sort()[0];
}

/** Доля предыдущей силы, которая остаётся за один шаг: 0.5^(√f / 13) */
export const strengthDecay = (f: number) => Math.pow(0.5, Math.sqrt(f) / 13);

/** Сила привычки сегодня: 0..1 */
export function habitStrength(days: Days, h: Habit, today: string): number {
  return strengthSeries(days, h, today, 1)[0];
}

/** Сила за последние `n` дней по порядку, от старых к новым (последний — сегодня): для графика */
export function strengthSeries(days: Days, h: Habit, today: string, n: number): number[] {
  return memo(days, h, `str|${today}|${n}`, () => calcStrength(days, h, today, n));
}

function calcStrength(days: Days, h: Habit, today: string, n: number): number[] {
  const out = new Array<number>(n).fill(0);
  if (isQuit(h)) return out;
  const born = bornOf(days, h);
  if (!born) return out;
  const firstShown = addDaysYmd(today, -(n - 1));
  const lo = addDaysYmd(firstShown, -STRENGTH_WINDOW);
  const f = freqOf(h) === 'weekly' ? perWeekOf(h) / 7 : 1;
  const m = strengthDecay(f);
  const weekly = freqOf(h) === 'weekly';
  const goal = targetOf(h);
  let score = 0;
  for (let d = born > lo ? born : lo, i = 0; d <= today && i < 3000; d = addDaysYmd(d, 1), i++) {
    const ok = doneOn(days, h, d);
    const skip = (d === today && !ok) || (!ok && frozenOn(days, h, d)) || (!weekly && !ok && !scheduledOn(h, d));
    if (!skip) {
      const value = ok ? 1 : goal > 1 ? Math.min(1, countOn(days[d], h) / goal) : 0;
      score = score * m + value * (1 - m);
    }
    if (d >= firstShown) out[Math.round((Date.parse(d + 'T12:00:00Z') - Date.parse(firstShown + 'T12:00:00Z')) / 86400000)] = score;
  }
  // дни до первой отметки остались нулями; дни после стартового окна — не нужны
  return out;
}

// ---------- Проценты по месяцам ----------

export interface MonthRate {
  /** YYYY-MM */
  ym: string;
  year: number;
  /** 0..11 */
  month: number;
  /** доля выполнения 0..1; null — в этом месяце привычки ещё не было или нечего считать */
  rate: number | null;
  done: number;
  /** сколько выполнений ожидалось */
  expected: number;
}

const pad2 = (n: number) => String(n).padStart(2, '0');

/**
 * Выполнение по месяцам за `months` последних, от старых к новым (последний — месяц, где `today`).
 * Логика как у completion: незапланированные и замороженные дни не в счёт, будущие дни месяца — тоже,
 * сегодня, пока не отмечено, не считается пропуском. «Бросить» — доля дней без срыва.
 */
export function monthlyRates(days: Days, h: Habit, today: string, months = 12): MonthRate[] {
  return memo(days, h, `mr|${today}|${months}`, () => calcMonthly(days, h, today, months));
}

function calcMonthly(days: Days, h: Habit, today: string, months: number): MonthRate[] {
  const ty = Number(today.slice(0, 4));
  const tm = Number(today.slice(5, 7)) - 1;
  const born = isQuit(h) ? undefined : bornOf(days, h);
  const weekly = freqOf(h) === 'weekly';
  const out: MonthRate[] = [];
  for (let k = months - 1; k >= 0; k--) {
    const mi = tm - k;
    const year = ty + Math.floor(mi / 12);
    const month = ((mi % 12) + 12) % 12;
    const first = `${year}-${pad2(month + 1)}-01`;
    const last = toYmd(new Date(year, month + 1, 0));
    const ym = first.slice(0, 7);
    if (isQuit(h)) {
      const q = quitMonthRate(days, h, today, first, last);
      out.push({ ym, year, month, rate: q.expected ? q.done / q.expected : null, done: q.done, expected: q.expected });
      continue;
    }
    const start = born && born > first ? born : first;
    const end = last > today ? today : last;
    if (!born || start > end) {
      out.push({ ym, year, month, rate: null, done: 0, expected: 0 });
      continue;
    }
    let done = 0;
    let expected = 0;
    let scheduledDone = 0;
    let span = 0;
    for (let d = start; d <= end; d = addDaysYmd(d, 1)) {
      const ok = doneOn(days, h, d);
      if (ok) done++;
      if (d === today && !ok) continue;
      if (!ok && frozenOn(days, h, d)) continue;
      span++;
      if (!weekly && scheduledOn(h, d)) {
        expected++;
        if (ok) scheduledDone++;
      }
    }
    if (weekly) {
      expected = span ? Math.max(1, Math.round((perWeekOf(h) * span) / 7)) : 0;
      out.push({ ym, year, month, rate: expected ? Math.min(1, done / expected) : null, done, expected });
    } else {
      out.push({ ym, year, month, rate: expected ? Math.min(1, scheduledDone / expected) : null, done, expected });
    }
  }
  return out;
}
