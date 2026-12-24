/**
 * Привычки «бросить» и годовая картина привычки: строки и карточки, цифры карточки, поля редактора,
 * годовая тепловая карта, проценты по месяцам и «сила» с графиком.
 */
import { useLayoutEffect, useMemo, useRef } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { Flag, HeartCrack, Leaf, PiggyBank, Trophy, Zap } from 'lucide-react';
import { HeartBreak, Leaf as LeafIcon, PencilSimpleLine } from '@phosphor-icons/react';
import type { Habit, PlannerData } from '../types';
import { fromYmd } from '../utils/mapTasks';
import { fmtMoney } from '../finance/model';
import { fmtDate } from '../i18n/dates';
import { t } from '../i18n/index';
import { heatmap, WD_SHORT_BY_DAY, WEEK_ORDER } from './model';
import { QUIT_MILESTONES, quitHeat, quitStats, slipOn } from './quit';
import { dayLong, quitDaysText, quitMeta, quitNextText } from './quitText';
import { habitStrength, monthlyRates, strengthSeries } from './stats';
import { NoteLine } from './sheetParts';
import { dayNoteOf } from './dayNotes';
import './quit.css';

type Days = PlannerData['days'];

// ---------- Строка в Ежедневнике ----------

export function QuitRow({
  h,
  days,
  date,
  today,
  cur,
  onSlip,
  onOpen,
}: {
  h: Habit;
  days: Days;
  date: string;
  today: string;
  cur: string | null;
  /** круглая кнопка «Срыв» */
  onSlip: () => void;
  onOpen: () => void;
}) {
  const s = quitStats(days, h, today);
  const slipped = slipOn(days[date], h);
  return (
    <div className={`pl-habit hq-row${slipped ? ' slipped' : ''}`} style={{ '--hc': h.color } as CSSProperties}>
      <button className="pl-habit-toggle hq-slip" onClick={onSlip} aria-pressed={slipped} aria-label={slipped ? t('{name}: снять срыв', { name: h.name }) : t('{name}: отметить срыв', { name: h.name })} title={slipped ? t('Срыв отмечен — нажмите, чтобы убрать') : t('Срыв')}>
        <HeartCrack size={19} />
      </button>
      <button className="grow pl-habit-body" onClick={onOpen} title={t('Статистика и настройки')}>
        <span className="pl-habit-name ellipsis">
          {h.icon ? `${h.icon} ` : ''}
          {h.name}
        </span>
        <span className="pl-habit-meta ellipsis">{(slipped ? [t('срыв в этот день')] : quitMeta(s, cur)).join(' · ')}</span>
        <NoteLine note={h.note} />
      </button>
      <span className={`hq-days${s.days > 0 ? ' active' : ''}`} title={quitDaysText(s.days)}>
        <Leaf size={14} />
        {s.days}
        <small>{t('дн.')}</small>
      </span>
    </div>
  );
}

// ---------- Карточка на странице «Привычки» ----------

export function QuitCard({
  h,
  days,
  date,
  today,
  cur,
  onSlip,
  onNote,
  onOpen,
}: {
  h: Habit;
  days: Days;
  date: string;
  today: string;
  cur: string | null;
  onSlip: () => void;
  /** что было в этот день: «тянуло после обеда» */
  onNote: () => void;
  onOpen: () => void;
}) {
  const s = quitStats(days, h, today);
  const slipped = slipOn(days[date], h);
  const note = dayNoteOf(days[date], h.id);
  return (
    <div className={`hp-card hq-card${slipped ? ' slipped' : ''}`} style={{ '--hc': h.color } as CSSProperties}>
      <button className="hp-card-main" onClick={onOpen} aria-label={t('{name}: статистика и настройки', { name: h.name })}>
        <span className="hp-tile" aria-hidden>
          {h.icon ?? '🚫'}
        </span>
        <span className="hp-card-body">
          <span className="hp-name">{h.name}</span>
          <span className="hp-meta">
            {slipped ? (
              <span className="hq-slip-note">{t('срыв в этот день')}</span>
            ) : (
              <>
                <span className="hq-big">
                  <LeafIcon size={15} weight="fill" />
                  {quitDaysText(s.days)}
                </span>
                {quitMeta(s, cur).map((m) => (
                  <span key={m} className="hp-meta-item">
                    {m}
                  </span>
                ))}
              </>
            )}
          </span>
          {note ? (
            <span className="hp-written">
              <PencilSimpleLine size={14} aria-hidden="true" />
              <span>{note}</span>
            </span>
          ) : (
            <NoteLine note={h.note} />
          )}
        </span>
      </button>
      {(slipped || note) && (
        <button className="hp-write" onClick={onNote} aria-label={note ? t('{name}: изменить запись', { name: h.name }) : t('{name}: записать пару слов', { name: h.name })} title={t('Записать@@habit')}>
          <PencilSimpleLine size={19} />
        </button>
      )}
      <button className="hp-check hq-check" onClick={onSlip} aria-pressed={slipped} aria-label={slipped ? t('{name}: снять срыв', { name: h.name }) : t('{name}: отметить срыв', { name: h.name })} title={slipped ? t('Срыв отмечен — нажмите, чтобы убрать') : t('Срыв')}>
        <HeartBreak size={27} weight="bold" className="hq-check-ic" />
      </button>
    </div>
  );
}

