/** Подписи для выбора даты на языке интерфейса: месяц, дни недели, «пт 27 — 4 дела», подпись дня для диктора */
import { fmtDate, monthYear } from '../../../i18n/dates';
import { t, nw } from '../../../i18n/index';
import { addDays, monthIndex, monthOf, type Ymd } from './grid';

/** Полдень: смена времени и пояс не уводят дату на соседний день */
const dateOf = (d: Ymd) => new Date(`${d}T12:00:00`);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** «Ноябрь»; в другом году — с годом отдельно */
export function monthName(i: number): string {
  return cap(fmtDate(dateOf(monthOf(i)), { month: 'long' }).replace(/\s*\d{4}.*$/, ''));
}
export const yearOf = (i: number) => String(Math.floor(i / 12));
/** «Ноябрь 2026» — для диктора */
export const monthTitle = (i: number) => monthYear(dateOf(monthOf(i)), monthName(i));

/** «Пн», «Вт»… по номеру Date.getDay */
export function weekdayShort(wd: number): string {
  // 2026-11-01 — воскресенье
  return cap(fmtDate(dateOf(`2026-11-0${wd + 1}`), { weekday: 'short' }).replace(/\.$/, ''));
}

/** «пт 27» — короткий день для строки шага */
export function dayShort(d: Ymd): string {
  const wd = fmtDate(dateOf(d), { weekday: 'short' }).replace(/\.$/, '');
  return `${wd} ${Number(d.slice(8))}`;
}

/** «25 ноября»; в другом году — «25 ноября 2027» */
export function dayLong(d: Ymd, today: Ymd): string {
  const o: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long' };
  if (d.slice(0, 4) !== today.slice(0, 4)) o.year = 'numeric';
  return fmtDate(dateOf(d), o);
}

export const tasksCount = (n: number) => `${nw(n, 'дело', 'дела', 'дел')}`;

/** «пт 27 — 4 дела» / «пт 27 — свободно» */
export function dateLine(d: Ymd, n: number): string {
  return `${dayShort(d)} — ${n > 0 ? tasksCount(n) : t('свободно')}`;
}

/** Подпись дня для диктора: «пятница, 27 ноября 2026, сегодня, 4 дела» */
export function dayAria(d: Ymd, today: Ymd, n: number): string {
  const s = fmtDate(dateOf(d), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  return [s, d === today && t('сегодня'), n > 0 && tasksCount(n)].filter(Boolean).join(', ');
}

/** Месяц для диктора по дате */
export const monthTitleOf = (d: Ymd) => monthTitle(monthIndex(d));

/** Самая длинная подпись кнопки дока (design-final §5, §11): шрифт 13 не уменьшаем — укорачиваем текст */
export const DOCK_MAX = 7;
/** Дата на кнопке дока, ≤ 7 знаков: «Сегодня», «Завтра», «27.11» / «Nov 27» / «27 қар.»; «Tomorrow» длинное — числом */
export function dockDate(d: Ymd, today: Ymd): string {
  const rel = d === today ? t('Сегодня') : d === addDays(today, 1) ? t('Завтра') : '';
  if (rel && rel.length <= DOCK_MAX) return rel;
  const s = fmtDate(dateOf(d), { day: 'numeric', month: 'short' }).replace(/\s+/g, ' ');
  return s.length <= DOCK_MAX ? s : `${d.slice(8)}.${d.slice(5, 7)}`;
}
