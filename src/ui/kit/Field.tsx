/**
 * Поле ввода (52, --well; в работе — контур --ink; ошибка — контур --danger и подпись под полем)
 * и строка-значение формы: подпись слева, значение справа, касание открывает выбор.
 */
import { useId, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from 'react';
import { CaretDown, X } from '@phosphor-icons/react';
import { CaretRight } from '../dirIcons';
import { t } from '../../i18n/index';
import { hapticSelection } from '../haptics';
import { cx } from './cx';
import { usePress } from './usePress';
import './tokens.css';
import './kit.css';

type InputAttrs = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'placeholder' | 'inputMode' | 'autoFocus' | 'id' | 'children'>;

export function Field({
  label,
  hint,
  error,
  value,
  onChange,
  placeholder,
  multiline,
  inputMode,
  autoFocus,
  id,
  ...rest
}: {
  label?: string;
  hint?: string;
  error?: string;
  value: string;
  onChange(v: string): void;
  placeholder?: string;
  multiline?: boolean;
  inputMode?: string;
  autoFocus?: boolean;
  id?: string;
} & InputAttrs) {
  const own = useId();
  const fid = id ?? own;
  const note = error || hint;
  const common = {
    id: fid,
    className: 'kt-input',
    value,
    placeholder,
    autoFocus,
    inputMode: inputMode as InputHTMLAttributes<HTMLInputElement>['inputMode'],
    'aria-invalid': error ? true : undefined,
    'aria-describedby': note ? `${fid}-note` : undefined,
  };
  return (
    <div className={cx('kt-field', !!error && 'is-error', multiline && 'is-multi')}>
      {label && (
        <label className="kt-field-label" htmlFor={fid}>
          {label}
        </label>
      )}
      {multiline ? (
        <textarea
          {...(rest as TextareaHTMLAttributes<HTMLTextAreaElement>)}
          {...common}
          rows={3}
          onChange={(e) => onChange(e.target.value)}
        />
      ) : (
        <input type="text" {...rest} {...common} onChange={(e) => onChange(e.target.value)} />
      )}
      {note && (
        <div id={`${fid}-note`} className={error ? 'kt-field-error' : 'kt-field-hint'}>
          {note}
        </div>
      )}
    </div>
  );
}

export function RowValue({
  label,
  value,
  placeholder,
  onClick,
  onClear,
  clearLabel,
  chevron = true,
  expanded,
  controls,
}: {
  label: string;
  value?: ReactNode;
  placeholder?: string;
  onClick?: () => void;
  onClear?: () => void;
  clearLabel?: string;
  chevron?: boolean;
  /** выбор раскрывается прямо под строкой (дата, время): шеврон вниз, aria-expanded */
  expanded?: boolean;
  /** id раскрытой части */
  controls?: string;
}) {
  const { ref: pressRef, onPointerDown: pressDown, onClickCapture: pressClick } = usePress<HTMLButtonElement>({ scale: 0.98 });
  const empty = value === undefined || value === null || value === '';
  return (
    <div className={cx('kt-rowv', !!onClear && !empty && 'has-x')}>
      <button
        ref={pressRef}
        type="button"
        className="kt-rowv-main"
        onPointerDown={pressDown}
        onClickCapture={pressClick}
        onClick={onClick}
        disabled={!onClick}
        aria-expanded={expanded}
        aria-controls={expanded ? controls : undefined}
      >
        <span className="kt-rowv-label">{label}</span>
        <span className={cx('kt-rowv-value', empty && 'is-empty')}>{empty ? placeholder : value}</span>
        {chevron &&
          onClick &&
          (expanded === undefined ? (
            <CaretRight className="kt-rowv-chev" size={16} weight="bold" aria-hidden="true" />
          ) : (
            <CaretDown className={cx('kt-rowv-chev', 'is-down', expanded && 'is-open')} size={16} weight="bold" aria-hidden="true" />
          ))}
      </button>
      {onClear && !empty && (
        <button
          type="button"
          className="kt-rowv-x"
          aria-label={clearLabel ?? `${t('Убрать')}: ${label}`}
          onClick={() => {
            hapticSelection();
            onClear();
          }}
        >
          <X size={16} weight="bold" />
        </button>
      )}
    </div>
  );
}
