/**
 * Деревья, дома, горы, маяки и лодки: маленькие рисунки «стоя», по пять на разную освещённость (0 — ночь, 4 — день).
 * Свет слева; на правой стороне шара рисунок отражается.
 */
import { canvasOf, type RGB } from '../focus/noise';
import type { Palette } from './terrain';

export type PropKind = 'fir' | 'oak' | 'bloom' | 'sprout' | 'peak' | 'peak2' | 'crag' | 'hut' | 'house' | 'block' | 'tower' | 'spire' | 'beacon' | 'boat' | 'rainbow';

/** Высота и ширина в долях радиуса планеты */
export const PROP_SIZE: Record<PropKind, [number, number]> = {
  fir: [0.115, 0.062],
  oak: [0.092, 0.076],
  bloom: [0.088, 0.076],
  sprout: [0.17, 0.14],
  peak: [0.215, 0.33],
  peak2: [0.175, 0.33],
  crag: [0.16, 0.25],
  hut: [0.105, 0.135],
  house: [0.082, 0.078],
  block: [0.118, 0.07],
  tower: [0.185, 0.07],
  spire: [0.25, 0.074],
  beacon: [0.2, 0.074],
  boat: [0.088, 0.1],
  rainbow: [0.27, 0.52],
};

export const LIGHTS = 5;
/** множители цвета по ступеням освещённости: ночь синяя, рассвет тёплый */
const TINT: RGB[] = [
  [0.13, 0.16, 0.27],
  [0.44, 0.34, 0.36],
  [0.76, 0.62, 0.55],
  [0.98, 0.92, 0.85],
  [1.1, 1.07, 1.02],
];

type Paint = (c: RGB, face?: number) => string;
type Draw = (ctx: CanvasRenderingContext2D, w: number, h: number, c: Paint, night: boolean, pal: Palette) => void;

const poly = (ctx: CanvasRenderingContext2D, fill: string, pts: number[]) => {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
  ctx.closePath();
  ctx.fill();
};
const disc = (ctx: CanvasRenderingContext2D, fill: string, x: number, y: number, r: number) => {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
};
const add = (c: RGB, v: number): RGB => [c[0] + v, c[1] + v, c[2] + v];

const TRUNK: RGB = [104, 72, 52];
const WINDOW = '#ffd27a';
const WALL: RGB = [236, 226, 210];
const ROOF: RGB = [201, 92, 66];
const GLASS: RGB = [138, 182, 224];

const crown = (main: (p: Palette) => RGB, dots: RGB | null): Draw => (ctx, w, h, c, _night, pal) => {
  const m = main(pal);
  poly(ctx, c(TRUNK, 0.8), [w * 0.45, h, w * 0.56, h, w * 0.54, h * 0.6, w * 0.47, h * 0.6]);
  disc(ctx, c(m, 0.62), w * 0.55, h * 0.44, w * 0.41);
  disc(ctx, c(m, 0.86), w * 0.48, h * 0.41, w * 0.37);
  disc(ctx, c(add(m, 26), 1.08), w * 0.4, h * 0.33, w * 0.22);
  if (dots) {
    const f = c(dots, 1.15);
    for (const [x, y, r] of [[0.3, 0.4, 0.07], [0.52, 0.24, 0.06], [0.64, 0.5, 0.07], [0.44, 0.58, 0.06], [0.75, 0.36, 0.05]]) disc(ctx, f, w * x, h * y, w * r);
  }
};

const mountain = (snow: number, peaks: [number, number, number][]): Draw => (ctx, w, h, c, _n, pal) => {
  // [x вершины, высота, полуширина] — дальние первыми
  for (const [px, ph, half] of peaks) {
    const x = w * px;
    const top = h * (1 - ph);
    const l = x - w * half;
    const r = x + w * half;
    // светлее земли: дымка, иначе горы сливаются с ней в бурое пятно
    const rock: RGB = [pal.rock[1][0] * 0.42 + 58, pal.rock[1][1] * 0.42 + 68, pal.rock[1][2] * 0.42 + 84];
    poly(ctx, c(add(rock, 26), 1), [l, h, x, top, x + w * half * 0.16, h * (1 - ph * 0.42), x - w * half * 0.05, h]);
    poly(ctx, c(rock, 0.52), [x - w * half * 0.05, h, x + w * half * 0.16, h * (1 - ph * 0.42), x, top, r, h]);
    if (!snow) continue;
    // снег: зубчатый край, с теневой стороны голубее
    const s = ph * snow;
    const at = (k: number, side: number) => [x + side * w * half * k, h * (1 - ph + ph * k)] as const;
    const k = s / ph;
    const [a1, b1] = at(k, -1);
    const [a2, b2] = at(k * 0.92, 1);
    poly(ctx, c([250, 252, 255], 1.04), [x, top, a1, b1, a1 + (x - a1) * 0.32, b1 - (b1 - top) * 0.16, a1 + (x - a1) * 0.58, b1 + h * 0.03, x + w * half * k * 0.12, b1 - (b1 - top) * 0.14]);
    poly(ctx, c([188, 208, 238], 0.72), [x, top, x + w * half * k * 0.12, b1 - (b1 - top) * 0.14, x + w * half * k * 0.42, b2 + h * 0.03, a2 - w * half * k * 0.22, b2 - (b2 - top) * 0.2, a2, b2]);
  }
  foot(ctx, w, h);
};

