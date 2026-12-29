import { useEffect, useMemo, useRef, useState, useDeferredValue } from 'react';
import { DownloadSimple, FileArrowUp, FunnelSimple, MagnifyingGlass, Plus, Receipt, X } from '@phosphor-icons/react';
import { todayYmd } from '../../utils/mapTasks';
import { downloadText } from '../../io/download';
import { toast } from '../../store/appStore';
import {
  accountMap,
  categoryMap,
  fmtMoney,
  monthDayOf,
  periodRange,
  r2,
  shiftMonth,
  sortedAccounts,
  sortedCategories,
  sortTx,
  txMain,
  type FinanceData,
  type Range,
  type Transaction,
} from '../model';
import { exportCsv } from '../csv';
import { ListMotion } from '../../ui/motion/ListMotion';
import { dayTitle, Sheet, TxRow } from './common';
import { ImportCsvSheet } from './ImportCsv';
import { IconTile } from '../../ui/icons';
import { Choice } from '../../ui/kit/Choice';
import { Segmented } from '../../ui/kit/Segmented';
import { DateField } from '../../ui/kit/date/DateField';
import { DEFAULT_FILTER, openTxSheet, setFilter, useFinUi, type OpsFilter } from './state';
import { t, nw } from '../../i18n/index';

const PAGE = 150;

const types: { value: OpsFilter['type']; label: string }[] = [
  { value: 'all', label: t('Все') },
  { value: 'expense', label: t('Расходы') },
  { value: 'income', label: t('Доходы') },
  { value: 'transfer', label: t('Переводы') },
];

/** day — с какого числа месяц (monthDayOf) */
export function filterRange(f: OpsFilter, day = 1, today = todayYmd()): Range | null {
  switch (f.period) {
    case 'month':
      return periodRange('month', today, day);
    case 'prev':
      return periodRange('month', shiftMonth(today, -1, day), day);
    case 'year':
      return { from: today.slice(0, 4) + '-01-01', to: today.slice(0, 4) + '-12-31' };
    case 'custom':
      return { from: f.from || '0000-01-01', to: f.to || '9999-12-31' };
    default:
      return null;
  }
}

export function applyFilter(d: FinanceData, f: OpsFilter): Transaction[] {
  const r = filterRange(f, monthDayOf(d));
  const q = f.q.trim().toLowerCase();
  // сумму ищут и так, как она написана на экране: «1 500», «12,5»
  const sum = /^[\d\s.,]+$/.test(q) ? q.replace(/\s/g, '').replace(',', '.') : '';
  const cats = categoryMap(d);
  const accs = accountMap(d);
  return d.transactions
    .filter((t) => {
      if (f.type !== 'all' && t.type !== f.type) return false;
      if (f.accountId && t.accountId !== f.accountId && t.toAccountId !== f.accountId) return false;
      if (f.categoryId && (f.categoryId === '-' ? !!t.categoryId || t.type === 'transfer' : t.categoryId !== f.categoryId)) return false;
      if (r && (t.date < r.from || t.date > r.to)) return false;
      if (q) {
        const hay = [t.note, t.categoryId ? cats.get(t.categoryId)?.name : '', accs.get(t.accountId)?.name, t.toAccountId ? accs.get(t.toAccountId)?.name : '', t.tags.join(' '), String(t.amount)].join(' ').toLowerCase();
        if (!hay.includes(q) && !(sum && String(t.amount).includes(sum))) return false;
      }
      return true;
    })
    .sort(sortTx);
}

