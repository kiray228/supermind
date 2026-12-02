import { useLayoutEffect, useRef, useState, type ReactNode, type MouseEvent as ReactMouseEvent, type KeyboardEvent as ReactKeyboardEvent, type SyntheticEvent } from 'react';
import { createPortal } from 'react-dom';
import { Check } from '@phosphor-icons/react';
import { useHost } from '../overlay/host';
import { nextOrder } from '../overlay/stack';
import { Sheet } from '../sheet/Sheet';
import { createMenu, ITEM, markItems, moveFocus, type MenuConfig, type MenuControl } from './control';
import '../kit/tokens.css';
import './menu.css';

export type { MenuAnchor } from './control';

export interface MenuProps extends MenuConfig {
  /** имя меню для программ чтения с экрана */
  label?: string;
  /** строка над пунктами (что за объект), в листе — заголовок */
  title?: ReactNode;
  /** выбор пункта закрывает меню (data-keep у пункта — нет) */
  closeOnPick?: boolean;
  /** затемнить экран под меню */
  dim?: boolean;
  /** класс панели: только вид содержимого */
  className?: string;
  children?: ReactNode;
}

/** React ведёт события через портал к тому, кто открыл меню: строка задачи приняла бы нажатие пункта за своё */
const quiet = (e: SyntheticEvent) => {
  e.isPropagationStopped = () => true;
};
const QUIET = {
  onClick: quiet,
  onDoubleClick: quiet,
  onContextMenu: quiet,
  onKeyDown: quiet,
  onKeyUp: quiet,
  onMouseDown: quiet,
  onMouseUp: quiet,
  onPointerDown: quiet,
  onPointerMove: quiet,
  onPointerUp: quiet,
  onTouchStart: quiet,
  onTouchMove: quiet,
  onTouchEnd: quiet,
  onSubmit: quiet,
  onChange: quiet,
  onInput: quiet,
  onWheel: quiet,
};

const cx = (...names: (string | false | undefined)[]) => names.filter(Boolean).join(' ');

/** Выбор пункта закрывает меню — после действия самого пункта */
function usePick(closeOnPick: boolean | undefined, close: () => void) {
  return (e: ReactMouseEvent) => {
    const it = (e.target as Element).closest(ITEM);
    if (closeOnPick === false || !it || !e.currentTarget.contains(it) || it.hasAttribute('data-keep')) return;
    close();
  };
}

/**
 * Единое меню от кнопки (anchor — ref, элемент или точка; без него — место последнего нажатия).
 * Показывать условием: {open && <Menu anchor={ref} onClose={…}>…</Menu>}. Растёт из кнопки и уходит в неё,
 * держится в видимой части экрана, Escape и «назад» закрывают его первым. На телефоне при множестве пунктов
 * (или если не помещается) — лист снизу с теми же пунктами.
 */
export function Menu(props: MenuProps) {
  const [sheet, setSheet] = useState(props.sheet === 'always');
  return sheet ? <MenuSheet {...props} /> : <MenuPop {...props} toSheet={setSheet} />;
}

function MenuPop(props: MenuProps & { toSheet: (on: boolean) => void }) {
  const { label, title, dim, className, children, closeOnPick, toSheet } = props;
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const control = useRef<MenuControl>(null);
  const config = useRef<MenuConfig>(props);
  const [order] = useState(nextOrder);
  // до появления в DOM: куда вернуть фокус
  const [opener] = useState(() => document.activeElement);
  const host = useHost(() => control.current?.leave());
  const pick = usePick(closeOnPick, () => control.current?.close());

  useLayoutEffect(() => {
    config.current = props;
    markItems(list.current);
    // пункты сменились (подсказки при вводе) — место тоже
    control.current?.relayout();
  });
  useLayoutEffect(() => {
    const c = (control.current ??= createMenu(root.current!, order, opener, () => config.current));
    c.place();
    if (c.wantsSheet()) return toSheet(true);
    return c.open();
  }, [order, opener, toSheet]);

  return createPortal(
    <div ref={root} className={cx('mn-root', !!dim && 'has-dim')} data-layer="" {...QUIET}>
      {dim && <div className="mn-dim" aria-hidden="true" />}
      <div className={cx('mn-panel', className)} role="menu" aria-label={label} tabIndex={-1}>
        <div ref={list} className="mn-list" onClick={pick}>
          {title && (
            <div className="mn-title" role="presentation">
              {title}
            </div>
          )}
          {children}
        </div>
      </div>
    </div>,
    host,
  );
}

function MenuSheet({ label, title, className, children, closeOnPick, onClose }: MenuProps) {
  const list = useRef<HTMLDivElement>(null);
  const pick = usePick(closeOnPick, onClose);
  useLayoutEffect(() => markItems(list.current));
  const keys = (e: ReactKeyboardEvent) => {
    if (list.current && moveFocus(list.current, e.nativeEvent)) e.preventDefault();
  };
  return (
    // на телефоне меню стало листом: без заголовка лист был бы безымянным — заголовок из label
    <Sheet title={title ?? label} onClose={onClose} className={cx('mn-sheet', className)} width={420}>
      <div ref={list} className="mn-list" role="menu" aria-label={label} onClick={pick} onKeyDown={keys}>
        {children}
      </div>
    </Sheet>
  );
}

export interface MenuItemProps {
  icon?: ReactNode;
  onClick?: () => void;
  danger?: boolean;
  /** отмеченный вариант (галочка справа) */
  checked?: boolean;
  /** подсказка справа: сочетание клавиш, «##» */
  hint?: ReactNode;
  disabled?: boolean;
  /** не закрывать меню после выбора */
  keep?: boolean;
  className?: string;
  children?: ReactNode;
}

export function MenuItem({ icon, onClick, danger, checked, hint, disabled, keep, className, children }: MenuItemProps) {
  return (
    <button
      type="button"
      role={checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
      aria-checked={checked}
      className={cx('mn-item', danger && 'is-danger', checked && 'is-checked', className)}
      disabled={disabled}
      data-keep={keep || undefined}
      onClick={onClick}
    >
      {icon !== undefined && <span className="mn-ic">{icon}</span>}
      <span className="mn-tx">{children}</span>
      {hint && <span className="mn-hint">{hint}</span>}
      {checked && <Check className="mn-check" weight="bold" aria-hidden="true" />}
    </button>
  );
}

export const MenuSep = () => <div className="mn-sep" role="separator" />;
export const MenuLabel = ({ children }: { children: ReactNode }) => (
  <div className="mn-label" role="presentation">
    {children}
  </div>
);
/** Ряд коротких пунктов (значок над подписью): быстрые даты, цвета */
export const MenuRow = ({ children, label }: { children: ReactNode; label?: string }) => (
  <div className="mn-row" role="group" aria-label={label}>
    {children}
  </div>
);
