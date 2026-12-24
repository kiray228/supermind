/**
 * Жесты для карточек и строк списков — одинаково во всех разделах:
 * - долгое нажатие — меню действий (а не выделение текста на iPhone);
 * - свайп влево — «Удалить» (длинный свайп удаляет сразу), свайп вправо — главное действие (выполнить/отметить).
 * Разметка свайпа: обёртка `.sw-wrap` (ref = swipe.wrap) с фоном `<SwipeBg>` и сдвигаемой строкой с классом `sw-row`.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { hapticSelect, hapticTick } from './haptics';
import { moveAround } from './motion/listMove';
import { track, type Part, type Track } from './motion/motion';
import { fingerVelocity, type Pt } from './motion/springCore';
import { SWIPE_OPEN, swipeArmed, swipeEnd, swipePos, swipeRaw, type SwipeWays } from './swipeCore';
import type { CSSProperties, MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from 'react';
import { SX } from './dir';

const haptic = () => hapticSelect();

/** Долгое нажатие (палец ~0.5 с без сдвига) и правая кнопка мыши; клик после долгого нажатия гасится */
export function useLongPress(fn: () => void) {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const start = useRef<{ x: number; y: number } | null>(null);
  const fired = useRef(false);
  useEffect(() => () => clearTimeout(timer.current), []);
  const cancel = () => {
    clearTimeout(timer.current);
    start.current = null;
  };
  return {
    onPointerDown: (e: ReactPointerEvent) => {
      fired.current = false;
      if (e.pointerType === 'mouse') return;
      start.current = { x: e.clientX, y: e.clientY };
      clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        fired.current = true;
        start.current = null;
        haptic();
        fn();
      }, 480);
    },
    onPointerMove: (e: ReactPointerEvent) => {
      const s = start.current;
      if (s && Math.hypot(e.clientX - s.x, e.clientY - s.y) > 10) cancel();
    },
    onPointerUp: () => cancel(),
    onPointerCancel: () => cancel(),
    onClickCapture: (e: ReactMouseEvent) => {
      if (!fired.current) return;
      fired.current = false;
      e.stopPropagation();
      e.preventDefault();
    },
    onContextMenu: (e: ReactMouseEvent) => {
      e.preventDefault();
      // на телефоне меню уже открыто долгим нажатием
      if (fired.current) return;
      cancel();
      fn();
    },
  };
}


/**
 * Долгое нажатие с перетаскиванием (телефон): палец ~0.5 с без сдвига — «взяли»; отпустили на месте — меню,
 * повели — onDrag (дальше перетаскивание ведёт сам вызывающий). Без onDrag — меню сразу, как useLongPress.
 * onHold — сразу после удержания: поднять элемент; возвращает «положить обратно» (отпустили на месте, жест отменили).
 * Мышь: правая кнопка — меню.
 */
export function useLongPressDrag(onMenu: () => void, onDrag?: (x: number, y: number) => void, onHold?: (x: number, y: number) => () => void) {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const start = useRef<{ x: number; y: number } | null>(null);
  /** взяли и ждём: отпустят (меню) или поведут (перетаскивание) */
  const held = useRef<{ x: number; y: number } | null>(null);
  const fired = useRef(false);
  const stopScroll = useRef<(() => void) | null>(null);
  const putBack = useRef<(() => void) | null>(null);
  const release = () => {
    stopScroll.current?.();
    stopScroll.current = null;
    putBack.current?.();
    putBack.current = null;
  };
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      release();
    },
    [],
  );
  const cancel = () => {
    clearTimeout(timer.current);
    start.current = null;
    held.current = null;
    release();
  };
  return {
    onPointerDown: (e: ReactPointerEvent) => {
      fired.current = false;
      if (e.pointerType === 'mouse') return;
      start.current = { x: e.clientX, y: e.clientY };
      clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        fired.current = true;
        const s = start.current;
        start.current = null;
        haptic();
        if (!onDrag || !s) return onMenu();
        held.current = s;
        putBack.current = onHold?.(s.x, s.y) ?? null;
        // взяли — страница больше не прокручивается под пальцем, иначе браузер отберёт жест
        const block = (ev: TouchEvent) => ev.cancelable && ev.preventDefault();
        window.addEventListener('touchmove', block, { passive: false });
        stopScroll.current = () => window.removeEventListener('touchmove', block);
      }, 450);
    },
    onPointerMove: (e: ReactPointerEvent) => {
      const s = start.current;
      if (s && Math.hypot(e.clientX - s.x, e.clientY - s.y) > 10) cancel();
      const h = held.current;
      if (h && onDrag && Math.hypot(e.clientX - h.x, e.clientY - h.y) > 8) {
        held.current = null;
        putBack.current = null;
        release();
        onDrag(e.clientX, e.clientY);
      }
    },
    onPointerUp: () => {
      const wasHeld = !!held.current;
      cancel();
      if (wasHeld) onMenu();
    },
    onPointerCancel: () => cancel(),
    onClickCapture: (e: ReactMouseEvent) => {
      if (!fired.current) return;
      fired.current = false;
      e.stopPropagation();
      e.preventDefault();
    },
    onContextMenu: (e: ReactMouseEvent) => {
      e.preventDefault();
      if (fired.current) return;
      cancel();
      onMenu();
    },
  };
}

