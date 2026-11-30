/** Жест «смахнуть лист вниз»: когда начинается и чем кончается. Чистая логика — DOM в sheetMotion.ts */

/** Полоса у верхнего края листа (ручка), за которую его можно тянуть, px */
export const GRAB_H = 44;
/** До этого сдвига палец ещё не выбрал направление, px */
export const DRAG_SLOP = 8;
/** Рывок вниз: скорость, px/мс, и наименьший путь, px */
export const FLICK_V = 0.5;
export const FLICK_MIN = 24;
/** Скорость считается по последним движениям: задержал палец перед отпусканием — рывка нет, мс */
const SPEED_WINDOW = 100;

export type DragIntent = 'wait' | 'drag' | 'skip';

/** Что делает палец, сдвинувшийся на dx, dy: ещё не ясно, тянет лист вниз или это другой жест (вверх, вбок) */
export function dragIntent(dx: number, dy: number): DragIntent {
  if (Math.abs(dx) < DRAG_SLOP && Math.abs(dy) < DRAG_SLOP) return 'wait';
  return dy > Math.abs(dx) * 1.2 ? 'drag' : 'skip';
}

export interface DragPoint {
  t: number;
  y: number;
}

/** Скорость пальца в момент отпускания, px/мс: вниз — больше нуля */
export function releaseSpeed(points: DragPoint[], now: number): number {
  const recent = points.filter((p) => now - p.t <= SPEED_WINDOW);
  if (recent.length < 2) return 0;
  const first = recent[0];
  const last = recent[recent.length - 1];
  return (last.y - first.y) / Math.max(16, now - first.t);
}

/** Сколько надо протянуть лист этой высоты без рывка, px */
export const closeDistance = (height: number) => Math.max(72, Math.min(height * 0.3, 220));

/** Лист отпустили: сдвиг вниз, скорость и высота листа → закрыть или вернуть на место */
export function sheetRelease({ offset, speed, height }: { offset: number; speed: number; height: number }): 'close' | 'back' {
  // потянул и повёл обратно вверх — передумал
  if (offset <= 0 || speed <= -0.3) return 'back';
  if (speed >= FLICK_V && offset >= FLICK_MIN) return 'close';
  return offset >= closeDistance(height) ? 'close' : 'back';
}
