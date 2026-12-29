/** График смен словами: названия, буквы, строки «Сегодня» и напоминаний. Без React */
import { fmtDate } from '../i18n/dates';
import { isRu, t } from '../i18n/index';
import { daysBetween, minutesOf, shortDate, timeOf, WD_SHORT } from '../tasks/model';
import { addDaysYmd, fromYmd } from '../utils/mapTasks';
import type { DayKind, DayShift, PresetId, ShiftAlert, ShiftBook, ShiftCode, WorkCode } from './model';
import { blockOf, hoursText, nextShift, PRESETS, rangeOn, runningShift, shiftOn } from './model';

const NAMES: Record<ShiftCode, string> = {
  d: t('Дневная'),
  e: t('Вечерняя'),
  n: t('Ночная'),
  f: t('Сутки'),
  o: t('Выходной'),
};
/** Вид дня: «Дневная», «Сутки», «Отпуск» */
export function kindName(k: DayKind): string {
  if (k === 'vac') return t('Отпуск');
  if (k === 'sick') return t('Больничный');
  if (k === 'plan') return t('По графику');
  return NAMES[k];
}

/** Переводчику: первые буквы (или короткие знаки) слов «дневная», «вечерняя», «ночная», «сутки», «отпуск», «больничный» — все разные */
const LETTERS: Record<ShiftCode | 'vac' | 'sick', string> = {
  d: t('Д@@shift'),
  e: t('В@@shift'),
  n: t('Н@@shift'),
  f: t('С@@shift'),
  o: '',
  vac: t('О@@shift'),
  sick: t('Б@@shift'),
};
/** Буква дня в клетке календаря: Д, В, Н, С, О (отпуск), Б (больничный); выходной — пусто */
export const kindLetter = (k: ShiftCode | 'vac' | 'sick'): string => LETTERS[k];
/** Что показать буквой в этот день; null — ничего */
export const markOf = (s: DayShift): ShiftCode | 'vac' | 'sick' | null => (s.state === 'work' ? s.code! : s.state === 'vac' || s.state === 'sick' ? s.state : null);

export function presetName(id: PresetId): string {
  if (id === 'f2') return t('Сутки через двое');
  if (id === 'f3') return t('Сутки через трое');
  if (id === 'dn') return t('День, ночь, два выходных');
  const b = blockOf(PRESETS.find((p) => p.id === id)!.cycle)!;
  return id === 'w15' || id === 'w30' ? watchName(b.work, b.rest) : `${b.work}/${b.rest}`;
}
export const watchName = (work: number, rest: number) => t('Вахта {n}', { n: `${work}/${rest}` });

/** «чт, 2 окт» */
export function dayShort(date: string): string {
  const d = fromYmd(date);
  return isRu ? `${WD_SHORT[d.getDay()].toLowerCase()}, ${shortDate(date)}` : fmtDate(d, { weekday: 'short', day: 'numeric', month: 'short' });
}

/** Смена словами: «Смена 08:00–20:00», «Ночная смена 20:00–08:00», «Сутки с 08:00» */
export function shiftText(s: DayShift): string {
  const h = hoursText(s.hours!);
  if (s.code === 'n') return t('Ночная смена {h}', { h });
  if (s.code === 'e') return t('Вечерняя смена {h}', { h });
  if (s.code === 'f') return s.dur === 1440 ? t('Сутки с {time}', { time: s.hours!.from }) : t('Сутки {h}', { h });
  return t('Смена {h}', { h });
}

/** День целиком одной строкой: смена, выходной, отпуск; пусто — графика в этот день нет */
export function dayStateText(s: DayShift): string {
  if (s.state === 'work') return shiftText(s);
  if (s.state === 'none') return '';
  return kindName(s.state === 'off' ? 'o' : s.state);
}

const TOMORROW: Record<WorkCode, (time: string) => string> = {
  d: (time) => t('завтра смена с {time}', { time }),
  e: () => t('завтра вечерняя смена'),
  n: () => t('завтра в ночь'),
  f: () => t('завтра сутки'),
};

