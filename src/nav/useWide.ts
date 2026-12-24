/** Широкий экран: слева боковая панель. Уже — телефон, панель внизу */
import { useSyncExternalStore } from 'react';

const WIDE = '(min-width: 761px)';
const subscribe = (cb: () => void) => {
  const mq = window.matchMedia(WIDE);
  mq.addEventListener('change', cb);
  return () => mq.removeEventListener('change', cb);
};
export const isWide = () => window.matchMedia(WIDE).matches;
export const useWide = () => useSyncExternalStore(subscribe, isWide);
