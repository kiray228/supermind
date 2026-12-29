import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { CalendarDots, PiggyBank, Sparkle, TrendDown, TrendUp } from '@phosphor-icons/react';
import { addDaysYmd, fromYmd } from '../../utils/mapTasks';
import { toast } from '../../store/appStore';
import { AIError } from '../../ai/claude';
import { Segmented } from '../../ui/kit/Segmented';
import { DateField } from '../../ui/kit/date/DateField';
import {
  accountMap,
  addMonthsYmd,
  categoryMap,
  curSymbol,
  daysBetweenYmd,
  daysInMonth,
  fmtMoney,
  monthDayOf,
  monthEnd,
  monthLabel,
  MONTHS_SHORT,
  monthShort,
  monthStart,
  monthTitle,
  pctText,
  periodRange,
  rangeLabel,
  shiftAnchor,
  shiftMonth,
  sortTx,
  summarize,
  type CatKind,
  type FinanceData,
  type PeriodKind,
  type Range,
  type TxType,
} from '../model';
import { runFinanceAi } from '../ai';
import { worthByMonth } from '../worth';
import { IconTile } from '../../ui/icons';
import { ReportAI } from '../../ui/ReportAI';
import { dayTitle, Money, Sheet, Stepper, TxRow, useToday } from './common';
import { DEC, lowerDate, nw, t } from '../../i18n/index';
import { LineChart } from './LineChart';
import { openMore, openTxSheet, showOps } from './state';
import { RateWarning } from './RateWarning';