type Handlers = {
  onPointerDown?: (e: ReactPointerEvent) => void;
  onPointerMove?: (e: ReactPointerEvent) => void;
  onPointerUp?: (e: ReactPointerEvent) => void;
  onPointerCancel?: (e: ReactPointerEvent) => void;
  onClickCapture?: (e: ReactMouseEvent) => void;
  onContextMenu?: (e: ReactMouseEvent) => void;
};

/** Объединить обработчики нескольких жестов (долгое нажатие + свайп) на одном элементе */
export function mergeHandlers(...list: Handlers[]): Required<Handlers> {
  const call =
    <K extends keyof Handlers>(k: K) =>
    (e: Parameters<NonNullable<Handlers[K]>>[0]) => {
      for (const h of list) (h[k] as ((ev: typeof e) => void) | undefined)?.(e);
    };
  return {
    onPointerDown: call('onPointerDown'),
    onPointerMove: call('onPointerMove'),
    onPointerUp: call('onPointerUp'),
    onPointerCancel: call('onPointerCancel'),
    onClickCapture: call('onClickCapture'),
    onContextMenu: call('onContextMenu'),
  };
}

/** Значок под строкой проявляется вместе с её сдвигом */
const ACT_AT = 64;
const rowCss = (v: { x: number }) => ({ transform: v.x ? `translate3d(${SX * v.x}px, 0, 0)` : 'none' });
const actCss = (v: { x: number }) => {
  const k = Math.min(1, Math.abs(v.x) / ACT_AT);
  return { opacity: String(k), transform: `scale(${0.6 + 0.4 * k})` };
};

interface Drag {
  id: number;
  x: number;
  y: number;
  horiz: boolean | null;
  /** путь пальца, которому соответствует место строки в начале жеста */
  raw: number;
  pts: Pt[];
  /** строку поймали на ходу */
  caught: boolean;
}

/**
 * Свайп строки/карточки пальцем (мышью — нет: там меню по правой кнопке).
 * Влево: открывается «Удалить», за половиной ширины или рывком после трети — удаляется сразу (onDelete).
 * Вправо: если есть onRight — за порогом или рывком выполняет его, и строка возвращается на место.
 * Строку ведёт track (transform напрямую), React узнаёт только о смене смысла: сторона, порог, «ведут», «ушла».
 * Отменённый жест (прокрутка, второй палец, звонок) никогда не запускает действие.
 */