const building = (floors: number, cols: number, wall: RGB, cap: (ctx: CanvasRenderingContext2D, w: number, top: number, c: Paint, night: boolean) => void): Draw => (ctx, w, h, c, night) => {
  const top = h * (floors > 6 ? 0.2 : 0.16);
  const x0 = w * 0.18;
  const x1 = w * 0.82;
  const mid = w * 0.6;
  poly(ctx, c(add(wall, 8), 1.02), [x0, h, x0, top, mid, top, mid, h]);
  poly(ctx, c(wall, 0.6), [mid, h, mid, top, x1, top + h * 0.03, x1, h]);
  const fh = (h - top) / (floors + 0.6);
  for (let f = 0; f < floors; f++) {
    for (let k = 0; k < cols; k++) {
      const lit = night && (f * 7 + k * 5) % 4 !== 0;
      ctx.fillStyle = lit ? WINDOW : c([116, 138, 170], 0.95);
      ctx.fillRect(x0 + ((mid - x0) * (k + 0.24)) / cols, top + fh * (f + 0.42), ((mid - x0) / cols) * 0.56, fh * 0.5);
    }
    if (night && f % 2) {
      ctx.fillStyle = '#e8a552';
      ctx.fillRect(mid + (x1 - mid) * 0.3, top + fh * (f + 0.5), (x1 - mid) * 0.4, fh * 0.42);
    }
  }
  cap(ctx, w, top, c, night);
};

/** Подножие растворяется в земле */
const foot = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
  const g = ctx.createLinearGradient(0, h * 0.62, 0, h);
  g.addColorStop(0, '#000');
  g.addColorStop(1, 'transparent');
  ctx.globalCompositeOperation = 'destination-in';
  ctx.fillStyle = g;
  ctx.fillRect(-2, -2, w + 4, h + 4);
  ctx.globalCompositeOperation = 'source-over';
};

