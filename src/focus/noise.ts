/** Шум, точки на сфере и мелочи для рисования планет: общее у «Галактики фокуса» (render.ts) и своей планеты (src/planet) */
import { rng } from './planets';

export type RGB = [number, number, number];

export const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const smooth = (a: number, b: number, v: number) => {
  const k = clamp01((v - a) / (b - a));
  return k * k * (3 - 2 * k);
};

// ---------- Шум ----------

export type Noise = (x: number, y: number, z: number) => number;

/** Шум Перлина −1..1 со своей перестановкой */
export function makeNoise(seed: number): Noise {
  const r = rng(seed);
  const p = new Uint8Array(512);
  for (let i = 0; i < 256; i++) p[i] = i;
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [p[i], p[j]] = [p[j], p[i]];
  }
  for (let i = 0; i < 256; i++) p[i + 256] = p[i];
  const grad = (h: number, x: number, y: number, z: number) => {
    const k = h & 15;
    const u = k < 8 ? x : y;
    const v = k < 4 ? y : k === 12 || k === 14 ? x : z;
    return (k & 1 ? -u : u) + (k & 2 ? -v : v);
  };
  return (x, y, z) => {
    const fx = Math.floor(x);
    const fy = Math.floor(y);
    const fz = Math.floor(z);
    const X = fx & 255;
    const Y = fy & 255;
    const Z = fz & 255;
    x -= fx;
    y -= fy;
    z -= fz;
    const u = x * x * x * (x * (x * 6 - 15) + 10);
    const v = y * y * y * (y * (y * 6 - 15) + 10);
    const w = z * z * z * (z * (z * 6 - 15) + 10);
    const A = p[X] + Y;
    const B = p[X + 1] + Y;
    const AA = p[A & 511] + Z;
    const AB = p[(A + 1) & 511] + Z;
    const BA = p[B & 511] + Z;
    const BB = p[(B + 1) & 511] + Z;
    const x1 = grad(p[AA & 511], x, y, z);
    const x2 = grad(p[AB & 511], x, y - 1, z);
    const x3 = grad(p[(AA + 1) & 511], x, y, z - 1);
    const x4 = grad(p[(AB + 1) & 511], x, y - 1, z - 1);
    const l1 = x1 + u * (grad(p[BA & 511], x - 1, y, z) - x1);
    const l2 = x2 + u * (grad(p[BB & 511], x - 1, y - 1, z) - x2);
    const l3 = x3 + u * (grad(p[(BA + 1) & 511], x - 1, y, z - 1) - x3);
    const l4 = x4 + u * (grad(p[(BB + 1) & 511], x - 1, y - 1, z - 1) - x4);
    const a = l1 + v * (l2 - l1);
    return a + w * (l3 + v * (l4 - l3) - a);
  };
}

export function fbm(n: Noise, x: number, y: number, z: number, oct: number): number {
  let sum = 0;
  let amp = 0.5;
  for (let i = 0; i < oct; i++) {
    sum += amp * n(x, y, z);
    x = x * 2.03 + 1.7;
    y = y * 2.03 + 9.2;
    z = z * 2.03 + 4.1;
    amp *= 0.5;
  }
  return sum;
}

/** Острые гребни 0..1 (трещины, хребты): 1 — на самой линии */
export const ridge = (n: Noise, x: number, y: number, z: number, oct: number) => 1 - Math.min(1, Math.abs(fbm(n, x, y, z, oct)) * 3.2);

export function hex(c: string): RGB {
  const v = parseInt(c.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

/** Случайные точки на сфере */
export function points(r: () => number, n: number): Float32Array {
  const out = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const y = r() * 2 - 1;
    const a = r() * Math.PI * 2;
    const q = Math.sqrt(1 - y * y);
    out[i * 3] = q * Math.cos(a);
    out[i * 3 + 1] = y;
    out[i * 3 + 2] = q * Math.sin(a);
  }
  return out;
}

export function canvasOf(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}
