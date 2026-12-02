/** Шаг назад внутри окна для React: страница поля, цифровой блок, вложенная полка (реестр — overlay/stack) */
import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { addBackStep } from './stack';

/**
 * Пока on, Escape и «назад» в окне, где лежит ref, зовут fn (вернуть страницу, свернуть), а не закрывают окно.
 * Включённый позже — раньше: вложенная страница уходит первой.
 */
export function useBack(ref: RefObject<Element | null>, on: boolean, fn: () => void) {
  const latest = useRef(fn);
  useLayoutEffect(() => {
    latest.current = fn;
  });
  useEffect(() => {
    const el = ref.current;
    if (!on || !el) return;
    return addBackStep(el, () => latest.current());
  }, [on, ref]);
}
