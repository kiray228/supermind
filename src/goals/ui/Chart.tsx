import type { CSSProperties } from 'react';
import { daysBetween, shortDate } from '../../tasks/model';
import { t } from '../../i18n/index';
import { seriesGain, type Goal, type SeriesPoint } from '../model';

const W = 300;
const H = 96;

/** «+12%», «−3%», «0%» */
export const fmtGain = (v: number) => (v > 0.5 ? `+${Math.round(v)}%` : v < -0.5 ? `−${Math.round(-v)}%` : '0%');

/**
 * График прогресса цели: факт по дням и пунктир — линия темпа от начала до срока (где цель должна быть).
 * Под графиком — прирост за неделю и за месяц.
 */
export function ProgressChart({ goal, series, color, today }: { goal: Goal; series: SeriesPoint[]; color: string; today: string }) {
  if (series.length < 2) return null;
  const from = series[0].d;
  const last = series[series.length - 1];
  const end = goal.deadline && goal.deadline > last.d ? goal.deadline : last.d;
  const span = Math.max(1, daysBetween(from, end));
  const x = (d: string) => (daysBetween(from, d) / span) * W;
  const y = (p: number) => H - (p / 100) * H;
  // не больше ~150 точек: длинные цели прореживаем, последнюю точку оставляем
  const every = Math.ceil(series.length / 150);
  const pts = series.filter((_, i) => i % every === 0 || i === series.length - 1);
  const line = pts.map((pt, i) => `${i ? 'L' : 'M'}${x(pt.d).toFixed(1)} ${y(pt.p).toFixed(1)}`).join(' ');
  const area = `${line} L${x(last.d).toFixed(1)} ${H} L0 ${H} Z`;
  const pace = goal.deadline && goal.deadline >= from ? `M0 ${H} L${x(goal.deadline).toFixed(1)} 0` : null;
  const todayPos = (x(last.d) / W) * 100;
  const week = seriesGain(series, 7, today);
  const month = series.length > 31 ? seriesGain(series, 30, today) : null;
  return (
    <div className="gl-chart" style={{ '--rc': color } as CSSProperties}>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="gl-chart-svg" role="img" aria-label={t('График прогресса')}>
        <line className="gl-chart-grid" x1="0" x2={W} y1={H / 2} y2={H / 2} vectorEffect="non-scaling-stroke" />
        <line className="gl-chart-grid" x1="0" x2={W} y1="0.5" y2="0.5" vectorEffect="non-scaling-stroke" />
        <path className="gl-chart-area" d={area} />
        {pace && <path className="gl-chart-pace" d={pace} vectorEffect="non-scaling-stroke" />}
        <path className="gl-chart-line" d={line} vectorEffect="non-scaling-stroke" />
        {last.d < end && <line className="gl-chart-today" x1={x(last.d)} x2={x(last.d)} y1="0" y2={H} vectorEffect="non-scaling-stroke" />}
      </svg>
      <div className="gl-chart-axis tiny faint">
        <span>{shortDate(from)}</span>
        {/* «сегодня» — под чертой сегодняшнего дня; у самых краёв не помещается — не показываем */}
        {last.d < end && todayPos > 18 && todayPos < 82 && (
          <span className="gl-chart-now" style={{ left: `${todayPos}%` }}>
            {t('сегодня')}
          </span>
        )}
        <span>{shortDate(end)}</span>
      </div>
      <div className="gl-chart-legend tiny">
        <span className="gl-chart-key">
          <i className="is-line" /> {t('Прогресс')}
        </span>
        {pace && (
          <span className="gl-chart-key">
            <i className="is-pace" /> {t('Линия темпа')}
          </span>
        )}
        <span className="grow" />
        {week !== null && <span className={'gl-gain' + (week > 0.5 ? ' is-up' : '')}>{t('{gain} за неделю', { gain: fmtGain(week) })}</span>}
        {month !== null && <span className={'gl-gain' + (month > 0.5 ? ' is-up' : '')}>{t('{gain} за месяц', { gain: fmtGain(month) })}</span>}
      </div>
    </div>
  );
}
