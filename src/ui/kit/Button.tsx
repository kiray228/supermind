/**
 * Кнопка набора: главная (--go, одна на экран), вторичная (--well), опасная (заливка красным), тихая (только текст).
 * «Занята» — риски бегут на месте текста, ширина не меняется. Неактивная — 40 % и без отклика.
 *   <Button kind="primary" wide onClick={save}>{t('Готово')}</Button>
 */
import type { ReactNode } from 'react';
import { cx } from './cx';
import { usePress } from './usePress';
import './tokens.css';
import './kit.css';

export type ButtonKind = 'primary' | 'secondary' | 'danger' | 'quiet';

export function Button({
  kind = 'secondary',
  size = 'l',
  wide,
  busy,
  disabled,
  icon,
  onClick,
  type = 'button',
  label,
  children,
}: {
  kind?: ButtonKind;
  /** m — 44, l — 52 */
  size?: 'm' | 'l';
  wide?: boolean;
  busy?: boolean;
  disabled?: boolean;
  icon?: ReactNode;
  onClick?: () => void;
  type?: 'button' | 'submit';
  /** подпись для диктора, если внутри только значок */
  label?: string;
  children?: ReactNode;
}) {
  const { ref: pressRef, onPointerDown: pressDown, onClickCapture: pressClick } = usePress<HTMLButtonElement>({ disabled: disabled || busy });
  return (
    <button
      ref={pressRef}
      type={type}
      className={cx('kt-btn', `kt-btn-${kind}`, `kt-btn-${size}`, wide && 'kt-wide', busy && 'is-busy', !children && 'kt-btn-icon')}
      disabled={disabled}
      aria-label={label}
      aria-busy={busy || undefined}
      aria-disabled={busy || undefined}
      onPointerDown={pressDown}
      onClickCapture={pressClick}
      onClick={busy ? undefined : onClick}
    >
      <span className="kt-btn-in">
        {icon}
        {children}
      </span>
      {busy && (
        <span className="kt-busy" aria-hidden="true">
          <i />
          <i />
          <i />
          <i />
          <i />
        </span>
      )}
    </button>
  );
}
