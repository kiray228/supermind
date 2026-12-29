/** Кольцо по категориям (расходы или доходы) за неделю, месяц или год — первый блок «Обзора».
 *  Нажатие или Enter на части кольца или строке — выделить категорию и её операции */
import { useMemo, useState, type KeyboardEvent, type ReactNode } from 'react';
import { CaretDown, Plus } from '@phosphor-icons/react';
import { CaretRight } from '../../ui/dirIcons';
import { categoryMap, fmtMoney, monthDayOf, pctText, periodRange, summarize, type FinanceData } from '../model';
import { centerFont, ringSlices, sliceLabel, type RingSlice } from '../ringModel';
import { openTxSheet, showOps } from './state';
import { useToday } from './common';
import { RateWarning } from './RateWarning';
import { t } from '../../i18n/index';

type Period = 'week' | 'month' | 'year';
type Kind = 'expense' | 'income';
const PERIODS: { id: Period; label: string; sub: string }[] = [
  { id: 'week', label: t('Неделя'), sub: t('за неделю') },
  { id: 'month', label: t('Месяц'), sub: t('за месяц') },
  { id: 'year', label: t('Год'), sub: t('за год') },
];
const PERIOD_KEY = 'sm-fin-ring-period';
const KIND_KEY = 'sm-fin-ring-kind';
/** сколько категорий показывать отдельно; остальные — «Остальное» */
const TOP = 6;
/** сколько строк справа от кольца; остальные — под кнопкой «Все категории» */
const SIDE = 4;

function readPeriod(): Period {
  try {
    const p = localStorage.getItem(PERIOD_KEY);
    return p === 'week' || p === 'year' ? p : 'month';
  } catch {
    return 'month';
  }
}
function readKind(): Kind {
  try {
    return localStorage.getItem(KIND_KEY) === 'income' ? 'income' : 'expense';
  } catch {
    return 'expense';
  }
}
function save(k: string, v: string) {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* без памяти */
  }
}

