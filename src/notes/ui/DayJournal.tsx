/** «Как прошёл день» прямо в заметке дня, под «Итогами дня»: та же запись, что в «Привычках» */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { t } from '../../i18n/index';
import { toast } from '../../store/appStore';
import { editDayJournal, readDayJournal } from '../dayJournal';

export function DayJournal({ ymd }: { ymd: string }) {
  /** null — ещё читаем: поле не показываем, чтобы не записать пустоту поверх текста */
  const [text, setText] = useState<string | null>(null);
  const ref = useRef<HTMLTextAreaElement>(null);
  const pending = useRef<{ timer: ReturnType<typeof setTimeout>; text: string } | null>(null);

  useEffect(() => {
    let alive = true;
    const load = () => void readDayJournal(ymd).then((x) => alive && !pending.current && setText(x), () => undefined);
    const save = () => {
      const p = pending.current;
      if (!p) return;
      clearTimeout(p.timer);
      pending.current = null;
      void editDayJournal(ymd, () => p.text).catch(() => toast(t('Не удалось сохранить')));
    };
    const onHide = () => document.visibilityState === 'hidden' && save();
    load();
    window.addEventListener('sm-planner-changed', load);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      alive = false;
      window.removeEventListener('sm-planner-changed', load);
      document.removeEventListener('visibilitychange', onHide);
      save();
    };
  }, [ymd]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [text]);

  if (text === null) return null;
  const change = (v: string) => {
    setText(v);
    if (pending.current) clearTimeout(pending.current.timer);
    pending.current = {
      text: v,
      timer: setTimeout(() => {
        pending.current = null;
        void editDayJournal(ymd, () => v).catch(() => toast(t('Не удалось сохранить')));
      }, 500),
    };
  };
  return (
    <label className="nt-day-journal">
      <span className="nt-day-journal-k">{t('Как прошёл день')}</span>
      <textarea ref={ref} rows={1} className="nt-ta" value={text} placeholder={t('Мысли, победы дня, за что благодарны…')} onChange={(e) => change(e.target.value)} />
    </label>
  );
}