export function Operations({ data }: { data: FinanceData }) {
  const f = useFinUi((s) => s.filter);
  const [limit, setLimit] = useState(PAGE);
  const root = useRef<HTMLDivElement>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [importing, setImporting] = useState(false);
  const accs = useMemo(() => accountMap(data), [data]);
  const cats = useMemo(() => categoryMap(data), [data]);
  // поиск по десяткам тысяч операций — с отложенным текстом: ввод не подтормаживает
  const deferredF = useDeferredValue(f);
  const list = useMemo(() => applyFilter(data, deferredF), [data, deferredF]);
  const main = data.prefs.mainCurrency;

  const totals = useMemo(() => {
    let inc = 0, exp = 0;
    for (const t of list) {
      if (t.type === 'income') inc += txMain(data, t, accs);
      else if (t.type === 'expense') exp += txMain(data, t, accs);
    }
    return { inc: r2(inc), exp: r2(exp) };
  }, [list, data, accs]);

  const groups = useMemo(() => {
    const out: { date: string; items: Transaction[]; inc: number; exp: number }[] = [];
    for (const t of list.slice(0, limit)) {
      let g = out[out.length - 1];
      if (!g || g.date !== t.date) out.push((g = { date: t.date, items: [], inc: 0, exp: 0 }));
      g.items.push(t);
      if (t.type === 'income') g.inc += txMain(data, t, accs);
      else if (t.type === 'expense') g.exp += txMain(data, t, accs);
    }
    return out;
  }, [list, limit, data, accs]);

  const filtered = JSON.stringify({ ...f, q: '' }) !== JSON.stringify({ ...DEFAULT_FILTER, q: '' });
  // счёт, категория и период — в окне «Фильтры», на экране только их число
  const nFilters = (f.accountId ? 1 : 0) + (f.categoryId ? 1 : 0) + (f.period !== 'all' ? 1 : 0);

  const exportList = () => {
    if (!list.length) return toast(t('Нет операций для выгрузки'));
    void downloadText(exportCsv(data, list), t('Финансы {date}.csv', { date: todayYmd() }), 'text/csv').catch(() => toast(t('Не удалось сохранить файл')));
  };

  // записей нет совсем: искать и отбирать нечего
  if (!data.transactions.length)
    return (
      <div className="empty fn-debt-empty">
        <IconTile icon={Receipt} tone="green" size="lg" />
        <div className="bold">{t('Операции')}</div>
        <div>{t('Операций пока нет. Нажмите «+», чтобы добавить первый расход или доход.')}</div>
        <div className="row fn-debt-empty-actions">
          <button className="btn btn-tinted" onClick={() => openTxSheet()}>
            <Plus size={16} weight="bold" /> {t('Добавить')}
          </button>
          <button className="btn btn-tinted" onClick={() => setImporting(true)}>
            <FileArrowUp size={16} weight="bold" /> {t('Импорт из CSV')}
          </button>
        </div>
        {importing && <ImportCsvSheet data={data} onClose={() => setImporting(false)} />}
      </div>
    );

  return (
    <div className="fn-stack fn-ops" ref={root}>
      <ListMotion root={root} scope={JSON.stringify([f, limit])} />
      <div className="fn-ops-bar">
        <div className="fn-search">
          <MagnifyingGlass size={16} />
          <input className="input" placeholder={t('Поиск по операциям')} value={f.q} onChange={(e) => setFilter({ q: e.target.value })} />
          {f.q && (
            <button className="fn-search-x" onClick={() => setFilter({ q: '' })} aria-label={t('Очистить')}>
              <X size={15} />
            </button>
          )}
        </div>
        <button className="icon-btn" onClick={exportList} title={t('Выгрузить в CSV')} aria-label={t('Выгрузить в CSV')}>
          <DownloadSimple />
        </button>
      </div>
      <Segmented
        label={t('Тип операций')}
        className={'fn-kseg' + (types.some((x) => x.label.length > 9) ? ' is-long' : '')}
        value={f.type}
        onChange={(v) => setFilter({ type: v })}
        options={types}
      />
      <div className="fn-ops-sum small">
        <button className={'chip fn-filter-chip' + (nFilters ? ' active' : '')} onClick={() => setFiltersOpen(true)}>
          <FunnelSimple size={15} weight={nFilters ? 'fill' : 'bold'} />
          {t('Фильтры')}{nFilters ? ` (${nFilters})` : ''}
        </button>
        <span className="muted">
          {nw(list.length, 'операция', 'операции', 'операций')}
        </span>
        {totals.inc > 0 && <span className="fn-pos">+{fmtMoney(totals.inc, main)}</span>}
        {totals.exp > 0 && <span className="fn-neg">−{fmtMoney(totals.exp, main)}</span>}
        <span className="grow" />
        {(filtered || f.q) && (
          <button className="fn-link small" onClick={() => useFinUi.setState({ filter: DEFAULT_FILTER })}>
            {t('Сбросить')}
          </button>
        )}
      </div>
      {filtersOpen && <FiltersSheet data={data} f={f} onClose={() => setFiltersOpen(false)} />}

      {!list.length ? (
        <div className="empty">{t('Ничего не найдено')}</div>
      ) : (
        groups.map((g) => (
          <section key={g.date} className="fn-day" data-lm="" data-flip={g.date}>
            <div className="fn-day-head">
              <span className="grow">{dayTitle(g.date)}</span>
              {g.inc > 0 && <span className="fn-pos">+{fmtMoney(g.inc, main)}</span>}
              {g.exp > 0 && <span className="muted">−{fmtMoney(g.exp, main)}</span>}
            </div>
            <div className="card fn-list fn-day-list" data-lm="box">
              {g.items.map((t) => (
                <TxRow key={t.id} tx={t} accs={accs} cats={cats} onClick={() => openTxSheet({ tx: t })} />
              ))}
            </div>
          </section>
        ))
      )}
      {list.length > limit && (
        <button className="btn fn-more-btn" onClick={() => setLimit(limit + PAGE)}>
          {t('Показать ещё')}
        </button>
      )}
    </div>
  );
}

