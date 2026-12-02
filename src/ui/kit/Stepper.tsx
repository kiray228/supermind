/**
 * Шаговик «− число +» (44): цифра перелистывается, удержание повторяет (через 400 мс, потом 8 раз в секунду).
 */
import { useEffect, useLayoutEffect, useRef } from 'react';
import { Minus, Plus } from '@phosphor-icons/react';
import { t } from '../../i18n/index';
import { hapticSelection } from '../haptics';
import { motionLevel, track } from '../motion/motion';
import { usePress } from './usePress';
import './tokens.css';
import './kit.css';

const HOLD = 400;
const REPEAT = 125;
/** насколько уезжает цифра, px */
const FLIP = 10;

export function Stepper({
  value,
  min = -Infinity,
  max = Infinity,
  step = 1,
  onChange,
  format = String,
  label,
}: {
  value: number;
  min?: number;
  max?: number;
  step?: number;
  onChange(v: number): void;
  format?(v: number): string;
  label: string;
}) {
  const cur = useRef<HTMLSpanElement>(null);
  const old = useRef<HTMLSpanElement>(null);
  const shown = useRef(value);
  const live = useRef({ value, onChange });
  useLayoutEffect(() => {
    live.current = { value, onChange };
  });

  // цифра: новая въезжает со стороны шага, старая уезжает в другую
  useLayoutEffect(() => {
    const prev = shown.current;
    shown.current = value;
    if (prev === value || !cur.current || !old.current) return;
    old.current.textContent = format(prev);
    if (motionLevel() !== 'full') {
      old.current.style.opacity = '0';
      return;
    }
    const d = value > prev ? 1 : -1;
    const fly = (el: HTMLElement, from: number, to: number, o0: number, o1: number) =>
      void track({ y: from, o: o0 }, [{ el, css: (q) => ({ transform: `translate3d(0, ${q.y}px, 0)`, opacity: String(Math.max(0, Math.min(1, q.o))) }) }]).go({ y: to, o: o1 }, 'pop');
    fly(cur.current, d * FLIP, 0, 0, 1);
    fly(old.current, 0, -d * FLIP, 1, 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- формат меняется вместе со значением
  }, [value]);

  const bump = (d: number) => {
    const { value: v, onChange: set } = live.current;
    const dec = (String(step).split('.')[1] ?? '').length;
    const n = +Math.min(max, Math.max(min, v + d * step)).toFixed(dec);
    if (n === v) return false;
    hapticSelection();
    live.current.value = n;
    set(n);
    return true;
  };

  return (
    <div className="kt-stp" role="group" aria-label={label}>
      <StepKey d={-1} disabled={value <= min} bump={bump} label={t('Уменьшить@@step')} />
      <span className="kt-stp-val" aria-live="polite" aria-atomic="true">
        <span ref={old} className="kt-stp-old" aria-hidden="true" style={{ opacity: 0 }} />
        <span ref={cur} className="kt-stp-cur">
          {format(value)}
        </span>
      </span>
      <StepKey d={1} disabled={value >= max} bump={bump} label={t('Увеличить@@step')} />
    </div>
  );
}

function StepKey({ d, disabled, bump, label }: { d: number; disabled: boolean; bump: (d: number) => boolean; label: string }) {
  const { ref: pressRef, onPointerDown: pressDown, onClickCapture: pressClick } = usePress<HTMLButtonElement>({ disabled });
  const timer = useRef(0);
  const held = useRef(false);
  const stop = () => clearTimeout(timer.current);
  useEffect(() => stop, []);
  return (
    <button
      ref={pressRef}
      type="button"
      className="kt-stp-key"
      aria-label={label}
      disabled={disabled}
      onPointerDown={(e) => {
        pressDown(e);
        if (e.pointerType === 'mouse' && e.button) return;
        held.current = false;
        stop();
        const rep = (ms: number) => {
          timer.current = window.setTimeout(() => {
            held.current = true;
            if (bump(d)) rep(REPEAT);
          }, ms);
        };
        rep(HOLD);
      }}
      onPointerUp={stop}
      onPointerCancel={stop}
      onPointerLeave={stop}
      onContextMenu={(e) => e.preventDefault()}
      onClickCapture={pressClick}
      onClick={() => {
        if (!held.current) bump(d);
        held.current = false;
      }}
    >
      {d < 0 ? <Minus size={18} weight="bold" /> : <Plus size={18} weight="bold" />}
    </button>
  );
}
