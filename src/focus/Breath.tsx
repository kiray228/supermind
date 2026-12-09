/** Дыхание на перерыве: круг растёт и сжимается, минута; ритм «квадрат» 4-4-4-4 или 4-7-8 (расчёт — в focus/focusStats.ts) */
import { useEffect, useRef, useState } from 'react';
import { Wind, X } from '@phosphor-icons/react';
import { haptic } from '../ui/haptics';
import { motionLevel } from '../ui/motion/motion';
import { t } from '../i18n/index';
import { BREATH_PATTERNS, BREATH_TOTAL_SEC, breathAt, type BreathKind, type BreathPhase } from './focusStats';
import './insights.css';

const PHASE_NAME: Record<BreathPhase, string> = { in: t('Вдох'), hold: t('Задержка'), out: t('Выдох') };

/** Кнопка «Подышать 1 мин» (перерыв) — открывает упражнение поверх экрана */
export function BreathButton({ className, label = t('Подышать 1 мин') }: { className?: string; label?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        <Wind size={18} weight="bold" /> {label}
      </button>
      {open && <BreathPanel onClose={() => setOpen(false)} />}
    </>
  );
}

const BREATH_KEY = 'sm-breath';

/** Упражнение: круг растёт и сжимается, минута. Без анимации масштаба при «меньше движения» — только текст и отсчёт */
export function BreathPanel({ onClose }: { onClose: () => void }) {
  const [kind, setKind] = useState<BreathKind>(() => {
    try {
      return localStorage.getItem(BREATH_KEY) === '478' ? '478' : 'box';
    } catch {
      return 'box';
    }
  });
  const calm = motionLevel() !== 'full';
  const orb = useRef<HTMLDivElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const [view, setView] = useState({ phase: 'in' as BreathPhase, left: BREATH_PATTERNS[kind][0].sec, done: false, sec: 0 });

  useEffect(() => close.current?.focus({ preventScroll: true }), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  useEffect(() => {
    const t0 = performance.now();
    let raf = 0;
    let last = '';
    let lastStep = -2;
    const loop = () => {
      const sec = (performance.now() - t0) / 1000;
      const b = breathAt(kind, sec);
      if (orb.current && !calm) orb.current.style.transform = `scale(${0.5 + 0.5 * b.size})`;
      const key = `${b.step}|${b.left}|${b.done}`;
      if (key !== last) {
        last = key;
        if (b.step !== lastStep) {
          if (b.done) haptic('success');
          else if (lastStep !== -2) haptic('select');
          lastStep = b.step;
        }
        setView({ phase: b.phase, left: b.left, done: b.done, sec: Math.min(BREATH_TOTAL_SEC, Math.floor(sec)) });
      }
      if (!b.done) raf = requestAnimationFrame(loop);
    };
    loop();
    return () => cancelAnimationFrame(raf);
  }, [kind, calm]);

  const pick = (k: BreathKind) => {
    try {
      localStorage.setItem(BREATH_KEY, k);
    } catch {
      /* без сохранения */
    }
    setKind(k);
  };
  const rest = Math.max(0, BREATH_TOTAL_SEC - view.sec);
  const clock = `${Math.floor(rest / 60)}:${String(rest % 60).padStart(2, '0')}`;
  const steps = BREATH_PATTERNS[kind].map((s) => s.sec).join('-');

  return (
    <div className="fi-br" role="dialog" aria-modal="true" aria-label={t('Дыхание 1 мин')}>
      <button ref={close} className="fi-br-x" onClick={onClose} aria-label={t('Закрыть')} title={t('Закрыть')}>
        <X size={20} weight="bold" />
      </button>
      <div className="fi-br-kinds" role="radiogroup" aria-label={t('Ритм дыхания')}>
        <button type="button" role="radio" aria-checked={kind === 'box'} className={kind === 'box' ? 'active' : ''} onClick={() => pick('box')}>
          {t('Квадрат 4-4-4-4')}
        </button>
        <button type="button" role="radio" aria-checked={kind === '478'} className={kind === '478' ? 'active' : ''} onClick={() => pick('478')}>
          {t('4-7-8')}
        </button>
      </div>
      <div className="fi-br-stage">
        <div ref={orb} className={'fi-br-orb' + (calm ? ' is-calm' : '')} aria-hidden="true" />
        <div className="fi-br-center">
          {view.done ? (
            <span className="fi-br-word">{t('Готово')}</span>
          ) : (
            <>
              <span className="fi-br-word" role="status">
                {PHASE_NAME[view.phase]}
              </span>
              <span className="fi-br-num" aria-hidden="true">
                {view.left}
              </span>
            </>
          )}
        </div>
      </div>
      <div className="fi-br-info">
        {view.done ? t('Минута прошла. Можно возвращаться.') : t('Ритм {steps} · осталось {time}', { steps, time: clock })}
      </div>
      <button type="button" className="fi-br-done" onClick={onClose}>
        {view.done ? t('Готово') : t('Закончить')}
      </button>
    </div>
  );
}
