/**
 * Месяц для выбора дня. Лента месяцев сверху (касание соседнего — перелистнуть, касание текущего — выбор месяца и года),
 * всегда 6 рядов по 44. Листается пальцем 1:1 (бросок — пружина, касание на ходу ловит месяц там, где он виден),
 * колёсиком и стрелками. Под числом — риски по числу дел. Повторное касание выбранного дня снимает дату.
 *   <DateGrid value={date} today={today} onChange={setDate} load={(d) => n} />
 */
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { t } from '../../../i18n/index';
import { hapticSelect, hapticSelection } from '../../haptics';
import { useBack } from '../../overlay/back';
import { motionLevel, track, type Track } from '../../motion/motion';
import { fingerVelocity, rubber, type Pt } from '../../motion/springCore';
import { inRange, loadMark, monthAllowed, monthCells, monthIndex, monthOf, moveKey, pageAfterFling, weekdayOrder, type Ymd } from './grid';
import { dayAria, monthName, monthTitle, weekdayShort, yearOf } from './label';
import { yearFirst } from '../../../i18n/dates';
import '../tokens.css';
import './date.css';
import { SX } from '../../dir';

export type { Ymd } from './grid';

export interface DateGridProps {
  value?: Ymd;
  /** повторное касание выбранного дня → undefined */
  onChange(v: Ymd | undefined): void;
  today: Ymd;
  /** сколько дел в этот день */
  load?: (d: Ymd) => number;
  min?: Ymd;
  max?: Ymd;
  /** какой месяц показать (любой день месяца); меняется — месяц перелистывается */
  month?: Ymd;
  /** показан другой месяц (первое число) */
  onMonth?(m: Ymd): void;
  /** что выбирают — для диктора */
  label?: string;
}

/** Шаг ленты месяцев, px */
const NAME_W = 148;
/** Сколько пальцу пройти, чтобы понять направление, px */
const SLOP = 8;
/** Второе касание того же дня быстрее этого — дрогнул палец, дату не снимаем, мс */
const DOUBLE_MS = 350;

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, k) => a + k);

