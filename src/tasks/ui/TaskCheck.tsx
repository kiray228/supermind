import type { CSSProperties } from 'react';
import { CalendarClock } from 'lucide-react';
import { PRIORITY_META } from '../../utils/mapTasks';
import type { TaskItem } from '../model';
import { t } from '../../i18n/index';
import './check.css';

/** Галочка выполненной задачи; draw — только что отметили, рисуется по линии */
export function Tick({ draw }: { draw?: boolean }) {
  return (
    <svg className={`tkd-tick${draw ? ' draw' : ''}`} width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={3.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path pathLength={1} d="M5 12.6 10 17.5 19.5 7" />
    </svg>
  );
}

/** Значок события (№13) на месте кружка: событие не отмечают, оно просто проходит */
export function EventMark({ color }: { color?: string }) {
  return (
    <span className="tk-evmark" style={color ? ({ '--pc': color } as CSSProperties) : undefined} role="img" aria-label={t('Событие')}>
      <CalendarClock size={17} strokeWidth={2.2} />
    </span>
  );
}

/** Кружок-чекбокс в цвете приоритета; completing — отметка ставится сейчас */
export function TaskCheck({ task, completing, onToggle }: { task: Pick<TaskItem, 'done' | 'priority' | 'wontDo'>; completing?: boolean; onToggle: () => void }) {
  const on = task.done || completing;
  const color = task.priority ? PRIORITY_META[task.priority].color : undefined;
  return (
    <button
      className={`tk-check${on ? ' on' : ''}${task.wontDo ? ' wont' : ''}`}
      style={color ? ({ '--pc': color } as CSSProperties) : undefined}
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
      aria-label={on ? t('Отметить невыполненной') : t('Выполнить')}
    >
      {on && <Tick draw={completing} />}
    </button>
  );
}
