/**
 * «Год в пикселях»: каждый день года — клетка цвета настроения. Сетка 12 столбцов (месяцы) × 31 строка (дни).
 * Чистые функции: сводка по дням и цифры для подписи; рисует YearPixels.tsx и pixelsImage.ts.
 */
import type { PlannerData } from '../types';
import { MOOD_SCORE, moodScore } from '../review/weekly';
import { snippet } from './yearsAgo';

/** Цвета настроений: от зелёного (восторг) к тёмно-красному (злость). Одинаковые в любой теме и на картинке */
export const MOOD_COLORS: Record<string, string> = {
  '🤩': '#16a34a',
  '😄': '#4ade80',
  '🙂': '#a3e635',
  '😐': '#fde047',
  '😴': '#fdba74',
  '😕': '#f97316',
  '😢': '#ef4444',
  '😡': '#991b1b',
};
/** День с настроением, которого нет в списке (из другой версии приложения) */
export const MOOD_OTHER = '#94a3b8';

/** Настроения в легенде: от лучшего к худшему */
export const MOOD_ORDER = Object.keys(MOOD_SCORE).sort((a, b) => MOOD_SCORE[b] - MOOD_SCORE[a]);

const normMood = (m: string | undefined) => (m ?? '').replace(/️/g, '').trim();

/** Цвет клетки по смайлику; null — настроения нет */
export function moodColor(mood: string | undefined): string | null {
  const m = normMood(mood);
  if (!m) return null;
  return MOOD_COLORS[m] ?? MOOD_OTHER;
}

export interface PixelCell {
  ymd: string;
  /** число месяца, 1–31 */
  day: number;
  /** месяц, 0–11 */
  month: number;
  mood?: string;
  color: string | null;
  score: number | null;
  /** день ещё не наступил */
  future: boolean;
}

export interface YearPixelsData {
  year: number;
  /** [месяц][день − 1]; null — такого дня в месяце нет (31 февраля) */
  cells: (PixelCell | null)[][];
  /** дней с настроением */
  marked: number;
  /** дней в году, которые уже наступили */
  elapsed: number;
  /** сколько дней какого настроения — для легенды (порядок MOOD_ORDER, прочие в конце) */
  counts: { mood: string; n: number }[];
  /** чаще всего */
  top: { mood: string; n: number } | null;
  /** месяц с лучшей средней оценкой (не меньше 3 дней с оценкой) */
  best: { month: number; avg: number } | null;
}

const pad = (n: number) => String(n).padStart(2, '0');
export const daysInMonth = (year: number, month: number) => new Date(year, month + 1, 0).getDate();

/** Не меньше стольких дней с оценкой, чтобы месяц считался «лучшим» */
const BEST_MIN_DAYS = 3;

export function yearPixels(days: PlannerData['days'], year: number, today = ''): YearPixelsData {
  const cells: (PixelCell | null)[][] = [];
  const count = new Map<string, number>();
  const sums = Array.from({ length: 12 }, () => ({ sum: 0, n: 0 }));
  let marked = 0;
  let elapsed = 0;
  for (let m = 0; m < 12; m++) {
    const col: (PixelCell | null)[] = [];
    const dim = daysInMonth(year, m);
    for (let d = 1; d <= 31; d++) {
      if (d > dim) {
        col.push(null);
        continue;
      }
      const ymd = `${year}-${pad(m + 1)}-${pad(d)}`;
      const mood = normMood(days[ymd]?.mood) || undefined;
      const score = moodScore(mood);
      const future = !!today && ymd > today;
      if (!future) elapsed++;
      if (mood) {
        marked++;
        count.set(mood, (count.get(mood) ?? 0) + 1);
      }
      if (score != null) {
        sums[m].sum += score;
        sums[m].n++;
      }
      col.push({ ymd, day: d, month: m, mood, color: moodColor(mood), score, future });
    }
    cells.push(col);
  }
  const rank = (mood: string) => {
    const i = MOOD_ORDER.indexOf(mood);
    return i < 0 ? 99 : i;
  };
  const counts = [...count].map(([mood, n]) => ({ mood, n })).sort((a, b) => rank(a.mood) - rank(b.mood));
  // чаще всего; при равенстве — то, что лучше
  const top = counts.reduce<{ mood: string; n: number } | null>((best, c) => (!best || c.n > best.n ? c : best), null);
  let best: YearPixelsData['best'] = null;
  for (let month = 0; month < 12; month++) {
    const s = sums[month];
    if (s.n < BEST_MIN_DAYS) continue;
    const avg = s.sum / s.n;
    if (!best || avg > best.avg) best = { month, avg };
  }
  return { year, cells, marked, elapsed, counts, top, best };
}

/** Годы, в которых есть хоть одно настроение: по возрастанию */
export function moodYears(days: PlannerData['days']): number[] {
  const set = new Set<number>();
  for (const [ymd, d] of Object.entries(days)) if (d?.mood && /^\d{4}-/.test(ymd)) set.add(Number(ymd.slice(0, 4)));
  return [...set].sort((a, b) => a - b);
}

/** Подпись выбранного дня: настроение и начало записи */
export function cellCaption(cell: PixelCell, days: PlannerData['days']): { mood?: string; text: string } {
  return { mood: cell.mood, text: snippet(days[cell.ymd]?.journal, 80) };
}