export function useSwipeActions({ onDelete, onRight }: { onDelete?: () => void; onRight?: () => void }) {
  /** какой фон под строкой: −1 — «Удалить», 1 — главное действие; держится, пока строка не вернулась */
  const [side, setSide] = useState(0);
  const [armed, setArmed] = useState(false);
  const [gone, setGone] = useState(false);
  const [dragging, setDragging] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const moved = useRef(false);
  const mover = useRef<{ el: HTMLElement; parts: Part<{ x: number }>[]; t: Track<{ x: number }> } | null>(null);
  /** куда строка едет или где стоит: 0 или открытая кнопка */
  const rest = useRef(0);
  /** порог пройден (для отклика — без ожидания рендера) */
  const over = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const ways = (): SwipeWays => ({ w: wrap.current?.offsetWidth || 360, left: !!onDelete, right: !!onRight });
  const row = () => {
    const el = wrap.current?.querySelector<HTMLElement>(':scope > .sw-row');
    if (!el) return null;
    if (mover.current?.el !== el) {
      const parts = [{ el, css: rowCss }];
      mover.current = { el, parts, t: track({ x: 0 }, parts) };
    }
    return mover.current!.t;
  };
  // фон появился — его значок едет вместе со строкой
  useLayoutEffect(() => {
    const m = mover.current;
    const act = wrap.current?.querySelector<HTMLElement>(':scope > .sw-bg .sw-act');
    if (!m || m.t.moving) return;
    m.parts.length = 1;
    if (act) m.parts.push({ el: act, css: actCss });
    m.t.set({});
  }, [side]);

  const settle = (x: number, velocity = 0) => {
    rest.current = x;
    over.current = false;
    setDragging(false);
    setArmed(false);
    const t = row();
    if (!t) return;
    // к месту — без перелёта: под строкой фон только одной стороны
    void t.go({ x }, x && Math.abs(velocity) > 500 ? 'fling' : 'move', { velocity: { x: velocity }, maxOver: x ? 16 : 0.5 }).then((ok) => {
      if (!ok || x) return;
      if (mover.current) mover.current.el.style.transform = '';
      setSide(0);
    });
  };

  // открытая кнопка закрывается касанием в любом другом месте
  useEffect(() => {
    if (!side) return;
    const close = (e: PointerEvent) => {
      if (rest.current && !drag.current && !wrap.current?.contains(e.target as Node)) settle(0);
    };
    document.addEventListener('pointerdown', close, true);
    return () => document.removeEventListener('pointerdown', close, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- settle меняет только refs и состояние этого хука
  }, [side]);

  const remove = (velocity = 0) => {
    const el = wrap.current;
    if (!onDelete || gone || !el) return;
    setGone(true);
    setDragging(false);
    el.dataset.lmOut = 'solid';
    void row()?.go({ x: -el.offsetWidth - 48 }, 'leave', { velocity: { x: Math.min(0, velocity) }, near: 24, untilCross: true });
    // строки уже нет: улетает её узел, соседи сходятся (motion/listMove.ts)
    moveAround([el], onDelete);
    // не удалилась (повтор ушёл на другой день, спросили подтверждение) — вернуть на место
    timer.current = setTimeout(() => {
      if (!wrap.current) return;
      delete wrap.current.dataset.lmOut;
      setGone(false);
      settle(0);
    }, 600);
  };

  /** Жест отменили — на прежнее место, без действия */
  const cancel = () => {
    const d = drag.current;
    drag.current = null;
    if (d && (d.horiz || d.caught)) settle(rest.current);
  };

  const bind: Handlers = {
    onPointerDown: (e) => {
      if (drag.current && drag.current.id !== e.pointerId) return cancel();
      moved.current = false;
      if (e.pointerType === 'mouse' || gone || !e.isPrimary) return;
      const t = mover.current?.t;
      const caught = !!t?.moving;
      const x = caught ? t!.grab().x.x : rest.current;
      drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, horiz: null, raw: swipeRaw(x, ways()), pts: [], caught };
    },
    onPointerMove: (e) => {
      const d = drag.current;
      if (!d || d.id !== e.pointerId || d.horiz === false) return;
      if (d.horiz === null) {
        const mx = Math.abs(e.clientX - d.x);
        const my = Math.abs(e.clientY - d.y);
        if (mx + my <= 9) return;
        d.horiz = mx > my * 1.3;
        if (!d.horiz) return cancel();
        // дальше — от этой точки: без скачка на пройденный порог
        d.x = e.clientX;
        moved.current = true;
        setDragging(true);
      }
      const wy = ways();
      const x = swipePos(d.raw + SX * (e.clientX - d.x), wy);
      d.pts.push({ t: e.timeStamp, p: SX * e.clientX });
      row()?.set({ x });
      setSide(x < 0 && onDelete ? -1 : x > 0 && onRight ? 1 : 0);
      const on = swipeArmed(x, wy);
      if (on && !over.current) hapticTick();
      over.current = on;
      setArmed(on);
    },
    onPointerUp: (e) => {
      const d = drag.current;
      if (!d || d.id !== e.pointerId) return;
      if (!d.horiz) return cancel();
      drag.current = null;
      const v = fingerVelocity(d.pts, e.timeStamp);
      const end = swipeEnd(row()?.read().x.x ?? 0, v, SX * (e.clientX - d.x), ways());
      // рывок сработал раньше порога — тот же тихий отклик
      if ((end === 'delete' || end === 'right') && !over.current) hapticTick();
      if (end === 'delete') return remove(v);
      settle(end === 'open' ? -SWIPE_OPEN : 0, v);
      if (end === 'right') onRight?.();
    },
    onPointerCancel: (e) => {
      if (drag.current?.id === e.pointerId) cancel();
    },
    onClickCapture: (e) => {
      // после свайпа — не нажатие; открытая кнопка — касание закрывает её
      if (!moved.current && !side) return;
      e.stopPropagation();
      e.preventDefault();
      if (!moved.current && rest.current) settle(0);
      moved.current = false;
    },
  };
  return {
    wrap,
    /** сторона: < 0 — видно «Удалить», > 0 — главное действие, 0 — строка на месте */
    dx: side,
    gone,
    dragging,
    /** дотянули до «удалить сразу» / до главного действия */
    armed,
    /** класс обёртки */
    wrapClass: `sw-wrap${side ? ' swiping' : ''}${side > 0 ? ' to-right' : ''}${dragging ? ' dragging' : ''}${gone ? ' gone' : ''}`,
    /** строку двигает track, стиль React ей не нужен (оставлено для разметки строк) */
    style: undefined as CSSProperties | undefined,
    /** «Удалить» на открытой кнопке */
    confirmDelete: (e: ReactMouseEvent) => {
      e.stopPropagation();
      hapticTick();
      remove();
    },
    close: () => settle(0),
    /** жест перехватили (перетаскивание) — строку на место, свайп не продолжать */
    abort: () => {
      drag.current = null;
      moved.current = false;
      if (side) settle(0);
    },
    bind,
  };
}
