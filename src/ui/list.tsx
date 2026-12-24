/**
 * Сгруппированные списки («Настройки»): группы со скруглением на сером фоне,
 * строки 44–52 pt, тонкие разделители с отступом, цветная плитка слева, значение/шеврон справа,
 * заголовки и подписи секций. Плюс строка с переключателем (kit/Switch) и строка-выбор (лист kit/Choice).
 */
import { useState, type ReactNode } from 'react';
import { CaretRight } from './dirIcons';
import { ChoiceSheet } from './kit/Choice';
import { Switch } from './kit/Switch';
import './list.css';

interface SectionProps {
  header?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  className?: string;
}

/** Секция: заголовок, группа строк, подпись снизу */
export function ListSection({ header, footer, children, className }: SectionProps) {
  return (
    <section className={`ls-section${className ? ' ' + className : ''}`}>
      {header && <h3 className="ls-header">{header}</h3>}
      <div className="ls-group">{children}</div>
      {footer && <div className="ls-footer">{footer}</div>}
    </section>
  );
}

type Tone = 'default' | 'accent' | 'danger';

interface RowProps {
  /** плитка слева (обычно <IconTile size="list" />) */
  icon?: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  /** значение справа серым */
  value?: ReactNode;
  /** свои элементы справа (кнопка, переключатель) */
  trailing?: ReactNode;
  chevron?: boolean;
  onClick?: () => void;
  /** accent — строка-кнопка цвета акцента, danger — красная */
  tone?: Tone;
  disabled?: boolean;
  className?: string;
  /** строка-страница, которая сейчас открыта */
  current?: boolean;
}

function rowClass(icon: unknown, tone: Tone, extra?: string, tap?: boolean) {
  return `ls-row${icon ? ' has-icon' : ''}${tap ? ' ls-tap' : ''}${tone !== 'default' ? ' ls-' + tone : ''}${extra ? ' ' + extra : ''}`;
}

function RowInner({ icon, title, subtitle, value, trailing, chevron }: RowProps) {
  return (
    <>
      {icon && <span className="ls-icon">{icon}</span>}
      <span className="ls-body">
        <span className="ls-title">{title}</span>
        {subtitle && <span className="ls-sub">{subtitle}</span>}
      </span>
      {value !== undefined && value !== null && value !== false && <span className="ls-value">{value}</span>}
      {trailing}
      {chevron && <CaretRight className="ls-chev" size={15} weight="bold" />}
    </>
  );
}

/** Строка списка. С onClick — нажимается целиком */
export function ListRow(p: RowProps) {
  const tone = p.tone ?? 'default';
  if (p.onClick)
    return (
      <button type="button" className={rowClass(p.icon, tone, p.className, true)} onClick={p.onClick} disabled={p.disabled} aria-current={p.current ? 'page' : undefined}>
        <RowInner {...p} />
      </button>
    );
  return (
    <div className={rowClass(p.icon, tone, p.className)}>
      <RowInner {...p} />
    </div>
  );
}

/** Переключатель — общий (src/ui/kit/Switch.tsx) */
export { Switch };

/** Строка с переключателем справа */
export function SwitchRow({
  icon,
  title,
  subtitle,
  checked,
  onChange,
  disabled,
}: {
  icon?: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label className={rowClass(icon, 'default', 'ls-switch-row')}>
      {icon && <span className="ls-icon">{icon}</span>}
      <span className="ls-body">
        <span className="ls-title">{title}</span>
        {subtitle && <span className="ls-sub">{subtitle}</span>}
      </span>
      <Switch checked={checked} onChange={onChange} disabled={disabled} />
    </label>
  );
}

export interface SelectOption {
  value: string;
  label: string;
}

/** Строка-выбор: значение справа и шеврон, по нажатию — наш лист выбора с галочкой (не системное колесо) */
export function SelectRow({
  icon,
  title,
  subtitle,
  value,
  options,
  onChange,
  disabled,
  display,
}: {
  icon?: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  value: string;
  options: SelectOption[];
  /** короткая подпись значения справа (по умолчанию — подпись выбранного пункта) */
  display?: string;
  onChange: (v: string) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const cur = display ?? options.find((o) => o.value === value)?.label ?? '—';
  const name = typeof title === 'string' ? title : '';
  return (
    <>
      <button
        type="button"
        className={rowClass(icon, 'default', 'ls-select-row', true)}
        onClick={() => setOpen(true)}
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        {icon && <span className="ls-icon">{icon}</span>}
        <span className="ls-body">
          <span className="ls-title">{title}</span>
          {subtitle && <span className="ls-sub">{subtitle}</span>}
        </span>
        <span className="ls-value ls-value-pick">
          <span className="ellipsis">{cur}</span>
        </span>
        <CaretRight className="ls-chev" size={15} weight="bold" />
      </button>
      {open && (
        <ChoiceSheet
          title={name}
          value={value}
          options={options}
          pick={(v) => {
            if (v !== value) onChange(v);
            setOpen(false);
          }}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

/** Произвольное содержимое внутри группы (поле ввода, сетка цветов, сегменты) */
export function ListCell({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={`ls-cell${className ? ' ' + className : ''}`}>{children}</div>;
}
