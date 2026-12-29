/** Неподвижная планета картинкой: значок на «Сегодня», карточка новой ступени. Считается кусочками, память сразу отдаётся */
import type { Look } from './model';
import { growGlobe, reachOf } from './globe';
import { canvasOf } from '../focus/noise';

export interface SpriteOptions {
  w: number;
  h: number;
  /** крупная (карточка) или значок: у значка меньше деталей */
  big?: boolean;
  night?: boolean;
  /** считать не спеша: экран важнее */
  gently?: boolean;
}

export async function planetSprite(full: Look, o: SpriteOptions): Promise<string | null> {
  // на значке луна — точка: без неё планета крупнее
  const look = o.big ? full : { ...full, moons: 0 };
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  const R = Math.min(o.w / 2 / reachOf(look), o.h / 2 / 1.24) * dpr;
  const g = await growGlobe(look, o.big ? { R, tex: 512, geo: 256, once: true } : { R, tex: 256, geo: 128, props: 1.25, crowd: 0.18, once: true }, o.gently ? { work: 6, pause: 20 } : { work: 14 });
  if (!g) return null;
  const cv = canvasOf(Math.round(o.w * dpr), Math.round(o.h * dpr));
  g.draw(cv.getContext('2d')!, cv.width / 2, cv.height / 2, { yaw: g.faceYaw, time: 0, day: o.night ? 0 : 1 });
  g.destroy();
  // Safari не умеет WebP и вернёт PNG
  const src = cv.toDataURL('image/webp', 0.92);
  cv.width = cv.height = 0;
  return src;
}
