/**
 * Переключатель: бегунок можно вести пальцем. Внутри — настоящий флажок с ролью switch:
 * пробел, Tab, подпись <label> и экранный диктор работают сами.
 */
import { useRef } from 'react';
import { hapticSelection } from '../haptics';
import { useThumb } from './thumb';
import './tokens.css';
import './switch.css';
import { SX } from '../dir';

/** Ход каретки, px: 60 − 24 − 2 × 4 (размеры — в switch.css) */
const TRAVEL = 28;

export function Switch({
  checked,
  onChange,
  disabled,
  label,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  label?: string;
}) {
  const thumb = useRef<HTMLSpanElement>(null);
  const fill = useRef<HTMLSpanElement>(null);
  const on = useRef<HTMLSpanElement>(null);
  const bind = useThumb({
    count: 2,
    index: checked ? 1 : 0,
    step: () => TRAVEL,
    onPick: (i) => onChange(i === 1),
    parts: () => [
      { el: thumb.current!, css: (v) => ({ transform: `translate3d(${SX * v.i * TRAVEL}px, 0, 0)` }) },
      { el: fill.current!, css: (v) => ({ opacity: String(Math.max(0, Math.min(1, v.i))) }) },
      { el: on.current!, css: (v) => ({ opacity: String(Math.max(0, Math.min(1, v.i))) }) },
    ],
    disabled,
    anywhere: true,
  });
  return (
    <span className={`kt-sw${disabled ? ' off' : ''}`} data-no-drag="" {...bind}>
      <span ref={fill} className="kt-sw-fill" aria-hidden="true" />
      {/* каретка: выключено — белая с риской, включено — акцент с галочкой (читается и без цвета) */}
      <span ref={thumb} className="kt-sw-thumb" aria-hidden="true">
        <span ref={on} className="kt-sw-on">
          <svg viewBox="0 0 24 24" width="16" height="16">
            <path d="M6 12.5l4 4 8-9" />
          </svg>
        </span>
      </span>
      <input
        type="checkbox"
        role="switch"
        className="kt-sw-input"
        checked={checked}
        disabled={disabled}
        aria-label={label}
        onChange={(e) => {
          hapticSelection();
          onChange(e.target.checked);
        }}
      />
    </span>
  );
}
