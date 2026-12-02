/**
 * Обзор дня 0–24 над лентой: занятое — цветом дела, выбранный отрезок — линия 4 px.
 * Касание ставит только начало (шаг 15 мин, длительность у родителя сохраняется);
 * протяжка вбок — грубая прокрутка ленты; вертикаль уходит окну.
 *   <DayOverview start={1020} dur={90} busy={busy} onPickStart={(m) => …} />
 */
import { memo, useLayoutEffect, useRef, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { t } from '../../../i18n/index';
import { hapticSelection, hapticWheel } from '../../haptics';
import { DAY, clamp, hm, snap, type Busy } from './tape';
import '../tokens.css';
import './time.css';

const QUARTER = 15;
const LAST = DAY - QUARTER;
const pct = (m: number) => `${(clamp(m, 0, DAY) / DAY) * 100}%`;

export interface DayOverviewProps {
  start?: number;
  dur?: number;
  busy: Busy[];
  onPickStart(min: number): void;
  /** сейчас (только для сегодня): прошлое заштриховано */
  now?: number;
}

export const DayOverview = memo(function DayOverview({ start, dur = 0, busy, onPickStart, now }: DayOverviewProps) {
  const ref = useRef<HTMLDivElement>(null);
  const live = useRef({ start, onPickStart });
  const drag = useRef<{ id: number; x0: number; y0: number; on: boolean; last: number } | null>(null);
  useLayoutEffect(() => {
    live.current = { start, onPickStart };
  });

  const minAtX = (x: number) => {
    const r = ref.current!.getBoundingClientRect();
    return clamp(snap(((x - r.left) / Math.max(1, r.width)) * DAY, QUARTER), 0, LAST);
  };
  const pick = (m: number, wheel = false) => {
    if (m === live.current.start) return;
    live.current.start = m;
    live.current.onPickStart(m);
    if (wheel) hapticWheel();
    else hapticSelection();
  };

  const down = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button) return;
    drag.current = { id: e.pointerId, x0: e.clientX, y0: e.clientY, on: false, last: NaN };
  };
  const move = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    if (!d.on) {
      const dx = Math.abs(e.clientX - d.x0);
      const dy = Math.abs(e.clientY - d.y0);
      if (dx < 6 && dy < 6) return;
      if (dy > dx) return void (drag.current = null);
      d.on = true;
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    pick(minAtX(e.clientX), true);
  };
  const up = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    if (e.type === 'pointerup' && !d.on) pick(minAtX(e.clientX));
  };
  const key = (e: KeyboardEvent<HTMLDivElement>) => {
    const by = ({ ArrowRight: QUARTER, ArrowUp: QUARTER, ArrowLeft: -QUARTER, ArrowDown: -QUARTER, PageUp: 60, PageDown: -60 } as Record<string, number>)[e.key];
    if (!by) return;
    e.preventDefault();
    pick(clamp(snap((live.current.start ?? 540) + by, QUARTER), 0, LAST));
  };

  return (
    <div
      ref={ref}
      className="kt-ov"
      role="slider"
      tabIndex={0}
      aria-label={t('Обзор дня')}
      aria-valuemin={0}
      aria-valuemax={LAST}
      aria-valuenow={start}
      aria-valuetext={start === undefined ? t('Весь день') : hm(start)}
      data-no-drag=""
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onKeyDown={key}
    >
      <div className="kt-ov-bar">
        {now !== undefined && <div className="kt-ov-past" style={{ width: pct(now) }} />}
        {busy.map((b, i) => (
          <i key={i} className="kt-ov-busy" style={{ left: pct(b.start), width: pct(b.end - b.start), ...(b.color ? { ['--c' as string]: b.color } : {}) }} />
        ))}
      </div>
      {start !== undefined && <div className="kt-ov-sel" style={{ left: pct(start), width: pct(Math.min(dur, DAY - start)) }} />}
      {[0, 6, 12, 18, 24].map((h) => (
        <span key={h} className="kt-ov-hr" style={{ left: pct(h * 60) }}>
          {h}
        </span>
      ))}
    </div>
  );
});
