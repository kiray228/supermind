/**
 * Плитки выбора (списки, категории, счета): 2 колонки по 62, цветная полоска слева, название и счётчик.
 * Выбранная — оттенок акцента и контур --mark. Последняя плитка — «+ Новый…».
 */
import type { CSSProperties, KeyboardEvent, ReactNode } from 'react';
import { Plus } from '@phosphor-icons/react';
import { t } from '../../i18n/index';
import { hapticSelection } from '../haptics';
import { cx } from './cx';
import { usePress } from './usePress';
import './tokens.css';
import './kit.css';

export interface TileItem<T extends string> {
  id: T;
  label: string;
  count?: number | string;
  color?: string;
  icon?: ReactNode;
}

export function Tiles<T extends string>({
  items,
  value,
  onChange,
  onAdd,
  addLabel,
  label,
}: {
  items: TileItem<NoInfer<T>>[];
  value?: T;
  onChange(id: NoInfer<T>): void;
  onAdd?: () => void;
  addLabel?: string;
  label: string;
}) {
  // стрелки ходят по плиткам, как в обычной группе переключателей
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const d = { ArrowRight: 1, ArrowDown: 2, ArrowLeft: -1, ArrowUp: -2 }[e.key];
    if (!d || !items.length) return;
    const i = Math.max(0, items.findIndex((x) => x.id === value));
    const n = Math.max(0, Math.min(items.length - 1, i + d));
    e.preventDefault();
    if (items[n].id !== value) {
      hapticSelection();
      onChange(items[n].id);
    }
    e.currentTarget.querySelectorAll<HTMLButtonElement>('[role=radio]')[n]?.focus();
  };
  const first = items.findIndex((x) => x.id === value);
  return (
    <div className="kt-tiles" role="radiogroup" aria-label={label} onKeyDown={onKey}>
      {items.map((x, i) => (
        <Tile key={x.id} item={x} on={x.id === value} focusable={first < 0 ? i === 0 : x.id === value} pick={() => onChange(x.id)} />
      ))}
      {onAdd && <AddTile label={addLabel ?? t('Новый…')} onAdd={onAdd} />}
    </div>
  );
}

function Tile<T extends string>({ item, on, focusable, pick }: { item: TileItem<T>; on: boolean; focusable: boolean; pick: () => void }) {
  const { ref: pressRef, onPointerDown: pressDown, onClickCapture: pressClick } = usePress<HTMLButtonElement>();
  return (
    <button
      ref={pressRef}
      type="button"
      role="radio"
      aria-checked={on}
      tabIndex={focusable ? 0 : -1}
      className={cx('kt-tile', on && 'is-on')}
      style={item.color ? ({ '--kt-c': item.color } as CSSProperties) : undefined}
      onPointerDown={pressDown}
      onClickCapture={pressClick}
      onClick={() => {
        // выбранную тоже можно нажать: страница поля по ней возвращается назад
        if (!on) hapticSelection();
        pick();
      }}
    >
      <u className="kt-tile-bar" aria-hidden="true" />
      <span className="kt-tile-name">
        {item.icon}
        <span>{item.label}</span>
      </span>
      {item.count !== undefined && <em className="kt-tile-count">{item.count}</em>}
    </button>
  );
}

function AddTile({ label, onAdd }: { label: string; onAdd: () => void }) {
  const { ref: pressRef, onPointerDown: pressDown, onClickCapture: pressClick } = usePress<HTMLButtonElement>();
  return (
    <button
      ref={pressRef}
      type="button"
      className="kt-tile kt-tile-add"
      onPointerDown={pressDown}
      onClickCapture={pressClick}
      onClick={onAdd}
    >
      <Plus size={18} weight="bold" aria-hidden="true" />
      <span className="kt-tile-name">{label}</span>
    </button>
  );
}
