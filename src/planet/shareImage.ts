/** Картинка «Моя планета»: сторис 1080×1920 и квадрат 1080×1080. Цвета не зависят от темы приложения */
import { t } from '../i18n/index';
import { hash2, rng } from '../focus/planets';
import { canvasOf, type RGB } from '../focus/noise';
import { EXPORT_FONT } from '../io/exportImage';
import { motionLite } from '../ui/motionMode';
import { growGlobe, reachOf, type Globe } from './globe';
import { lookOf, STAGES } from './model';
import type { PlanetView } from './store';

export type ShareFormat = 'story' | 'square';
const W = 1080;
const HEIGHT: Record<ShareFormat, number> = { story: 1920, square: 1080 };

/** Шар для картинок: крупный, строится один раз на оба вида. null — окно уже закрыли */
export function shareGlobe(v: PlanetView, alive: () => boolean): Promise<Globe | null> {
  const look = lookOf(v.deeds, v.seed);
  const R = Math.min(400, (W / 2 / reachOf(look)) * 1.12);
  // на слабом телефоне раскраска вдвое мельче: память важнее
  return growGlobe(look, { R, tex: motionLite() ? 1024 : 2048, geo: motionLite() ? 256 : 512, once: true }, { work: 24, alive });
}

const rgba = (c: RGB, a: number) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;

function space(ctx: CanvasRenderingContext2D, h: number, cy: number, globe: Globe) {
  const { pal, seed } = globe.world;
  const g = ctx.createRadialGradient(W / 2, cy, 0, W / 2, cy, h * 0.62);
  g.addColorStop(0, '#182150');
  g.addColorStop(0.5, '#0b0e28');
  g.addColorStop(1, '#04050e');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, h);
  const r = rng(hash2(seed, 210));
  // туманность цветов этой планеты
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 9; i++) {
    const x = r() * W;
    const y = r() * h;
    const R = 260 + r() * 460;
    const c = i % 3 ? pal.air : pal.dawn;
    const n = ctx.createRadialGradient(x, y, 0, x, y, R);
    n.addColorStop(0, rgba(c, 0.05 + r() * 0.06));
    n.addColorStop(1, rgba(c, 0));
    ctx.fillStyle = n;
    ctx.fillRect(x - R, y - R, R * 2, R * 2);
  }
  ctx.globalCompositeOperation = 'source-over';
  for (let i = 0; i < h * 0.32; i++) {
    const k = r();
    ctx.globalAlpha = 0.25 + r() * 0.65;
    ctx.fillStyle = r() < 0.2 ? '#bcd4ff' : r() < 0.15 ? '#ffe2bd' : '#ffffff';
    ctx.beginPath();
    ctx.arc(r() * W, r() * h, k > 0.975 ? 3.4 : k > 0.82 ? 2 : 1.2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

/** Одна строка по центру; длинная — мельче, а совсем длинная — с многоточием */
function line(ctx: CanvasRenderingContext2D, text: string, y: number, size: number, weight: number, color: string) {
  ctx.font = `${weight} ${size}px ${EXPORT_FONT}`;
  const wide = ctx.measureText(text).width;
  const k = Math.max(0.55, Math.min(1, (W - 140) / wide));
  ctx.font = `${weight} ${Math.floor(size * k)}px ${EXPORT_FONT}`;
  ctx.fillStyle = color;
  ctx.fillText(text, W / 2, y, W - 100);
}

export async function renderShare(globe: Globe, v: PlanetView, format: ShareFormat): Promise<Blob> {
  const h = HEIGHT[format];
  const cv = canvasOf(W, h);
  const ctx = cv.getContext('2d');
  if (!ctx) throw new Error(t('Не удалось создать изображение'));
  try {
    const story = format === 'story';
    const cy = story ? 860 : 465;
    space(ctx, h, cy, globe);
    globe.draw(ctx, W / 2, cy, { yaw: globe.faceYaw, time: 0 });
    // под буквами — чуть темнее: видно и поверх созвездий
    const shade = ctx.createLinearGradient(0, h - (story ? 620 : 290), 0, h);
    shade.addColorStop(0, 'rgba(4,5,14,0)');
    shade.addColorStop(0.45, 'rgba(4,5,14,.72)');
    shade.addColorStop(1, 'rgba(4,5,14,.86)');
    ctx.fillStyle = shade;
    ctx.fillRect(0, h - (story ? 620 : 290), W, 620);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    const base = story ? 1480 : 946;
    line(ctx, v.name, base, story ? 112 : 84, 800, '#ffffff');
    line(ctx, `${t('день {n}', { n: v.day })} · ${STAGES[v.growth.stage].name}`, base + (story ? 74 : 54), story ? 46 : 36, 500, '#c9d2ff');
    line(ctx, 'supermind.kz', h - (story ? 150 : 28), story ? 32 : 26, 600, 'rgba(201,210,255,.62)');
    return await new Promise<Blob>((ok, no) => cv.toBlob((b) => (b ? ok(b) : no(new Error(t('Не удалось создать изображение')))), 'image/png'));
  } finally {
    cv.width = cv.height = 0; // освободить память (важно для iOS)
  }
}