// ---------- Цифры карточки привычки «бросить» ----------

export function QuitStatsBlock({ h, days, today, cur }: { h: Habit; days: Days; today: string; cur: string | null }) {
  const s = quitStats(days, h, today);
  const prev = [...QUIT_MILESTONES].reverse().find((m) => m <= s.days) ?? 0;
  const pct = s.next.at > prev ? Math.round(((s.days - prev) / (s.next.at - prev)) * 100) : 0;
  return (
    <>
      <div className="hb-stats">
        <Stat icon={<Leaf size={16} className="hb-stat-ic ok" />} value={s.days} label={t('дн. без срыва')} />
        <Stat icon={<Trophy size={16} className="hb-stat-ic gold" />} value={s.record} label={t('рекорд')} />
        <Stat icon={<HeartCrack size={16} className="hb-stat-ic hq-ic-slip" />} value={s.slips} label={t('срывов')} />
        <Stat icon={<Flag size={16} className="hb-stat-ic fire" />} value={s.next.left} label={t('до {at} дн.', { at: s.next.at })} />
      </div>
      <div className="hq-bar" role="img" aria-label={quitNextText(s)}>
        <span style={{ width: `${Math.max(3, Math.min(100, pct))}%` }} />
      </div>
      {s.saved != null && cur && (
        <div className="hq-saved">
          <PiggyBank size={18} />
          <span>{t('Сэкономлено ≈ {amount}', { amount: fmtMoney(s.saved, cur) })}</span>
        </div>
      )}
    </>
  );
}

function Stat({ icon, value, label }: { icon: ReactNode; value: number; label: string }) {
  return (
    <div className="hb-stat">
      {icon}
      <b>{value}</b>
      <span>{label}</span>
    </div>
  );
}

// ---------- Сила привычки ----------

/** «Сила 73%» и график за 90 дней */
export function StrengthBlock({ h, days, today }: { h: Habit; days: Days; today: string }) {
  const series = useMemo(() => strengthSeries(days, h, today, 90), [days, h, today]);
  const now = habitStrength(days, h, today);
  const W = 300;
  const H = 56;
  const pts = series.map((v, i) => [(i / (series.length - 1)) * W, H - 3 - v * (H - 8)] as const);
  const line = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
  return (
    <div className="hq-strength">
      <div className="hq-str-head">
        <Zap size={16} className="hq-str-ic" />
        <span className="hq-str-title">{t('Сила привычки')}</span>
        <b className="hq-str-val">{Math.round(now * 100)}%</b>
      </div>
      <div className="hq-str-track" role="img" aria-label={t('Сила {n}%', { n: Math.round(now * 100) })}>
        <span style={{ width: `${Math.round(now * 100)}%` }} />
      </div>
      <svg className="hq-str-chart" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden>
        <line x1="0" x2={W} y1="3" y2="3" className="hq-str-grid" />
        <line x1="0" x2={W} y1={H - 3} y2={H - 3} className="hq-str-grid" />
        <path d={`${line} L${W} ${H - 3} L0 ${H - 3} Z`} className="hq-str-area" />
        <path d={line} className="hq-str-line" />
      </svg>
      <div className="hq-str-axis">
        <span>{t('90 дней назад')}</span>
        <span>{t('сегодня')}</span>
      </div>
      <div className="hq-str-note">{t('Растёт с каждой отметкой и падает плавно — один пропуск не обнуляет.')}</div>
    </div>
  );
}

// ---------- Карта: 12 недель / год ----------

const monthShort = (d: Date) => fmtDate(d, { month: 'short' });

