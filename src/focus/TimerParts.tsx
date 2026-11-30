/** Части экрана таймера: выбор времени, планеты и строгого режима, растущая планета в кольце */
import { useState, type ReactNode } from 'react';
import { CaretRight, Check, CornersOut, LockSimple, Planet, Shuffle, X } from '@phosphor-icons/react';
import { setPrefs, tasksData } from '../tasks/store';
import { growthOf, setPick, setSmall, setStrictOn, strictWanted, useFocus } from '../tasks/focusTimer';
import { durationLabel, type TasksData } from '../tasks/model';
import { guardCaps } from '../native/focusGuard';
import { isNative } from '../platform';
import { t } from '../i18n/index';
import { PlanetCanvas, PlanetThumb } from './PlanetCanvas';
import { hoursLeft, PLANETS, planetType, totalMinutes } from './planets';
import { GRACE_MS } from './strict';
import './parts.css';
import './galaxy.css';

const MIN = 5;
const MAX = 180;
const PRESETS = [10, 15, 25, 45, 60, 90, 120];

function setWork(min: number) {
  const pomo = tasksData()?.prefs.pomo;
  if (pomo) setPrefs({ pomo: { ...pomo, work: Math.min(MAX, Math.max(MIN, min)) } });
}

/** Точная настройка −5/+5 по бокам кнопки «Старт» — под большим пальцем */
export function TimeSteps({ work, children }: { work: number; children: ReactNode }) {
  return (
    <>
      <button className="fp-step" onClick={() => setWork(work - 5)} disabled={work <= MIN} aria-label={t('Меньше на 5 минут')}>
        −5
      </button>
      {children}
      <button className="fp-step after" onClick={() => setWork(work + 5)} disabled={work >= MAX} aria-label={t('Больше на 5 минут')}>
        +5
      </button>
    </>
  );
}

/** Быстрый выбор времени */
export function TimePresets({ work }: { work: number }) {
  return (
    <div className="fp-presets" role="group" aria-label={t('Время фокуса, минут')}>
      {PRESETS.map((m) => (
        <button key={m} className={m === work ? 'active' : ''} aria-pressed={m === work} aria-label={durationLabel(m)} onClick={() => setWork(m)}>
          {m}
        </button>
      ))}
    </div>
  );
}

/** Перед стартом: какую планету растить и строгий ли режим */
export function FocusSetup({ data, strict }: { data: TasksData; strict: boolean }) {
  const pick = useFocus((s) => s.pick);
  const on = useFocus((s) => strictWanted(s));
  const [picker, setPicker] = useState(false);
  const caps = guardCaps();
  const minutes = totalMinutes(data.focus);
  const type = planetType(pick);
  const chosen = type && minutes >= type.hours * 60 ? type : undefined;
  return (
    <div className="fp-setup">
      <button className="fp-row" onClick={() => setPicker(true)}>
        <span className="fp-ico">{chosen ? <PlanetThumb type={chosen.id} seed={7} minutes={60} size={36} /> : <Shuffle size={19} weight="bold" />}</span>
        <span className="grow">{t('Планета')}</span>
        <span className="muted">{chosen?.name ?? t('Случайная')}</span>
        <CaretRight size={15} weight="bold" className="fp-caret" />
      </button>
      {strict && caps.leave && (
        <div className="fp-strict">
          <label>
            <input type="checkbox" checked={on} onChange={(e) => setStrictOn(e.target.checked)} />
            <span className="fp-strict-name">
              <span className="fp-ico">
                <LockSimple size={19} weight="fill" />
              </span>
              {t('Строгий режим')}
            </span>
          </label>
          <p>{t('Выйдете из приложения дольше чем на {n} секунд — планета рассыплется. Звонок и погасший экран не считаются. Паузы нет, но сдаться можно всегда.', { n: Math.round(GRACE_MS / 1000) })}</p>
          {on && caps.pin && <p>{t('После «Старт» Android предложит закрепить экран: согласитесь — и другие приложения не откроются до конца таймера.')}</p>}
        </div>
      )}
      {strict && !caps.leave && !isNative() && <p className="fp-note">{t('Планеты растут и здесь, а блокировка на время фокуса работает в приложении на телефоне.')}</p>}
      {picker && <PlanetPicker pick={chosen?.id} minutes={minutes} onClose={() => setPicker(false)} />}
    </div>
  );
}

function PlanetPicker({ pick, minutes, onClose }: { pick?: string; minutes: number; onClose: () => void }) {
  const choose = (id: string | undefined) => {
    setPick(id);
    onClose();
  };
  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal fp-picker" aria-label={t('Какую планету вырастить')} onKeyDown={(e) => e.key === 'Escape' && onClose()}>
        <div className="row">
          <h2 className="grow">{t('Какую планету вырастить')}</h2>
          <button className="icon-btn" onClick={onClose} aria-label={t('Закрыть')}>
            <X />
          </button>
        </div>
        <p className="small muted">{t('Новые типы открываются за общее время фокуса. Каждая планета неповторима.')}</p>
        <div className="fp-planets">
          <button className={'fp-planet' + (pick ? '' : ' active')} aria-pressed={!pick} onClick={() => choose(undefined)}>
            <span className="fp-any">
              <Shuffle size={30} weight="bold" />
            </span>
            <b>{t('Случайная')}</b>
            <span>{t('Из открытых')}</span>
            {!pick && <Mark />}
          </button>
          {PLANETS.map((p) => {
            const left = hoursLeft(p, minutes);
            const active = pick === p.id;
            return (
              <button key={p.id} className={'fp-planet' + (active ? ' active' : '') + (left ? ' locked' : '')} disabled={left > 0} aria-pressed={active} onClick={() => choose(p.id)}>
                <PlanetThumb type={p.id} seed={7} minutes={60} size={76} />
                <b>{p.name}</b>
                <span>{left ? t('ещё {n} ч', { n: left }) : p.about}</span>
                {active && <Mark />}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

const Mark = () => (
  <i className="fp-mark">
    <Check size={12} weight="bold" />
  </i>
);

/** Свёрнутый режим: планета растёт в кольце таймера, нажатие — снова на весь экран */
export function RingPlanet({ now }: { now: number }) {
  const f = useFocus();
  const type = planetType(f.planet)?.id;
  if (!type || f.sessionStart == null) return null;
  return (
    <button className="fp-ring-planet" onClick={() => setSmall(false)} aria-label={t('Открыть на весь экран')} title={t('Открыть на весь экран')}>
      <PlanetCanvas type={type} seed={f.sessionStart} minutes={f.mode === 'stopwatch' ? 60 : Math.round(f.total / 60000)} size={92} growth={Math.round(growthOf(f, now) * 100) / 100} spin={f.running} />
    </button>
  );
}

export function ExpandButton() {
  return (
    <button className="btn fp-expand" onClick={() => setSmall(false)}>
      <Planet size={17} weight="fill" /> {t('На весь экран')} <CornersOut size={15} weight="bold" />
    </button>
  );
}