export function DateGrid({ value, onChange, today, load, min, max, month, onMonth, label }: DateGridProps) {
  const allowed = (i: number) => monthAllowed(i, min, max);
  const fit = (i: number) => (min && i < monthIndex(min) ? monthIndex(min) : max && i > monthIndex(max) ? monthIndex(max) : i);
  /** точка отсчёта ленты: месяц при первом показе. Месяцы стоят на своих местах относительно неё */
  const [origin] = useState(() => fit(monthIndex(month ?? value ?? today)));
  const [center, setCenter] = useState(origin);
  const [picker, setPicker] = useState(false);
  const [focus, setFocus] = useState<Ymd | null>(null);

  const view = useRef<HTMLDivElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const names = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const pos = useRef<Track<{ o: number }> | null>(null);
  const fade = useRef<Track<{ a: number }> | null>(null);
  const now = useRef({ center, onMonth, onChange, value });
  const drag = useRef<{ id: number; x: number; y: number; o0: number; from: number; on: boolean; pts: Pt[]; caught: boolean } | null>(null);
  /** касание поймало месяц или стало протяжкой: следующий щелчок — не выбор дня */
  const swallow = useRef(false);
  const swallowUntil = useRef(0);
  const keys = useRef(false);
  const lastPick = useRef({ d: '', at: 0 });

  useLayoutEffect(() => {
    now.current = { center, onMonth, onChange, value };
  });

  useLayoutEffect(() => {
    pos.current = track({ o: 0 }, [
      { el: strip.current!, css: (v) => ({ transform: v.o ? `translate3d(${-SX * v.o * 100}%, 0, 0)` : 'none' }) },
      { el: names.current!, css: (v) => ({ transform: v.o ? `translate3d(${-SX * v.o * NAME_W}px, 0, 0)` : 'none' }) },
    ]);
    fade.current = track({ a: 1 }, [{ el: body.current!, css: (v) => ({ opacity: String(clamp01(v.a)), transform: v.a < 1 ? `scale(${0.97 + 0.03 * v.a})` : 'none' }) }]);
    return () => {
      pos.current?.grab();
      fade.current?.grab();
    };
  }, []);

  const at = () => origin + (pos.current?.read().x.o ?? 0);
  /** Шаг ленты в px: месяц + зазор (сдвиг ленты считается в её же процентах) — палец идёт 1:1 */
  const stepPx = () => strip.current?.offsetWidth || 1;

  /** Показать месяц i (центр меняется сразу: подписи и диктор не ждут конца движения) */
  const show = (i: number) => {
    if (i === now.current.center) return;
    now.current.center = i;
    setCenter(i);
    now.current.onMonth?.(monthOf(i));
  };
  const settle = (i: number, v = 0) => {
    show(i);
    void pos.current?.go({ o: i - origin }, v ? 'fling' : 'move', { velocity: { o: v }, maxOver: 0.03 });
  };
  /** Далёкий месяц: без пролёта через полгода — на месте и мягко проявить */
  const jump = (i: number) => {
    show(i);
    pos.current?.set({ o: i - origin });
    if (motionLevel() === 'reduced') return;
    fade.current?.set({ a: 0 });
    void fade.current?.go({ a: 1 }, 'pop');
  };
  const goMonth = (i: number) => {
    if (!allowed(i)) return;
    // смонтированы только соседи: листать — к соседнему, дальше — проявить на месте
    if (Math.abs(i - at()) <= 1.5) settle(i);
    else jump(i);
  };

  // выбранный день сменили снаружи (вариант «+ неделя», другой экран) — перелистнуть к нему, если его не видно
  useLayoutEffect(() => {
    if (!value) return;
    const i = monthIndex(value);
    if (i !== now.current.center && !monthCells(monthOf(now.current.center)).includes(value)) goMonth(i);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- реагируем только на смену дня
  }, [value]);
  useLayoutEffect(() => {
    if (month) goMonth(fit(monthIndex(month)));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- реагируем только на смену месяца снаружи
  }, [month]);

  // клавиатура: фокус идёт за выбранным стрелками днём
  useEffect(() => {
    if (!keys.current || !focus) return;
    keys.current = false;
    view.current?.querySelector<HTMLElement>(`.kt-dg-page.on [data-d="${focus}"]`)?.focus({ preventScroll: true });
  }, [focus, center]);

  // колёсико и тачпад: один месяц на движение; хвост инерции тачпада не листает дальше
  const wheel = useRef((_d: number) => {});
  useLayoutEffect(() => {
    wheel.current = (d) => {
      const to = Math.round(at()) + d;
      if (allowed(to)) settle(to);
    };
  });
  useEffect(() => {
    const el = view.current!;
    let acc = 0;
    let last = -1e9;
    let step = -1e9;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey) return;
      const d = (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? SX * e.deltaX : e.deltaY) * (e.deltaMode === 1 ? 16 : 1);
      e.preventDefault();
      const quiet = e.timeStamp - last > 160;
      last = e.timeStamp;
      if (!quiet && e.timeStamp - step < 450) return;
      acc = quiet ? d : acc + d;
      if (Math.abs(acc) < 30) return;
      step = e.timeStamp;
      wheel.current(Math.sign(acc));
      acc = 0;
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  // ---------- палец ----------
  const onPointerDown = (e: ReactPointerEvent) => {
    swallow.current = false;
    swallowUntil.current = 0;
    if (picker || !e.isPrimary || (e.pointerType === 'mouse' && e.button) || !pos.current) return;
    const caught = pos.current.moving;
    const o0 = caught ? pos.current.grab().x.o : pos.current.read().x.o;
    // касание движущегося месяца только ловит его, день не выбирает
    if (caught) swallow.current = true;
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, o0, from: Math.round(o0), on: false, pts: [], caught };
  };
  const place = (o: number) => {
    // за крайним разрешённым месяцем — резинка
    const lo = (min ? monthIndex(min) : -Infinity) - origin;
    const hi = (max ? monthIndex(max) : Infinity) - origin;
    const w = stepPx();
    if (o < lo) return lo - rubber((lo - o) * w, w) / w;
    if (o > hi) return hi + rubber((o - hi) * w, w) / w;
    return o;
  };
  const onPointerMove = (e: ReactPointerEvent) => {
    const g = drag.current;
    if (!g || g.id !== e.pointerId || !pos.current) return;
    const dx = e.clientX - g.x;
    const dy = e.clientY - g.y;
    if (!g.on) {
      if (Math.abs(dx) < SLOP && Math.abs(dy) < SLOP) return;
      if (Math.abs(dy) >= Math.abs(dx)) {
        // вертикаль — прокрутка окна; пойманный месяц доезжает до ближайшего
        drag.current = null;
        if (g.caught) settle(origin + Math.round(g.o0));
        return;
      }
      // отсчёт — от этой точки: порог не превращается в скачок
      g.on = true;
      g.x = e.clientX;
      swallow.current = true;
      view.current?.setPointerCapture?.(e.pointerId);
    }
    const w = stepPx();
    const o = place(g.o0 - (SX * (e.clientX - g.x)) / w);
    g.pts.push({ t: e.timeStamp, p: SX * e.clientX });
    if (g.pts.length > 12) g.pts.shift();
    pos.current.set({ o });
    const i = origin + Math.round(o);
    if (i !== now.current.center && allowed(i)) {
      hapticSelection();
      show(i);
    }
  };
  const onPointerUp = (e: ReactPointerEvent, ok: boolean) => {
    const g = drag.current;
    if (!g || g.id !== e.pointerId || !pos.current) return;
    drag.current = null;
    // щелчок приходит после отпускания (на телефоне — чуть позже)
    if (swallow.current) swallowUntil.current = performance.now() + 500;
    swallow.current = false;
    if (!g.on) {
      if (g.caught) settle(origin + Math.round(g.o0));
      return;
    }
    const w = stepPx();
    const o = pos.current.read().x.o;
    const v = ok ? -fingerVelocity(g.pts, e.timeStamp) / w : 0;
    const to = pageAfterFling(o, g.from, v, (k) => allowed(origin + k));
    if (origin + to !== now.current.center) hapticSelection();
    settle(origin + to, v);
  };

  // ---------- выбор дня ----------
  const pick = (d: Ymd) => {
    if (!inRange(d, min, max)) return;
    const t0 = performance.now();
    const again = d === lastPick.current.d && t0 - lastPick.current.at < DOUBLE_MS;
    lastPick.current = { d, at: t0 };
    setFocus(d);
    if (again) return;
    hapticSelect();
    now.current.onChange(d === now.current.value ? undefined : d);
  };

  const pickNow = useRef(pick);
  useLayoutEffect(() => {
    pickNow.current = pick;
  });
  const onPick = useCallback((d: Ymd) => pickNow.current(d), []);

  /** Куда смотрит фокус клавиатуры в показанном месяце */
  const focusDay = (() => {
    const m = monthOf(center).slice(0, 7);
    const own = (d?: Ymd | null) => (d && d.startsWith(m) && inRange(d, min, max) ? d : null);
    return own(focus) ?? own(value) ?? own(today) ?? monthCells(monthOf(center)).find((d) => d.startsWith(m) && inRange(d, min, max)) ?? null;
  })();
  const onKeyDown = (e: KeyboardEvent) => {
    if (picker || !focusDay || e.altKey || e.ctrlKey || e.metaKey) return;
    const to = moveKey(focusDay, SX < 0 ? ({ ArrowLeft: 'ArrowRight', ArrowRight: 'ArrowLeft' }[e.key] ?? e.key) : e.key, { shift: e.shiftKey, min, max });
    if (!to) return;
    e.preventDefault();
    keys.current = true;
    setFocus(to);
    const i = monthIndex(to);
    if (i !== center) goMonth(i);
  };

  /** Выбор месяца закрылся: фокус клавиатуры — обратно на название месяца */
  const closePicker = () => {
    const back = !!body.current?.querySelector('.kt-dg-pick')?.contains(document.activeElement);
    setPicker(false);
    if (back) requestAnimationFrame(() => names.current?.querySelector<HTMLElement>('.kt-dg-name.on')?.focus({ preventScroll: true }));
  };
  // «назад» на Android и Escape из окна сначала закрывают выбор месяца, а не всё окно
  useBack(body, picker, closePicker);
  const pickMonth = (i: number) => {
    closePicker();
    hapticSelect();
    goMonth(fit(i));
  };

  const wd = useMemo(() => weekdayOrder(1), []);
  return (
    <div className="kt-dg" role="group" aria-label={label}>
      <div className="kt-dg-head">
        <div ref={names} className="kt-dg-names">
          {range(center - 3, center + 3)
            .filter(allowed)
            .map((i) => (
              <button
                key={i}
                type="button"
                className={`kt-dg-name${i === center ? ' on' : ''}`}
                style={{ insetInlineStart: (i - origin) * NAME_W }}
                tabIndex={Math.abs(i - center) === 1 || i === center ? 0 : -1}
                aria-hidden={Math.abs(i - center) > 1 || undefined}
                aria-expanded={i === center ? picker : undefined}
                aria-label={i === center ? `${monthTitle(i)}. ${t('Выбрать месяц и год')}` : `${t(i < center ? 'Предыдущий месяц' : 'Следующий месяц')}: ${monthTitle(i)}`}
                onClick={() => (i === center ? setPicker((x) => !x) : (setPicker(false), goMonth(i)))}
              >
                {yearOf(i) !== today.slice(0, 4) && yearFirst(yearOf(i)) && <small>{yearFirst(yearOf(i))}</small>}
                {monthName(i)}
                {yearOf(i) !== today.slice(0, 4) && !yearFirst(yearOf(i)) && <small> {yearOf(i)}</small>}
              </button>
            ))}
        </div>
        <u className="kt-dg-tick" aria-hidden="true" />
      </div>
      <div ref={body} className="kt-dg-body">
        <div className="kt-dg-wd" aria-hidden="true">
          {wd.map((w) => (
            <span key={w} className={w === 0 || w === 6 ? 'we' : undefined}>
              {weekdayShort(w)}
            </span>
          ))}
        </div>
        <div
          ref={view}
          className="kt-dg-view"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={(e) => onPointerUp(e, true)}
          onPointerCancel={(e) => onPointerUp(e, false)}
          onClickCapture={(e) => {
            if (!swallow.current && performance.now() > swallowUntil.current) return;
            swallowUntil.current = 0;
            e.stopPropagation();
            e.preventDefault();
          }}
          onKeyDown={onKeyDown}
        >
          {/* месяц и два соседа: третьему здесь места нет даже в броске (pageAfterFling — на одну страницу) */}
          <div ref={strip} className="kt-dg-strip">
            {range(center - 1, center + 1)
              .filter(allowed)
              .map((i) => (
                <MonthPage
                  key={i}
                  i={i}
                  left={(i - origin) * 100}
                  on={i === center}
                  value={value}
                  today={today}
                  load={load}
                  min={min}
                  max={max}
                  focusDay={i === center ? focusDay : null}
                  onPick={onPick}
                />
              ))}
          </div>
        </div>
        {picker && <MonthPicker center={center} today={today} min={min} max={max} onPick={pickMonth} onClose={closePicker} />}
      </div>
    </div>
  );
}

