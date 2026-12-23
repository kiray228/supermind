/**
 * Страница «Важно» (быстрый ввод, окно задачи): измеритель уровня из 4 ступеней — Нет · Низкая · Средняя · Высокая.
 * Касание ставит ступень; можно вести пальцем по ступеням (как по шкале), выбор идёт за пальцем с лёгкой вибрацией.
 * Стрелки ←/→ на компьютере. Приоритет задачи: 1 — высокий, 2 — средний, 3 — низкий, 0 — нет (как в model.ts).
 */
import { useLayoutEffect, useRef, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { t } from '../../../i18n/index';
import { hapticSelection } from '../../../ui/haptics';
import type { Priority } from '../../model';
import { LEVELS, priorityColor, priorityName } from './pageCore';
import './pages.css';
import { SX } from '../../../ui/dir';

/** Высота столбика ступени, % */
const FILL = [6, 36, 68, 100];
/** Палец сдвинулся дальше — это ведение, а не касание, px */
const SLOP = 6;

export function PriorityPage({ value, onChange }: { value: Priority; onChange(v: Priority): void }) {
  const drag = useRef<{ id: number; x: number; on: boolean } | null>(null);
  const live = useRef({ value, onChange });
  useLayoutEffect(() => {
    live.current = { value, onChange };
  });

  const set = (p: Priority) => {
    if (p === live.current.value) return;
    hapticSelection();
    live.current.value = p;
    live.current.onChange(p);
  };
  /** Ступень под пальцем: по x внутри ряда */
  const levelAt = (row: HTMLElement, x: number): Priority => {
    const r = row.getBoundingClientRect();
    const i = Math.max(0, Math.min(LEVELS.length - 1, Math.floor(((SX > 0 ? x - r.left : r.right - x) / r.width) * LEVELS.length)));
    return LEVELS[i];
  };

  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (!e.isPrimary || (e.pointerType === 'mouse' && e.button)) return;
    drag.current = { id: e.pointerId, x: e.clientX, on: false };
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    if (!d.on) {
      if (Math.abs(e.clientX - d.x) < SLOP) return;
      d.on = true;
      e.currentTarget.setPointerCapture?.(e.pointerId);
    }
    set(levelAt(e.currentTarget, e.clientX));
  };
  const up = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    // вели пальцем — это не касание кнопки под ним
    if (d.on) {
      const stop = (ev: MouseEvent) => (ev.stopPropagation(), ev.preventDefault());
      e.currentTarget.addEventListener('click', stop, { capture: true, once: true });
      setTimeout(() => e.currentTarget?.removeEventListener('click', stop, { capture: true }), 0);
    }
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const d = { ArrowRight: SX, ArrowUp: 1, ArrowLeft: -SX, ArrowDown: -1 }[e.key];
    if (!d) return;
    e.preventDefault();
    const i = Math.max(0, Math.min(LEVELS.length - 1, LEVELS.indexOf(value) + d));
    set(LEVELS[i]);
    e.currentTarget.querySelectorAll<HTMLButtonElement>('[role=radio]')[i]?.focus();
  };

  return (
    <div
      className="kt-pg-lvl"
      role="radiogroup"
      aria-label={t('Важность')}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={() => (drag.current = null)}
      onKeyDown={onKey}
    >
      {LEVELS.map((p, i) => {
        const on = p === value;
        return (
          <button
            key={p}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={on ? 0 : -1}
            className={on ? 'is-on' : undefined}
            style={{ '--kt-pg-c': priorityColor(p) ?? 'var(--ink-3)' } as CSSProperties}
            onClick={() => set(p)}
          >
            <span className="kt-pg-bar" aria-hidden="true">
              <i style={{ height: `${FILL[i]}%` }} />
            </span>
            <span className="kt-pg-name">{priorityName(p)}</span>
          </button>
        );
      })}
    </div>
  );
}
