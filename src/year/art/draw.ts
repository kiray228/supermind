/** Картинка «План на год»: четыре стиля, два размера. Цвета не зависят от темы приложения */
import { dawn } from './dawn';
import { night } from './night';
import { Pen, type YearArt } from './pen';
import { poster } from './poster';
import { ticket } from './ticket';

export type { ArtGoal, YearArt } from './pen';

const PAINT = { night, dawn, poster, ticket };
export type ArtStyle = keyof typeof PAINT;
export const ART_STYLES = Object.keys(PAINT) as ArtStyle[];

/** story — 9:16 для сторис, post — 4:5 для ленты */
export type ArtFormat = 'story' | 'post';
export const ART_SIZE: Record<ArtFormat, { w: number; h: number }> = { story: { w: 1080, h: 1920 }, post: { w: 1080, h: 1350 } };

/** Нарисовать на холсте; scale < 1 — миниатюра. false — холста нет (не хватило памяти) */
export function drawYear(canvas: HTMLCanvasElement, art: YearArt, style: ArtStyle, format: ArtFormat, scale = 1): boolean {
  const { w, h } = ART_SIZE[format];
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const c = canvas.getContext('2d');
  if (!c) return false;
  c.save();
  c.setTransform(scale, 0, 0, scale, 0, 0);
  PAINT[style](new Pen(c, w, h, art));
  c.restore();
  return true;
}
