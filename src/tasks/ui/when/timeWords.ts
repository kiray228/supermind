/** Слова для страницы «Время» и полок: короткие подписи напоминаний и повтора, итог повтора в две строки */
import { isEn, t, tn } from '../../../i18n/index';
import { hm } from '../../../ui/kit/time/tape';
import { durationLabel, occurrences, reminderLabel, repeatLabel, shortDate, type RepeatRule, type TaskItem } from '../../model';

export interface RemOption {
  v: number;
  label: string;
}

/** Варианты напоминаний на полке: со временем — до начала, на весь день — в 9:00 и накануне в 20:00 (никогда не «00:00») */
export function remPresets(timed: boolean): RemOption[] {
  if (!timed)
    return [
      { v: 540, label: t('В {time} в этот день', { time: '9:00' }) },
      { v: -240, label: t('Накануне в {time}', { time: '20:00' }) },
    ];
  return [
    { v: 0, label: t('В момент') },
    { v: -5, label: t('За {n} мин', { n: 5 }) },
    { v: -10, label: t('{n} мин', { n: 10 }) },
    { v: -30, label: t('{n} мин', { n: 30 }) },
    { v: -60, label: t('{h} ч', { h: 1 }) },
    { v: -1440, label: t('За день') },
  ];
}

/** Короткая подпись напоминания: «За 10 мин», «Накануне в 20:00» */
export function remShort(off: number, timed: boolean): string {
  if (timed) {
    const m = -off;
    if (m === 0) return t('В момент');
    if (m < 0) return reminderLabel(off, true);
    if (m === 1440) return t('За день');
    if (m % 1440 === 0) return t('За {n} дн.', { n: m / 1440 });
    if (m % 60 === 0) return t('За {n} ч', { n: m / 60 });
    return t('За {n} мин', { n: m });
  }
  const days = Math.ceil(-off / 1440);
  return allDayLabel(days, hm(off + days * 1440).replace(/^0(?=\d)/, ''));
}

/** Напоминание задачи на весь день: «В 9:00», «Накануне в 20:00», «За 2 дн. в 9:00» (час без ведущего нуля, как на чипах) */
export function allDayLabel(days: number, time: string): string {
  if (days <= 0) return t('В {time}', { time });
  if (days === 1) return t('Накануне в {time}', { time });
  return t('За {n} дн. в {time}', { n: days, time });
}

/** «За 10 мин +1» — для кнопки полки */
export function remsShort(list: readonly number[], timed: boolean): string {
  if (!list.length) return '';
  const first = remShort(list[0], timed);
  return list.length > 1 ? `${first} +${list.length - 1}` : first;
}

/** Длительность для чипа: «15 мин», «1 ч», «1,5 ч» */
export function durChip(min: number): string {
  if (min % 60 === 30 && min > 60) return t('{h} ч', { h: `${Math.floor(min / 60)}${isEn ? '.' : ','}5` });
  return durationLabel(min);
}

/** Повтор без окончания: «По будням», «Каждую неделю: вт, чт» */
export const repShort = (r: RepeatRule) => repeatLabel({ ...r, until: undefined, count: undefined });

const probe = (date: string, repeat: RepeatRule): TaskItem => ({
  id: '',
  title: '',
  listId: '',
  done: false,
  createdAt: 0,
  updatedAt: 0,
  priority: 0,
  tags: [],
  reminders: [],
  checklist: [],
  order: 0,
  date,
  repeat,
});

/** Предел подсчёта: дальше «больше 999» */
const COUNT_MAX = 999;

/**
 * Вторая строка итога повтора: «Всего 10, последний раз 29 дек» / «Последний раз 30 ноя, всего 4» / «Без конца».
 * Даты нет — пусто
 */
export function repEnd(r: RepeatRule, date: string | undefined): string {
  if (!date) return '';
  if (!r.count && !r.until) return t('Без конца');
  const to = r.until ?? '9999-12-31';
  const all = occurrences(probe(date, r), date, to, r.count ?? COUNT_MAX + 1);
  const last = all[all.length - 1];
  if (!last) return t('Ни одного раза');
  const n = all.length > COUNT_MAX ? `${COUNT_MAX}+` : String(all.length);
  const times = tn(all.length, 'раз', 'раза', 'раз');
  return r.count
    ? t('Всего {n} {times}, последний — {date}', { n, times, date: shortDate(last) })
    : t('До {date}: {n} {times}', { date: shortDate(r.until!), n, times });
}
