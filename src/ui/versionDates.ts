/** Подписи дат в «Истории версий» карт и заметок */
import { LOCALE, lowerDate, t } from '../i18n/index';
import { fmtDate } from '../i18n/dates';

export const versionTime = (at: number) => new Date(at).toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit' });

export function versionDay(at: number): string {
  const d = new Date(at);
  const today = new Date();
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((start(today) - start(d)) / 86_400_000);
  if (diff === 0) return t('Сегодня');
  if (diff === 1) return t('Вчера');
  return fmtDate(d, { day: 'numeric', month: 'long', ...(d.getFullYear() !== today.getFullYear() ? { year: 'numeric' } : {}) });
}

/** «сегодня» / «вчера» внутри фразы; дату по-английски не переводим в строчные */
export const versionDayInline = (at: number) => {
  const s = versionDay(at);
  return s === t('Сегодня') || s === t('Вчера') ? s.toLowerCase() : lowerDate(s);
};

/** Версии по дням, в порядке списка */
export function versionGroups<T extends { at: number }>(list: T[]): { day: string; items: T[] }[] {
  const out: { day: string; items: T[] }[] = [];
  for (const v of list) {
    const day = versionDay(v.at);
    const last = out[out.length - 1];
    if (last?.day === day) last.items.push(v);
    else out.push({ day, items: [v] });
  }
  return out;
}
