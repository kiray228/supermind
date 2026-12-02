/**
 * Нажатие для деталей набора: сжатие сразу (пресет press), отпускание мягко (pop).
 * Палец уехал дальше 10 px — это не нажатие: сжатие отпускается, click не проходит.
 * Узкие кнопки сжимаются заметнее (.94), широкие — едва (.97).
 */
import { useEffect, useRef } from 'react';
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from 'react';
import { motionLevel, track, type Track } from '../motion/motion';

const SLOP = 10;

export function usePress<T extends HTMLElement>(o: { disabled?: boolean; scale?: number } = {}) {
  const ref = useRef<T>(null);
  const tr = useRef<Track<{ s: number }> | null>(null);
  const moved = useRef(false);
  const off = useRef<(() => void) | null>(null);
  useEffect(() => () => off.current?.(), []);

  const release = () => {
    off.current?.();
    void tr.current?.go({ s: 1 }, 'pop');
  };

  return {
    ref,
    onPointerDown(e: ReactPointerEvent<T>) {
      moved.current = false;
      const el = ref.current;
      if (!el || o.disabled || !e.isPrimary || (e.pointerType === 'mouse' && e.button) || motionLevel() === 'reduced') return;
      tr.current ??= track({ s: 1 }, [{ el, css: (v) => ({ transform: v.s === 1 ? 'none' : `scale(${v.s})` }) }]);
      void tr.current.go({ s: o.scale ?? (el.offsetWidth > 150 ? 0.97 : 0.94) }, 'press');
      const { pointerId: id, clientX: x0, clientY: y0 } = e;
      const on = (ev: PointerEvent) => {
        if (ev.pointerId !== id) return;
        if (ev.type === 'pointermove') {
          if (Math.hypot(ev.clientX - x0, ev.clientY - y0) <= SLOP) return;
          moved.current = true;
        }
        release();
      };
      off.current?.();
      const names = ['pointermove', 'pointerup', 'pointercancel'] as const;
      names.forEach((n) => window.addEventListener(n, on, true));
      off.current = () => {
        names.forEach((n) => window.removeEventListener(n, on, true));
        off.current = null;
      };
    },
    /** после сдвига пальца — не нажатие */
    onClickCapture(e: ReactMouseEvent<T>) {
      if (!moved.current) return;
      moved.current = false;
      e.preventDefault();
      e.stopPropagation();
    },
  };
}
