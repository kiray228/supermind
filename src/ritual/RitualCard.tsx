/**
 * Карточка ритуала на «Сегодня»: утром (4:00–12:00) — «Спланировать день», вечером (с 18:00) — «Закрыть день».
 * Пройденный ритуал и скрытая на сегодня карточка не показываются; выключается в настройках задач.
 */
import { lazy, Suspense, useEffect, useLayoutEffect, useState } from 'react';
import { MoonStars, SunHorizon, X } from '@phosphor-icons/react';
import { CaretRight } from '../ui/dirIcons';
import type { PlannerData } from '../types';
import { useTasks } from '../tasks/store';
import { t } from '../i18n/index';
import { ritualDone, ritualPart, type RitualPart } from './model';
import { takeRitualRequest } from './open';
import './ritual.css';

const RitualSheet = lazy(() => import('./RitualSheet').then((m) => ({ default: m.RitualSheet })));

const HIDE_KEY = 'sm-ritual-hidden';
const hiddenKey = (today: string, part: RitualPart) => `${today}:${part}`;
const isHidden = (today: string, part: RitualPart) => {
  try {
    return localStorage.getItem(HIDE_KEY) === hiddenKey(today, part);
  } catch {
    return false;
  }
};

/** onShow — видна ли карточка сейчас: «План на год» уступает ей место наверху */
export function RitualCard({ planner, today, onShow }: { planner: PlannerData | null; today: string; onShow?: (on: boolean) => void }) {
  const enabled = useTasks((s) => s.data?.prefs.ritual !== false);
  const [tick, setTick] = useState(() => Date.now());
  const [open, setOpen] = useState<RitualPart | null>(null);
  const [, setHide] = useState(0);

  useEffect(() => {
    const id = setInterval(() => setTick(Date.now()), 5 * 60_000);
    // запрос из уведомления: открыть сразу (и если он пришёл, пока «Сегодня» уже открыт)
    const take = () => {
      const p = takeRitualRequest();
      if (p) setOpen(p);
    };
    take();
    window.addEventListener('sm-ritual-open', take);
    return () => {
      clearInterval(id);
      window.removeEventListener('sm-ritual-open', take);
    };
  }, []);

  const part = ritualPart(new Date(tick));
  const day = planner?.days?.[today];
  const show = !!planner && enabled && !!part && !ritualDone(day, part) && !isHidden(today, part);
  useLayoutEffect(() => onShow?.(show), [show, onShow]);
  const sheet = open && planner && (
    <Suspense fallback={null}>
      <RitualSheet part={open} today={today} planner={planner} onClose={() => setOpen(null)} />
    </Suspense>
  );
  if (!show || !part) return sheet || null;
  const am = part === 'am';
  return (
    <>
      <section className={`td-card rt-card ${am ? 'is-am' : 'is-pm'}`}>
        <button type="button" className="rt-card-main" onClick={() => setOpen(part)}>
          <span className="rt-card-ic" aria-hidden="true">
            {am ? <SunHorizon size={22} weight="duotone" /> : <MoonStars size={22} weight="duotone" />}
          </span>
          <span className="rt-card-x">
            <b>{am ? t('Спланировать день') : t('Закрыть день')}</b>
            <small>{am ? t('2 минуты: хвосты, загрузка дня, настрой') : t('2 минуты: итоги, перенос на завтра, настроение')}</small>
          </span>
          <CaretRight size={16} weight="bold" className="rt-card-chev" aria-hidden="true" />
        </button>
        <button
          type="button"
          className="icon-btn rt-card-close"
          aria-label={t('Скрыть на сегодня')}
          onClick={() => {
            try {
              localStorage.setItem(HIDE_KEY, hiddenKey(today, part));
            } catch {
              /* не страшно */
            }
            setHide((n) => n + 1);
          }}
        >
          <X size={16} weight="bold" />
        </button>
      </section>
      {sheet}
    </>
  );
}
