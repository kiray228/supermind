import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ArrowsLeftRight, CaretLeft, CaretRight, X } from '@phosphor-icons/react';
import { addDaysYmd, fromYmd, todayYmd } from '../../utils/mapTasks';
import { mergeHandlers, useLongPress, useSwipeActions } from '../../ui/gestures';
import { useSheetMotion } from '../../ui/sheetMotion';
import { SwipeBg } from '../../ui/SwipeBg';
import '../../ui/dialogs.css';
import { deleteTransaction } from '../store';
import { openTxSheet } from './state';
import { isEn, t } from '../../i18n/index';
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

/** Окно (на телефоне — шторка снизу). Закрывается по затемнению, Escape и кнопке «Назад» Android; motion — плавно и смахиванием вниз; held — есть несохранённый ввод, смахнуть нельзя */
export function Sheet(props: { title: ReactNode; onClose: () => void; children: ReactNode; className?: string; actions?: ReactNode; head?: ReactNode; motion?: boolean; held?: boolean }) {
  const { title, onClose, children, className, actions, head, motion, held } = props;
  const backdrop = useSheetMotion<HTMLDivElement>(onClose, !motion, held);
  return (
    <div ref={backdrop} className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={'modal fn-modal ' + (className ?? '')} onKeyDown={(e) => e.key === 'Escape' && onClose()}>
        <div className="row fn-modal-head" data-sheet-head>
          <h2 className="grow ellipsis">{title}</h2>
          {head}
          <button className="icon-btn" onClick={onClose} aria-label={t('Закрыть')}>
            <X />
          </button>
        </div>
        {children}
        {actions && <div className="modal-actions fn-actions">{actions}</div>}
      </div>
    </div>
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
  return isEn ? `${wd}, ${dateLong(ymd)}` : `${dateLong(ymd)}, ${wd}`;
}

/** Лист действий снизу (долгое нажатие / правая кнопка на строке). Выводится в body — вне сдвигаемой строки */
export function ActionSheet({ title, items, onClose }: { title?: ReactNode; items: { label: string; run: () => void; danger?: boolean }[]; onClose: () => void }) {
  return createPortal(
    <div className="modal-backdrop dlg-as-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()} onClick={(e) => e.stopPropagation()}>
      <div className="dlg-as" role="menu" onKeyDown={(e) => e.key === 'Escape' && onClose()}>
        <div className="dlg-as-group">
          {title && (
            <div className="dlg-as-head">
              <div className="dlg-as-title ellipsis">{title}</div>
            </div>
          )}
          {items.map((it) => (
            <button
              key={it.label}
              role="menuitem"
              className={'dlg-as-btn' + (it.danger ? ' danger' : '')}
              onClick={() => {
                onClose();
                it.run();
              }}
            >
              {it.label}
            </button>
          ))}
        </div>
        <button className="dlg-as-btn dlg-as-cancel" onClick={onClose}>
          {t('Отмена')}
        </button>
      </div>
    </div>,
    document.body,
  );
}

/** Новая операция по образцу существующей — на сегодня */
function duplicateTx(tx: Transaction) {
  const { type, amount, accountId, toAccountId, toAmount, categoryId, note, tags } = tx;
  openTxSheet({ preset: { type, amount, accountId, toAccountId, toAmount, categoryId, note, tags, date: todayYmd() } });
}

type TxRowProps = { tx: Transaction; accs: Map<string, Account>; cats: Map<string, Category>; onClick?: () => void; showDate?: boolean };

/** Строка операции: нажатие — правка, свайп влево — удалить, долгое нажатие — меню */
export function TxRow(props: TxRowProps) {
  const { tx } = props;
  const [menu, setMenu] = useState(false);
  const press = useLongPress(() => setMenu(true));
  const swipe = useSwipeActions({ onDelete: () => deleteTransaction(tx.id) });
  if (!props.onClick) return <TxRowBody {...props} />;
  return (
    <>
      <div ref={swipe.wrap} className={'fn-tx-sw ' + swipe.wrapClass}>
        <SwipeBg dx={swipe.dx} armed={swipe.armed} onDelete={swipe.confirmDelete} />
        <TxRowBody {...props} className="sw-row" style={swipe.style} handlers={mergeHandlers(press, swipe.bind)} />
      </div>
      {menu && (
        <ActionSheet
          title={tx.note || (tx.categoryId ? props.cats.get(tx.categoryId)?.name : '') || (tx.type === 'transfer' ? t('Перевод') : t('Операция'))}
          onClose={() => setMenu(false)}
          items={[
            { label: t('Изменить'), run: () => openTxSheet({ tx }) },
            { label: t('Дублировать'), run: () => duplicateTx(tx) },
            { label: t('Удалить'), danger: true, run: () => deleteTransaction(tx.id) },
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
  const sub = [cat && tx.note ? cat.name : '', tx.splitId ? t('часть покупки') : '', acc?.name, showDate ? dayTitle(tx.date) : '', tx.time, ...tx.tags.map((g) => '#' + g)].filter(Boolean).join(' · ');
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

export function CurrencySelect({ value, onChange, className }: { value: string; onChange: (v: string) => void; className?: string }) {
  const known = CURRENCIES.some((c) => c.code === value);
  return (
    <select className={'select ' + (className ?? '')} value={value} onChange={(e) => onChange(e.target.value)}>
      {!known && <option value={value}>{value}</option>}
      {CURRENCIES.map((c) => (
        <option key={c.code} value={c.code}>
          {c.symbol} {c.code} — {c.name}
        </option>
      ))}
    </select>
  );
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
export function AmountInput(props: { value: string; onChange: (v: string) => void; placeholder?: string; autoFocus?: boolean; className?: string; onEnter?: () => void; onBlur?: () => void }) {
  const ref = useRef<HTMLInputElement>(null);
  /** куда поставить курсор после форматирования: сколько цифр слева от него */
  const caret = useRef<number | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    const want = caret.current;
    caret.current = null;
    if (!el || want === null || document.activeElement !== el) return;
    let pos = 0;
    for (let seen = 0; pos < el.value.length && seen < want; pos++) if (/[\d.,+\-]/.test(el.value[pos])) seen++;
    el.setSelectionRange(pos, pos);
  }, [props.value]);
  return (
    <input
      ref={ref}
      className={'input fn-amount-input ' + (props.className ?? '')}
      inputMode="decimal"
      enterKeyHint="done"
      placeholder={props.placeholder ?? '0'}
      value={props.value}
      autoFocus={props.autoFocus}
      onChange={(e) => {
        const raw = e.target.value.replace(/[^\d.,+\-\s]/g, '');
        const at = e.target.selectionStart ?? raw.length;
        caret.current = (e.target.value.slice(0, at).match(/[\d.,+\-]/g) ?? []).length;
        props.onChange(groupDigits(raw));
      }}
      onKeyDown={(e) => e.key === 'Enter' && props.onEnter?.()}
      onBlur={props.onBlur}
    />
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
