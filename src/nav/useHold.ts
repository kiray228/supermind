/** Касание и удержание одной кнопки: коротко — одно, подержал — другое (с откликом). Правая кнопка мыши и клавиша меню — как удержание */
import { useEffect, useRef, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { hapticSelect } from '../ui/haptics';

/** Сколько держать — как у микрофона на главной панели */
export const HOLD_MS = 420;

export function useHold(onTap: () => void, onHold: () => void) {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const at = useRef<{ x: number; y: number } | null>(null);
  const held = useRef(false);
  useEffect(() => () => clearTimeout(timer.current), []);
  const cancel = () => {
    clearTimeout(timer.current);
    at.current = null;
  };
  return {
    onPointerDown(e: ReactPointerEvent) {
      held.current = false;
      clearTimeout(timer.current);
      if (e.button) return;
      at.current = { x: e.clientX, y: e.clientY };
      timer.current = setTimeout(() => {
        held.current = true;
        hapticSelect();
        onHold();
      }, HOLD_MS);
    },
    onPointerMove(e: ReactPointerEvent) {
      const s = at.current;
      if (s && Math.hypot(e.clientX - s.x, e.clientY - s.y) > 12) cancel();
    },
    onPointerUp: cancel,
    onPointerLeave: cancel,
    onPointerCancel: cancel,
    onClick() {
      cancel();
      // удержание уже сработало — отпускание не считается касанием
      if (held.current) {
        held.current = false;
        return;
      }
      onTap();
    },
    onContextMenu(e: ReactMouseEvent) {
      e.preventDefault();
      if (held.current || at.current) return;
      onHold();
    },
  };
}
