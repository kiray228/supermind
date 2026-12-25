/**
 * Запись к отметке привычки: пара слов и, если хочется, число — «3 × 15, 40 кг», «5,2 км за 31 мин».
 * Хранится в дне: PlannerDay.habitNotes (id привычки → текст). Стёртая запись остаётся пустой строкой:
 * при слиянии с другим устройством видно, что её убрали, а не «здесь её ещё нет» (store/merge.ts).
 * Старые версии поле не знают, но сохраняют: день они копируют целиком.
 */
import type { PlannerData, PlannerDay } from '../types';
import { LOCALE } from '../i18n/index';

type Days = PlannerData['days'];

/** Предел записи, символов: это пара слов, а не дневник */
export const DAY_NOTE_MAX = 300;

export const dayNoteOf = (day: PlannerDay | undefined, id: string): string => {
  const v = day?.habitNotes?.[id];
  return typeof v === 'string' ? v.trim() : '';
};

/** Записать (пусто — стереть). Ничего не изменилось — тот же день */
export function withDayNote(day: PlannerDay, id: string, text: string): PlannerDay {
  const v = text.replace(/\r\n?/g, '\n').replace(/[^\S\n]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim().slice(0, DAY_NOTE_MAX).trim();
  if (v === (day.habitNotes?.[id] ?? '')) return day;
  return { ...day, habitNotes: { ...day.habitNotes, [id]: v } };
}

export interface DayNote {
  ymd: string;
  text: string;
}

/** Все записи привычки, новые сверху */
export function noteLog(days: Days, id: string): DayNote[] {
  const out: DayNote[] = [];
  for (const [ymd, d] of Object.entries(days)) {
    const text = dayNoteOf(d, id);
    if (text) out.push({ ymd, text });
  }
  return out.sort((a, b) => (a.ymd < b.ymd ? 1 : -1));
}

// ---------- Число в записи ----------

export interface NoteNumber {
  v: number;
  /** единица, как написал человек: «км», «кг»; пусто — просто число */
  unit: string;
}

/** 10 000 и 5,2 и 5.2; не часть времени «31:20» */
const NUM = /(?<![\d:.,])(\d{1,3}(?:[ \u00a0\u202f]\d{3})+(?![\d:])|\d+(?:[.,]\d+)?(?![\d:]))\s*([\p{L}%°₸₽$€£¥]*)/gu;
/** «3x15», «3х15» — знак умножения, а не единица */
const TIMES = /^[xх]$/iu;

/**
 * Число, по которому строится линия: первое с единицей («3 × 15, 40 кг» → 40 кг), иначе единственное в записи.
 * Несколько чисел без единиц («3 × 15») — непонятно, какое из них важно: линии нет.
 */
export function noteNumber(text: string): NoteNumber | null {
  const found: NoteNumber[] = [];
  for (const m of text.matchAll(NUM)) {
    const raw = m[1].replace(/[ \u00a0\u202f]/g, '');
    // «10,000 steps»: запятая с тремя нулями — разделитель тысяч
    const v = parseFloat(/^\d{1,3},000$/.test(raw) ? raw.replace(',', '') : raw.replace(',', '.'));
    if (Number.isFinite(v)) found.push({ v, unit: TIMES.test(m[2]) ? '' : m[2] });
  }
  return found.find((x) => x.unit) ?? (found.length === 1 ? found[0] : null);
}

/** «минут», «минуты», «мин» — одна единица */
const unitKey = (u: string) => [...u.toLowerCase()].slice(0, 3).join('');

export interface NotePoint {
  ymd: string;
  v: number;
}
export interface NoteSeries {
  unit: string;
  points: NotePoint[];
}

/** Числа из записей по дням в самой частой единице; меньше двух — линии нет */
export function noteSeries(days: Days, id: string, max = 30): NoteSeries | null {
  const by = new Map<string, { units: string[]; points: NotePoint[] }>();
  // от старых к новым
  for (const { ymd, text } of noteLog(days, id).reverse()) {
    const n = noteNumber(text);
    if (!n) continue;
    const k = unitKey(n.unit);
    const g = by.get(k) ?? { units: [], points: [] };
    g.units.push(n.unit);
    g.points.push({ ymd, v: n.v });
    by.set(k, g);
  }
  let best: { units: string[]; points: NotePoint[] } | null = null;
  // поровну — та, которой пользовались последней
  for (const g of by.values()) if (!best || g.points.length > best.points.length || (g.points.length === best.points.length && g.points.at(-1)!.ymd > best.points.at(-1)!.ymd)) best = g;
  if (!best || best.points.length < 2) return null;
  const unit = best.units.reduce((a, b) => (b.length < a.length ? b : a));
  return { unit, points: best.points.slice(-max) };
}

export const numText = (v: number, unit = '') => `${v.toLocaleString(LOCALE, { maximumFractionDigits: 2 })}${unit ? `\u00a0${unit}` : ''}`;