export function SpendRing({ data }: { data: FinanceData }) {
  const today = useToday();
  const [period, setPeriodState] = useState<Period>(readPeriod);
  const [kind, setKindState] = useState<Kind>(readKind);
  const [sel, setSel] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const setPeriod = (p: Period) => {
    setPeriodState(p);
    setSel(null);
    save(PERIOD_KEY, p);
  };
  const setKind = (k: Kind) => {
    setKindState(k);
    setSel(null);
    save(KIND_KEY, k);
  };
  const main = data.prefs.mainCurrency;
  const md = monthDayOf(data);
  const range = useMemo(() => periodRange(period, today, md), [period, today, md]);
  const income = kind === 'income';
  // slices — части кольца (мелкие слиты в «Остальное»), cats — все категории для списка
  const { slices, cats } = useMemo<{ slices: RingSlice[]; cats: RingSlice[] }>(() => {
    const sum = summarize(data, range);
    const by = income ? sum.incByCat : sum.byCat;
    const map = categoryMap(data);
    const labels = { none: t('Без категории'), rest: t('Остальное') };
    return { slices: ringSlices(by, map, labels, TOP), cats: ringSlices(by, map, labels, Infinity) };
  }, [data, range, income]);
  const total = slices.reduce((a, s) => a + s.value, 0);
  const picked = slices.find((s) => s.id === sel) ?? cats.find((s) => s.id === sel) ?? null;
  /** часть кольца: у мелкой категории из списка — «Остальное» */
  const ringSel = picked ? (slices.find((s) => s.ids.includes(picked.ids[0]))?.id ?? null) : null;
  const label = PERIODS.find((p) => p.id === period)!;
  const money = (v: number) => fmtMoney(v, main, { compact: v >= 1e6 });
  const pick = (id: string) => setSel(sel === id ? null : id);

  const openOps = (s: RingSlice | null) =>
    showOps({ type: kind, period: 'custom', from: range.from, to: range.to, ...(s && s.ids.length === 1 ? { categoryId: s.ids[0] } : {}) });

  const row = (s: RingSlice) => {
    const on = !!picked?.ids.includes(s.id);
    return (
      <button key={s.id} className={`fn-ring-row${on ? ' is-sel' : ''}${picked && !on ? ' is-dim' : ''}`} onClick={() => pick(s.id)} aria-pressed={on}>
        <i style={{ background: s.color }} />
        <span className="fn-ring-name">
          {s.emoji} {s.name}
        </span>
        <span className="fn-ring-pct">{pctText(s.value, total)}</span>
        <b>{money(s.value)}</b>
      </button>
    );
  };

  const centerMain = picked ? money(picked.value) : money(total);
  const pct = picked ? pctText(picked.value, total).slice(0, -1) : '';
  const side = cats.slice(0, SIDE);
  const rest = cats.slice(SIDE);

  return (
    <section className="card fn-panel fn-ring-panel">
      <div className="fn-ring-bar">
        <div className="segmented fn-ring-periods" role="tablist" aria-label={t('Период')}>
          {PERIODS.map((p) => (
            <button key={p.id} role="tab" aria-selected={period === p.id} className={period === p.id ? 'active' : ''} onClick={() => setPeriod(p.id)}>
              {p.label}
            </button>
          ))}
        </div>
        <div className="segmented fn-ring-kind" role="tablist" aria-label={t('Что показывать')}>
          <button role="tab" aria-selected={!income} className={!income ? 'active' : ''} onClick={() => setKind('expense')}>
            {t('Расходы')}
          </button>
          <button role="tab" aria-selected={income} className={income ? 'active' : ''} onClick={() => setKind('income')}>
            {t('Доходы')}
          </button>
        </div>
      </div>
      {total > 0 ? (
        <>
          <div className="fn-ring-body">
            <Ring slices={slices} total={total} sel={ringSel} onPick={pick} label={income ? t('Доходы по категориям') : t('Расходы по категориям')} fmt={money}>
              <small>{picked ? `${picked.emoji} ${picked.name}` : income ? t('Доходы') : t('Расходы')}</small>
              <b style={{ fontSize: centerFont(centerMain) }}>{centerMain}</b>
              <em>{picked ? (income ? t('{pct}% доходов', { pct }) : t('{pct}% расходов', { pct })) : label.sub}</em>
            </Ring>
            <div className="fn-ring-list" role="group" aria-label={t('Категории')}>
              {side.map(row)}
            </div>
          </div>
          {all && rest.length > 0 && (
            <div className="fn-ring-list fn-ring-full" role="group" aria-label={t('Категории')}>
              {rest.map(row)}
            </div>
          )}
          <RateWarning data={data} range={range} />
          <div className="fn-ring-foot">
            {rest.length > 0 && (
              <button className="fn-link small fn-ring-more" onClick={() => setAll(!all)} aria-expanded={all}>
                {all ? t('Скрыть') : t('Все категории ({n})', { n: cats.length })} <CaretDown size={13} weight="bold" className={all ? 'is-up' : ''} />
              </button>
            )}
            <button className="fn-link small fn-ring-ops" onClick={() => openOps(picked)}>
              {picked ? t('Операции: {name}', { name: picked.name }) : income ? t('Все доходы') : t('Все траты')} <CaretRight size={13} weight="bold" />
            </button>
          </div>
        </>
      ) : (
        <div className="fn-ring-body fn-ring-blank">
          {/* кольцо-заготовка: серое, пока за период нет операций */}
          <div className="fn-ring">
            <svg viewBox="0 0 188 188" role="img" aria-label={t('Пока пусто')}>
              <circle cx="94" cy="94" r="78" fill="none" strokeWidth="20" className="fn-ring-ghost" />
            </svg>
            <div className="fn-ring-ctr">
              <small>{income ? t('Доходы') : t('Расходы')}</small>
              <b style={{ fontSize: 20 }}>{fmtMoney(0, main)}</b>
              <em>{label.sub}</em>
            </div>
          </div>
          <div className="fn-ring-hint">
            <p className="small muted fn-m0">{income ? t('Доходов за этот период пока нет — кольцо покажет, откуда приходят деньги.') : t('Трат за этот период пока нет — кольцо покажет, на что уходят деньги.')}</p>
            <button className="btn btn-primary btn-sm" onClick={() => openTxSheet({ preset: { type: kind } })}>
              <Plus size={15} weight="bold" /> {income ? t('Добавить доход') : t('Добавить расход')}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

const SIZE = 188;
const WIDTH = 20;

function Ring({ slices, total, sel, onPick, label, fmt, children }: { slices: RingSlice[]; total: number; sel: string | null; onPick: (id: string) => void; label: string; fmt: (v: number) => string; children: ReactNode }) {
  const r = (SIZE - WIDTH) / 2 - 6;
  const C = 2 * Math.PI * r;
  const gap = slices.length > 1 ? 2.5 : 0;
  // начало каждой части по кругу — накопленная длина предыдущих
  const lens = slices.map((s) => (s.value / total) * C);
  const starts = lens.map((_, i) => lens.slice(0, i).reduce((a, x) => a + x, 0));
  const key = (id: string) => (e: KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onPick(id);
    }
  };
  return (
    <div className="fn-ring">
      <svg viewBox={`0 0 ${SIZE} ${SIZE}`} role="group" aria-label={label}>
        {slices.map((s, i) => {
          const len = lens[i];
          const w = sel === s.id ? WIDTH + 7 : WIDTH;
          const p = pctText(s.value, total).slice(0, -1);
          return (
            <circle
              key={s.id}
              cx={SIZE / 2}
              cy={SIZE / 2}
              r={r}
              fill="none"
              stroke={s.color}
              strokeWidth={w}
              strokeDasharray={`${Math.max(len - gap, 0.6)} ${C}`}
              strokeDashoffset={-starts[i]}
              opacity={sel && sel !== s.id ? 0.3 : 1}
              className="fn-ring-seg"
              tabIndex={0}
              role="button"
              aria-pressed={sel === s.id}
              aria-label={sliceLabel(s, fmt(s.value), p)}
              onClick={() => onPick(s.id)}
              onKeyDown={key(s.id)}
            />
          );
        })}
      </svg>
      <div className="fn-ring-ctr">{children}</div>
    </div>
  );
}
