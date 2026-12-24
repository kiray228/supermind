import { useMemo } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { Sheet as Window, type SheetProps } from '../../ui/sheet/Sheet';
import { useTasks } from '../../tasks/store';
import { makeTaskLookup, type GoalsData, type LifeArea, type TaskLookup } from '../model';

/** Поиск задач по id (обновляется вместе с задачами) */
export function useTaskLookup(): TaskLookup {
  const tasks = useTasks((s) => s.data?.tasks);
  return useMemo(() => makeTaskLookup(tasks), [tasks]);
}

export function areaOf(d: GoalsData, id: string | undefined): LifeArea | undefined {
  return id ? d.areas.find((a) => a.id === id) : undefined;
}

export const areaColor = (a: LifeArea | undefined) => a?.color ?? 'var(--accent)';

/** Окно «Целей»: общий лист со всеми его свойствами (кнопки внизу — primary/secondary, несохранённое — dirty) */
export function Sheet({ className, ...rest }: SheetProps) {
  return <Window {...rest} className={`gl-modal${className ? ' ' + className : ''}`} />;
}

/** Кольцо прогресса */
export function ProgressRing({ pct, size = 48, stroke = 4, color, children, className }: { pct: number; size?: number; stroke?: number; color?: string; children?: ReactNode; className?: string }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const p = Math.max(0, Math.min(100, pct));
  return (
    <span className={'gl-ring' + (className ? ' ' + className : '')} style={{ width: size, height: size, '--rc': color ?? 'var(--accent)' } as CSSProperties}>
      <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} aria-hidden>
        <circle className="gl-ring-bg" cx={size / 2} cy={size / 2} r={r} strokeWidth={stroke} />
        <circle
          className="gl-ring-fg"
          cx={size / 2}
          cy={size / 2}
          r={r}
          strokeWidth={stroke}
          strokeDasharray={c}
          strokeDashoffset={c * (1 - p / 100)}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      <span className="gl-ring-in">{children}</span>
    </span>
  );
}

/** Полоса прогресса; mark — где должна быть цель к сегодня (линия темпа, как в Strides) */
export function ProgressBar({ pct, color, mark }: { pct: number; color?: string; mark?: number }) {
  return (
    <span className={'gl-bar' + (mark !== undefined ? ' has-mark' : '')} style={{ '--rc': color ?? 'var(--accent)' } as CSSProperties}>
      <span style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
      {mark !== undefined && <i className="gl-bar-mark" style={{ left: `${Math.max(0, Math.min(100, mark))}%` }} aria-hidden />}
    </span>
  );
}
