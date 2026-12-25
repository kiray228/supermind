/** «В этот день»: подписи («Год назад», «2 года назад»), строка-отрывок и загрузка записей прошлых лет */
import { useEffect, useState } from 'react';
import { t, tn, quoted } from '../i18n/index';
import { loadOnThisDay } from './data';
import { snippet, soleNote, type YearAgo } from './yearsAgo';
import { moodName } from './moods';

/** «Год назад», «2 года назад», «5 лет назад» */
export function yearsAgoLabel(n: number): string {
  if (n === 1) return t('Год назад');
  return t('{n} {years} назад', { n, years: tn(n, 'год', 'года', 'лет') });
}

/** «Неделю назад», «Месяц назад», «Год назад»… */
export const agoLabel = (e: YearAgo): string => (e.near === 'week' ? t('Неделю назад') : e.near === 'month' ? t('Месяц назад') : yearsAgoLabel(e.years));

/** Что показать одной строкой: настроение и начало записи (или заметки; или сколько сделано) */
export function agoPreview(e: YearAgo): { mood: string; text: string } {
  const text = snippet(e.journal, 90) || snippet(e.note, 90);
  if (text) return { mood: e.mood ?? '', text: quoted(text) };
  const w = soleNote(e);
  if (w) return { mood: e.mood ?? '', text: quoted(snippet(w.title || w.text, 90)) };
  if (e.taskCount) return { mood: e.mood ?? '', text: t('Сделано {n} {tasks}', { n: e.taskCount, tasks: tn(e.taskCount, 'задача', 'задачи', 'задач') }) };
  const hn = e.habitNotes?.[0];
  if (hn) return { mood: e.mood ?? '', text: `${hn.name}: ${snippet(hn.text, 70)}` };
  if (e.habitCount) return { mood: e.mood ?? '', text: t('Привычек отмечено: {n}', { n: e.habitCount }) };
  return { mood: e.mood ?? '', text: e.mood ? moodName(e.mood) : '' };
}

/** Записи прошлых лет за день; null — пока грузятся. Перечитывает при изменении ежедневника (синхронизация) */
export function useOnThisDay(ymd: string): YearAgo[] | null {
  const [list, setList] = useState<{ ymd: string; items: YearAgo[] } | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () =>
      void loadOnThisDay(ymd)
        .then((items) => alive && setList({ ymd, items }))
        .catch(() => alive && setList({ ymd, items: [] }));
    load();
    window.addEventListener('sm-planner-changed', load);
    return () => {
      alive = false;
      window.removeEventListener('sm-planner-changed', load);
    };
  }, [ymd]);
  return list && list.ymd === ymd ? list.items : null;
}
