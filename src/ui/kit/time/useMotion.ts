/** Мелкое движение страниц времени: подстраница въезжает (move), неверный ввод вздрагивает (joy с толчком) */
import { useLayoutEffect, useRef } from 'react';
import { motionLevel, track, type Track } from '../../motion/motion';
import { SX } from '../../dir';

/** Подстраница въезжает сбоку (страница ↔ страница), полка — снизу (axis 'y'): move */
export function useSlideIn<T extends HTMLElement>(from = 28, axis: 'x' | 'y' = 'x') {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || motionLevel() === 'reduced') return;
    const at = (d: number) => (!d ? 'none' : axis === 'x' ? `translate3d(${SX * d}px, 0, 0)` : `translate3d(0, ${d}px, 0)`);
    const m = track({ x: from, o: 0 }, [{ el, css: (v) => ({ transform: at(v.x), opacity: String(Math.min(1, Math.max(0, v.o))) }) }]);
    void m.go({ x: 0, o: 1 }, 'move');
    return () => void m.grab();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- только при появлении
  }, []);
  return ref;
}

/** Растёт n — элемент толкнуло вбок, пружина возвращает (неверная клавиша) */
export function useShake(el: () => HTMLElement | null, n: number) {
  const last = useRef(n);
  const tr = useRef<Track<{ x: number }> | null>(null);
  useLayoutEffect(() => {
    if (n === last.current) return;
    last.current = n;
    const node = el();
    if (!node || motionLevel() === 'reduced') return;
    tr.current?.grab();
    tr.current = track({ x: 0 }, [{ el: node, css: (v) => ({ transform: v.x ? `translate3d(${v.x}px, 0, 0)` : 'none' }) }]);
    void tr.current.go({ x: 0 }, 'joy', { velocity: { x: motionLevel() === 'lite' ? 240 : 520 } });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- вздрагивает только по счётчику
  }, [n]);
}