const DRAW: Record<PropKind, Draw> = {
  fir(ctx, w, h, c, _n, pal) {
    const m = pal.trees[0];
    poly(ctx, c(TRUNK, 0.75), [w * 0.44, h, w * 0.56, h, w * 0.55, h * 0.78, w * 0.45, h * 0.78]);
    for (const [y0, y1, half] of [[0.4, 0.86, 0.46], [0.2, 0.62, 0.37], [0.02, 0.38, 0.27]]) {
      poly(ctx, c(add(m, 20), 1.04), [w * 0.5, h * y0, w * (0.5 - half), h * y1, w * 0.53, h * (y1 + 0.03)]);
      poly(ctx, c(m, 0.58), [w * 0.5, h * y0, w * 0.53, h * (y1 + 0.03), w * (0.5 + half), h * y1]);
    }
  },
  oak: crown((p) => p.trees[1], null),
  bloom: crown((p) => p.trees[2], [255, 246, 250]),
  sprout(ctx, w, h, c, _n, pal) {
    ctx.strokeStyle = c(pal.trees[1], 0.9);
    ctx.lineWidth = Math.max(1, w * 0.09);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(w * 0.5, h);
    ctx.quadraticCurveTo(w * 0.47, h * 0.6, w * 0.5, h * 0.4);
    ctx.stroke();
    ctx.fillStyle = c(add(pal.trees[1], 26), 1.08);
    ctx.beginPath();
    ctx.ellipse(w * 0.28, h * 0.34, w * 0.27, h * 0.14, 0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = c(pal.trees[1], 0.8);
    ctx.beginPath();
    ctx.ellipse(w * 0.74, h * 0.24, w * 0.27, h * 0.13, -0.6, 0, Math.PI * 2);
    ctx.fill();
  },
  peak: mountain(0.46, [[0.74, 0.6, 0.26], [0.24, 0.5, 0.24], [0.6, 0.76, 0.3], [0.44, 0.98, 0.4]]),
  peak2: mountain(0.4, [[0.8, 0.55, 0.2], [0.28, 0.82, 0.28], [0.58, 0.98, 0.36]]),
  crag: mountain(0, [[0.72, 0.7, 0.27], [0.42, 0.95, 0.4]]),
  // первое жильё — юрта: белый купол с поясом виден и на маленьком шаре
  hut(ctx, w, h, c, night) {
    const felt: RGB = [250, 243, 230];
    const band: RGB = [214, 84, 58];
    const dome = (fill: string, x0: number, x1: number) => {
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.moveTo(w * x0, h * 0.58);
      ctx.quadraticCurveTo(w * (x0 + 0.06), h * 0.24, w * 0.42, h * 0.12);
      ctx.lineTo(w * 0.58, h * 0.12);
      ctx.quadraticCurveTo(w * (x1 - 0.06), h * 0.24, w * x1, h * 0.58);
      ctx.closePath();
      ctx.fill();
    };
    poly(ctx, c(felt, 0.96), [w * 0.07, h * 0.56, w * 0.93, h * 0.56, w * 0.9, h, w * 0.1, h]);
    poly(ctx, c(felt, 0.7), [w * 0.62, h * 0.56, w * 0.93, h * 0.56, w * 0.9, h, w * 0.62, h]);
    dome(c(felt, 1.06), 0.03, 0.97);
    poly(ctx, c(felt, 0.76), [w * 0.6, h * 0.14, w * 0.78, h * 0.27, w * 0.97, h * 0.58, w * 0.66, h * 0.58]);
    poly(ctx, c(band, 1), [w * 0.05, h * 0.53, w * 0.95, h * 0.53, w * 0.94, h * 0.67, w * 0.06, h * 0.67]);
    poly(ctx, c([150, 104, 66], 1), [w * 0.4, h * 0.06, w * 0.6, h * 0.06, w * 0.62, h * 0.16, w * 0.38, h * 0.16]);
    poly(ctx, night ? WINDOW : c([128, 72, 44], 1), [w * 0.32, h * 0.7, w * 0.54, h * 0.7, w * 0.54, h, w * 0.32, h]);
  },
  house(ctx, w, h, c, night) {
    poly(ctx, c(WALL, 1.02), [w * 0.12, h, w * 0.12, h * 0.52, w * 0.6, h * 0.52, w * 0.6, h]);
    poly(ctx, c(WALL, 0.62), [w * 0.6, h, w * 0.6, h * 0.52, w * 0.9, h * 0.56, w * 0.9, h]);
    poly(ctx, c(ROOF, 1.08), [w * 0.04, h * 0.56, w * 0.3, h * 0.1, w * 0.76, h * 0.1, w * 0.64, h * 0.56]);
    poly(ctx, c(ROOF, 0.6), [w * 0.64, h * 0.56, w * 0.76, h * 0.1, w * 0.97, h * 0.6]);
    ctx.fillStyle = night ? WINDOW : c([92, 108, 132], 0.9);
    ctx.fillRect(w * 0.22, h * 0.66, w * 0.13, h * 0.17);
    ctx.fillRect(w * 0.42, h * 0.66, w * 0.13, h * 0.17);
  },
  block: building(3, 2, [240, 230, 214], (ctx, w, top, c) => {
    ctx.fillStyle = c([176, 170, 170], 0.95);
    ctx.fillRect(w * 0.14, top - w * 0.07, w * 0.72, w * 0.09);
  }),
  tower: building(6, 2, [226, 232, 242], (ctx, w, top, c) => {
    ctx.fillStyle = c([150, 160, 178], 0.95);
    ctx.fillRect(w * 0.28, top - w * 0.18, w * 0.4, w * 0.2);
  }),
  spire: building(8, 2, GLASS, (ctx, w, top, c, night) => {
    poly(ctx, c(GLASS, 1.12), [w * 0.18, top, w * 0.48, top - w * 0.62, w * 0.6, top]);
    poly(ctx, c(GLASS, 0.6), [w * 0.6, top, w * 0.48, top - w * 0.62, w * 0.82, top + w * 0.05]);
    if (night) disc(ctx, '#ff7a6b', w * 0.48, top - w * 0.6, Math.max(0.8, w * 0.08));
  }),
  beacon(ctx, w, h, c, night) {
    const red: RGB = [226, 74, 66];
    const white: RGB = [246, 244, 240];
    for (let i = 0; i < 5; i++) {
      const y0 = h * (0.3 + i * 0.14);
      const a = 0.16 + i * 0.024;
      const b = a + 0.024;
      const col = i % 2 ? white : red;
      poly(ctx, c(col, 1.04), [w * (0.5 - a), y0, w * (0.5 + a * 0.2), y0, w * (0.5 + b * 0.2), y0 + h * 0.142, w * (0.5 - b), y0 + h * 0.142]);
      poly(ctx, c(col, 0.62), [w * (0.5 + a * 0.2), y0, w * (0.5 + a), y0, w * (0.5 + b), y0 + h * 0.142, w * (0.5 + b * 0.2), y0 + h * 0.142]);
    }
    ctx.fillStyle = night ? '#fff3c4' : c([255, 236, 170], 1.1);
    ctx.fillRect(w * 0.37, h * 0.17, w * 0.26, h * 0.13);
    poly(ctx, c(red, 0.85), [w * 0.3, h * 0.18, w * 0.5, h * 0.03, w * 0.7, h * 0.18]);
  },
  rainbow(ctx, w, h, _c, night) {
    if (night) return;
    const cols = ['255,92,92', '255,164,64', '255,226,92', '110,220,120', '92,170,255', '176,120,255'];
    ctx.lineWidth = w * 0.026;
    cols.forEach((col, i) => {
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, `rgba(${col},.82)`);
      g.addColorStop(0.7, `rgba(${col},.5)`);
      g.addColorStop(1, `rgba(${col},0)`);
      ctx.strokeStyle = g;
      ctx.beginPath();
      ctx.arc(w / 2, h, w * (0.485 - i * 0.025), Math.PI, 0);
      ctx.stroke();
    });
  },
  boat(ctx, w, h, c, night) {
    poly(ctx, c([250, 248, 242], 1.06), [w * 0.46, h * 0.04, w * 0.1, h * 0.7, w * 0.46, h * 0.7]);
    poly(ctx, c([240, 170, 120], 0.9), [w * 0.52, h * 0.16, w * 0.52, h * 0.7, w * 0.84, h * 0.7]);
    poly(ctx, c([150, 84, 58], 0.95), [w * 0.02, h * 0.76, w * 0.98, h * 0.76, w * 0.8, h * 0.98, w * 0.2, h * 0.98]);
    if (night) disc(ctx, WINDOW, w * 0.5, h * 0.72, w * 0.1);
  },
};

