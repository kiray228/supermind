import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { ArrowsLeftRight, CopySimple, PencilSimple, Trash } from '@phosphor-icons/react';
import { CaretLeft, CaretRight } from '../../ui/dirIcons';
import { addDaysYmd, fromYmd, todayYmd } from '../../utils/mapTasks';
import { mergeHandlers, useLongPress, useSwipeActions } from '../../ui/gestures';
import { Sheet as Window, type SheetAction, type SheetProps as SheetProps0 } from '../../ui/sheet/Sheet';
import { SwipeBg } from '../../ui/SwipeBg';
import { Menu, MenuItem } from '../../ui/menu/Menu';
import { Choice } from '../../ui/kit/Choice';
import { Field } from '../../ui/kit/Field';
import { Switch } from '../../ui/kit/Switch';
import { openTxSheet } from './state';
import { removeTx } from './txUndo';
import { isEn, isEs, more, t } from '../../i18n/index';
import { fmtDate } from '../../i18n/dates';
import {
  budgetLevel,
  COLORS,
  CURRENCIES,
  dateLong,
  EMOJIS,
  fmtMoney,
  groupDigits,
  WD_SHORT,
  type Account,
  type Category,
  type Transaction,
} from '../model';

interface SheetProps {
  title: ReactNode;
  onClose: () => void;
  children: ReactNode;
  className?: string;
  /** главная и вторая кнопки внизу — видны всегда, над клавиатурой */
  primary?: SheetAction;
  secondary?: SheetAction;
  /** свои кнопки в шапке, перед крестиком */
  head?: ReactNode;
  /** есть несохранённый ввод: случайно не закрыть — сначала вопрос; onSave — «Сохранить» в нём (сохраняет и закрывает) */
  held?: boolean;
  onSave?: () => void;
  size?: SheetProps0['size'];
  width?: number;
  initialFocus?: SheetProps0['initialFocus'];
}

/** Окно «Финансов»: общий лист, содержимое столбиком, кнопки закреплены внизу */
export function Sheet({ title, onClose, children, className, primary, secondary, head, held, onSave, size, width, initialFocus }: SheetProps) {
  return (
    <Window
      title={title}
      label={title ? undefined : t('Финансы')}
      className={`fn-modal ${className ?? ''}`}
      trail={head}
      primary={primary}
      secondary={secondary}
      dirty={held}
      onSave={onSave}
      onClose={onClose}
      size={size}
      width={width}
      initialFocus={initialFocus}
    >
      <div className="fn-modal-body">{children}</div>
    </Window>
  );
}

export function CatIcon({ emoji, color, size = 36 }: { emoji: string; color: string; size?: number }) {
  return (
    <span className="fn-cat-ic" style={{ '--c': color, width: size, height: size, fontSize: Math.round(size * 0.5) } as CSSProperties}>
      {emoji}
    </span>
  );
}

export function Money({ v, cur, sign, className, compact }: { v: number; cur: string; sign?: boolean; className?: string; compact?: boolean }) {
  return <span className={'fn-money ' + (className ?? '')}>{fmtMoney(v, cur, { sign, compact })}</span>;
}

/** Полоса бюджета: зелёная → оранжевая (≥80%) → красная (>100%) */
export function Progress({ spent, limit, thin }: { spent: number; limit: number; thin?: boolean }) {
  const lvl = budgetLevel(spent, limit);
  const p = limit > 0 ? Math.min(100, (spent / limit) * 100) : spent > 0 ? 100 : 0;
  return (
    <div className={`fn-progress is-${lvl}` + (thin ? ' is-thin' : '')} role="progressbar" aria-valuenow={Math.round(p)} aria-valuemin={0} aria-valuemax={100}>
      <span style={{ width: `${p}%` }} />
    </div>
  );
}

export function dayTitle(ymd: string): string {
  const today = todayYmd();
  if (ymd === today) return t('Сегодня');
  if (ymd === addDaysYmd(today, -1)) return t('Вчера');
  const wd = WD_SHORT[fromYmd(ymd).getDay()];
  if (more) return fmtDate(fromYmd(ymd), { weekday: 'short', day: 'numeric', month: 'long' });
  return isEn || isEs ? `${wd}, ${dateLong(ymd)}` : `${dateLong(ymd)}, ${wd}`;
}

/** Действия со строкой (долгое нажатие / правая кнопка): меню у пальца, на телефоне при множестве пунктов — лист */
export function ActionSheet({ title, items, onClose }: { title?: ReactNode; items: { label: string; run: () => void; danger?: boolean; icon?: ReactNode }[]; onClose: () => void }) {
  return (
    <Menu title={title} label={t('Действия')} onClose={onClose}>
      {items.map((it) => (
        <MenuItem key={it.label} icon={it.icon} danger={it.danger} onClick={it.run}>
          {it.label}
        </MenuItem>
      ))}
    </Menu>
  );
}

/** Новая операция по образцу существующей — на сегодня */
export function duplicateTx(tx: Transaction) {
  const { type, amount, accountId, toAccountId, toAmount, categoryId, note, tags } = tx;
  openTxSheet({ preset: { type, amount, accountId, toAccountId, toAmount, categoryId, note, tags, date: todayYmd() } });
}