/** Год: 53 недели, клетки мелкие, при открытии карта прокручена к сегодняшнему дню */
export function YearHeat({ h, days, today, quit, onToggle }: { h: Habit; days: Days; today: string; quit: boolean; onToggle: (ymd: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const weeks = 53;
  const cols = useMemo(() => (quit ? null : heatmap(days, h, today, weeks)), [quit, days, h, today]);
  const qcols = useMemo(() => (quit ? quitHeat(days, h, today, weeks) : null), [quit, days, h, today]);
  useLayoutEffect(() => {
    const el = box.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, []);
  const firstDays = (cols ?? qcols!).map((c) => c[0].ymd);
  const marks = firstDays.map((ymd, i) => {
    const m = fromYmd(ymd).getMonth();
    return i === 0 || fromYmd(firstDays[i - 1]).getMonth() !== m ? monthShort(fromYmd(ymd)) : '';
  });
  return (
    <div className="hq-year" ref={box}>
      <div className="hq-year-grid" style={{ gridTemplateColumns: `22px repeat(${weeks}, 12px)` }}>
        <span />
        {marks.map((m, i) => (
          <span key={i} className="hb-heat-month hq-year-month">
            {m}
          </span>
        ))}
        {Array.from({ length: 7 }, (_, r) => (
          <YearRow key={r} r={r} cols={cols} qcols={qcols} onToggle={onToggle} />
        ))}
      </div>
    </div>
  );
}

function YearRow({ r, cols, qcols, onToggle }: { r: number; cols: ReturnType<typeof heatmap> | null; qcols: ReturnType<typeof quitHeat> | null; onToggle: (ymd: string) => void }) {
  const wd = WEEK_ORDER[r];
  const title = (ymd: string) => dayLong(ymd);
  return (
    <>
      <span className="hb-heat-wd">{r % 2 === 0 ? WD_SHORT_BY_DAY[wd] : ''}</span>
      {qcols
        ? qcols.map((col) => {
            const c = col[r];
            if (c.state === 'future' || c.state === 'before') return <span key={c.ymd} className={`hb-cell hq-cell ${c.state === 'future' ? 'future' : 'skip'}`} />;
            return (
              <button key={c.ymd} className={`hb-cell hq-cell ${c.state === 'slip' ? 'hq-slip-cell' : 'hq-clean-cell'}`} title={`${title(c.ymd)}${c.state === 'slip' ? t(' — срыв') : t(' — без срыва')}`} onClick={() => onToggle(c.ymd)} />
            );
          })
        : cols!.map((col) => {
            const c = col[r];
            const fz = c.frozen ? ` frozen ${c.frozen}` : '';
            if (c.level === null) return <span key={c.ymd} className={`hb-cell hq-cell future${fz}`} />;
            const cls = `hb-cell hq-cell${c.level === -1 ? ' skip' : c.level === 0 ? ' zero' : ''}${fz}`;
            return <button key={c.ymd} className={cls} style={{ '--lv': Math.max(0, c.level) } as CSSProperties} title={`${title(c.ymd)}${c.level === 1 ? t(' — выполнено') : c.level > 0 ? ` — ${Math.round(c.level * 100)}%` : ''}`} onClick={() => onToggle(c.ymd)} />;
          })}
    </>
  );
}

/** Легенда карты «бросить» */
export function QuitLegend() {
  return (
    <div className="hb-legend">
      <i className="hq-clean-cell" /> <span>{t('без срыва')}</span>
      <i className="hq-slip-cell" /> <span>{t('срыв')}</span>
      <span className="grow" />
      <i className="skip" /> <span>{t('до начала')}</span>
    </div>
  );
}

/** «% выполнения по месяцам» за 12 месяцев: столбики с подписями */
export function MonthBars({ h, days, today, quit }: { h: Habit; days: Days; today: string; quit: boolean }) {
  const rows = useMemo(() => monthlyRates(days, h, today, 12), [days, h, today]);
  return (
    <>
      <div className="hb-sec-title">
        <span>{quit ? t('Дни без срыва по месяцам') : t('% выполнения по месяцам')}</span>
      </div>
      <div className="hq-months" role="list">
        {rows.map((m, i) => {
          const pct = m.rate == null ? null : Math.round(m.rate * 100);
          return (
            <div key={m.ym} className={`hq-month${i === rows.length - 1 ? ' cur' : ''}`} role="listitem" title={`${fmtDate(new Date(m.year, m.month, 1), { month: 'long', year: 'numeric' })}: ${pct == null ? '—' : `${pct}%`}`}>
              <span className="hq-month-pct">{pct == null ? '' : pct}</span>
              <span className="hq-month-bar">{pct != null && <i style={{ height: `${Math.max(pct, 3)}%` }} />}</span>
              <span className="hq-month-name">{monthShort(new Date(m.year, m.month, 1))}</span>
            </div>
          );
        })}
      </div>
    </>
  );
}