interface PageProps {
  i: number;
  left: number;
  on: boolean;
  value?: Ymd;
  today: Ymd;
  load?: (d: Ymd) => number;
  min?: Ymd;
  max?: Ymd;
  focusDay: Ymd | null;
  onPick(d: Ymd): void;
}

type MarkV = { x: number; y: number; s: number; o: number };

/** Один месяц: 42 дня и квадрат выбора, который переезжает к новому дню */
const MonthPage = memo(function MonthPage({ i, left, on, value, today, load, min, max, focusDay, onPick }: PageProps) {
  const cells = useMemo(() => monthCells(monthOf(i)), [i]);
  const m = monthOf(i).slice(0, 7);
  const mark = useRef<HTMLSpanElement>(null);
  const tr = useRef<Track<MarkV> | null>(null);
  const idx = value ? cells.indexOf(value) : -1;
  /** где стоит квадрат: выбранный день или (пока гаснет) прежний */
  const [cell, setCell] = useState(idx);
  const shown = useRef<{ idx: number; x: number; y: number }>({ idx: -1, x: 0, y: 0 });
  if (idx >= 0 && idx !== cell) setCell(idx);
  const place = idx >= 0 ? idx : cell;

  useLayoutEffect(() => {
    const el = mark.current!;
    const T = (tr.current ??= track({ x: 0, y: 0, s: 1, o: 0 }, [
      { el, css: (v) => ({ transform: `translate3d(${v.x}px, ${v.y}px, 0) scale(${v.s})`, opacity: String(clamp01(v.o)) }) },
    ]));
    const was = shown.current;
    const x = el.offsetLeft;
    const y = el.offsetTop;
    shown.current = { idx, x, y };
    if (idx < 0) {
      if (was.idx >= 0) void T.go({ s: 0.85, o: 0 }, 'pop');
      else T.set({ o: 0 });
      return;
    }
    if (was.idx < 0) {
      // появился: из чуть меньшего квадрата на месте
      T.set({ x: 0, y: 0, s: 0.8, o: 0 });
      void T.go({ s: 1, o: 1 }, 'snappy');
      return;
    }
    if (was.idx === idx) return;
    // переехал: с того места, где его видно сейчас (даже посреди прошлого переезда)
    T.shift({ x: was.x - x, y: was.y - y });
    void T.go({ x: 0, y: 0, s: 1, o: 1 }, 'snappy');
  }, [idx, place]);
  // ушли со страницы (или StrictMode проверяет эффекты): квадрат остановлен — при возврате он появится заново
  useEffect(
    () => () => {
      tr.current?.grab();
      shown.current = { idx: -1, x: 0, y: 0 };
    },
    [],
  );

  return (
    <div
      className={`kt-dg-page${on ? ' on' : ''}`}
      style={{ insetInlineStart: `${left}%` }}
      role={on ? 'grid' : undefined}
      aria-label={on ? monthTitle(i) : undefined}
      aria-hidden={on ? undefined : true}
      inert={!on}
    >
      <span
        ref={mark}
        className="kt-dg-sel"
        aria-hidden="true"
        style={{ gridColumn: (Math.max(0, place) % 7) + 1, gridRow: Math.floor(Math.max(0, place) / 7) + 1 }}
      />
      {cells.map((d, k) => {
        const n = load?.(d) ?? 0;
        const out = !d.startsWith(m);
        const sel = d === value;
        const off = !inRange(d, min, max);
        const cls = ['kt-dg-day', out && 'out', !out && d < today && 'past', d === today && 'now', sel && 'sel'].filter(Boolean).join(' ');
        return (
          <button
            key={d}
            type="button"
            role="gridcell"
            className={cls}
            data-d={d}
            style={{ gridColumn: (k % 7) + 1, gridRow: Math.floor(k / 7) + 1 }}
            aria-selected={sel}
            aria-label={dayAria(d, today, n)}
            tabIndex={d === focusDay ? 0 : -1}
            disabled={off}
            onClick={() => onPick(d)}
          >
            <span className="kt-dg-n">{Number(d.slice(8))}</span>
            <Load n={n} />
          </button>
        );
      })}
    </div>
  );
});

