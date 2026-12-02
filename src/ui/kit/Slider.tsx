/**
 * Ползунок: шкала из рисок, у каретки риски поднимаются «колоколом», каретка с риской садится на деление.
 * Заполненная часть — --mark. Палец 1:1, отпустили — к делению с учётом скорости; вертикаль остаётся прокрутке.
 * Риски и «колокол» неподвижны относительно шкалы — едут только каретка, вырез колокола и край заливки (transform).
 */
import { useEffect, useLayoutEffect, useRef, type KeyboardEvent, type PointerEvent } from 'react';
import { hapticSelection } from '../haptics';
import { track, type Track } from '../motion/motion';
import { fingerVelocity, pickStop, rubber, type Pt } from '../motion/springCore';
import './tokens.css';
import './kit.css';

/** поле по краям шкалы: половина каретки */
const PAD = 14;
/** до каретки ближе этого — тянем её, дальше — каретка прыгает к пальцу */
const GRAB = 34;
const MAX_TICKS = 41;

type V = { x: number };

export function Slider({
  value,
  min,
  max,
  step,
  onChange,
  format = String,
  label,
  ticks,
}: {
  value: number;
  min: number;
  max: number;
  step: number;
  onChange(v: number): void;
  format?(v: number): string;
  label: string;
  /** сколько рисок рисовать (по умолчанию — по риске на шаг, не больше 41) */
  ticks?: number;
}) {
  const root = useRef<HTMLDivElement>(null);
  const cap = useRef<HTMLDivElement>(null);
  const bell = useRef<HTMLDivElement>(null);
  const bellIn = useRef<HTMLDivElement>(null);
  const bellL = useRef<HTMLDivElement>(null);
  const bellLIn = useRef<HTMLDivElement>(null);
  const fill = useRef<HTMLDivElement>(null);
  const fillIn = useRef<HTMLDivElement>(null);
  const tr = useRef<Track<V> | null>(null);
  const w = useRef(0);
  const drag = useRef<{ id: number; x0: number; y0: number; from: number; on: boolean; pts: Pt[] } | null>(null);
  const live = useRef({ value, onChange });
  useLayoutEffect(() => {
    live.current = { value, onChange };
  });

  const stops = Math.max(1, Math.round((max - min) / step));
  const count = Math.max(2, Math.min(ticks ?? stops + 1, ticks ? 400 : MAX_TICKS));
  const dec = (String(step).split('.')[1] ?? '').length;
  const span = () => Math.max(1, w.current - 2 * PAD);
  const xOf = (v: number) => PAD + ((v - min) / (max - min || 1)) * span();
  const valOf = (x: number) => {
    const k = Math.round(((Math.max(PAD, Math.min(PAD + span(), x)) - PAD) / span()) * stops);
    return +(min + k * step).toFixed(dec);
  };

  const parts = () => [
    { el: cap.current!, css: (v: V) => ({ transform: `translate3d(${v.x}px, 0, 0)` }) },
    { el: bell.current!, css: (v: V) => ({ transform: `translate3d(${v.x}px, 0, 0)` }) },
    { el: bellIn.current!, css: (v: V) => ({ transform: `translate3d(${-v.x}px, 0, 0)` }) },
    { el: bellL.current!, css: (v: V) => ({ transform: `translate3d(${v.x}px, 0, 0)` }) },
    { el: bellLIn.current!, css: (v: V) => ({ transform: `translate3d(${-v.x}px, 0, 0)` }) },
    { el: fill.current!, css: (v: V) => ({ transform: `translate3d(${v.x - w.current}px, 0, 0)` }) },
    { el: fillIn.current!, css: (v: V) => ({ transform: `translate3d(${w.current - v.x}px, 0, 0)` }) },
  ];

  // ширина: риски в процентах, а каретке и вырезу нужны пиксели
  useLayoutEffect(() => {
    const el = root.current!;
    const lay = () => {
      w.current = el.clientWidth;
      el.style.setProperty('--kt-sld-w', `${w.current}px`);
      tr.current ??= track({ x: xOf(live.current.value) }, parts());
      if (!drag.current?.on) tr.current.set({ x: xOf(live.current.value) });
    };
    lay();
    const ro = new ResizeObserver(lay);
    ro.observe(el);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- пересчёт по размеру, значение читаем из live
  }, [min, max, step]);

  // значение поменяли снаружи (или отпустили) — каретка едет к нему
  useLayoutEffect(() => {
    const t = tr.current;
    if (!t || drag.current?.on) return;
    if (Math.abs(t.read().x.x - xOf(value)) < 0.5 && !t.moving) return;
    void t.go({ x: xOf(value) }, 'snappy', { maxOver: 4 });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- xOf зависит только от размеров
  }, [value]);
  useEffect(() => () => void tr.current?.grab(), []);

  const emit = (v: number) => {
    if (v === live.current.value) return;
    hapticSelection();
    live.current.value = v;
    live.current.onChange(v);
  };
  const at = (e: PointerEvent) => e.clientX - root.current!.getBoundingClientRect().left;

  return (
    <div
      ref={root}
      className="kt-sld"
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      aria-valuetext={format(value)}
      data-no-drag=""
      onPointerDown={(e) => {
        if (!e.isPrimary || (e.pointerType === 'mouse' && e.button) || !tr.current) return;
        const p = tr.current.grab().x.x;
        const x = at(e);
        drag.current = { id: e.pointerId, x0: e.clientX, y0: e.clientY, from: Math.abs(x - p) < GRAB ? p : x, on: false, pts: [] };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d || d.id !== e.pointerId || !tr.current) return;
        if (!d.on) {
          const mx = Math.abs(e.clientX - d.x0);
          if (mx < 5 || mx < Math.abs(e.clientY - d.y0)) return;
          // без сброса начала: каретка сразу встаёт под палец, первые 5 px не теряются
          d.on = true;
          e.currentTarget.setPointerCapture(e.pointerId);
        }
        d.pts.push({ t: e.timeStamp, p: e.clientX });
        const raw = d.from + e.clientX - d.x0;
        const lo = PAD;
        const hi = PAD + span();
        tr.current.set({ x: raw < lo ? lo + rubber(raw - lo, 40) : raw > hi ? hi + rubber(raw - hi, 40) : raw });
        emit(valOf(raw));
      }}
      onPointerUp={(e) => {
        const d = drag.current;
        if (!d || d.id !== e.pointerId || !tr.current) return;
        drag.current = null;
        const v = d.on ? fingerVelocity(d.pts, e.timeStamp) : 0;
        const x = d.on ? tr.current.read().x.x : at(e);
        const xs = Array.from({ length: stops + 1 }, (_, k) => PAD + (k / stops) * span());
        const to = d.on ? pickStop(x, v, xs, 0.99) : x;
        const nv = valOf(to);
        emit(nv);
        void tr.current.go({ x: xOf(nv) }, 'snappy', { velocity: { x: v }, maxOver: 4 });
      }}
      onPointerCancel={() => {
        drag.current = null;
        void tr.current?.go({ x: xOf(live.current.value) }, 'snappy');
      }}
      onKeyDown={(e: KeyboardEvent) => {
        const big = Math.max(1, Math.round(stops / 10));
        const d = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -big, PageUp: big }[e.key];
        let nv: number | undefined;
        if (d) nv = Math.min(max, Math.max(min, +(value + d * step).toFixed(dec)));
        else if (e.key === 'Home') nv = min;
        else if (e.key === 'End') nv = max;
        if (nv === undefined) return;
        e.preventDefault();
        emit(nv);
      }}
    >
      <Ticks n={count} className="kt-sld-t0" />
      <div ref={fill} className="kt-sld-fill" aria-hidden="true">
        <div ref={fillIn} className="kt-sld-fill-in">
          <Ticks n={count} className="kt-sld-t1" />
        </div>
      </div>
      {/* колокол из двух половин: слева от каретки риски цвета заливки, справа — чернилами */}
      <div ref={bell} className="kt-sld-bell" aria-hidden="true">
        <div ref={bellIn} className="kt-sld-bell-in">
          <Ticks n={count} className="kt-sld-tb" />
        </div>
      </div>
      <div ref={bellL} className="kt-sld-bell is-filled" aria-hidden="true">
        <div ref={bellLIn} className="kt-sld-bell-in">
          <Ticks n={count} className="kt-sld-tb" />
        </div>
      </div>
      <div ref={cap} className="kt-sld-cap" aria-hidden="true" />
    </div>
  );
}

function Ticks({ n, className }: { n: number; className: string }) {
  return (
    <div className={className} aria-hidden="true">
      {Array.from({ length: n }, (_, k) => (
        <i key={k} style={{ left: `calc(${PAD}px + (100% - ${2 * PAD}px) * ${k / (n - 1)})` }} />
      ))}
    </div>
  );
}
