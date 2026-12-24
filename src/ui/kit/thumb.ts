/**
 * Бегунок, который ведёт палец: общая механика сегментов и переключателя.
 * Место — в долях шага (0…count−1), поэтому смена языка, ширины и поворот экрана его не сбивают.
 * Палец 1:1, у концов — резинка, отпустили — к ближайшему с учётом скорости. Отменённый жест ничего не выбирает.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from 'react';
import { hapticSelection } from '../haptics';
import { track, type Part, type Track } from '../motion/motion';
import { fingerVelocity, pickStop, rubber, type Pt } from '../motion/springCore';
import { SX } from '../dir';

type V = { i: number };

interface Options {
  count: number;
  /** выбранное место */
  index: number;
  /** ход одного шага, px */
  step: () => number;
  onPick: (i: number) => void;
  parts: () => Part<V>[];
  disabled?: boolean;
  /** вести можно, начав с любого места (сегменты — только с выбранного) */
  anywhere?: boolean;
}

export function useThumb({ count, index, step, onPick, parts, disabled, anywhere }: Options) {
  const t = useRef<Track<V> | null>(null);
  const drag = useRef<{ id: number; x: number; y: number; from: number; on: boolean; near: number; pts: Pt[] } | null>(null);
  const moved = useRef(false);
  const speed = useRef(0);
  const shown = useRef(index);
  /** отпустили: встать на выбранное, даже если родитель его не поменял */
  const [drops, setDrops] = useState(0);

  useLayoutEffect(() => {
    t.current ??= track({ i: index }, parts());
    const v = speed.current;
    speed.current = 0;
    if (shown.current === index && !t.current.moving && t.current.read().x.i === index) return t.current.set({ i: index });
    shown.current = index;
    void t.current.go({ i: index }, 'snappy', { velocity: { i: v }, maxOver: 0.12 });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- части и место бегунка живут вместе с элементом
  }, [index, drops]);
  useEffect(() => () => void t.current?.grab(), []);

  const finish = (e: ReactPointerEvent, ok: boolean) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    if (!d.on || !t.current) return;
    const v = ok ? fingerVelocity(d.pts, e.timeStamp) / step() : 0;
    speed.current = v;
    if (ok) {
      const stops = Array.from({ length: count }, (_, k) => k);
      // пороги движка — в px: считаем в них
      const s = step();
      const to = Math.round(pickStop(t.current.read().x.i * s, v * s, stops.map((k) => k * s), 0.99) / s);
      if (to !== d.near) hapticSelection();
      if (to !== index) onPick(to);
    }
    setDrops((n) => n + 1);
  };

  return {
    onPointerDown(e: ReactPointerEvent) {
      moved.current = false;
      if (disabled || !e.isPrimary || (e.pointerType === 'mouse' && e.button) || !t.current) return;
      const box = e.currentTarget.getBoundingClientRect();
      const at = Math.floor(((SX > 0 ? e.clientX - box.left : box.right - e.clientX) / box.width) * count);
      if (!anywhere && at !== index) return;
      const from = t.current.moving ? t.current.grab().x.i : t.current.read().x.i;
      drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, from, on: false, near: index, pts: [] };
    },
    onPointerMove(e: ReactPointerEvent) {
      const d = drag.current;
      if (!d || d.id !== e.pointerId || !t.current) return;
      if (!d.on) {
        const mx = Math.abs(e.clientX - d.x);
        if (mx < 5 || mx < Math.abs(e.clientY - d.y)) return;
        // отсчёт — от точки касания (как у ползунка): каретка остаётся под пальцем, первые 5 px не теряются
        d.on = true;
        moved.current = true;
        e.currentTarget.setPointerCapture(e.pointerId);
      }
      d.pts.push({ t: e.timeStamp, p: SX * e.clientX });
      const max = count - 1;
      const raw = d.from + (SX * (e.clientX - d.x)) / step();
      const i = raw < 0 ? rubber(raw, 0.5) : raw > max ? max + rubber(raw - max, 0.5) : raw;
      t.current.set({ i });
      const near = Math.max(0, Math.min(max, Math.round(i)));
      if (near !== d.near) hapticSelection();
      d.near = near;
    },
    onPointerUp: (e: ReactPointerEvent) => finish(e, true),
    onPointerCancel: (e: ReactPointerEvent) => finish(e, false),
    /** после ведения — не нажатие */
    onClickCapture(e: ReactMouseEvent) {
      if (!moved.current) return;
      moved.current = false;
      e.preventDefault();
      e.stopPropagation();
    },
  };
}