function Load({ n }: { n: number }) {
  const m = loadMark(n);
  if (m.kind === 'none') return <span className="kt-dg-ld" />;
  if (m.kind === 'ticks')
    return (
      <span className="kt-dg-ld">
        {range(1, m.n).map((k) => (
          <i key={k} />
        ))}
      </span>
    );
  return (
    <span className={`kt-dg-ld ${m.kind}`}>
      <i />
    </span>
  );
}

/** Выбор месяца и года для дальних дат: год стрелками, 12 месяцев плитками */
function MonthPicker({ center, today, min, max, onPick, onClose }: { center: number; today: Ymd; min?: Ymd; max?: Ymd; onPick(i: number): void; onClose(): void }) {
  const [year, setYear] = useState(Math.floor(center / 12));
  const root = useRef<HTMLDivElement>(null);
  const tr = useRef<Track<{ a: number }> | null>(null);
  const thisMonth = monthIndex(today);
  const yearOk = (y: number) => (!min || y >= Number(min.slice(0, 4))) && (!max || y <= Number(max.slice(0, 4)));

  useLayoutEffect(() => {
    tr.current = track({ a: 0 }, [{ el: root.current!, css: (v) => ({ opacity: String(clamp01(v.a)), transform: v.a < 1 ? `scale(${0.96 + 0.04 * v.a})` : 'none' }) }]);
    void tr.current.go({ a: 1 }, 'pop', { fade: 'in' });
    root.current?.querySelector<HTMLElement>('.kt-dg-mon.on')?.focus({ preventScroll: true });
    return () => void tr.current?.grab();
  }, []);

  const shiftYear = (d: number) => {
    if (!yearOk(year + d)) return;
    hapticSelection();
    setYear(year + d);
  };
  return (
    <div
      ref={root}
      className="kt-dg-pick"
      role="dialog"
      aria-label={t('Выбрать месяц и год')}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <div className="kt-dg-year">
        <button type="button" className="kt-dg-arrow" aria-label={t('Предыдущий год')} disabled={!yearOk(year - 1)} onClick={() => shiftYear(-1)}>
          <Chevron dir={-1} />
        </button>
        <b aria-live="polite">{year}</b>
        <button type="button" className="kt-dg-arrow" aria-label={t('Следующий год')} disabled={!yearOk(year + 1)} onClick={() => shiftYear(1)}>
          <Chevron dir={1} />
        </button>
      </div>
      <div className="kt-dg-months">
        {range(0, 11).map((k) => {
          const i = year * 12 + k;
          return (
            <button
              key={k}
              type="button"
              className={`kt-dg-mon${i === center ? ' on' : ''}${i === thisMonth ? ' now' : ''}`}
              aria-pressed={i === center}
              aria-label={monthTitle(i)}
              disabled={!monthAllowed(i, min, max)}
              onClick={() => onPick(i)}
            >
              {monthName(i)}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Chevron({ dir }: { dir: 1 | -1 }) {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
      <path d={dir < 0 ? 'M12.5 4.5 7 10l5.5 5.5' : 'M7.5 4.5 13 10l-5.5 5.5'} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
