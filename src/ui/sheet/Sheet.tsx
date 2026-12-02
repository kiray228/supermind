import { useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type SyntheticEvent } from 'react';
import { createPortal } from 'react-dom';
import { CircleNotch, X } from '@phosphor-icons/react';
import { t } from '../../i18n/index';
import { useHost } from '../overlay/host';
import { nextOrder } from '../overlay/stack';
import { createSheet, type SheetConfig, type SheetControl } from './panel';
import { SheetContext } from './useSheet';
import '../kit/tokens.css';
import './sheet.css';

export interface SheetAction {
  label: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  /** идёт работа: крутится значок, нажать нельзя */
  busy?: boolean;
  danger?: boolean;
}

export interface SheetProps extends SheetConfig {
  title?: ReactNode;
  /** своя шапка вместо title (тогда нужен label); крестик остаётся */
  head?: ReactNode;
  /** свои кнопки в шапке: слева и справа от заголовка */
  lead?: ReactNode;
  trail?: ReactNode;
  closeButton?: boolean;
  /** кнопки внизу: видны всегда, над клавиатурой */
  primary?: SheetAction;
  secondary?: SheetAction;
  /** или свой закреплённый низ */
  foot?: ReactNode;
  /** телефон: по содержимому / почти весь экран / весь экран */
  size?: 'auto' | 'tall' | 'full';
  /** ширина окна на компьютере, px */
  width?: number;
  /** класс панели (только вид содержимого: размеры, отступы и прокрутку держит окно) */
  className?: string;
  rootClassName?: string;
  /** имя окна для программ чтения с экрана, если нет title */
  label?: string;
  role?: 'dialog' | 'alertdialog';
  describedBy?: string;
  children?: ReactNode;
}

/**
 * React ведёт события через портал к тому, кто открыл окно: строка приняла бы нажатия в окне за свои.
 * Останавливаем только у React — обычные слушатели document и window события получают.
 */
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
  onPointerDown: quiet,
  onPointerMove: quiet,
  onPointerUp: quiet,
  onTouchStart: quiet,
  onTouchMove: quiet,
  onTouchEnd: quiet,
  onDragStart: quiet,
  // форма в окне не отправляет форму под ним, ввод и колесо — не его
  onSubmit: quiet,
  onChange: quiet,
  onInput: quiet,
  onMouseUp: quiet,
  onAuxClick: quiet,
  onWheel: quiet,
};

const cx = (...names: (string | false | undefined)[]) => names.filter(Boolean).join(' ');

/**
 * Единое окно: до 640px — лист снизу, шире — окно по центру. Шапка и низ на месте, прокручивается только содержимое.
 * Показывать условием: {open && <Sheet onClose={…}>…</Sheet>}. Портал, фокус, Escape, «назад», жест, клавиатура и уход — внутри.
 * dirty — есть несохранённое: фон, смахивание, Escape и крестик сначала спросят (onSave — «Сохранить» в этом вопросе).
 * locked — сейчас закрывать нельзя (идёт запись). data-no-drag — за этот элемент лист не тянут.
 */
export function Sheet(props: SheetProps) {
  const { title, head, lead, trail, closeButton = true, primary, secondary, foot, size = 'auto', width, children } = props;
  const { className, rootClassName, label, role = 'dialog', describedBy } = props;
  const titleId = useId();
  const root = useRef<HTMLDivElement>(null);
  const config = useRef<SheetConfig>(props);
  const control = useRef<SheetControl>(null);
  const [order] = useState(nextOrder);
  // до появления в DOM: autoFocus внутри сработает раньше эффектов
  const [opener] = useState(() => document.activeElement);
  const host = useHost(() => control.current?.leave());

  useLayoutEffect(() => {
    config.current = props;
  });
  useLayoutEffect(() => {
    control.current ??= createSheet(root.current!, order, opener, () => config.current);
    return control.current.open();
  }, [order, opener]);
  const api = useMemo(() => ({ close: () => control.current?.close() }), []);

  const actions = (primary || secondary) && (
    <div className="sh-actions">
      {secondary && <ActionButton name="secondary" {...secondary} />}
      {primary && <ActionButton name="primary" {...primary} />}
    </div>
  );
  const bottom = foot || actions;

  return createPortal(
    <SheetContext value={api}>
      <div ref={root} className={cx('modal-backdrop', 'sh-root', `sh-root-${size}`, rootClassName)} data-layer="" {...QUIET}>
        <div className="sh-dim" aria-hidden="true" />
        <div
          className={cx('modal', 'sh-panel', `sh-${size}`, !!bottom && 'has-foot', className)}
          role={role}
          aria-modal="true"
          aria-label={label}
          aria-labelledby={label || !title ? undefined : titleId}
          aria-describedby={describedBy}
          tabIndex={-1}
          style={width ? ({ '--sh-w': `${width}px` } as CSSProperties) : undefined}
        >
          <div className="sh-skirt" aria-hidden="true" />
          <div className="sh-head" data-sheet-head>
            {/* ручка — семь рисок, средняя выше и цвета метки (ветвь логотипа), а не серая капсула */}
            <span className="sh-grip" aria-hidden="true">
              <i />
              <i />
              <i />
              <i />
              <i />
              <i />
              <i />
            </span>
            <div className="sh-bar">
              {lead}
              {head ? (
                <div className="sh-own">{head}</div>
              ) : (
                <h2 className="sh-title" id={titleId}>
                  {title}
                </h2>
              )}
              {trail}
              {closeButton && (
                <button type="button" className="sh-close" onClick={api.close} aria-label={t('Закрыть')}>
                  <span className="sh-close-in">
                    <X weight="bold" />
                  </span>
                </button>
              )}
            </div>
          </div>
          <div className="sh-body">
            {children}
            <i className="sh-end" aria-hidden="true" />
          </div>
          <div className="sh-foot">{bottom}</div>
        </div>
      </div>
    </SheetContext>,
    host,
  );
}

function ActionButton({ name, label, onClick, disabled, busy, danger }: SheetAction & { name: 'primary' | 'secondary' }) {
  return (
    <button
      type="button"
      className={cx('btn', 'sh-btn', name === 'primary' && (danger ? 'sh-btn-danger' : 'btn-primary'), name === 'secondary' && danger && 'btn-danger')}
      data-role={name}
      onClick={onClick}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
    >
      {busy && <CircleNotch size={18} className="spin" aria-hidden="true" />}
      {label}
    </button>
  );
}
