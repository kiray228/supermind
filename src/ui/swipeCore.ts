/** Свайп строки: где строка под пальцем и чем кончается жест (без DOM — проверяется тестами) */
import { pickStop, project, rubber, unrubber } from './motion/springCore.ts';

/** Открытая кнопка «Удалить» */
export const SWIPE_OPEN = 96;
/** Вправо: отсюда — главное действие */
export const SWIPE_RIGHT = 84;
/** Палец прошёл меньше — это ещё не рывок */
const FLICK_MIN = 40;
/** Короткая «докатка»: строка — не прокрутка */
const RATE = 0.99;
/** Мягкий упор: дальше этого строка не тянется */
const GIVE_RIGHT = 120;
const GIVE_SHUT = 48;

export interface SwipeWays {
  /** ширина строки */
  w: number;
  left: boolean;
  right: boolean;
}

/** Путь пальца → место строки: в разрешённую сторону 1:1, дальше — с нарастающим сопротивлением */
export function swipePos(raw: number, { w, left, right }: SwipeWays): number {
  if (raw > 0) return right ? (raw > SWIPE_RIGHT ? SWIPE_RIGHT + rubber(raw - SWIPE_RIGHT, GIVE_RIGHT) : raw) : rubber(raw, GIVE_SHUT);
  return left ? Math.max(-w, raw) : rubber(raw, GIVE_SHUT);
}

/** Обратно: место строки → путь пальца (схватили на ходу — строка не прыгает) */
export function swipeRaw(x: number, { left, right }: SwipeWays): number {
  if (x > 0) return right ? (x > SWIPE_RIGHT ? SWIPE_RIGHT + unrubber(x - SWIPE_RIGHT, GIVE_RIGHT) : x) : unrubber(x, GIVE_SHUT);
  return left ? x : unrubber(x, GIVE_SHUT);
}

/** Отпустишь здесь не спеша — сработает действие (на этом пороге один тихий отклик) */
export const swipeArmed = (x: number, { w, left, right }: SwipeWays) => (x < 0 ? left && -x > w * 0.5 : right && x >= SWIPE_RIGHT);

export type SwipeEnd = 'delete' | 'right' | 'open' | 'close';

/**
 * Палец отпустили: x — место строки, v — скорость (px/с), travel — сколько прошёл палец.
 * Удаление сразу — только за половиной ширины или рывком, который начался уже за третью: случайный рывок
 * лишь открывает кнопку. Движение назад отменяет действие даже за порогом.
 */
export function swipeEnd(x: number, v: number, travel: number, ways: SwipeWays): SwipeEnd {
  const { w, left, right } = ways;
  const away = Math.sign(x) * v;
  const back = away < -300;
  const aim = Math.abs(x + project(v, RATE));
  const armed = swipeArmed(x, ways) && !back;
  if (x > 0) return right && (armed || (travel >= FLICK_MIN && away >= 400 && x >= FLICK_MIN && aim >= SWIPE_RIGHT * 1.15)) ? 'right' : 'close';
  if (!left) return 'close';
  if (armed || (away > 0 && -x > w * 0.35 && aim > w * 0.7)) return 'delete';
  if (Math.abs(travel) < FLICK_MIN / 2) return -x > SWIPE_OPEN / 2 ? 'open' : 'close';
  return pickStop(x, v, [-SWIPE_OPEN, 0], RATE) ? 'open' : 'close';
}