export function Analytics({ data }: { data: FinanceData }) {
  const today = useToday();
  const [kind, setKind] = useState<PeriodKind>('month');
  const [anchor, setAnchor] = useState(today);
  // месяц — со дня зарплаты, если он выбран
  const md = monthDayOf(data);
  const [custom, setCustom] = useState<Range>({ from: monthStart(today, md), to: today });
  // круг: расходы или доходы по категориям, либо «Оба» — доходы против расходов и итог со знаком
  const [donutKind, setDonutKind] = useState<CatKind | 'both'>('expense');
  const [ai, setAi] = useState(false);
  const main = data.prefs.mainCurrency;
  const range = kind === 'custom' ? { from: custom.from <= custom.to ? custom.from : custom.to, to: custom.to >= custom.from ? custom.to : custom.from } : periodRange(kind, anchor, md);
  const s = useMemo(() => summarize(data, range), [data, range.from, range.to]); // eslint-disable-line react-hooks/exhaustive-deps
  const cats = useMemo(() => categoryMap(data), [data]);

  // дней в периоде (для текущего периода — до сегодняшнего дня)
  const lastDay = range.to > today && range.from <= today ? today : range.to;
  const days = Math.max(1, daysBetweenYmd(range.from, lastDay) + 1);
  const savings = s.income > 0 ? Math.round(((s.income - s.expense) / s.income) * 100) : null;

  const both = donutKind === 'both';
  const net = s.income - s.expense;
  const byCat = donutKind === 'income' ? s.incByCat : s.byCat;
  const total = both ? s.income + s.expense : donutKind === 'expense' ? s.expense : s.income;
  const slices = [...byCat]
    .filter(([, v]) => v > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([id, v]) => {
      const c = id ? cats.get(id) : undefined;
      return { id, v, name: c?.name ?? t('Без категории'), emoji: c?.emoji ?? '❔', color: c?.color ?? '#94a3b8' };
    });
  // «Оба»: два куска — доходы (зелёный) и расходы (цвет столбиков расходов)
  const flows: { id: TxType; v: number; name: string; color: string }[] = [
    { id: 'income', v: s.income, name: t('Доходы'), color: 'var(--ok)' },
    { id: 'expense', v: s.expense, name: t('Расходы'), color: 'var(--accent)' },
  ];
  const empty = both ? total <= 0 : slices.length === 0;

  // «Календарь трат» — всегда обычный месяц, ИИ разбирает тот же месяц, что и бюджет
  const lastSeen = range.to < today ? range.to : today;
  const heatMonth = monthStart(kind === 'month' && md === 1 ? anchor : lastSeen);
  const aiMonth = kind === 'month' ? range.from : monthStart(lastSeen, md);

  return (
    <div className="fn-stack">
      <div className="fn-period">
        <Segmented
          label={t('Период')}
          className="fn-kseg"
          value={kind}
          onChange={setKind}
          options={[
            { value: 'week', label: t('Неделя') },
            { value: 'month', label: t('Месяц') },
            { value: 'year', label: t('Год') },
            { value: 'custom', label: t('Свой') },
          ]}
        />
        {kind === 'custom' ? (
          <div className="fn-grid2 fn-filter-dates">
            <DateField label={t('С')} value={custom.from} max={custom.to} onChange={(v) => v && setCustom({ ...custom, from: v })} />
            <DateField label={t('По')} value={custom.to} min={custom.from} onChange={(v) => v && setCustom({ ...custom, to: v })} />
          </div>
        ) : (
          <Stepper
            label={rangeLabel(kind, range)}
            onPrev={() => setAnchor(shiftAnchor(kind, anchor, -1, md))}
            onNext={() => setAnchor(shiftAnchor(kind, anchor, 1, md))}
            onLabel={range.from <= today && today <= range.to ? undefined : () => setAnchor(today)}
          />
        )}
      </div>
      <RateWarning data={data} range={range} />

      <div className="card fn-stats">
        <Stat icon={<TrendDown size={15} weight="bold" />} label={t('Расходы')} tone="expense" value={fmtMoney(s.expense, main, { compact: true })} />
        <Stat icon={<TrendUp size={15} weight="bold" />} label={t('Доходы')} tone="income" value={fmtMoney(s.income, main, { compact: true })} />
        <Stat icon={<CalendarDots size={15} weight="bold" />} label={t('В среднем в день')} value={fmtMoney(s.expense / days, main, { compact: true })} />
        <Stat
          icon={<PiggyBank size={15} weight="bold" />}
          label={t('Норма сбережений')}
          tone={savings !== null && savings < 0 ? 'expense' : undefined}
          value={savings === null ? '—' : savings < -100 ? '< −100%' : `${savings < 0 ? '−' : ''}${Math.abs(savings)}%`}
        />
      </div>

      <section className="card fn-panel">
        <div className="fn-panel-head">
          <h3>{t('По категориям')}</h3>
          <div className="segmented fn-seg-sm">
            <button className={donutKind === 'expense' ? 'active' : ''} onClick={() => setDonutKind('expense')}>
              {t('Расходы')}
            </button>
            <button className={donutKind === 'income' ? 'active' : ''} onClick={() => setDonutKind('income')}>
              {t('Доходы')}
            </button>
            <button className={both ? 'active' : ''} onClick={() => setDonutKind('both')}>
              {t('Оба')}
            </button>
          </div>
        </div>
        {empty ? (
          <p className="small muted fn-m0">
            {both ? t('За этот период операций нет.') : donutKind === 'expense' ? t('За этот период расходов нет.') : t('За этот период доходов нет.')}
          </p>
        ) : both ? (
          <div className="fn-donut-wrap">
            <Donut
              slices={flows.filter((x) => x.v > 0)}
              total={total}
              cur={main}
              label={t('Доходы и расходы')}
              center={
                <>
                  <span className="tiny faint">{t('Итого')}</span>
                  <b className={net < 0 ? 'fn-neg' : net > 0 ? 'fn-pos' : undefined}>{fmtMoney(net, main, { sign: true, compact: true })}</b>
                </>
              }
            />
            <div className="fn-top-cats">
              {flows.map((x) => (
                <button key={x.id} className="fn-top-cat" onClick={() => showOps({ type: x.id, period: 'custom', from: range.from, to: range.to })}>
                  <span className="fn-dot" style={{ background: x.color }} />
                  <span className="grow ellipsis">{x.name}</span>
                  <Money v={x.v} cur={main} className="small" />
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="fn-donut-wrap">
            <Donut slices={slices} total={total} cur={main} label={donutKind === 'expense' ? t('Расходы по категориям') : t('Доходы по категориям')} />
            <div className="fn-top-cats">
              {slices.slice(0, 8).map((x) => (
                <button key={x.id || '-'} className="fn-top-cat" onClick={() => showOps({ type: donutKind, categoryId: x.id || '-', period: 'custom', from: range.from, to: range.to })}>
                  <span className="fn-dot" style={{ background: x.color }} />
                  <span>{x.emoji}</span>
                  <span className="grow ellipsis">{x.name}</span>
                  <span className="tiny faint">{pctText(x.v, total)}</span>
                  <Money v={x.v} cur={main} className="small" />
                </button>
              ))}
            </div>
          </div>
        )}
      </section>

      <MonthBars data={data} endMonth={monthStart(range.to, md)} />

      <Worth data={data} today={today} end={range.to} />

      <Heatmap data={data} initial={heatMonth} key={heatMonth} />

      <section className="card fn-panel fn-ai-card">
        <div className="row">
          <IconTile icon={Sparkle} section="assistant" size="sm" />
          <span className="grow fn-ai-card-text">
            <span className="fn-ai-card-title">{t('ИИ-разбор месяца')}</span>
            <span className="fn-ai-card-sub">{t('ИИ разберёт траты за {month} и подскажет, где сэкономить.', { month: lowerDate(monthLabel(aiMonth, md)) })}</span>
          </span>
          <button className="btn btn-sm btn-tinted" onClick={() => setAi(true)}>
            {t('Разобрать@@finance')}
          </button>
        </div>
      </section>
      {ai && <AiSheet data={data} month={heatMonth} onClose={() => setAi(false)} />}
    </div>
  );
}

function Stat({ icon, label, value, tone }: { icon: ReactNode; label: string; value: string; tone?: 'income' | 'expense' }) {
  return (
    <div className={'fn-stat' + (tone ? ` is-${tone}` : '')}>
      <span className="fn-stat-label">
        <span className="fn-stat-ic">{icon}</span>
        {label}
      </span>
      <span className="fn-stat-val">{value}</span>
    </div>
  );
}

// ---------- Кольцевая диаграмма ----------

function Donut({
  slices,
  total,
  cur,
  label,
  center,
}: {
  slices: { id: string; v: number; color: string; name: string }[];
  total: number;
  cur: string;
  label: string;
  /** подпись в середине; по умолчанию — «Всего» и сумма */
  center?: ReactNode;
}) {
  const R = 70;
  const C = 2 * Math.PI * R;
  // мелкие категории — в «Остальное»
  const top = slices.slice(0, 9);
  const rest = slices.slice(9).reduce((a, x) => a + x.v, 0);
  const parts = rest > 0 ? [...top, { id: 'rest', v: rest, color: '#94a3b8', name: t('Остальное') }] : top;
  const gap = parts.length > 1 ? 2 : 0;
  let off = 0;
  return (
    <div className="fn-donut">
      <svg viewBox="0 0 180 180" role="img" aria-label={label}>
        <circle cx="90" cy="90" r={R} className="fn-donut-bg" />
        {parts.map((p) => {
          const len = (p.v / total) * C;
          const seg = (
            <circle
              key={p.id || '-'}
              cx="90"
              cy="90"
              r={R}
              className="fn-donut-seg"
              style={{ stroke: p.color }}
              strokeDasharray={`${Math.max(0.5, len - gap)} ${C}`}
              strokeDashoffset={-off}
              transform="rotate(-90 90 90)"
            >
              <title>{`${p.name}: ${fmtMoney(p.v, cur)}`}</title>
            </circle>
          );
          off += len;
          return seg;
        })}
      </svg>
      <div className="fn-donut-center">
        {center ?? (
          <>
            <span className="tiny faint">{t('Всего')}</span>
            <b>{fmtMoney(total, cur, { compact: true })}</b>
          </>
        )}
      </div>
    </div>
  );
}

// ---------- Доходы и расходы по месяцам ----------

function MonthBars({ data, endMonth }: { data: FinanceData; endMonth: string }) {
  const [n, setN] = useState(6);
  const main = data.prefs.mainCurrency;
  const md = monthDayOf(data);
  const months = useMemo(() => {
    const out: { m: string; inc: number; exp: number }[] = [];
    for (let i = n - 1; i >= 0; i--) {
      const m = shiftMonth(endMonth, -i, md);
      const s = summarize(data, { from: m, to: monthEnd(m, md) });
      out.push({ m, inc: s.income, exp: s.expense });
    }
    return out;
  }, [data, endMonth, n, md]);
  const max = Math.max(1, ...months.flatMap((x) => [x.inc, x.exp]));
  const W = 600, H = 190, top = 10, bottom = 24;
  const colW = W / months.length;
  const bw = Math.min(22, colW / 3);
  const h = (v: number) => ((H - top - bottom) * v) / max;
  const avgExp = months.reduce((a, x) => a + x.exp, 0) / months.length;

  return (
    <section className="card fn-panel">
      <div className="fn-panel-head">
        <h3>{t('Доходы и расходы')}</h3>
        <div className="segmented fn-seg-sm">
          <button className={n === 6 ? 'active' : ''} onClick={() => setN(6)}>
            {t('6 мес')}
          </button>
          <button className={n === 12 ? 'active' : ''} onClick={() => setN(12)}>
            {t('12 мес')}
          </button>
        </div>
      </div>
      <svg className="fn-bars" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={t('Доходы и расходы по месяцам')}>
        {[0.25, 0.5, 0.75, 1].map((f) => (
          <line key={f} x1="0" x2={W} y1={H - bottom - (H - top - bottom) * f} y2={H - bottom - (H - top - bottom) * f} className="fn-grid" />
        ))}
        <line x1="0" x2={W} y1={H - bottom} y2={H - bottom} className="fn-axis" />
        {months.map((x, i) => {
          const cx = colW * i + colW / 2;
          return (
            <g key={x.m}>
              <rect x={cx - bw - 1} y={H - bottom - h(x.inc)} width={bw} height={h(x.inc)} rx="4" ry="4" className="fn-bar-inc">
                <title>{t('{month}: доходы {amount}', { month: monthLabel(x.m, md), amount: fmtMoney(x.inc, main) })}</title>
              </rect>
              <rect x={cx + 1} y={H - bottom - h(x.exp)} width={bw} height={h(x.exp)} rx="4" ry="4" className="fn-bar-exp">
                <title>{t('{month}: расходы {amount}', { month: monthLabel(x.m, md), amount: fmtMoney(x.exp, main) })}</title>
              </rect>
            </g>
          );
        })}
      </svg>
      <div className="fn-bars-labels" style={{ gridTemplateColumns: `repeat(${months.length}, 1fr)` }}>
        {months.map((x) => (
          <span key={x.m}>{monthShort(x.m, md)}</span>
        ))}
      </div>
      <div className="row tiny muted fn-legend">
        <span className="fn-dot fn-dot-inc" /> {t('Доходы')}
        <span className="fn-dot fn-dot-exp" /> {t('Расходы')}
        <span className="grow" />
        <span>{t('В среднем расходы: {amount}/мес', { amount: fmtMoney(avgExp, main, { compact: true }) })}</span>
      </div>
    </section>
  );
}

// ---------- Всего на счетах по месяцам ----------

function Worth({ data, today, end }: { data: FinanceData; today: string; end: string }) {
  const [n, setN] = useState(12);
  const [sel, setSel] = useState<number | null>(null);
  const main = data.prefs.mainCurrency;
  // 7 точек — это 6 месяцев перемен: видно, с чего начали
  const { points, missing } = useMemo(() => worthByMonth(data, today, n + 1, end), [data, today, n, end]);
  if (missing.length)
    return (
      <section className="card fn-panel">
        <div className="fn-panel-head">
          <h3>{t('Всего на счетах')}</h3>
        </div>
        <button className="fn-link small fn-self-start" onClick={() => openMore('settings')}>
          {t('Укажите курсы валют, чтобы видеть общий итог в {cur}', { cur: curSymbol(main) })}
        </button>
      </section>
    );
  // один месяц — ещё не график
  if (points.length < 2) return null;
  const last = points.length - 1;
  const i = Math.min(sel ?? last, last);
  const p = points[i];
  const prev = sel === null ? points[0] : points[i - 1];
  const diff = prev ? p.v - prev.v : 0;
  const months = sel === null ? last : 1;
  const step = points.length > 8 ? 2 : 1;
  return (
    <section className="card fn-panel">
      <div className="fn-panel-head">
        <h3>{t('Всего на счетах')}</h3>
        <div className="segmented fn-seg-sm">
          <button className={n === 6 ? 'active' : ''} onClick={() => (setN(6), setSel(null))}>
            {t('6 мес')}
          </button>
          <button className={n === 12 ? 'active' : ''} onClick={() => (setN(12), setSel(null))}>
            {t('12 мес')}
          </button>
        </div>
      </div>
      <div className="fn-worth-row" aria-live="polite">
        <span className="fn-worth-big">{fmtMoney(p.v, main, { compact: Math.abs(p.v) >= 1e9 })}</span>
        <span>{monthTitle(`${p.month}-01`)}</span>
        {prev && (
          <span className={diff > 0 ? 'fn-pos' : diff < 0 ? 'fn-neg' : undefined}>
            {t('{amount} за {months}', { amount: fmtMoney(diff, main, { sign: true, compact: true }), months: nw(months, 'месяц', 'месяца', 'месяцев') })}
          </span>
        )}
      </div>
      <LineChart
        points={points.map((x) => ({ id: x.month, v: x.v }))}
        height={164}
        zero={points[0].v < points[last].v * 0.5}
        sel={sel}
        onSel={setSel}
        axis={points.map((x, k) => ({ i: k, text: MONTHS_SHORT[Number(x.month.slice(5)) - 1] })).filter((_, k) => (last - k) % step === 0)}
        label={t('Всего на счетах по месяцам: {list}', { list: points.map((x) => `${monthTitle(`${x.month}-01`)} — ${fmtMoney(x.v, main, { compact: true })}`).join(', ') })}
      />
      {data.accounts.some((a) => a.currency !== main) && <p className="tiny faint fn-m0">{t('Другие валюты — по нынешнему курсу')}</p>}
    </section>
  );
}

// ---------- Календарь трат ----------

function Heatmap({ data, initial }: { data: FinanceData; initial: string }) {
  const today = useToday();
  const [month, setMonth] = useState(initial);
  const [day, setDay] = useState<string | null>(null);
  const main = data.prefs.mainCurrency;
  const s = useMemo(() => summarize(data, { from: month, to: monthEnd(month) }), [data, month]);
  const max = Math.max(1, ...s.byDay.values());
  const lead = (fromYmd(month).getDay() + 6) % 7;
  const dim = daysInMonth(month);
  const cells: (string | null)[] = [...Array<null>(lead).fill(null), ...Array.from({ length: dim }, (_, i) => addDaysYmd(month, i))];

  return (
    <section className="card fn-panel">
      <div className="fn-panel-head">
        <h3>{t('Календарь трат')}</h3>
        <Stepper label={monthTitle(month)} onPrev={() => setMonth(addMonthsYmd(month, -1))} onNext={() => setMonth(addMonthsYmd(month, 1))} />
      </div>
      <div className="fn-heat">
        {[t('Пн'), t('Вт'), t('Ср'), t('Чт'), t('Пт'), t('Сб'), t('Вс')].map((w) => (
          <span key={w} className="fn-heat-wd">
            {w}
          </span>
        ))}
        {cells.map((d, i) => {
          if (!d) return <span key={'e' + i} />;
          const v = s.byDay.get(d) ?? 0;
          const pct = v > 0 ? Math.round(12 + (v / max) * 78) : 0;
          return (
            <button
              key={d}
              className={'fn-heat-cell' + (d === today ? ' is-today' : '') + (pct > 55 ? ' is-strong' : '') + (d > today ? ' is-future' : '')}
              style={{ '--p': `${pct}%` } as CSSProperties}
              onClick={() => setDay(d)}
              title={v ? fmtMoney(v, main) : t('Нет трат')}
            >
              <span className="fn-heat-n">{Number(d.slice(8))}</span>
              {v > 0 && <span className="fn-heat-v">{shortNum(v)}</span>}
            </button>
          );
        })}
      </div>
      <div className="tiny faint">{t('Всего за месяц: {amount} · нажмите на день, чтобы увидеть операции', { amount: fmtMoney(s.expense, main) })}</div>
      {day && <DaySheet data={data} day={day} onClose={() => setDay(null)} />}
    </section>
  );
}

/** Коротко для ячейки календаря: 850 / 12к / 1,2м */
function shortNum(v: number): string {
  const dec = (x: number) => String(x).replace('.', DEC);
  if (v >= 1e6) return t('{n}м@@million', { n: dec(Math.round(v / 1e5) / 10) });
  if (v >= 1000) return t('{n}к', { n: dec(v >= 1e4 ? Math.round(v / 1000) : Math.round(v / 100) / 10) });
  return String(Math.round(v));
}

function DaySheet({ data, day, onClose }: { data: FinanceData; day: string; onClose: () => void }) {
  const accs = useMemo(() => accountMap(data), [data]);
  const cats = useMemo(() => categoryMap(data), [data]);
  const list = data.transactions.filter((t) => t.date === day).sort(sortTx);
  const s = summarize(data, { from: day, to: day });
  const main = data.prefs.mainCurrency;
  return (
    <Sheet title={dayTitle(day)} onClose={onClose} width={520} primary={{ label: t('Добавить операцию'), onClick: () => openTxSheet({ preset: { date: day } }) }}>
      <div className="row small fn-day-sum">
        {s.expense > 0 && <span className="fn-neg">{t('Расходы: {amount}', { amount: fmtMoney(s.expense, main) })}</span>}
        {s.income > 0 && <span className="fn-pos">{t('Доходы: {amount}', { amount: fmtMoney(s.income, main) })}</span>}
      </div>
      {list.length ? (
        <div className="fn-list">
          {list.map((t) => (
            <TxRow key={t.id} tx={t} accs={accs} cats={cats} onClick={() => openTxSheet({ tx: t })} />
          ))}
        </div>
      ) : (
        <p className="muted">{t('В этот день операций нет.')}</p>
      )}
    </Sheet>
  );
}

// ---------- ИИ-разбор ----------

function AiSheet({ data, month, onClose }: { data: FinanceData; month: string; onClose: () => void }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(true);
  const ctl = useRef<AbortController | null>(null);
  const dataRef = useRef(data);

  useEffect(() => {
    const c = new AbortController();
    ctl.current = c;
    runFinanceAi(dataRef.current, month, setText, c.signal)
      .then(() => setBusy(false))
      .catch((e) => {
        setBusy(false);
        if (c.signal.aborted) return;
        toast(e instanceof AIError ? e.message : t('Не удалось получить ответ ИИ'));
        onClose();
      });
    return () => c.abort();
  }, [month]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Sheet
      title={t('ИИ-разбор: {month}', { month: monthLabel(month, monthDayOf(data)) })}
      onClose={onClose}
      className="fn-ai-sheet"
      width={560}
      size="tall"
      primary={busy ? undefined : { label: t('Готово'), onClick: onClose }}
      secondary={busy ? { label: t('Остановить'), onClick: () => ctl.current?.abort() } : undefined}
    >
      {!text && busy && <p className="muted">{t('ИИ анализирует ваши траты…')}</p>}
      <div className="fn-ai-text copyable">{renderMd(text)}</div>
      {!busy && text && <ReportAI text={text} where="Финансы · ИИ-разбор" />}
    </Sheet>
  );
}

function inline(s: string): ReactNode[] {
  return s.split(/\*\*(.+?)\*\*/g).map((p, i) => (i % 2 ? <b key={i}>{p}</b> : p));
}

function renderMd(text: string): ReactNode[] {
  return text.split('\n').map((line, i) => {
    const t = line.trim();
    if (!t) return <div key={i} className="fn-ai-gap" />;
    const h = t.match(/^#{1,4}\s+(.*)$/);
    if (h) return <h4 key={i}>{inline(h[1])}</h4>;
    const li = t.match(/^(?:[-*•]|\d+[.)])\s+(.*)$/);
    if (li) return <div key={i} className="fn-ai-li">{inline(li[1])}</div>;
    return <p key={i}>{inline(t)}</p>;
  });
}