type TxRowProps = { tx: Transaction; accs: Map<string, Account>; cats: Map<string, Category>; onClick?: () => void; showDate?: boolean };

/** Строка операции: нажатие — правка, свайп влево — удалить, долгое нажатие — меню */
export function TxRow(props: TxRowProps) {
  const { tx } = props;
  const [menu, setMenu] = useState(false);
  const press = useLongPress(() => setMenu(true));
  const swipe = useSwipeActions({ onDelete: () => removeTx(tx) });
  if (!props.onClick) return <TxRowBody {...props} />;
  return (
    <>
      <div ref={swipe.wrap} className={'fn-tx-sw ' + swipe.wrapClass} data-flip={tx.id}>
        <SwipeBg dx={swipe.dx} armed={swipe.armed} onDelete={swipe.confirmDelete} />
        <TxRowBody {...props} className="sw-row" style={swipe.style} handlers={mergeHandlers(press, swipe.bind)} />
      </div>
      {menu && (
        <ActionSheet
          title={tx.note || (tx.categoryId ? props.cats.get(tx.categoryId)?.name : '') || (tx.type === 'transfer' ? t('Перевод') : t('Операция'))}
          onClose={() => setMenu(false)}
          items={[
            { label: t('Изменить'), icon: <PencilSimple />, run: () => openTxSheet({ tx }) },
            { label: t('Дублировать'), icon: <CopySimple />, run: () => duplicateTx(tx) },
            { label: t('Удалить'), icon: <Trash />, danger: true, run: () => removeTx(tx) },
          ]}
        />
      )}
    </>
  );
}

function TxRowBody(props: TxRowProps & { className?: string; style?: CSSProperties; handlers?: ReturnType<typeof mergeHandlers> }) {
  const { tx, accs, cats, onClick, showDate, handlers } = props;
  const btn = { className: 'fn-tx' + (props.className ? ' ' + props.className : ''), style: props.style, onClick, ...handlers };
  const acc = accs.get(tx.accountId);
  const cur = acc?.currency ?? '';
  const cat = tx.categoryId ? cats.get(tx.categoryId) : undefined;
  if (tx.type === 'transfer') {
    const to = tx.toAccountId ? accs.get(tx.toAccountId) : undefined;
    const diff = to && to.currency !== cur;
    return (
      <button {...btn}>
        <span className="fn-cat-ic fn-transfer-ic">
          <ArrowsLeftRight size={17} />
        </span>
        <span className="fn-tx-main">
          <span className="fn-tx-title ellipsis">{tx.note || t('Перевод')}</span>
          <span className="fn-tx-sub ellipsis">
            {acc?.name ?? '—'} → {to?.name ?? '—'}
            {showDate ? ' · ' + dayTitle(tx.date) : ''}
          </span>
        </span>
        <span className="fn-tx-amt">
          <span className="fn-money">{fmtMoney(tx.amount, cur)}</span>
          {diff && <span className="tiny faint">{fmtMoney(tx.toAmount ?? tx.amount, to.currency)}</span>}
        </span>
      </button>
    );
  }
  const sub = [cat && tx.note ? cat.name : '', tx.splitId ? t('часть покупки') : '', tx.family ? t('семейный бюджет') : '', acc?.name, showDate ? dayTitle(tx.date) : '', tx.time, ...tx.tags.map((g) => '#' + g)].filter(Boolean).join(' · ');
  return (
    <button {...btn}>
      <CatIcon emoji={cat?.emoji ?? (tx.type === 'income' ? '💰' : '📦')} color={cat?.color ?? '#64748b'} />
      <span className="fn-tx-main">
        <span className="fn-tx-title ellipsis">{tx.note || cat?.name || t('Без категории')}</span>
        <span className="fn-tx-sub ellipsis">{sub}</span>
      </span>
      <span className={'fn-tx-amt' + (tx.type === 'income' ? ' is-income' : '')}>
        <span className="fn-money">{fmtMoney(tx.type === 'income' ? tx.amount : -tx.amount, cur, { sign: true })}</span>
        {/* введено в другой валюте: как вводили */}
        {tx.orig && tx.orig.currency !== cur && <span className="tiny faint">{fmtMoney(tx.orig.amount, tx.orig.currency)}</span>}
      </span>
    </button>
  );
}

/** Валюта: строка «Валюта · ₸ KZT», касание — лист со списком и поиском (вместо системного выбора) */
export function CurrencySelect({ value, onChange, label = t('Валюта') }: { value: string; onChange: (v: string) => void; label?: string }) {
  const known = CURRENCIES.some((c) => c.code === value);
  const options = [...(known ? [] : [{ value, label: value }]), ...CURRENCIES.map((c) => ({ value: c.code, label: `${c.symbol} ${c.code}`, hint: c.name }))];
  return <Choice label={label} title={label} value={value} options={options} onChange={onChange} />;
}

