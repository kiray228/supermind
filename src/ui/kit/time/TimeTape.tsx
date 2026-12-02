/**
 * Лента дня: родная горизонтальная прокрутка с инерцией, защёлка каждые 5 минут (scroll-snap proximity
 * + доводка по scrollend / 150 мс тишины). Неподвижная метка по центру двигает активный конец отрезка;
 * каретка другого конца — в нижних 48 px у конца отрезка, тянется 1:1 (8 px = 5 мин).
 * Верх ленты — всегда прокрутка, вертикальная протяжка уходит окну. Компьютер: мышь (бросок по проекции),
 * колёсико ±5 мин, стрелки ±5 мин / Shift ±1 ч.
 *   <TimeTape start={1020} dur={90} active="start" onChange={({ start, dur }) => …} busy={busy} now={545} label={t('Время')} />
 */
import { memo, useLayoutEffect, useMemo, useRef, type KeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { t } from '../../../i18n/index';
import { hapticSelection, hapticWheel } from '../../haptics';
import { motionLevel, track, type Track } from '../../motion/motion';
import { fingerVelocity, project, settleTime, spring, springAt, type Pt, type Spring } from '../../motion/springCore';
import {
  HOURS,
  PX,
  STEP,
  STEP_PX,
  TAPE_W,
  TICKS,
  bellPath,
  busyLanes,
  clamp,
  dragCap,
  hm,
  minAt,
  moveEnd,
  moveStart,
  needleMin,
  nudge,
  overlaps,
  scrollFor,
  tickKind,
  wheelSteps,
  type Busy,
  type Span,
} from './tape';
import '../tokens.css';
import './time.css';

export type { Busy } from './tape';
export type TapeEnd = 'start' | 'end';

export interface TimeTapeProps {
  start: number;
  /** длительность, мин; 0 — без конца */
  dur: number;
  /** какой конец ведёт метка */
  active: TapeEnd;
  onChange(v: { start: number; dur: number }): void;
  /** занятое время дня (без самой задачи) */
  busy: Busy[];
  /** сейчас, мин от 00:00 — только для сегодня: прошлое заштриховано */
  now?: number;
  label: string;
  /** одно время без отрезка и каретки (поле формы, «весь день» до первого движения) */
  single?: boolean;
  /** касание каретки: сделать её конец активным */
  onActive?(a: TapeEnd): void;
}

/** наклон метки на делении, градусы */
const FLAP = 1.7;
const FLAP_MAX = 3.6;
const flapSpring = spring(0.28, 0.32);
/** зона каретки, px */
const CAP = 48;
/** сколько ждать тишины после прокрутки, мс */
const QUIET = 150;

interface Glide {
  id: number;
  to: number;
  s: Spring;
  x0: number;
  v0: number;
  t0: number;
}
interface CapDrag {
  id: number;
  x0: number;
  y0: number;
  from: Span;
  on: boolean;
  dx: number;
}

/** Риски и подписи часов не меняются никогда — отрисованы один раз */
const Ticks = memo(function Ticks() {
  return (
    <>
      {TICKS.map((m) => (
        <i key={m} className={`kt-tape-tk ${tickKind(m)}`} style={{ left: m * PX }} />
      ))}
      {HOURS.map((h) => (
        <span key={h} className="kt-tape-hr" style={{ left: h * 60 * PX }}>
          {h}
        </span>
      ))}
    </>
  );
});

const Busies = memo(function Busies({ busy }: { busy: Busy[] }) {
  // пересекающиеся дела — двумя рядами по половине высоты
  const lanes = busyLanes(busy);
  return (
    <>
      {busy.map((b, i) => {
        const w = Math.max(0, (b.end - b.start) * PX - 2);
        const lane = lanes[i] < 0 ? '' : ` is-lane${lanes[i]}`;
        return (
          <div key={i} className={`kt-tape-busy${lane}`} style={{ left: b.start * PX + 1, width: w, ...(b.color ? { ['--c' as string]: b.color } : {}) }}>
            {w >= 44 && <span>{b.title}</span>}
          </div>
        );
      })}
    </>
  );
});

export const TimeTape = memo(function TimeTape(p: TimeTapeProps) {
  const { start, dur, active, busy, now, label, single } = p;
  const sc = useRef<HTMLDivElement>(null);
  const seg = useRef<HTMLDivElement>(null);
  const ndl = useRef<HTMLDivElement>(null);
  const cap = useRef<HTMLButtonElement>(null);
  const live = useRef(p);
  const st = useRef({
    W: 0,
    /** риска под меткой при прошлой отрисовке */
    k: null as number | null,
    /** прокрутку ведёт человек (палец, мышь, колёсико) — до тишины */
    user: false,
    /** палец или кнопка мыши сейчас прижаты */
    down: false,
    gl: null as Glide | null,
    quiet: 0,
    cap: null as CapDrag | null,
    wheel: 0,
    /** после протяжки мышью — не касание */
    dragged: false,
  }).current;
  const rot = useRef<Track<{ r: number }> | null>(null);

  useLayoutEffect(() => {
    live.current = p;
  });

  const span = (): Span => ({ start: live.current.start, dur: live.current.dur });

  /** Метка задевает деление: отклоняется вслед за лентой и возвращается */
  const flap = (d: number) => {
    const r0 = rot.current;
    if (!r0 || !d || motionLevel() !== 'full') return;
    const r = clamp(r0.read().x.r + d * FLAP, -FLAP_MAX, FLAP_MAX);
    r0.set({ r });
    void r0.go({ r: 0 }, flapSpring, { velocity: { r: 0 } });
  };

  /** Отрезок и каретка — по месту ленты; активный конец под пальцем держится у метки */
  const paint = () => {
    const el = sc.current;
    if (!el || !st.W) return;
    const c = live.current;
    const half = st.W / 2;
    const sl = el.scrollLeft;
    let xs = half + c.start * PX - sl;
    let xe = xs + c.dur * PX;
    if (st.user && !st.gl) {
      if (c.active === 'start') {
        xs = half;
        xe = half + c.dur * PX;
      } else xe = Math.max(xs, half);
    }
    const g = st.cap;
    if (g?.on) {
      // каретка идёт за пальцем непрерывно, значение — по 5 минут
      if (c.active === 'start') xe = xs + clamp(g.from.dur * PX + g.dx, STEP_PX, (1440 - g.from.start) * PX);
      else xs = xe - clamp(g.from.dur * PX - g.dx, STEP_PX, (g.from.start + g.from.dur) * PX);
    }
    if (seg.current) seg.current.style.transform = `translate3d(${xs}px, 0, 0) scaleX(${Math.max(0, xe - xs) / 100})`;
    if (cap.current) {
      const x = c.active === 'start' ? xe : xs;
      cap.current.style.transform = `translate3d(${clamp(x, CAP / 2, st.W - CAP / 2) - CAP / 2}px, 0, 0)`;
    }
    const k = Math.round(sl / STEP_PX);
    if (st.k !== null && k !== st.k) flap(Math.sign(k - st.k));
    st.k = k;
  };

  const emit = (v: Span, haptic = true) => {
    const c = live.current;
    if (v.start === c.start && v.dur === c.dur) return false;
    live.current = { ...c, ...v };
    c.onChange(v);
    if (haptic) hapticWheel();
    return true;
  };

  /** Что под меткой при этой прокрутке */
  const valueAt = (sl: number): Span => {
    const c = live.current;
    return c.active === 'start' ? moveStart(c, minAt(sl)) : moveEnd(c, minAt(sl));
  };

  const stopGlide = () => {
    if (!st.gl) return;
    cancelAnimationFrame(st.gl.id);
    st.gl = null;
    if (sc.current) sc.current.style.scrollSnapType = '';
  };

  /** Перевести ленту пружиной (.45/0); едет уже — подхватить с текущего места и скорости */
  const glide = (to: number, v?: number) => {
    const el = sc.current;
    if (!el) return;
    to = clamp(to, 0, TAPE_W);
    let v0 = v ?? 0;
    const g0 = st.gl;
    if (g0 && v === undefined) v0 = springAt(g0.s, g0.x0, g0.v0, (performance.now() - g0.t0) / 1000).v;
    stopGlide();
    const lvl = motionLevel();
    const x0 = el.scrollLeft - to;
    if (lvl === 'reduced' || (Math.abs(x0) < 0.5 && Math.abs(v0) < 1)) {
      el.scrollLeft = to;
      paint();
      return;
    }
    const s = lvl === 'lite' ? spring(0.36, 0) : spring(0.45, 0);
    const end = settleTime(s, x0, v0, 0.4);
    const g: Glide = { id: 0, to, s, x0, v0, t0: performance.now() };
    el.style.scrollSnapType = 'none';
    const step = (now: number) => {
      if (st.gl !== g) return;
      const tt = (now - g.t0) / 1000;
      if (tt >= end) {
        el.scrollLeft = to;
        stopGlide();
        paint();
        return;
      }
      el.scrollLeft = to + springAt(s, x0, v0, tt).x;
      g.id = requestAnimationFrame(step);
    };
    st.gl = g;
    g.id = requestAnimationFrame(step);
  };

  /** Где метка должна стоять по значению */
  const home = () => scrollFor(needleMin(span(), live.current.active));

  /** Тишина после прокрутки: значение уже отдано — довести ленту ровно на риску */
  const settle = () => {
    clearTimeout(st.quiet);
    if (st.down || !st.user) return;
    st.user = false;
    const el = sc.current;
    if (!el) return;
    const to = home();
    if (Math.abs(el.scrollLeft - to) > 0.5) glide(to);
    else paint();
  };

  // ---------- подключение: размеры, прокрутка, колёсико ----------
  useLayoutEffect(() => {
    const el = sc.current!;
    rot.current = track({ r: 0 }, [{ el: ndl.current!, css: (v) => ({ transform: v.r ? `rotate(${v.r}deg)` : 'none' }) }], { r: 0.05 });
    const size = () => {
      const w = el.clientWidth;
      if (!w || w === st.W) return;
      st.W = w;
      el.style.setProperty('--kt-tape-label', `${w / 2 + 8}px`);
      stopGlide();
      el.scrollLeft = home();
      st.k = null;
      paint();
    };
    size();
    const ro = new ResizeObserver(size);
    ro.observe(el);

    const onScroll = () => {
      paint();
      if (st.gl || !st.user) return;
      emit(valueAt(el.scrollLeft));
      clearTimeout(st.quiet);
      st.quiet = window.setTimeout(settle, QUIET);
    };
    const onTouchStart = () => {
      stopGlide();
      st.down = true;
      st.user = true;
      clearTimeout(st.quiet);
    };
    const onTouchEnd = () => {
      st.down = false;
      clearTimeout(st.quiet);
      st.quiet = window.setTimeout(settle, QUIET + 50);
    };
    const onWheel = (e: WheelEvent) => {
      // вбок (тачпад) — родная прокрутка; вниз/вверх — ±5 мин
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
        stopGlide();
        st.user = true;
        return;
      }
      e.preventDefault();
      const r = wheelSteps(st.wheel, e.deltaY, e.deltaMode === 1);
      st.wheel = r.acc;
      if (r.steps) emit(nudge(span(), live.current.active, r.steps * STEP), false);
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    el.addEventListener('scrollend', settle);
    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchend', onTouchEnd, { passive: true });
    el.addEventListener('touchcancel', onTouchEnd, { passive: true });
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      ro.disconnect();
      stopGlide();
      clearTimeout(st.quiet);
      rot.current?.grab();
      el.removeEventListener('scroll', onScroll);
      el.removeEventListener('scrollend', settle);
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchEnd);
      el.removeEventListener('wheel', onWheel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- обработчики читают свежие свойства из live
  }, []);

  // значение поменяли снаружи (вариант, цифры, обзор, другой конец) — лента едет к нему; своё — только перерисовать
  useLayoutEffect(() => {
    const el = sc.current;
    if (!el || !st.W) return;
    if (st.user || st.down || st.cap?.on) return paint();
    const to = scrollFor(needleMin({ start, dur }, active));
    if (st.gl) {
      if (Math.abs(st.gl.to - to) > 0.5) glide(to);
      return;
    }
    if (Math.abs(el.scrollLeft - to) > 0.5) glide(to);
    else paint();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- glide/paint читают свежие свойства из live
  }, [start, dur, active, single]);

  // ---------- мышь: тянуть ленту, бросок докатывается по проекции ----------
  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse' || e.button) return;
    const el = e.currentTarget;
    stopGlide();
    st.down = true;
    st.user = true;
    st.dragged = false;
    el.style.scrollSnapType = 'none';
    const x0 = e.clientX;
    const s0 = el.scrollLeft;
    const pts: Pt[] = [];
    const move = (ev: PointerEvent) => {
      if (Math.abs(ev.clientX - x0) > 3) st.dragged = true;
      pts.push({ t: ev.timeStamp, p: -ev.clientX });
      el.scrollLeft = s0 + x0 - ev.clientX;
    };
    const up = (ev: PointerEvent) => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', up);
      st.down = false;
      el.style.scrollSnapType = '';
      if (!st.dragged) return void (st.user = false);
      const v = ev.type === 'pointerup' ? fingerVelocity(pts, ev.timeStamp) : 0;
      const to = Math.round(clamp(el.scrollLeft + project(v), 0, TAPE_W) / STEP_PX) * STEP_PX;
      st.user = false;
      emit(valueAt(to));
      glide(home(), v);
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
  };

  /** Касание ленты (без протяжки) — это время под меткой */
  const onClick = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (st.dragged) return void (st.dragged = false);
    const el = e.currentTarget;
    const x = e.clientX - el.getBoundingClientRect().left;
    const m = minAt(el.scrollLeft + x - st.W / 2);
    const c = live.current;
    if (!emit(c.active === 'start' ? moveStart(c, m) : moveEnd(c, m), false)) return;
    hapticSelection();
    // касание — не прокрутка: ехать к новому времени сразу, не дожидаясь тишины
    clearTimeout(st.quiet);
    st.user = false;
    glide(home());
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const big = e.shiftKey ? 60 : STEP;
    const by = ({ ArrowRight: big, ArrowUp: big, ArrowLeft: -big, ArrowDown: -big, PageUp: 60, PageDown: -60 } as Record<string, number>)[e.key];
    const c = live.current;
    let v: Span | null = by ? nudge(c, c.active, by) : null;
    if (e.key === 'Home') v = c.active === 'start' ? moveStart(c, 0) : moveEnd(c, 0);
    if (e.key === 'End') v = c.active === 'start' ? moveStart(c, 1440) : moveEnd(c, 1440);
    if (!v) return;
    e.preventDefault();
    emit(v, false);
  };

  // ---------- каретка другого конца: 1:1, касание — сделать её конец активным ----------
  const capDown = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (e.pointerType === 'mouse' && e.button) return;
    st.cap = { id: e.pointerId, x0: e.clientX, y0: e.clientY, from: span(), on: false, dx: 0 };
  };
  const capMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const g = st.cap;
    if (!g || g.id !== e.pointerId) return;
    const dx = e.clientX - g.x0;
    if (!g.on) {
      const dy = e.clientY - g.y0;
      if (Math.abs(dx) < 4 && Math.abs(dy) < 4) return;
      // вертикаль — окну
      if (Math.abs(dy) > Math.abs(dx)) return void (st.cap = null);
      g.on = true;
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    const prev = g.dx;
    g.dx = dx;
    const v = dragCap(g.from, live.current.active, dx);
    if (emit(v)) flap(Math.sign(dx - prev));
    paint();
  };
  const capUp = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const g = st.cap;
    if (!g || g.id !== e.pointerId) return;
    st.cap = null;
    if (e.type === 'pointerup' && !g.on) {
      hapticSelection();
      live.current.onActive?.(live.current.active === 'start' ? 'end' : 'start');
    }
    paint();
  };

  const clash = useMemo(() => (single || !dur ? [] : overlaps(busy, start, start + dur)), [busy, start, dur, single]);
  const at = needleMin({ start, dur }, active);
  const other = active === 'start' ? t('Конец') : t('Начало');

  return (
    <div className={`kt-tape${single ? ' is-idle' : ''}`} data-no-drag="">
      <div
        ref={sc}
        className="kt-tape-sc"
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={1440}
        aria-valuenow={at}
        aria-valuetext={single ? hm(at) : `${active === 'start' ? t('Начало') : t('Конец')} ${hm(at)}`}
        onPointerDown={onPointerDown}
        onClick={onClick}
        onKeyDown={onKeyDown}
      >
        <i className="kt-tape-pad" />
        <div className="kt-tape-day">
          {now !== undefined && <div className="kt-tape-past" style={{ width: now * PX + 400 }} />}
          <Ticks />
          <Busies busy={busy} />
          {clash.map((b, i) => (
            <div key={i} className="kt-tape-clash" style={{ left: b.start * PX, width: (b.end - b.start) * PX }} />
          ))}
          {now !== undefined && <div className="kt-tape-now" style={{ left: now * PX }} />}
        </div>
        <i className="kt-tape-pad" />
      </div>
      <div className="kt-tape-cover" aria-hidden="true">
        <svg viewBox="0 0 190 27" preserveAspectRatio="none">
          <path d={bellPath()} />
        </svg>
      </div>
      <div ref={seg} className="kt-tape-seg" aria-hidden="true" />
      <div ref={ndl} className="kt-tape-ndl" aria-hidden="true" />
      <button
        ref={cap}
        type="button"
        className="kt-tape-cap"
        tabIndex={single ? -1 : 0}
        aria-label={`${other}: ${hm(active === 'start' ? start + dur : start)}`}
        onPointerDown={capDown}
        onPointerMove={capMove}
        onPointerUp={capUp}
        onPointerCancel={capUp}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' && e.key !== ' ') return;
          e.preventDefault();
          live.current.onActive?.(live.current.active === 'start' ? 'end' : 'start');
        }}
      >
        <span className="kt-tape-knob" />
      </button>
    </div>
  );
});
