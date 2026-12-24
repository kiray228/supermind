/**
 * Сегменты: один бегунок на все пункты, его можно вести пальцем. Внутри — настоящие радиокнопки:
 * стрелки, Tab и экранный диктор работают сами.
 *   <Segmented label={t('Вид')} value={mode} onChange={setMode} options={[{ value: 'list', label: t('Список') }, …]} />
 */
import { useId, useRef, type ReactNode } from 'react';
import { hapticSelection } from '../haptics';
import { useThumb } from './thumb';
import './tokens.css';
import './segmented.css';
import { SX } from '../dir';

export interface SegmentOption<T extends string> {
  value: T;
  label: ReactNode;
  /** подпись для диктора, если label — значок */
  title?: string;
  disabled?: boolean;
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
  disabled,
  className,
}: {
  value: T;
  options: readonly SegmentOption<T>[];
  onChange: (v: T) => void;
  /** что выбирают — для диктора */
  label: string;
  disabled?: boolean;
  className?: string;
}) {
  const name = useId();
  const root = useRef<HTMLDivElement>(null);
  const thumb = useRef<HTMLSpanElement>(null);
  const lens = useRef<HTMLSpanElement>(null);
  const n = options.length;
  const index = Math.max(0, options.findIndex((o) => o.value === value));
  const bind = useThumb({
    count: options.length,
    index,
    step: () => thumb.current?.offsetWidth || 1,
    onPick: (i) => !options[i].disabled && onChange(options[i].value),
    parts: () => [
      { el: thumb.current!, css: (v) => ({ transform: `translate3d(${SX * v.i * 100}%, 0, 0)` }) },
      // второй слой подписей внутри линзы едет навстречу: светлые буквы ровно там, где линза
      { el: lens.current!, css: (v) => ({ transform: `translate3d(${(-SX * v.i * 100) / (lens.current?.childElementCount || 1)}%, 0, 0)` }) },
    ],
    disabled,
  });
  return (
    <div
      ref={root}
      role="radiogroup"
      aria-label={label}
      className={`kt-seg${className ? ' ' + className : ''}`}
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
      data-no-drag=""
      {...bind}
    >
      <span ref={thumb} className="kt-seg-thumb" style={{ width: `calc((100% - 2 * var(--kt-seg-pad)) / ${n})` }} aria-hidden="true">
        <span ref={lens} className="kt-seg-lens" style={{ width: `${n * 100}%`, gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
          {options.map((o) => (
            <span key={o.value} className="kt-seg-text">
              {o.label}
            </span>
          ))}
        </span>
      </span>
      {options.map((o) => (
        <label key={o.value} className={`kt-seg-item${o.value === value ? ' on' : ''}`} title={o.title}>
          <input
            type="radio"
            name={name}
            className="kt-seg-input"
            checked={o.value === value}
            disabled={disabled || o.disabled}
            aria-label={o.title}
            onChange={() => {
              hapticSelection();
              onChange(o.value);
            }}
          />
          <span className="kt-seg-text">{o.label}</span>
        </label>
      ))}
    </div>
  );
}