export function EmojiPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="fn-emoji-pick">
      <input className="input fn-emoji-input" value={value} onChange={(e) => onChange([...e.target.value].slice(-2).join(''))} aria-label={t('Эмодзи')} />
      <div className="fn-emoji-grid">
        {EMOJIS.map((e) => (
          <button type="button" key={e} className={'fn-emoji' + (e === value ? ' active' : '')} onClick={() => onChange(e)}>
            {e}
          </button>
        ))}
      </div>
    </div>
  );
}

export function ColorDots({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="fn-colors">
      {COLORS.map((c) => (
        <button type="button" key={c} className={'fn-color' + (c === value ? ' active' : '')} style={{ background: c }} onClick={() => onChange(c)} aria-label={c} />
      ))}
    </div>
  );
}

/** Поле суммы: десятичная клавиатура на телефоне; разряды пробелами по мере ввода (10 000) */
export function AmountInput(props: { value: string; onChange: (v: string) => void; placeholder?: string; autoFocus?: boolean; className?: string; onEnter?: () => void; onBlur?: () => void; 'aria-label'?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  /** куда поставить курсор после форматирования: сколько цифр слева от него */
  const caret = useRef<number | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    const want = caret.current;
    caret.current = null;
    if (!el || want === null || document.activeElement !== el) return;
    let pos = 0;
    for (let seen = 0; pos < el.value.length && seen < want; pos++) if (/[\d.,+-]/.test(el.value[pos])) seen++;
    el.setSelectionRange(pos, pos);
  }, [props.value]);
  return (
    <input
      ref={ref}
      className={'input fn-amount-input ' + (props.className ?? '')}
      aria-label={props['aria-label']}
      inputMode="decimal"
      enterKeyHint="done"
      placeholder={props.placeholder ?? '0'}
      value={props.value}
      autoFocus={props.autoFocus}
      onChange={(e) => {
        const raw = e.target.value.replace(/[^\d.,+\s-]/g, '');
        const at = e.target.selectionStart ?? raw.length;
        caret.current = (e.target.value.slice(0, at).match(/[\d.,+-]/g) ?? []).length;
        props.onChange(groupDigits(raw));
      }}
      onKeyDown={(e) => e.key === 'Enter' && props.onEnter?.()}
      onBlur={props.onBlur}
    />
  );
}

/** Сумма в форме: поле набора (52, --well) с подписью; десятичная клавиатура, разряды пробелами, выражения «1200+350» */
export function MoneyField({ label, value, onChange, onEnter, autoFocus, placeholder, hint }: { label: string; value: string; onChange: (v: string) => void; onEnter?: () => void; autoFocus?: boolean; placeholder?: string; hint?: string }) {
  return (
    <Field
      label={label}
      value={value}
      hint={hint}
      onChange={(v) => onChange(groupDigits(v.replace(/[^\d.,+\s-]/g, '')))}
      inputMode="decimal"
      enterKeyHint="done"
      placeholder={placeholder ?? '0'}
      autoFocus={autoFocus}
      onKeyDown={(e) => e.key === 'Enter' && onEnter?.()}
    />
  );
}

/** Строка с переключателем в форме окна: подпись слева, переключатель справа, касание по строке тоже переключает */
export function SwitchLine({ title, sub, checked, onChange }: { title: string; sub?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    // переключатель первым: набор разворачивает такую строку (подпись слева, переключатель справа)
    <label className="fn-swl">
      <Switch checked={checked} onChange={onChange} label={title} />
      <span className="fn-swl-t">
        {title}
        {sub && <small>{sub}</small>}
      </span>
    </label>
  );
}

/** Строка-кнопка опасного действия внизу формы окна («Удалить счёт») */
export function DangerLine({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button type="button" className="fn-danger-line" onClick={onClick}>
      {children}
    </button>
  );
}

/** Переключатель «‹ Октябрь ›» */
export function Stepper({ label, onPrev, onNext, onLabel }: { label: ReactNode; onPrev: () => void; onNext: () => void; onLabel?: () => void }) {
  return (
    <div className="fn-stepper">
      <button className="icon-btn" onClick={onPrev} aria-label={t('Назад')}>
        <CaretLeft />
      </button>
      <button className="fn-stepper-label" onClick={onLabel} disabled={!onLabel}>
        {label}
      </button>
      <button className="icon-btn" onClick={onNext} aria-label={t('Вперёд')}>
        <CaretRight />
      </button>
    </div>
  );
}

/** Итоги по валютам в одну строку: «120 000 ₸ · 300 $» */
export function CurTotals({ totals, sign, className }: { totals: Record<string, number>; sign?: boolean; className?: string }) {
  const e = Object.entries(totals);
  if (!e.length) return <span className={className}>0</span>;
  return (
    <span className={'fn-cur-totals ' + (className ?? '')}>
      {e.map(([c, v]) => (
        <span key={c} className="fn-money">
          {fmtMoney(v, c, { sign })}
        </span>
      ))}
    </span>
  );
}

/** Текущее время каждые N секунд (для «сегодня» после полуночи) */
export function useToday(): string {
  const [t, setT] = useState(todayYmd);
  useEffect(() => {
    const id = setInterval(() => setT(todayYmd()), 60_000);
    return () => clearInterval(id);
  }, []);
  return t;
}
