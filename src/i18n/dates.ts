/**
 * Даты с названиями месяцев и дней недели для интерфейса на английском и казахском.
 * У казахского в части браузеров нет данных Intl: Chromium пишет «M11 27», поэтому для kk строка собирается из нашего словаря.
 * Русский и английский — как раньше, через Intl с LOCALE. Числовые даты (день.месяц) сюда не нужны: они пишутся цифрами.
 * Импортирует только ./index: модуль есть на первом экране.
 */
import { isKk, LOCALE, more, t } from './index';

export interface KkNames {
  /** январь … декабрь */
  months: readonly string[];
  /** янв … дек (с точкой) */
  monthsShort: readonly string[];
  /** воскресенье … суббота (с воскресенья, как Date.getDay) */
  weekdays: readonly string[];
  /** Вс … Сб */
  weekdaysShort: readonly string[];
}

let names: KkNames | undefined;
/** Названия из казахского словаря. Берутся при первом вызове: словарь регистрируется до загрузки приложения, но не раньше */
export function kkNames(): KkNames {
  return (names ??= {
    months: [t('января'), t('февраля'), t('марта'), t('апреля'), t('мая'), t('июня'), t('июля'), t('августа'), t('сентября'), t('октября'), t('ноября'), t('декабря')],
    monthsShort: [t('янв'), t('фев'), t('мар'), t('апр'), t('май@@short'), t('июн'), t('июл'), t('авг'), t('сен'), t('окт'), t('ноя'), t('дек')],
    weekdays: [t('воскресенье'), t('понедельник'), t('вторник'), t('среда'), t('четверг'), t('пятница'), t('суббота')],
    weekdaysShort: [t('Вс'), t('Пн'), t('Вт'), t('Ср'), t('Чт'), t('Пт'), t('Сб')],
  });
}

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * Казахская строка даты по тем же настройкам, что у toLocaleDateString / toLocaleString:
 * «27 қараша», «27 қар.», «2026 ж. 27 қараша», «дүйсенбі, 27 қараша», «Дс, 27 қар.», «27 қар., 14:05».
 * null — в настройках нет названия месяца или дня недели (числовая дата): её пишет Intl.
 */
export function formatKk(d: Date, o: Intl.DateTimeFormatOptions, n: KkNames): string | null {
  const month = o.month === 'long' ? n.months[d.getMonth()] : o.month === 'short' || o.month === 'narrow' ? n.monthsShort[d.getMonth()] : '';
  const weekday = o.weekday === 'long' ? n.weekdays[d.getDay()] : o.weekday === 'short' || o.weekday === 'narrow' ? n.weekdaysShort[d.getDay()] : '';
  if (!month && !weekday) return null;
  const day = o.day ? (o.day === '2-digit' ? pad(d.getDate()) : String(d.getDate())) : '';
  const year = o.year ? (o.year === '2-digit' ? pad(d.getFullYear() % 100) : String(d.getFullYear())) : '';
  const md = [day, month].filter(Boolean).join(' ');
  const date = year ? [`${year} ж.`, md].filter(Boolean).join(' ') : md;
  const time = o.hour !== undefined || o.minute !== undefined ? [o.hour !== undefined ? pad(d.getHours()) : '', o.minute !== undefined ? pad(d.getMinutes()) : ''].filter(Boolean).join(':') : '';
  return [[weekday, date].filter(Boolean).join(', '), time].filter(Boolean).join(', ');
}

/** Вместо d.toLocaleDateString(LOCALE, o) там, где в o есть month или weekday */
export function fmtDate(d: Date, o?: Intl.DateTimeFormatOptions): string {
  if (isKk && o) {
    const s = formatKk(d, o, kkNames());
    if (s !== null) return s;
  }
  return d.toLocaleDateString(LOCALE, o);
}

/** «Ноябрь 2026» (name — наше название месяца). На языках more.ts порядок свой: «2026年11月», «Novembro de 2026» */
export function monthYear(d: Date, name: string): string {
  if (!more) return `${name} ${d.getFullYear()}`;
  const s = fmtDate(d, { month: 'long', year: 'numeric' }).replace(/ р\.$/, '');
  return s.charAt(0).toLocaleUpperCase(LOCALE) + s.slice(1);
}
/** Год впереди месяца: «2026年», «2026년»; null — год после месяца */
export const yearFirst = (y: string | number): string | null => (more && /^(zh|ja)/.test(more.tag) ? `${y}年` : more?.tag === 'ko-KR' ? `${y}년 ` : null);

/** «6–12. Okt.», «10月6日～12日»: промежуток дат по правилам языка */
export function fmtDateRange(a: Date, b: Date, o: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(LOCALE, o).formatRange(a, b);
}

/** Вместо d.toLocaleString(LOCALE, o) (дата и время) там, где в o есть month или weekday */
export function fmtDateTime(d: Date, o?: Intl.DateTimeFormatOptions): string {
  if (isKk && o) {
    const s = formatKk(d, o, kkNames());
    if (s !== null) return s;
  }
  return d.toLocaleString(LOCALE, o);
}
