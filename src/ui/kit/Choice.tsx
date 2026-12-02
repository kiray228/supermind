/**
 * Выбор из списка вместо <select>. До 7 вариантов с inline — строки прямо на месте;
 * иначе строка-значение формы, касание открывает лист со строками 48 и галочкой; больше 15 — с поиском.
 *   <Choice label={t('Валюта')} value={cur} options={[{ value: 'KZT', label: '₸ Тенге' }, …]} onChange={setCur} />
 */
import { useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Check, MagnifyingGlass, X } from '@phosphor-icons/react';
import { t } from '../../i18n/index';
import { hapticSelection } from '../haptics';
import { Sheet } from '../sheet/Sheet';
import { choiceMode, filterOptions } from './choiceCore';
import { cx } from './cx';
import { RowValue } from './Field';
import './tokens.css';
import './kit.css';

export interface ChoiceOption<T extends string> {
  value: T;
  label: string;
  hint?: string;
  icon?: ReactNode;
}

export function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
  title,
  placeholder,
  inline,
}: {
  label: string;
  value?: T;
  options: ChoiceOption<NoInfer<T>>[];
  onChange(v: NoInfer<T>): void;
  title?: string;
  placeholder?: string;
  inline?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const cur = options.find((o) => o.value === value);
  const pick = (v: T) => {
    if (v !== value) {
      hapticSelection();
      onChange(v);
    }
  };
  if (choiceMode(options.length, inline) === 'inline') return <ChoiceRows label={label} value={value} options={options} pick={pick} caption />;
  return (
    <>
      <RowValue label={label} value={cur?.label} placeholder={placeholder ?? t('Не выбрано')} onClick={() => setOpen(true)} />
      {open && (
        <ChoiceSheet
          title={title ?? label}
          value={value}
          options={options}
          pick={(v) => {
            pick(v);
            setOpen(false);
          }}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

/** Лист выбора со строками 48 и галочкой (поиск — от 16 вариантов). Для строк-выборов вне формы (src/ui/list.tsx SelectRow) */
export function ChoiceSheet<T extends string>({
  title,
  value,
  options,
  pick,
  onClose,
}: {
  title: string;
  value?: T;
  options: ChoiceOption<T>[];
  pick: (v: T) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState('');
  const search = choiceMode(options.length) === 'search';
  const shown = useMemo(() => filterOptions(options, q), [options, q]);
  const field = useRef<HTMLInputElement>(null);
  // мышью — сразу печатать в «Найти»; на телефоне клавиатуру сами не поднимаем
  const [typeAway] = useState(() => search && matchMedia('(pointer: fine)').matches);
  return (
    <Sheet title={title} onClose={onClose} size={search ? 'tall' : 'auto'} className="kt-choice-sheet" initialFocus={typeAway ? field : undefined}>
      {search && (
        <label className="kt-search">
          <MagnifyingGlass size={18} weight="bold" aria-hidden="true" />
          <input
            ref={field}
            className="kt-search-input"
            type="search"
            value={q}
            placeholder={t('Найти')}
            aria-label={t('Найти')}
            enterKeyHint="done"
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              // Enter — единственный или первый найденный (без поиска — только если вариант один)
              if (e.key !== 'Enter' || e.nativeEvent.isComposing || !shown.length || (!q.trim() && shown.length > 1)) return;
              e.preventDefault();
              pick(shown[0].value);
            }}
          />
          {q && (
            <button type="button" className="kt-search-x" aria-label={t('Очистить')} onClick={() => setQ('')}>
              <X size={16} weight="bold" />
            </button>
          )}
        </label>
      )}
      {shown.length ? <ChoiceRows label={title} value={value} options={shown} pick={pick} /> : <p className="kt-choice-none">{t('Ничего не найдено')}</p>}
    </Sheet>
  );
}

function ChoiceRows<T extends string>({
  label,
  value,
  options,
  pick,
  caption,
}: {
  label: string;
  value?: T;
  options: ChoiceOption<T>[];
  pick: (v: T) => void;
  caption?: boolean;
}) {
  const id = useId();
  const sel = options.findIndex((o) => o.value === value);
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const d = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    if (!d) return;
    e.preventDefault();
    const btns = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('[role=radio]')];
    const i = btns.indexOf(document.activeElement as HTMLButtonElement);
    btns[Math.max(0, Math.min(btns.length - 1, (i < 0 ? sel : i) + d))]?.focus();
  };
  return (
    <div className="kt-choice">
      {caption && (
        <div className="kt-field-label" id={id}>
          {label}
        </div>
      )}
      <div className="kt-choice-rows" role="radiogroup" aria-label={caption ? undefined : label} aria-labelledby={caption ? id : undefined} onKeyDown={onKey}>
        {options.map((o, i) => {
          const on = o.value === value;
          return (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={on}
              tabIndex={on || (sel < 0 && i === 0) ? 0 : -1}
              className={cx('kt-choice-row', on && 'is-on')}
              onClick={() => pick(o.value)}
            >
              {o.icon && <span className="kt-choice-ico">{o.icon}</span>}
              <span className="kt-choice-text">
                <span className="kt-choice-label">{o.label}</span>
                {o.hint && <span className="kt-choice-hint">{o.hint}</span>}
              </span>
              <Check className="kt-choice-check" size={20} weight="bold" aria-hidden="true" />
            </button>
          );
        })}
      </div>
    </div>
  );
}