/** Все рисунки на одном холсте: строка — вид, столбцы — освещённость. Семьдесят отдельных холстов стоили телефону дороже самого шара */
export interface Atlas {
  cv: HTMLCanvasElement;
  at: Record<PropKind, { y: number; w: number; h: number }>;
}

/** Набор рисунков под радиус R (в точках холста); scale — насколько крупнее обычного (у значка) */
export function buildAtlas(pal: Palette, R: number, scale: number): Atlas {
  const kinds = Object.keys(DRAW) as PropKind[];
  const at = {} as Atlas['at'];
  let y = 0;
  let wide = 0;
  for (const kind of kinds) {
    const [hh, ww] = PROP_SIZE[kind];
    // не мельче 3 точек: иначе от рисунка остаётся грязь; вокруг — пустая рамка в точку
    const h = Math.max(3, Math.ceil(hh * R * scale)) + 2;
    const w = Math.max(3, Math.ceil(ww * R * scale)) + 2;
    at[kind] = { y, w, h };
    y += h;
    wide = Math.max(wide, w * LIGHTS);
  }
  const cv = canvasOf(wide, y);
  const ctx = cv.getContext('2d')!;
  for (const kind of kinds) {
    const { y: top, w, h } = at[kind];
    TINT.forEach((tint, i) => {
      const c: Paint = (col, face = 1) => {
        // ночью стороны почти не различаются
        const f = i === 0 ? 1 + (face - 1) * 0.35 : face;
        const v = (k: number) => Math.max(0, Math.min(255, Math.round(col[k] * tint[k] * f)));
        return `rgb(${v(0)},${v(1)},${v(2)})`;
      };
      ctx.save();
      ctx.beginPath();
      ctx.rect(i * w, top, w, h);
      ctx.clip();
      ctx.translate(i * w + 1, top + 1);
      DRAW[kind](ctx, w - 2, h - 2, c, i <= 1, pal);
      ctx.restore();
    });
  }
  return { cv, at };
}