/** Окно фильтров: счёт, категория, период — применяются сразу */
function FiltersSheet({ data, f, onClose }: { data: FinanceData; f: OpsFilter; onClose: () => void }) {
  const catOptions = [...sortedCategories(data, 'expense'), ...sortedCategories(data, 'income')];
  const today = todayYmd();
  // «Свой период…» добавляет поля дат ниже — на маленьком экране они уходят под низ окна: показать их
  const datesRef = useRef<HTMLDivElement>(null);
  const wasCustom = useRef(f.period === 'custom');
  useEffect(() => {
    const now = f.period === 'custom';
    if (now && !wasCustom.current) datesRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    wasCustom.current = now;
  }, [f.period]);
  return (
    <Sheet
      title={t('Фильтры')}
      onClose={onClose}
      className="fn-filter-sheet"
      width={460}
      primary={{ label: t('Готово'), onClick: onClose }}
      secondary={{ label: t('Сбросить'), onClick: () => setFilter({ accountId: '', categoryId: '', period: 'all', from: '', to: '' }) }}
    >
      <div className="fn-form-stack">
        <Choice
          label={t('Счёт')}
          value={f.accountId}
          onChange={(v) => setFilter({ accountId: v })}
          options={[{ value: '', label: t('Все счета') }, ...sortedAccounts(data, true).map((a) => ({ value: a.id, label: `${a.emoji} ${a.name}` }))]}
        />
        <Choice
          label={t('Категория')}
          value={f.categoryId}
          onChange={(v) => setFilter({ categoryId: v })}
          options={[
            { value: '', label: t('Все категории') },
            { value: '-', label: t('Без категории') },
            ...catOptions.map((c) => ({ value: c.id, label: `${c.emoji} ${c.name}`, hint: c.kind === 'income' ? t('доход') : undefined })),
          ]}
        />
        <Choice
          label={t('Период')}
          value={f.period}
          inline
          onChange={(v) => setFilter({ period: v })}
          options={[
            { value: 'all', label: t('За всё время') },
            { value: 'month', label: t('Этот месяц') },
            { value: 'prev', label: t('Прошлый месяц') },
            { value: 'year', label: t('Этот год') },
            { value: 'custom', label: t('Свой период…') },
          ]}
        />
        {f.period === 'custom' && (
          <div ref={datesRef} className="fn-form-stack">
            <DateField label={t('С')} value={f.from || undefined} onChange={(v) => setFilter({ from: v ?? '' })} optional max={f.to || undefined} placeholder={t('С начала')} />
            <DateField label={t('По')} value={f.to || undefined} onChange={(v) => setFilter({ to: v ?? '' })} optional min={f.from || undefined} max={today} placeholder={t('По сегодня')} />
          </div>
        )}
      </div>
    </Sheet>
  );
}
