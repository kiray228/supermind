import { Check } from 'lucide-react';
import { t } from '../../i18n/index';
import { type Block, listLabel } from '../model';

/** Маркер пункта списка: точка, номер или галочка — по уровню подпункта (• ◦ ▪, 1. a. i.) */
export function ListMark({ b, num, lvl, onToggle }: { b: Block; num: number; lvl: number; onToggle?: () => void }) {
  if (b.type === 'bullet') return <span className="nt-mark nt-bullet" />;
  if (b.type === 'number') return <span className="nt-mark nt-num">{listLabel(num, lvl)}</span>;
  if (b.type !== 'todo') return null;
  if (!onToggle) return <span className={`nt-mark nt-embed-check${b.checked ? ' on' : ''}`}>{b.checked ? '✓' : ''}</span>;
  return (
    <button className={`nt-mark nt-check${b.checked ? ' on' : ''}`} onPointerDown={(e) => e.preventDefault()} onClick={onToggle} aria-label={b.checked ? t('Не выполнено') : t('Выполнено')}>
      {b.checked && <Check size={14} strokeWidth={3} />}
    </button>
  );
}
