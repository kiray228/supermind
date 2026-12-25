import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';

export interface LinePoint {
  id: string;
  v: number;
  /** точка с платежом или поступлением — отмечается кружком */
  dot?: 'in' | 'out';
}

const PAD = { l: 6, r: 6, t: 10, b: 8 };

/**
 * Линия остатка: одна серия, ниже нуля — красная. Касание или курсор выбирает точку (значение показывает
 * вызывающий — строкой над графиком, чтобы палец его не закрывал), стрелки ← → — то же с клавиатуры.
 * Рисуется в настоящих пикселях: линия и кружки не сплющиваются на узком экране.
 */
export function LineChart({
  points,
  label,
  height = 132,
  zero,
  axis,
  sel,
  onSel,
}: {
  points: LinePoint[];
  /** описание для экранного диктора */
  label: string;
  height?: number;
  /** шкала от нуля (иначе — от наименьшего значения с запасом) */
  zero?: boolean;
  /** подписи под точками: номер точки → текст */
  axis?: { i: number; text: string }[];
  sel: number | null;
  onSel: (i: number | null) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  const uid = useId().replace(/:/g, '');
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    setW(el.clientWidth);
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const n = points.length;
  const vals = points.map((p) => p.v);
  const lo0 = Math.min(...vals);
  const hi0 = Math.max(...vals);
  const span = hi0 - lo0 || Math.abs(hi0) || 1;
  const lo = lo0 < 0 ? lo0 - span * 0.04 : zero ? 0 : Math.max(0, lo0 - span * 0.25);
  const hi = Math.max(hi0, lo0 < 0 ? 0 : hi0) + span * 0.04;
  const iw = Math.max(1, w - PAD.l - PAD.r);
  const pb = axis ? 22 : PAD.b;
  const ih = height - PAD.t - pb;
  const x = (i: number) => PAD.l + (n > 1 ? (i / (n - 1)) * iw : iw / 2);
  const y = (v: number) => PAD.t + (1 - (v - lo) / (hi - lo || 1)) * ih;
  const base = y(lo < 0 ? 0 : lo);
  const line = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.v).toFixed(1)}`).join('');
  const area = `${line}L${x(n - 1).toFixed(1)} ${base.toFixed(1)}L${x(0).toFixed(1)} ${base.toFixed(1)}Z`;
  const under = lo < 0;
  const cur = sel !== null ? points[sel] : undefined;

  const at = (e: PointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    onSel(Math.max(0, Math.min(n - 1, Math.round(((e.clientX - r.left - PAD.l) / iw) * (n - 1)))));
  };
  const key = (e: KeyboardEvent) => {
    const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    onSel(Math.max(0, Math.min(n - 1, (sel ?? (d > 0 ? -1 : n)) + d)));
  };

  return (
    <div
      ref={box}
      className="fn-line"
      style={{ height }}
      role="img"
      aria-label={label}
      tabIndex={0}
      onKeyDown={key}
      onPointerDown={at}
      onPointerMove={(e) => (e.pointerType === 'mouse' || e.buttons) && at(e)}
      onPointerLeave={(e) => e.pointerType === 'mouse' && onSel(null)}
      onBlur={() => onSel(null)}
    >
      {w > 0 && (
        <svg width={w} height={height} aria-hidden="true">
          <defs>
            <linearGradient id={`${uid}g`} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" className="fn-line-g0" />
              <stop offset="1" className="fn-line-g1" />
            </linearGradient>
            <clipPath id={`${uid}a`}>
              <rect x="0" y="0" width={w} height={under ? base : height} />
            </clipPath>
            <clipPath id={`${uid}b`}>
              <rect x="0" y={base} width={w} height={Math.max(0, height - base)} />
            </clipPath>
          </defs>
          <line x1={PAD.l} x2={w - PAD.r} y1={base} y2={base} className="fn-line-base" />
          <g clipPath={`url(#${uid}a)`}>
            <path d={area} fill={`url(#${uid}g)`} />
            <path d={line} className="fn-line-path" />
          </g>
          {under && (
            <g clipPath={`url(#${uid}b)`} className="is-under">
              <path d={area} className="fn-line-under" />
              <path d={line} className="fn-line-path" />
            </g>
          )}
          {points.map((p, i) => p.dot && <circle key={p.id} cx={x(i)} cy={y(p.v)} r="4" className={`fn-line-dot is-${p.dot}${p.v < 0 ? ' is-under' : ''}`} />)}
          {axis?.map((a) => (
            <text key={a.i} x={x(a.i)} y={height - 3} textAnchor={a.i === 0 ? 'start' : a.i === n - 1 ? 'end' : 'middle'} className={'fn-line-tx' + (a.i === sel ? ' is-sel' : '')}>
              {a.text}
            </text>
          ))}
          {cur && (
            <>
              <line x1={x(sel!)} x2={x(sel!)} y1={PAD.t - 6} y2={height - pb + 2} className="fn-line-cross" />
              <circle cx={x(sel!)} cy={y(cur.v)} r="5.5" className={'fn-line-cur' + (cur.v < 0 ? ' is-under' : '')} />
            </>
          )}
        </svg>
      )}
    </div>
  );
}
