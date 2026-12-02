/**
 * Редкие поля траты — из «⋯» окна операции: время и части покупки по категориям.
 * Отдельные небольшие окна поверх траты: в самом инструменте им нет места, а нужны они редко.
 */
import { useState } from 'react';
import { Plus, X } from '@phosphor-icons/react';
import { t } from '../../i18n/index';
import { Choice } from '../../ui/kit/Choice';
import { TimeField } from '../../ui/kit/time/TimeField';
import { fmtMoney, fmtInputNum, parseMoneyInput, r2, type Category } from '../model';
import { AmountInput, Sheet } from './common';

export interface SplitPart {
  /** id категории; '' — без категории */
  cat: string;
  amount: number;
}

export function TimeSheet({ value, onChange, onClose }: { value: string; onChange(v: string): void; onClose(): void }) {
  return (
    <Sheet title={t('Время операции')} onClose={onClose} width={432} primary={{ label: t('Готово'), onClick: onClose }}>
      <TimeField label={t('Время')} value={value || undefined} onChange={(v) => onChange(v ?? '')} optional />
      <p className="fn-muted-p">{t('Необязательно: время видно в списке операций.')}</p>
    </Sheet>
  );
}

export function SplitSheet(p: { cats: Category[]; main: string; total: number; cur: string; parts: SplitPart[]; onChange(v: SplitPart[]): void; onClose(): void }) {
  const [rows, setRows] = useState(() => (p.parts.length ? p.parts : [{ cat: '', amount: 0 }]).map((x) => ({ cat: x.cat, s: fmtInputNum(x.amount || undefined) })));
  const commit = (next: typeof rows) => {
    setRows(next);
    p.onChange(next.map((x) => ({ cat: x.cat, amount: parseMoneyInput(x.s) || 0 })).filter((x) => x.amount > 0 || x.cat));
  };
  const sum = r2(rows.reduce((a, x) => a + (parseMoneyInput(x.s) || 0), 0));
  const rest = r2(p.total - sum);
  const options = [{ value: '', label: t('Без категории') }, ...p.cats.map((c) => ({ value: c.id, label: `${c.emoji} ${c.name}` }))];
  return (
    <Sheet title={t('Части покупки')} onClose={p.onClose} width={480} size="tall" primary={{ label: t('Готово'), onClick: p.onClose }}>
      <p className="fn-muted-p">{t('Ещё категории в этой покупке')}</p>
      <div className="fn-split-list">
        {rows.map((x, i) => (
          <div key={i} className="fn-split-part">
            <Choice label={t('Категория части')} title={t('Категория части')} value={x.cat} options={options} onChange={(v) => commit(rows.map((y, j) => (j === i ? { ...y, cat: v } : y)))} />
            <div className="fn-split-amt">
              <AmountInput value={x.s} onChange={(v) => commit(rows.map((y, j) => (j === i ? { ...y, s: v } : y)))} placeholder={t('сумма')} aria-label={t('Сумма части')} />
              <button type="button" className="icon-btn fn-icon-44" onClick={() => commit(rows.filter((_, j) => j !== i))} aria-label={t('Убрать часть')}>
                <X size={18} />
              </button>
            </div>
          </div>
        ))}
      </div>
      <button type="button" className="fn-link fn-link-44" onClick={() => setRows([...rows, { cat: '', s: '' }])}>
        <Plus size={16} /> {t('Ещё часть')}
      </button>
      <p className={'fn-split-rest' + (rest > 0 ? '' : ' is-bad')}>
        {p.main}: {fmtMoney(Math.max(0, rest), p.cur)}
      </p>
    </Sheet>
  );
}