/** Что дальше после дня date: «завтра в ночь», «завтра выходной», «следующая смена — чт, 2 окт» */
function afterText(b: ShiftBook, date: string): string {
  const s = shiftOn(b, addDaysYmd(date, 1));
  if (s.state === 'work') return TOMORROW[s.code!](s.hours!.from);
  if (shiftOn(b, date).state === 'work') {
    if (s.state === 'off') return t('завтра выходной');
    if (s.state === 'vac') return t('завтра отпуск');
    return '';
  }
  const next = nextShift(b, addDaysYmd(date, 2), 120);
  return next ? t('следующая смена — {day}', { day: dayShort(next.date) }) : '';
}

/** Последний день отпуска, в который попадает date */
function lastDayOf(b: ShiftBook, date: string): string {
  const r = rangeOn(b, date);
  return r?.to && r.to > date && shiftOn(b, date).state === r.kind ? r.to : '';
}

/**
 * Строка «Сегодня»: что сейчас и что дальше. null — показывать нечего (график закончился или начнётся нескоро).
 * nowMin — минуты текущего времени; для другого дня — null.
 */
export function dayLine(b: ShiftBook, date: string, nowMin: number | null): { main: string; next: string } | null {
  const s = shiftOn(b, date);
  const run = nowMin == null ? undefined : runningShift(b, date, nowMin);
  if (run?.tail) {
    // идёт вчерашняя смена: сначала до скольки она, потом — что сегодня
    const till = timeOf(run.end);
    const main = run.code === 'f' ? t('Сутки до {time}', { time: till }) : run.code === 'n' ? t('Ночная смена до {time}', { time: till }) : t('Смена до {time}', { time: till });
    return { main, next: s.state === 'work' ? t('следующая — сегодня в {time}', { time: s.hours!.from }) : afterText(b, date) };
  }
  if (s.state === 'none') {
    const next = nextShift(b, date, 32);
    return next ? { main: t('График начнётся {day}', { day: dayShort(next.date) }), next: '' } : null;
  }
  if (s.state === 'vac' || s.state === 'sick') {
    const last = lastDayOf(b, date);
    if (last) return { main: s.state === 'vac' ? t('Отпуск по {day}', { day: shortDate(last) }) : t('Больничный по {day}', { day: shortDate(last) }), next: '' };
  }
  return { main: dayStateText(s), next: afterText(b, date) };
}

/** Заголовок напоминания: «Ночная смена в 20:00», накануне — «Завтра в ночь» */
export function alertTitle(a: ShiftAlert): string {
  const s = a.shift;
  const time = s.hours!.from;
  if (a.before === 'eve') return s.code === 'n' ? t('Завтра в ночь') : s.code === 'f' ? t('Завтра сутки') : s.code === 'e' ? t('Завтра вечерняя смена') : t('Завтра смена');
  if (s.code === 'n') return t('Ночная смена в {time}', { time });
  if (s.code === 'e') return t('Вечерняя смена в {time}', { time });
  if (s.code === 'f') return t('Сутки с {time}', { time });
  return t('Смена в {time}', { time });
}
export const alertBody = (b: Pick<ShiftBook, 'name'>, a: ShiftAlert) => [b.name, hoursText(a.shift.hours!)].filter(Boolean).join(' · ');

/** «с 20:00 · 12 ч» — сколько длится, для подсказок */
export const crossesMidnight = (from: string, to: string) => minutesOf(to) <= minutesOf(from);

/** Промежуток дат: «1 – 14 июл» */
export function rangeText(from: string, to: string | undefined): string {
  if (!to || to === from) return shortDate(from);
  return `${shortDate(from)} – ${shortDate(to)}`;
}
export const rangeDays = (from: string, to: string | undefined) => (to ? daysBetween(from, to) + 1 : 1);
