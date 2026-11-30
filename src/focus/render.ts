/**
 * Процедурная графика планет (canvas 2D, без картинок и библиотек). Поверхность — шум на сфере, свет, облака,
 * свечение края; кольца и спутники рисуются поверх. Всё выводится из типа и зерна — планета везде одинаковая.
 * Крупная планета: текстура считается один раз (частями, чтобы не подвешивать экран), а кадр вращения —
 * просто выборка по заранее посчитанной таблице. Маленькие — готовые спрайты из очереди.
 */
import { hash2, planetTraits, planetType, rng, type PlanetId, type Traits } from './planets';

type RGB = [number, number, number];

export const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

/** Точка поверхности */
interface Sample {
  r: number;
  g: number;
  b: number;
  /** светится само (лава, огни), 0..1 */
  e: number;
  /** блестит (вода, лёд), 0..1 */
  gl: number;
  /** высота — для рельефа */
  h: number;
}
type Shader = (x: number, y: number, z: number, o: Sample) => void;

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a: number, b: number, v: number) => {
  const k = clamp01((v - a) / (b - a));
  return k * k * (3 - 2 * k);
};

// ---------- Шум ----------

type Noise = (x: number, y: number, z: number) => number;

/** Шум Перлина −1..1 со своей перестановкой */
function makeNoise(seed: number): Noise {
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

function fbm(n: Noise, x: number, y: number, z: number, oct: number): number {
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
const ridge = (n: Noise, x: number, y: number, z: number, oct: number) => 1 - Math.min(1, Math.abs(fbm(n, x, y, z, oct)) * 3.2);

// ---------- Цвет ----------

function hex(c: string): RGB {
  const v = parseInt(c.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

/** Повернуть оттенок, сохранив яркость */
function shift([r, g, b]: RGB, deg: number): RGB {
  const a = (deg * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  const f = (v: number) => Math.min(255, Math.max(0, v));
  return [
    f((0.299 + 0.701 * c + 0.168 * s) * r + (0.587 - 0.587 * c + 0.33 * s) * g + (0.114 - 0.114 * c - 0.497 * s) * b),
    f((0.299 - 0.299 * c - 0.328 * s) * r + (0.587 + 0.413 * c + 0.035 * s) * g + (0.114 - 0.114 * c + 0.292 * s) * b),
    f((0.299 - 0.3 * c + 1.25 * s) * r + (0.587 - 0.588 * c - 1.05 * s) * g + (0.114 + 0.886 * c - 0.203 * s) * b),
  ];
}

/** Плавная шкала цветов: таблица на 256 значений */
function ramp(stops: [number, string][], hue = 0): (t: number, o: Sample) => void {
  const tab = new Float32Array(256 * 3);
  const cs = stops.map(([at, c]) => [at, shift(hex(c), hue)] as const);
  for (let i = 0; i < 256; i++) {
    const v = i / 255;
    let k = 0;
    while (k < cs.length - 2 && v > cs[k + 1][0]) k++;
    const [a, ca] = cs[k];
    const [b, cb] = cs[k + 1];
    const f = clamp01((v - a) / (b - a || 1));
    for (let j = 0; j < 3; j++) tab[i * 3 + j] = ca[j] + (cb[j] - ca[j]) * f;
  }
  return (v, o) => {
    const i = (clamp01(v) * 255 + 0.5) | 0;
    o.r = tab[i * 3];
    o.g = tab[i * 3 + 1];
    o.b = tab[i * 3 + 2];
  };
}

const mixTo = (o: Sample, c: RGB, k: number) => {
  o.r += (c[0] - o.r) * k;
  o.g += (c[1] - o.g) * k;
  o.b += (c[2] - o.b) * k;
};

/** Случайные точки на сфере */
function points(r: () => number, n: number): Float32Array {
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

// ---------- Поверхности ----------

const SHADERS: Record<PlanetId, (tr: Traits, n: Noise, r: () => number) => Shader> = {
  basalt(tr, n, r) {
    const pal = ramp([[0, '#2f2b2b'], [0.35, '#5e5650'], [0.6, '#8d8177'], [0.85, '#b9aa9b'], [1, '#e2d6c8']], tr.hue);
    const N = 46;
    const c = points(r, N);
    const rad = Array.from({ length: N }, (_, i) => (i < 7 ? 0.2 + r() * 0.16 : 0.05 + r() * 0.11));
    return (x, y, z, o) => {
      let h = 0.5 + fbm(n, x * 1.9, y * 1.9, z * 1.9, 5) * 0.8;
      for (let i = 0; i < N; i++) {
        const d2 = 2 - 2 * (x * c[i * 3] + y * c[i * 3 + 1] + z * c[i * 3 + 2]);
        const q = rad[i];
        if (d2 > q * q * 1.7) continue;
        const d = Math.sqrt(Math.max(0, d2)) / q;
        if (d < 0.95) h -= 0.24 * (1 - d * d * d * d);
        const e = (d - 1.02) / 0.17;
        h += 0.17 * Math.exp(-e * e);
      }
      pal(h, o);
      o.h = h;
    };
  },
  oasis(tr, n) {
    const sea = ramp([[0, '#0b2c5c'], [0.6, '#15629a'], [1, '#4fc3c9']], tr.hue * 0.5);
    const land = ramp([[0, '#e8d9a0'], [0.12, '#7fae55'], [0.45, '#3f7d46'], [0.7, '#8a7a55'], [1, '#f3f1ec']], tr.hue);
    const snow: RGB = [244, 250, 255];
    return (x, y, z, o) => {
      const q = n(x * 1.3 + 5, y * 1.3, z * 1.3) * 0.5;
      const v = fbm(n, x * 1.5 + q, y * 1.5 + q, z * 1.5, 6) * 1.7;
      if (v < 0.03) {
        sea(smooth(-0.6, 0.03, v), o);
        o.gl = 0.9;
        o.h = 0.5;
      } else {
        const m = fbm(n, x * 3.1 + 20, y * 3.1, z * 3.1, 3);
        land(Math.min(1, (v - 0.03) * 1.25 + m * 0.3), o);
        o.h = 0.5 + v * 0.8;
      }
      const ice = smooth(0.8, 0.9, Math.abs(y) + n(x * 4, y * 4, z * 4) * 0.1);
      if (ice) {
        mixTo(o, snow, ice);
        o.gl *= 1 - ice * 0.6;
      }
    };
  },
  amber(tr, n) {
    const pal = ramp([[0, '#6b2f16'], [0.3, '#b5622a'], [0.6, '#e0a352'], [0.85, '#f5d391'], [1, '#fff0c9']], tr.hue * 0.7);
    return (x, y, z, o) => {
      const w = fbm(n, x * 1.6, y * 1.6, z * 1.6, 4);
      const dunes = Math.sin((y * 9 + w * 9 + x * 2) * 2.2) * 0.5 + 0.5;
      const canyon = smooth(0.84, 0.98, ridge(n, x * 1.2 + 7, y * 1.6, z * 1.2, 4));
      const h = 0.46 + w * 0.6 + dunes * 0.17 - canyon * 0.36;
      pal(h, o);
      o.h = h;
    };
  },
  frost(tr, n) {
    const pal = ramp([[0, '#5d93c4'], [0.4, '#a9d2ee'], [0.7, '#e3f3fc'], [1, '#ffffff']], tr.hue);
    const deep = shift([24, 92, 168], tr.hue);
    return (x, y, z, o) => {
      const v = fbm(n, x * 2, y * 2, z * 2, 4);
      const c1 = smooth(0.87, 0.99, ridge(n, x * 1.5, y * 1.5, z * 1.5, 3));
      const c2 = smooth(0.86, 1, ridge(n, x * 3.2 + 11, y * 3.2, z * 3.2, 2)) * 0.5;
      const crack = Math.max(c1, c2);
      pal(0.62 + v * 0.9, o);
      mixTo(o, deep, crack * 0.85);
      o.e = crack * 0.16;
      o.gl = 0.55 * (1 - crack);
      o.h = 0.5 + v * 0.35 - crack * 0.2;
    };
  },
  forge(tr, n, r) {
    const pal = ramp([[0, '#120c0e'], [0.5, '#33201f'], [0.8, '#5b3a30'], [1, '#8a5a44']], tr.hue * 0.4);
    const lava = ramp([[0, '#8c1206'], [0.4, '#f0470f'], [0.75, '#ffa32b'], [1, '#fff0a8']], tr.hue * 0.4);
    const N = 9;
    const c = points(r, N);
    const hot: Sample = { r: 0, g: 0, b: 0, e: 0, gl: 0, h: 0 };
    return (x, y, z, o) => {
      const v = fbm(n, x * 2.1, y * 2.1, z * 2.1, 5);
      const crack = smooth(0.82, 0.99, ridge(n, x * 1.35 + v * 0.35, y * 1.35, z * 1.35 + 4, 4));
      let glow = crack;
      let h = 0.5 + v * 0.8 - crack * 0.15;
      for (let i = 0; i < N; i++) {
        const d = Math.sqrt(Math.max(0, 2 - 2 * (x * c[i * 3] + y * c[i * 3 + 1] + z * c[i * 3 + 2]))) / 0.17;
        if (d > 1.4) continue;
        h += 0.28 * Math.exp(-((d - 0.5) * (d - 0.5)) / 0.08);
        glow = Math.max(glow, smooth(0.42, 0.1, d), smooth(1.4, 0.3, d) * 0.35);
      }
      pal(h, o);
      lava(glow, hot);
      mixTo(o, [hot.r, hot.g, hot.b], smooth(0.05, 0.5, glow));
      o.e = smooth(0.05, 0.6, glow);
      o.h = h;
    };
  },
  azure(tr, n) {
    const sea = ramp([[0, '#04225e'], [0.45, '#0b5cb5'], [0.8, '#27a3e0'], [1, '#8aeaf0']], tr.hue * 0.7);
    const isle = ramp([[0, '#f4e6b4'], [0.4, '#6fb765'], [1, '#2e7a4d']], tr.hue * 0.5);
    return (x, y, z, o) => {
      const v = fbm(n, x * 2.5, y * 2.5, z * 2.5, 5) * 1.5;
      const swell = fbm(n, x * 5 + 3, y * 9, z * 5, 2) * 0.16;
      if (v > 0.5) {
        isle((v - 0.5) * 4, o);
        o.h = 0.4 + v * 0.5;
      } else {
        sea(smooth(-0.75, 0.5, v) * 0.95 + swell, o);
        o.gl = 1;
        o.h = 0.5 + swell * 0.3;
      }
    };
  },
  vortex(tr, n, r) {
    const pal = ramp([[0, '#5f2f27'], [0.2, '#a85f3f'], [0.42, '#e6bf92'], [0.58, '#f7ead2'], [0.75, '#c98a5c'], [1, '#7b4334']], tr.hue * 0.7);
    const spot = shift([206, 66, 38], tr.hue * 0.7);
    const sy = (r() < 0.5 ? -1 : 1) * (0.22 + r() * 0.2);
    const sa = r() * Math.PI * 2;
    const bands = 3.4 + r() * 1.6;
    const q = Math.sqrt(1 - sy * sy);
    const sx = q * Math.cos(sa);
    const sz = q * Math.sin(sa);
    return (x, y, z, o) => {
      const dx = x - sx;
      const dy = (y - sy) * 2;
      const dz = z - sz;
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz) / 0.38;
      const swirl = d < 1.6 ? smooth(1.6, 0.4, d) : 0;
      const turb = fbm(n, x * 2.4, y * 6, z * 2.4, 5);
      // полосы разной ширины, у бури они закручиваются
      const yy = y + turb * (0.1 + swirl * 0.16) + swirl * 0.05 * Math.sin(d * 9);
      const fine = fbm(n, x * 3, y * 26, z * 3, 2) * 0.12;
      pal(0.5 + fbm(n, 5.3, yy * bands, 1.1, 3) * 1.5 + fine, o);
      if (d < 1.05) mixTo(o, d < 0.28 ? [245, 190, 140] : spot, smooth(1.02, 0.72, d + turb * 0.2) * (0.72 + 0.2 * Math.sin(d * 16 + turb * 5)));
      o.h = 0.5 + fine * 0.3;
    };
  },
  crown(tr, n) {
    const pal = ramp([[0, '#8f7a4e'], [0.3, '#cdb57c'], [0.55, '#f2e3b6'], [0.8, '#dcc596'], [1, '#a98f62']], tr.hue * 0.8);
    return (x, y, z, o) => {
      const turb = fbm(n, x * 1.4, y * 4, z * 1.4, 3) * 0.22;
      const fine = fbm(n, x * 1.6, y * 30, z * 1.6, 2) * 0.22;
      pal(0.5 + fbm(n, 2.7, (y + turb * 0.16) * 4.4, 6.1, 3) * 1.35 + fine, o);
      const pole = smooth(0.72, 0.98, Math.abs(y));
      mixTo(o, [120, 150, 165], pole * 0.45);
      o.h = 0.5;
    };
  },
  gem(tr, n, r) {
    const N = 64;
    const c = points(r, N);
    const pal = ramp([[0, '#3a1a78'], [0.3, '#7a3fd0'], [0.55, '#d06be8'], [0.8, '#6fd3f7'], [1, '#fff1ff']], tr.hue * 2);
    const tone = Array.from({ length: N }, () => r());
    return (x, y, z, o) => {
      const w = n(x * 3, y * 3, z * 3) * 0.05;
      let best = -2;
      let next = -2;
      let id = 0;
      for (let i = 0; i < N; i++) {
        const d = (x + w) * c[i * 3] + (y - w) * c[i * 3 + 1] + z * c[i * 3 + 2];
        if (d > best) {
          next = best;
          best = d;
          id = i;
        } else if (d > next) next = d;
      }
      // грань: у каждой ячейки свой тон и наклон, между ними — светящийся шов
      const edge = smooth(0.03, 0.004, best - next);
      const slope = (x - c[id * 3]) * 1.6 + (y - c[id * 3 + 1]) * 1.9;
      pal(tone[id] * 0.75 + 0.12 + slope * 0.5, o);
      mixTo(o, [255, 235, 255], edge * 0.75);
      o.e = edge * 0.5 + tone[id] * 0.1;
      o.gl = 0.9;
      o.h = 0.5 + (best - 0.9) * 2;
    };
  },
  firefly(tr, n) {
    const pal = ramp([[0, '#04121a'], [0.4, '#0b2f33'], [0.7, '#17524a'], [1, '#2f7d62']], tr.hue);
    const glow1 = shift([96, 255, 190], tr.hue * 1.5);
    const glow2 = shift([80, 190, 255], tr.hue * 1.5);
    return (x, y, z, o) => {
      const v = fbm(n, x * 1.8, y * 1.8, z * 1.8, 5);
      const net = smooth(0.8, 1, ridge(n, x * 2.6, y * 2.6, z * 2.6 + 8, 3));
      const dots = smooth(0.34, 0.6, n(x * 17, y * 17, z * 17)) * smooth(-0.15, 0.25, v);
      const lit = Math.min(1, net * 0.7 * smooth(-0.1, 0.2, v) + dots);
      pal(0.5 + v * 1.1, o);
      const k = smooth(-0.2, 0.2, fbm(n, x * 1.2 + 30, y * 1.2, z * 1.2, 2));
      mixTo(o, [glow1[0] + (glow2[0] - glow1[0]) * k, glow1[1] + (glow2[1] - glow1[1]) * k, glow1[2] + (glow2[2] - glow1[2]) * k], lit * 0.9);
      o.e = lit;
      o.gl = v < -0.12 ? 0.6 : 0;
      o.h = 0.5 + v * 0.6;
    };
  },
  aurora(tr, n) {
    const pal = ramp([[0, '#0a1030'], [0.4, '#1c2c63'], [0.7, '#3f5597'], [1, '#8ea4d8']], tr.hue);
    const a = shift([92, 255, 178], tr.hue);
    const b = shift([214, 92, 255], tr.hue);
    return (x, y, z, o) => {
      const v = fbm(n, x * 1.9, y * 1.9, z * 1.9, 5);
      pal(0.48 + v, o);
      const lat = Math.abs(y) + fbm(n, x * 2.2 + 3, 0.5, z * 2.2, 3) * 0.34;
      const curtain = Math.exp(-(((lat - 0.68) / 0.1) ** 2)) * (0.55 + 0.45 * Math.abs(n(x * 14, 2, z * 14)) * 2);
      const k = smooth(0.6, 0.8, lat);
      const lit = Math.min(1, curtain * 1.15);
      mixTo(o, [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k], lit * 0.92);
      o.e = lit;
      o.gl = 0.25;
      o.h = 0.5 + v * 0.5;
    };
  },
  eclipse(tr, n) {
    const pal = ramp([[0, '#030206'], [0.6, '#15101a'], [1, '#3a2a30']], tr.hue);
    const ember = shift([255, 150, 60], tr.hue * 0.5);
    return (x, y, z, o) => {
      const v = fbm(n, x * 2.3, y * 2.3, z * 2.3, 5);
      const e = smooth(0.88, 1, ridge(n, x * 1.1, y * 1.1, z * 1.1 + 2, 3));
      pal(0.42 + v, o);
      mixTo(o, ember, e * 0.75);
      o.e = e * 0.8;
      o.h = 0.5 + v * 0.7;
    };
  },
};

interface Air {
  color: RGB;
  /** насколько светится край */
  rim: number;
  /** насколько далеко расходится свечение вокруг */
  halo: number;
}

const AIR: Record<PlanetId, [string, number, number]> = {
  basalt: ['#c9beb3', 0.12, 0.16],
  oasis: ['#7cc8ff', 0.85, 0.5],
  amber: ['#ffc98a', 0.5, 0.34],
  frost: ['#cfeaff', 0.6, 0.42],
  forge: ['#ff6a2b', 0.6, 0.6],
  azure: ['#6cc4ff', 0.95, 0.55],
  vortex: ['#ffd2a6', 0.45, 0.32],
  crown: ['#ffe9b0', 0.45, 0.32],
  gem: ['#d79bff', 0.75, 0.6],
  firefly: ['#4ff0bd', 0.6, 0.5],
  aurora: ['#7dffd0', 0.75, 0.6],
  eclipse: ['#ffb84d', 1.25, 1],
};
function airOf(type: PlanetId, hue: number): Air {
  const [c, rim, halo] = AIR[type];
  return { color: shift(hex(c), hue * 0.5), rim, halo };
}

const makeShader = (type: PlanetId, tr: Traits) => {
  const n = makeNoise(hash2(tr.seed, 41));
  return { shade: SHADERS[type](tr, n, rng(hash2(tr.seed, 43))), noise: n };
};
const cloudAt = (n: Noise, x: number, y: number, z: number) => smooth(0.02, 0.36, fbm(n, x * 1.7 + 40, y * 3.6, z * 1.7 + n(x * 2, y * 2, z * 2) * 0.5, 5));

// Свет сверху слева; половинный вектор — для блика
const L: RGB = [-0.56, -0.5, 0.66];
const H = (() => {
  const len = Math.hypot(L[0], L[1], L[2] + 1);
  return [L[0] / len, L[1] / len, (L[2] + 1) / len];
})();

/** Освещённость точки сферы: мягкая граница дня и ночи, темнее к краю */
const lightAt = (nx: number, ny: number, nz: number) => {
  const d = nx * L[0] + ny * L[1] + nz * L[2];
  return (0.035 + 1.08 * smooth(-0.22, 0.95, d)) * (0.72 + 0.28 * nz);
};

// ---------- Крупная планета ----------

interface Texture {
  w: number;
  h: number;
  /** цвет */
  rgb: Uint8ClampedArray;
  /** свечение, блеск, облака */
  aux: Uint8ClampedArray;
  /** порядок остывания */
  melt: Uint8ClampedArray;
}

function canvasOf(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

/** Вдвое крупнее со сглаживанием — силами браузера */
function upscale(src: Uint8ClampedArray, w: number, h: number): Uint8ClampedArray {
  const a = canvasOf(w, h);
  a.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(src), w, h), 0, 0);
  const b = canvasOf(w * 2, h * 2);
  const ctx = b.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(a, 0, 0, w * 2, h * 2);
  return ctx.getImageData(0, 0, w * 2, h * 2).data;
}

/** Последние текстуры: та же планета на экране итога и в карточке появляется сразу */
const textures = new Map<string, Texture>();
const KEEP_TEXTURES = 2;

/** Текстура планеты: считается кусочками по ~8 мс */
function buildTexture(type: PlanetId, tr: Traits, big: boolean, ready: (t: Texture) => void): () => void {
  const key = `${type}:${tr.seed}:${big}`;
  const have = textures.get(key);
  if (have) {
    const id = window.setTimeout(() => ready(have), 0);
    return () => clearTimeout(id);
  }
  const done = (tex: Texture) => {
    textures.set(key, tex);
    if (textures.size > KEEP_TEXTURES) textures.delete(textures.keys().next().value!);
    ready(tex);
  };
  const w = big ? 512 : 256;
  const h = w / 2;
  const { shade, noise } = makeShader(type, tr);
  const rgb = new Uint8ClampedArray(w * h * 4);
  const aux = new Uint8ClampedArray(w * h * 4);
  const melt = new Uint8ClampedArray(w * h * 4);
  const height = new Float32Array(w * h);
  const o: Sample = { r: 0, g: 0, b: 0, e: 0, gl: 0, h: 0 };
  let row = 0;
  let timer = 0;
  const step = () => {
    const until = performance.now() + 8;
    while (row < h && performance.now() < until) {
      const lat = ((row + 0.5) / h - 0.5) * Math.PI;
      const y = Math.sin(lat);
      const q = Math.cos(lat);
      for (let i = 0; i < w; i++) {
        const lon = (i / w) * Math.PI * 2;
        const x = q * Math.cos(lon);
        const z = q * Math.sin(lon);
        const k = row * w + i;
        o.e = o.gl = 0;
        shade(x, y, z, o);
        height[k] = o.h;
        // рельеф: склон к свету светлее
        const west = i ? height[k - 1] : o.h;
        const north = row ? height[k - w] : o.h;
        const relief = 1 + Math.min(0.5, Math.max(-0.5, ((o.h - west) * 0.5 + (o.h - north) * 0.5) * (big ? 9 : 5)));
        const j = k * 4;
        rgb[j] = o.r * relief;
        rgb[j + 1] = o.g * relief;
        rgb[j + 2] = o.b * relief;
        aux[j] = clamp01(o.e) * 255;
        aux[j + 1] = clamp01(o.gl) * 255;
        aux[j + 2] = tr.clouds ? cloudAt(noise, x, y, z) * tr.clouds * 255 : 0;
        melt[j] = melt[j + 1] = melt[j + 2] = clamp01(0.5 + fbm(noise, x * 1.8 + 60, y * 1.8, z * 1.8, 4) * 1.25) * 255;
        rgb[j + 3] = aux[j + 3] = melt[j + 3] = 255;
      }
      row++;
    }
    if (row < h) timer = window.setTimeout(step, 0);
    else if (big) done({ w: w * 2, h: h * 2, rgb: upscale(rgb, w, h), aux: upscale(aux, w, h), melt: upscale(melt, w, h) });
    else done({ w, h, rgb, aux, melt });
  };
  timer = window.setTimeout(step, 0);
  return () => clearTimeout(timer);
}

/** Радиус планеты по мере роста (доля полного) */
export const growScale = (g: number) => (g >= 1 ? 1 : 0.2 + 0.8 * Math.pow(clamp01(g), 0.62));

/** Одна крупная планета: вращается и растёт. R — радиус в пикселях буфера (не экрана) */
export class PlanetArt {
  readonly tr: Traits;
  private type: PlanetId;
  private air: Air;
  private R: number;
  private tex: Texture | null = null;
  private cancel: () => void;
  private buf: HTMLCanvasElement;
  private img: ImageData;
  // таблица точек диска: номер пикселя, долгота, строка текстуры, свет, блик, край
  private n = 0;
  private at: Int32Array;
  private lon: Int16Array;
  private row: Int32Array;
  private light: Float32Array;
  private spec: Float32Array;
  private rim: Float32Array;
  /** остывающая поверхность для шага роста stage */
  private mixed: Uint8ClampedArray | null = null;
  private mixedE: Uint8ClampedArray | null = null;
  private stage = -1;

  constructor(type: PlanetId, seed: number, minutes: number, R: number, onReady: () => void) {
    this.type = type;
    this.tr = planetTraits(type, seed, minutes);
    this.air = airOf(type, this.tr.hue);
    this.R = Math.max(16, Math.min(150, Math.round(R)));
    const size = this.R * 2 + 2;
    this.buf = canvasOf(size, size);
    this.img = new ImageData(size, size);
    const cap = size * size;
    this.at = new Int32Array(cap);
    this.lon = new Int16Array(cap);
    this.row = new Int32Array(cap);
    this.light = new Float32Array(cap);
    this.spec = new Float32Array(cap);
    this.rim = new Float32Array(cap);
    this.cancel = buildTexture(type, this.tr, this.R > 56, (t) => {
      this.tex = t;
      this.table(t);
      onReady();
    });
  }

  get ready() {
    return !!this.tex;
  }

  destroy() {
    this.cancel();
    this.tex = this.mixed = this.mixedE = null;
  }

  private table(t: Texture) {
    const size = this.R * 2 + 2;
    const c = size / 2 - 0.5;
    const ct = Math.cos(this.tr.tilt);
    const st = Math.sin(this.tr.tilt);
    let n = 0;
    for (let py = 0; py < size; py++) {
      for (let px = 0; px < size; px++) {
        let x = (px - c) / this.R;
        let y = (py - c) / this.R;
        const d = Math.hypot(x, y);
        const cover = clamp01((1 - d) * this.R + 0.5);
        if (!cover) continue;
        if (d > 0.999) {
          x *= 0.999 / d;
          y *= 0.999 / d;
        }
        const z = Math.sqrt(Math.max(0, 1 - x * x - y * y));
        const i = py * size + px;
        this.at[n] = i;
        this.img.data[i * 4 + 3] = cover * 255;
        this.light[n] = lightAt(x, y, z);
        this.spec[n] = Math.pow(Math.max(0, x * H[0] + y * H[1] + z * H[2]), 34) * 0.75;
        // край светится с дневной стороны, у «Затмения» — весь
        const edge = Math.pow(1 - z, 2.6);
        this.rim[n] = edge * (this.type === 'eclipse' ? 1 : 0.1 + 0.9 * smooth(-0.35, 0.6, x * L[0] + y * L[1] + z * L[2]));
        const rx = x * ct + y * st;
        const ry = -x * st + y * ct;
        this.lon[n] = Math.floor(((Math.atan2(rx, z) / (Math.PI * 2) + 1) % 1) * t.w);
        this.row[n] = Math.min(t.h - 1, Math.floor((Math.asin(Math.max(-1, Math.min(1, ry))) / Math.PI + 0.5) * t.h)) * t.w;
        n++;
      }
    }
    this.n = n;
  }

  /** Раскалённое ядро остывает: сначала холодеют одни места, потом другие */
  private cool(t: Texture, k: number) {
    const stage = Math.round(k * 120);
    if (stage === this.stage && this.mixed) return;
    this.stage = stage;
    const n = t.w * t.h * 4;
    const rgb = (this.mixed ??= new Uint8ClampedArray(n));
    const e = (this.mixedE ??= new Uint8ClampedArray(n / 4));
    const edge = (stage / 120) * 1.3;
    for (let j = 0, i = 0; j < n; j += 4, i++) {
      const m = t.melt[j] / 255;
      const f = clamp01((edge - m) * 5);
      // лава: чем позже остынет, тем ярче
      const v = clamp01(0.25 + (m - edge * 0.55) * 1.1);
      const hot = 1 - f;
      rgb[j] = t.rgb[j] * f + (150 + 105 * v) * hot;
      rgb[j + 1] = t.rgb[j + 1] * f + (24 + 190 * v * v) * hot;
      rgb[j + 2] = t.rgb[j + 2] * f + (8 + 110 * v * v * v) * hot;
      e[i] = t.aux[j] * f + 255 * hot;
    }
  }

  /** Нарисовать планету; time — секунды (вращение), g — рост 0..1, R — радиус на ctx */
  draw(ctx: CanvasRenderingContext2D, cx: number, cy: number, fullR: number, time: number, g: number) {
    const R = fullR * growScale(g);
    const { tr, air } = this;
    const airK = smooth(0.6, 0.95, g);
    const deco = smooth(0.8, 0.98, g);
    const hot = 1 - smooth(0.34, 0.74, g);

    // свечение вокруг: ядро — тёплое, готовая планета — цвета атмосферы
    // не дальше края полотна — иначе был бы виден его квадрат
    const reach = Math.max(R, Math.min(R * (1.5 + air.halo * 0.5), cx, cy));
    const glow = ctx.createRadialGradient(cx, cy, R * 0.82, cx, cy, reach);
    const [ar, ag, ab] = air.color;
    const gr = ar + (255 - ar) * hot;
    const gg = ag + (132 - ag) * hot;
    const gb = ab + (52 - ab) * hot;
    const ga = Math.max(hot * 0.75, airK * air.halo * 0.72);
    glow.addColorStop(0, `rgba(${gr | 0},${gg | 0},${gb | 0},${ga})`);
    glow.addColorStop(0.35, `rgba(${gr | 0},${gg | 0},${gb | 0},${ga * 0.32})`);
    glow.addColorStop(1, `rgba(${gr | 0},${gg | 0},${gb | 0},0)`);
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(cx, cy, reach, 0, Math.PI * 2);
    ctx.fill();

    if (deco > 0) {
      drawRing(ctx, tr, air.color, cx, cy, R, true, deco);
      drawMoons(ctx, tr, cx, cy, R, time, true, deco);
    }
    const t = this.tex;
    if (t) {
      this.surface(t, time, g, airK * air.rim);
      ctx.imageSmoothingQuality = 'high';
      const s = (R / this.R) * this.buf.width;
      ctx.drawImage(this.buf, cx - s / 2, cy - s / 2, s, s);
    } else {
      // текстура ещё считается — светящийся шар её цвета
      const p = hex(planetType(this.type)!.color);
      ball(ctx, cx, cy, R, hot > 0.5 ? [255, 150, 60] : p);
    }
    if (deco > 0) {
      drawRing(ctx, tr, air.color, cx, cy, R, false, deco);
      drawMoons(ctx, tr, cx, cy, R, time, false, deco);
    }
  }

  private surface(t: Texture, time: number, g: number, rimK: number) {
    const k = smooth(0.2, 0.74, g);
    const cooling = k < 1;
    if (cooling) this.cool(t, k);
    const src = cooling ? this.mixed! : t.rgb;
    const { aux } = t;
    const e = this.mixedE;
    const mask = t.w - 1;
    const turn = Math.floor((time / 110) * t.w) & mask;
    const drift = Math.floor((time / 74) * t.w) & mask;
    const cloudK = (this.tr.clouds ? smooth(0.62, 0.95, g) : 0) / 255;
    const glossK = smooth(0.5, 0.8, g);
    const out = this.img.data;
    const [ar, ag, ab] = this.air.color;
    const { at, lon, row, light, spec, rim } = this;
    for (let i = 0; i < this.n; i++) {
      const p = row[i] + ((lon[i] + turn) & mask);
      const j = p * 4;
      const l = light[i];
      const em = (cooling ? e![p] : aux[j]) / 255;
      const s = l < 1 ? l + (1 - l) * em : l;
      const gl = spec[i] * aux[j + 1] * glossK;
      let r = src[j] * s + gl;
      let gr = src[j + 1] * s + gl;
      let b = src[j + 2] * s + gl * 0.92;
      if (cloudK) {
        const c = aux[(row[i] + ((lon[i] + drift) & mask)) * 4 + 2] * cloudK;
        const white = 252 * l;
        r += (white - r) * c;
        gr += (white - gr) * c;
        b += (white - b) * c;
      }
      if (rimK) {
        const a = Math.min(1, rim[i] * rimK);
        r += (ar - r) * a;
        gr += (ag - gr) * a;
        b += (ab - b) * a;
      }
      const o = at[i] * 4;
      out[o] = r;
      out[o + 1] = gr;
      out[o + 2] = b;
    }
    this.buf.getContext('2d')!.putImageData(this.img, 0, 0);
  }
}

function ball(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, [cr, cg, cb]: RGB, alpha = 1) {
  const f = ctx.createRadialGradient(x - r * 0.42, y - r * 0.4, r * 0.05, x, y, r);
  f.addColorStop(0, `rgba(${Math.min(255, cr + 50) | 0},${Math.min(255, cg + 50) | 0},${Math.min(255, cb + 50) | 0},${alpha})`);
  f.addColorStop(0.6, `rgba(${(cr * 0.72) | 0},${(cg * 0.72) | 0},${(cb * 0.72) | 0},${alpha})`);
  f.addColorStop(1, `rgba(${(cr * 0.16) | 0},${(cg * 0.16) | 0},${(cb * 0.16) | 0},${alpha})`);
  ctx.fillStyle = f;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

/** Сплюснутость орбит и колец (взгляд немного сверху) */
const FLAT = 0.3;

function drawRing(ctx: CanvasRenderingContext2D, tr: Traits, color: RGB, cx: number, cy: number, R: number, back: boolean, alpha: number) {
  const { ring } = tr;
  if (!ring) return;
  const r = rng(hash2(tr.seed, 51));
  const n = ring.bands * 3;
  const step = (ring.outer - ring.inner) / n;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(ring.tilt);
  ctx.scale(1, FLAT);
  ctx.lineWidth = step * R * 1.04;
  for (let i = 0; i < n; i++) {
    const tone = 0.62 + r() * 0.5;
    // щели между полосами
    const a = r() < 0.16 ? 0.05 : 0.3 + r() * 0.55;
    ctx.strokeStyle = `rgba(${Math.min(255, color[0] * tone) | 0},${Math.min(255, color[1] * tone) | 0},${Math.min(255, color[2] * tone) | 0},${a * alpha})`;
    ctx.beginPath();
    ctx.arc(0, 0, (ring.inner + step * (i + 0.5)) * R, back ? Math.PI : 0, back ? Math.PI * 2 : Math.PI);
    ctx.stroke();
  }
  ctx.restore();
}

function drawMoons(ctx: CanvasRenderingContext2D, tr: Traits, cx: number, cy: number, R: number, time: number, back: boolean, alpha: number) {
  const tilt = tr.ring?.tilt ?? tr.tilt * 0.5;
  for (const m of tr.moons) {
    const a = m.phase + time * m.speed;
    const s = Math.sin(a);
    if (s < 0 !== back) continue;
    const x = Math.cos(a) * m.dist * R;
    const y = s * m.dist * R * FLAT;
    const v = 150 + m.tint * 70;
    ball(ctx, cx + x * Math.cos(tilt) - y * Math.sin(tilt), cy + x * Math.sin(tilt) + y * Math.cos(tilt), m.r * R * (1 + s * 0.12), [v, v - 8 + m.tint * 10, v - 24 + m.tint * 30], alpha);
  }
}

// ---------- Маленькие планеты и астероиды: спрайты ----------

/** Запас вокруг планеты в спрайте (радиусов) — для колец и свечения */
export const SPRITE_PAD = 2.1;

const sprites = new Map<string, HTMLCanvasElement>();
const waiting = new Map<string, { make: () => HTMLCanvasElement; cbs: Set<() => void> }>();
let working = 0;

function work() {
  working = 0;
  const until = performance.now() + 7;
  while (waiting.size && performance.now() < until) {
    const [key, job] = waiting.entries().next().value!;
    waiting.delete(key);
    // всё открытое на экране помещается; старое пересчитается, если понадобится
    if (sprites.size >= 500) sprites.delete(sprites.keys().next().value!);
    sprites.set(key, job.make());
    job.cbs.forEach((f) => f());
  }
  if (waiting.size) working = requestAnimationFrame(work);
}

/** Готовый спрайт или null: тогда он встаёт в очередь и по готовности вызывается onReady */
function sprite(key: string, make: () => HTMLCanvasElement, onReady: () => void): HTMLCanvasElement | null {
  const s = sprites.get(key);
  if (s) return s;
  const job = waiting.get(key) ?? { make, cbs: new Set() };
  job.cbs.add(onReady);
  waiting.set(key, job);
  working ||= requestAnimationFrame(work);
  return null;
}

/** Кому больше не нужны спрайты (компонент закрыт) */
export function forgetSprites(onReady: () => void) {
  for (const [key, job] of waiting) {
    job.cbs.delete(onReady);
    if (!job.cbs.size) waiting.delete(key);
  }
}

/** Шар (или камень) без текстуры: цвет считается прямо в точках диска */
function paintBall(px: number, tilt: number, flat: boolean, at: (x: number, y: number, z: number, o: Sample) => void, radius: (a: number) => number, rim: Air | null): HTMLCanvasElement {
  const size = px * 2 + 2;
  const c = canvasOf(size, size);
  const img = new ImageData(size, size);
  const o: Sample = { r: 0, g: 0, b: 0, e: 0, gl: 0, h: 0 };
  const mid = size / 2 - 0.5;
  const ct = Math.cos(tilt);
  const st = Math.sin(tilt);
  for (let py = 0; py < size; py++) {
    for (let qx = 0; qx < size; qx++) {
      const dx = (qx - mid) / px;
      const dy = (py - mid) / px;
      const d = Math.hypot(dx, dy);
      const edge = radius(Math.atan2(dy, dx));
      const cover = clamp01((edge - d) * px + 0.5);
      if (!cover) continue;
      const k = Math.min(0.999, d / edge) / (d || 1);
      const x = dx * k;
      const y = dy * k;
      const z = Math.sqrt(Math.max(0, 1 - x * x - y * y));
      o.e = o.gl = 0;
      at(x * ct + y * st, -x * st + y * ct, z, o);
      // в галактике светит звезда: тень кладётся отдельно, сам спрайт освещён ровно
      const l = flat ? 0.5 + 0.62 * z : lightAt(x, y, z);
      const s = l < 1 ? l + (1 - l) * clamp01(o.e) : l;
      const gl = flat ? 0 : Math.pow(Math.max(0, x * H[0] + y * H[1] + z * H[2]), 34) * 190 * o.gl;
      const a = rim ? Math.min(1, Math.pow(1 - z, 2.6) * rim.rim * 0.9) : 0;
      const j = (py * size + qx) * 4;
      img.data[j] = (o.r * s + gl) * (1 - a) + (rim ? rim.color[0] : 0) * a;
      img.data[j + 1] = (o.g * s + gl) * (1 - a) + (rim ? rim.color[1] : 0) * a;
      img.data[j + 2] = (o.b * s + gl) * (1 - a) + (rim ? rim.color[2] : 0) * a;
      img.data[j + 3] = cover * 255;
    }
  }
  c.getContext('2d')!.putImageData(img, 0, 0);
  return c;
}

/**
 * Спрайт планеты радиусом px (квадрат со стороной 2·px·SPRITE_PAD).
 * flat — без теневой стороны (для галактики), иначе свет сверху слева.
 */
export function planetSprite(type: PlanetId, seed: number, minutes: number, px: number, flat: boolean, onReady: () => void): HTMLCanvasElement | null {
  const R = Math.max(4, Math.round(px));
  const tr = planetTraits(type, seed, minutes);
  // минуты меняют только кольца и спутники: спрайт общий для похожих сессий
  return sprite(`${type}:${seed}:${tr.ring ? 'r' : ''}:${R}:${flat}`, () => {
    const { shade, noise } = makeShader(type, tr);
    const air = airOf(type, tr.hue);
    const turn = rng(hash2(seed, 61))() * Math.PI * 2;
    const c0 = Math.cos(turn);
    const s0 = Math.sin(turn);
    const body = paintBall(
      R,
      tr.tilt,
      flat,
      (x, y, z, o) => {
        const rx = x * c0 + z * s0;
        const rz = z * c0 - x * s0;
        shade(rx, y, rz, o);
        if (tr.clouds) mixTo(o, [250, 252, 255], cloudAt(noise, rx, y, rz) * tr.clouds);
      },
      () => 1,
      air,
    );
    const size = Math.ceil(R * SPRITE_PAD * 2);
    const out = canvasOf(size, size);
    const ctx = out.getContext('2d')!;
    const m = size / 2;
    const [r, g, b] = air.color;
    const reach = R * (1.25 + air.halo * 0.6);
    const glow = ctx.createRadialGradient(m, m, R * 0.85, m, m, reach);
    glow.addColorStop(0, `rgba(${r | 0},${g | 0},${b | 0},${air.halo * 0.62})`);
    glow.addColorStop(1, `rgba(${r | 0},${g | 0},${b | 0},0)`);
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, size, size);
    drawRing(ctx, tr, air.color, m, m, R, true, 1);
    ctx.drawImage(body, m - body.width / 2, m - body.height / 2);
    drawRing(ctx, tr, air.color, m, m, R, false, 1);
    return out;
  }, onReady);
}

/** Обломок рассыпавшейся планеты радиусом до px (сторона 2·px+2) */
export function asteroidSprite(seed: number, px: number, onReady: () => void): HTMLCanvasElement | null {
  const R = Math.max(3, Math.round(px));
  return sprite(`rock:${seed}:${R}`, () => {
    const tr: Traits = { seed, size: 1, tilt: 0, hue: 0, clouds: 0, ring: null, moons: [] };
    const { shade, noise } = makeShader('basalt', tr);
    return paintBall(R, 0, false, (x, y, z, o) => shade(x * 0.8, y * 0.8, z * 0.8, o), (a) => 0.78 + noise(Math.cos(a) * 1.5 + 9, Math.sin(a) * 1.5, 3) * 0.3 + noise(Math.cos(a) * 4, Math.sin(a) * 4, 8) * 0.1, null);
  }, onReady);
}

/** Тень на стороне, обращённой от звезды (звезда слева): кладётся поверх ровного спрайта */
let shadow: HTMLCanvasElement | null = null;
export function shadowSprite(): HTMLCanvasElement {
  if (shadow) return shadow;
  const R = 48;
  const img = new ImageData(R * 2, R * 2);
  for (let y = 0; y < R * 2; y++) {
    for (let x = 0; x < R * 2; x++) {
      const nx = (x + 0.5) / R - 1;
      const ny = (y + 0.5) / R - 1;
      const d = Math.hypot(nx, ny);
      if (d < 1.03) img.data[(y * R * 2 + x) * 4 + 3] = 215 * smooth(-0.25, 0.8, nx + (Math.sqrt(Math.max(0, 1 - d * d)) - 0.75) * -0.55) * clamp01((1.02 - d) * R);
    }
  }
  shadow = canvasOf(R * 2, R * 2);
  shadow.getContext('2d')!.putImageData(img, 0, 0);
  return shadow;
}

/** Звёздное небо с туманностью: рисуется один раз на весь слой */
export function paintStars(cv: HTMLCanvasElement, w: number, h: number, seed: number, nebula: string | null) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  cv.width = Math.round(w * dpr);
  cv.height = Math.round(h * dpr);
  const ctx = cv.getContext('2d');
  if (!ctx) return;
  ctx.scale(dpr, dpr);
  const r = rng(seed);
  if (nebula) {
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 7; i++) {
      const x = r() * w;
      const y = r() * h;
      const R = (0.22 + r() * 0.4) * Math.max(w, h);
      const g = ctx.createRadialGradient(x, y, 0, x, y, R);
      g.addColorStop(0, nebula);
      g.addColorStop(1, 'transparent');
      ctx.globalAlpha = 0.05 + r() * 0.09;
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }
    ctx.globalCompositeOperation = 'source-over';
  }
  const n = Math.min(420, Math.round((w * h) / 1900));
  for (let i = 0; i < n; i++) {
    const v = r();
    const rad = v > 0.97 ? 1.5 : v > 0.8 ? 0.95 : 0.55;
    ctx.globalAlpha = 0.25 + r() * 0.65;
    ctx.fillStyle = r() < 0.2 ? '#bcd4ff' : r() < 0.15 ? '#ffe2bd' : '#ffffff';
    ctx.beginPath();
    ctx.arc(r() * w, r() * h, rad, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

/** Диск звёздной пыли вокруг рождающейся планеты (крутится через CSS) */
export function paintDust(cv: HTMLCanvasElement, size: number, seed: number, color: string) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  cv.width = cv.height = Math.round(size * dpr);
  const ctx = cv.getContext('2d');
  if (!ctx) return;
  ctx.scale(dpr, dpr);
  const r = rng(seed);
  const m = size / 2;
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 620; i++) {
    const k = Math.pow(r(), 0.8);
    const R = m * (0.2 + 0.76 * k);
    // два рукава, закрученных к центру
    const a = (i % 2) * Math.PI + k * 5 + (r() - 0.5) * 1.5;
    ctx.globalAlpha = (0.15 + r() * 0.6) * (1 - k * 0.65);
    ctx.fillStyle = r() < 0.3 ? '#ffffff' : r() < 0.5 ? '#ffb46b' : color;
    ctx.beginPath();
    ctx.arc(m + Math.cos(a) * R, m + Math.sin(a) * R, 0.5 + r() * r() * 1.7, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}
