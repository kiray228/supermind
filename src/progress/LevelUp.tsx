/**
 * Анимация нового уровня в любом разделе: кольцо заполняется → меняется номер → появляется звание, конфетти.
 * Сама исчезает через ~3,5 с; касание закрывает раньше; клики мимо не блокирует.
 * Показывает ProgressWatcher (очередь поздравлений), здесь — только рисование.
 */
import { useEffect, useState, useSyncExternalStore } from 'react';
import { t } from '../i18n/index';
import { celebrate } from '../ui/celebrate';
import { haptic } from '../editor/touch';
import { LevelRing } from './LevelBadge';
import './level.css';
import { hideLevelUp, LEVELUP_MS, subscribeLevelUp, currentLevelUp } from './levelUpState';
import type { LevelUpInfo } from './levelUpState';

const reduced = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export function LevelUpHost() {
  const info = useSyncExternalStore(
    subscribeLevelUp,
    currentLevelUp,
  );
  // область всегда на месте: появившуюся вместе с текстом экранный диктор не читает
  return (
    <div className="lu-host" role="status" aria-live="polite">
      {info && <LevelUp key={info.to + ':' + info.from} info={info} />}
    </div>
  );
}

function LevelUp({ info }: { info: LevelUpInfo }) {
  const calm = reduced();
  // 0 — кольцо заполняется, 1 — полное, новый номер, 2 — звание
  const [step, setStep] = useState(calm ? 2 : 0);
  const [out, setOut] = useState(false);
  // кольцо стартует не полным и через миг заполняется (CSS-переход)
  const [filled, setFilled] = useState(calm);

  useEffect(() => {
    const ids: ReturnType<typeof setTimeout>[] = [];
    const at = (ms: number, f: () => void) => void ids.push(setTimeout(f, ms));
    if (calm) {
      celebrate({ big: true });
    } else {
      at(120, () => setFilled(true));
      at(1100, () => {
        setStep(1);
        haptic(30);
        celebrate({ big: true });
      });
      at(1400, () => setStep(2));
    }
    at(LEVELUP_MS - 400, () => setOut(true));
    at(LEVELUP_MS, hideLevelUp);
    return () => ids.forEach(clearTimeout);
  }, [calm]);

  const pct = step === 2 ? info.pct : filled ? 1 : 0.3;
  return (
    <button type="button" className={`lu-card${out ? ' is-out' : ''}`} onClick={hideLevelUp} aria-label={t('Новый уровень {n} — «{title}»', { n: info.to, title: info.title })}>
      <LevelRing pct={pct} size={92} stroke={7}>
        <span className="lu-num">
          <b key={step === 0 ? 'old' : 'new'} className={step === 0 ? undefined : 'lu-new'}>
            {step === 0 ? info.from : info.to}
          </b>
        </span>
      </LevelRing>
      <span className={`lu-text${step === 2 ? ' on' : ''}`}>
        <small>{t('Новый уровень')}</small>
        <b>{info.title}</b>
      </span>
    </button>
  );
}
