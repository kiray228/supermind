/**
 * Чип: подсказка (--well) или заданное значение (--tint + полоска --mark слева, «×» — своя зона 44 справа).
 * Ряд чипов листается вбок; «ничего» (Без даты, Весь день…) закреплено справа и не уезжает.
 * Ряд не перестраивается под пальцем: 400 мс после изменения ряда касания в нём не принимаются.
 */
import { useEffect, useLayoutEffect, useRef, type MouseEvent, type ReactNode } from 'react';
import { X } from '@phosphor-icons/react';
import { t } from '../../i18n/index';
import { hapticSelection } from '../haptics';
import { motionLevel } from '../motion/motion';
import { cx } from './cx';
import { usePress } from './usePress';
import './tokens.css';
import './kit.css';

export function Chip({
  kind = 'suggest',
  selected,
  mark,
  icon,
  onClick,
  onClear,
  clearLabel,
  children,
}: {
  kind?: 'suggest' | 'value';
  /** подсказка выбрана: подсвечивается на месте */
  selected?: boolean;
  /** полоска метки (распознано из текста); у значения есть всегда */
  mark?: boolean;
  icon?: ReactNode;
  onClick?: () => void;
  onClear?: () => void;
  clearLabel?: string;
  children: ReactNode;
}) {
  const { ref: pressRef, onPointerDown: pressDown, onClickCapture: pressClick } = usePress<HTMLButtonElement>();
  const on = kind === 'value' || selected;
  const stripe = kind === 'value' || mark || selected;
  const main = (
    <button
      ref={pressRef}
      type="button"
      className={cx('kt-chip-main', !onClear && cx('kt-chip', on && 'is-on'))}
      aria-pressed={kind === 'suggest' && onClick ? !!selected : undefined}
      onPointerDown={pressDown}
      onClickCapture={pressClick}
      onClick={() => {
        if (!onClick) return;
        hapticSelection();
        onClick();
      }}
    >
      {stripe && <u className="kt-chip-mark" aria-hidden="true" />}
      {icon}
      <span className="kt-chip-text">{children}</span>
    </button>
  );
  if (!onClear) return main;
  return (
    <span className={cx('kt-chip', 'has-x', on && 'is-on')}>
      {main}
      <button
        type="button"
        className="kt-chip-x"
        aria-label={clearLabel ?? t('Убрать')}
        onClick={() => {
          hapticSelection();
          onClear();
        }}
      >
        <X size={15} weight="bold" />
      </button>
    </span>
  );
}

/** Сколько после изменения ряда касания в нём не принимаются */
const SETTLE = 400;

export function ChipRow({ label, pinned, children }: { label?: string; pinned?: ReactNode; children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const changed = useRef(0);
  const shown = useRef<Element | null>(null);
  // выбранное спряталось за краем (ряд открыли, выбор пришёл снаружи) — показать его. Касание по видимому чипу ряд не двигает
  useLayoutEffect(() => {
    const sc = scroller.current;
    const sel = sc?.querySelector('.is-on, [aria-pressed="true"]');
    if (!sc || !sel || sel === shown.current) return;
    const b = sc.getBoundingClientRect();
    if (!b.width) return;
    const first = !shown.current;
    shown.current = sel;
    const r = sel.getBoundingClientRect();
    const cs = getComputedStyle(sc);
    const lo = b.left + parseFloat(cs.paddingLeft);
    const hi = b.right - parseFloat(cs.paddingRight);
    const by = r.left < lo ? r.left - lo - 8 : r.right > hi ? r.right - hi + 8 : 0;
    if (by) sc.scrollTo({ left: sc.scrollLeft + by, behavior: first || motionLevel() === 'reduced' ? 'auto' : 'smooth' });
  });
  useEffect(() => {
    const mo = new MutationObserver(() => (changed.current = performance.now()));
    mo.observe(root.current!, { childList: true, subtree: true, characterData: true });
    return () => mo.disconnect();
  }, []);
  const guard = (e: MouseEvent) => {
    if (performance.now() - changed.current >= SETTLE) return;
    e.preventDefault();
    e.stopPropagation();
  };
  return (
    <div ref={root} className={cx('kt-chiprow', !!pinned && 'has-pin')} role="group" aria-label={label} onClickCapture={guard}>
      <div ref={scroller} className="kt-chiprow-scroll" data-no-drag="">
        {children}
      </div>
      {pinned && <div className="kt-chiprow-pin">{pinned}</div>}
    </div>
  );
}
