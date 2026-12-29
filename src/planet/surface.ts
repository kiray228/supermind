/**
 * Поверхность: карта высот считается один раз на планету (кусочками), а цвет, рельеф и ночные огни — по ней,
 * заново при каждом изменении облика. Перекрасить на порядок дешевле, чем посчитать: на этом держится показ роста.
 */
import { clamp01, fbm, smooth, type RGB } from '../focus/noise';
import { hash2, rng } from '../focus/planets';
import type { Look } from './model';
import { dot, type Vec, type World } from './terrain';

/** Поля по сетке долгота × широта */
export interface Geo {
  w: number;
  h: number;
  height: Float32Array;
  crater: Float32Array;
  moist: Float32Array;
  lake: Float32Array;
  /** где цветут луга */
  bloom: Float32Array;
  /** облака — вдвое подробнее: у них чёткие края */
  cloud: Uint8Array;
  cw: number;
}

/** Вдвое подробнее, со сглаживанием */
function finer(a: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h * 4);
  for (let j = 0; j < h * 2; j++) {
    const y = Math.max(0, (j - 0.5) / 2);
    const j0 = Math.floor(y);
    const fy = y - j0;
    const r0 = j0 * w;
    const r1 = Math.min(h - 1, j0 + 1) * w;
    for (let i = 0; i < w * 2; i++) {
      const i0 = i >> 1;
      const i1 = (i0 + 1) & (w - 1);
      const fx = (i & 1) / 2;
      out[j * w * 2 + i] = (a[r0 + i0] * (1 - fx) + a[r0 + i1] * fx) * (1 - fy) + (a[r1 + i0] * (1 - fx) + a[r1 + i1] * fx) * fy;
    }
  }
  return out;
}

/** Посчитать поля. step(ms) делает кусок работы и возвращает готовое или null */
export function geoBuilder(world: World, w: number): { step: (ms: number) => Geo | null } {
  const h = w / 2;
  const g: Geo = { w, h, height: new Float32Array(w * h), crater: new Float32Array(w * h), moist: new Float32Array(w * h), lake: new Float32Array(w * h), bloom: new Float32Array(w * h), cloud: new Uint8Array(w * h), cw: w };
  const { noise: n } = world;
  // три вихря в облаках
  const eye3 = (lon: number, y: number): Vec => [Math.sqrt(1 - y * y) * Math.sin(world.face + lon), y, Math.sqrt(1 - y * y) * Math.cos(world.face + lon)];
  // в стороне от лица планеты: главный город облака не закрывают
  const lot = rng(hash2(world.seed, 95));
  const eyes: [Vec, number, number][] = [
    [eye3(-0.75 - lot() * 0.7, (lot() < 0.5 ? -1 : 1) * (0.35 + lot() * 0.2)), 1, 0.3 + lot() * 0.2],
    [eye3(1.3 + lot(), 0.3 + lot() * 0.3), -1, 0.34 + lot() * 0.2],
    [eye3(2.6 + lot(), -0.5 + lot() * 0.3), -1, 0.36 + lot() * 0.24],
  ];
  let row = 0;
  return {
    step(ms) {
      const until = performance.now() + ms;
      while (row < h) {
        if (performance.now() >= until) return null;
        const lat = ((row + 0.5) / h - 0.5) * Math.PI;
        const y = Math.sin(lat);
        const q = Math.cos(lat);
        for (let i = 0; i < w; i++) {
          const lon = (i / w) * Math.PI * 2;
          const x = q * Math.sin(lon);
          const z = q * Math.cos(lon);
          const k = row * w + i;
          g.height[k] = world.height(x, y, z);
          g.crater[k] = world.crater(x, y, z);
          g.moist[k] = world.moist(x, y, z);
          g.lake[k] = world.lake(x, y, z);
          g.bloom[k] = n(x * 6 + 31, y * 6, z * 6);
          // облака: полосы вдоль широт, у вихрей закручены
          let cx = x;
          let cy = y;
          let cz = z;
          let eye = 0;
          for (const [e, sign, reach] of eyes) {
            const d = Math.acos(Math.max(-1, Math.min(1, x * e[0] + y * e[1] + z * e[2])));
            if (d > reach) continue;
            const f = smooth(reach, 0, d);
            const a = sign * f * f * 4;
            // поворот вокруг оси вихря (формула Родрига)
            const c = Math.cos(a);
            const s = Math.sin(a);
            const m = (cx * e[0] + cy * e[1] + cz * e[2]) * (1 - c);
            const nx = cx * c + (e[1] * cz - e[2] * cy) * s + e[0] * m;
            const ny = cy * c + (e[2] * cx - e[0] * cz) * s + e[1] * m;
            const nz = cz * c + (e[0] * cy - e[1] * cx) * s + e[2] * m;
            cx = nx;
            cy = ny;
            cz = nz;
            eye = Math.max(eye, f * 0.16);
          }
          const warp = n(cx * 2 + 9, cy * 2, cz * 2) * 0.35;
          const v = fbm(n, cx * 1.7 + 40 + warp, cy * 3.4 + warp, cz * 1.7, 5);
          g.cloud[k] = clamp01(0.5 + v * 1.15 + eye) * 255;
        }
        row++;
      }
      g.cloud = finer(g.cloud, w, h);
      g.cw = w * 2;
      return g;
    },
  };
}

/** Готовая раскраска */
export interface Skin {
  w: number;
  h: number;
  /** цвет и блеск */
  rgb: Uint8ClampedArray;
  /** наклон поверхности: на восток и на юг, 128 — ровно */
  slope: Uint8ClampedArray;
  /** свет в темноте */
  glow: Uint8ClampedArray;
  /** мелкий шум двух размеров, −127..127 */
  grain: Int8Array;
  elev: Float32Array;
  /** сюда красится следующий облик: на экране до последнего мига прежний */
  next: { rgb: Uint8ClampedArray; glow: Uint8ClampedArray };
}

const EMPTY = new Uint8ClampedArray(0);

/** Память под раскраску — одна на всё время жизни шара. Зерно (мелкий шум) считается кусочками и один раз */
export function skinBuilder(world: World, w: number, once = false): { step: (ms: number) => Skin | null } {
  const h = w / 2;
  const s: Skin = {
    w,
    h,
    rgb: new Uint8ClampedArray(w * h * 4),
    slope: new Uint8ClampedArray(w * h * 2),
    glow: new Uint8ClampedArray(w * h * 4),
    grain: new Int8Array(w * h * 2),
    elev: new Float32Array(w * h),
    next: once ? { rgb: EMPTY, glow: EMPTY } : { rgb: new Uint8ClampedArray(w * h * 4), glow: new Uint8ClampedArray(w * h * 4) },
  };
  if (once) s.next = { rgb: s.rgb, glow: s.glow };
  const { noise: n } = world;
  let row = 0;
  return {
    step(ms) {
      const until = performance.now() + ms;
      for (; row < h; row++) {
        if (performance.now() >= until) return null;
        const lat = ((row + 0.5) / h - 0.5) * Math.PI;
        const y = Math.sin(lat);
        const q = Math.cos(lat);
        for (let i = 0; i < w; i++) {
          const lon = (i / w) * Math.PI * 2;
          const x = q * Math.sin(lon);
          const z = q * Math.cos(lon);
          const o = (row * w + i) * 2;
          s.grain[o] = n(x * 11, y * 11, z * 11) * 127;
          s.grain[o + 1] = n(x * 27 + 3, y * 27, z * 27) * 127;
        }
      }
      return s;
    },
  };
}

const GREY: [RGB, RGB, RGB] = [
  [50, 50, 56],
  [112, 111, 117],
  [186, 184, 188],
];
const mix = (a: RGB, b: RGB, k: number): RGB => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];

/** Таблица цвета по высоте камня: 0..1 → 256 шагов */
function rockTable(world: World, warm: number): Float32Array {
  const c = world.pal.rock.map((x, i) => mix(GREY[i], x, warm)) as [RGB, RGB, RGB];
  const out = new Float32Array(256 * 3);
  for (let i = 0; i < 256; i++) {
    const v = i / 255;
    const q = v < 0.5 ? mix(c[0], c[1], v * 2) : mix(c[1], c[2], v * 2 - 1);
    out.set(q, i * 3);
  }
  return out;
}

/** Раскраска кусочками: каждый шаг — строка сетки или одна работа с реками, городами. Готовое встаёт на место разом */
export function* paintSteps(skin: Skin, geo: Geo, world: World, look: Look): Generator<void, void> {
  const { w, h, slope, grain: gr, elev } = skin;
  const { rgb, glow } = skin.next;
  const { pal } = world;
  const rock = rockTable(world, look.warm);
  // с водой кратеры сглаживаются, а материки проступают
  const kh = 0.3 + 0.7 * smooth(1.8, 4.6, look.s);
  const kc = 1 - 0.9 * smooth(2.2, 5, look.s);
  // первая вода — только на дне самых глубоких чаш
  const level = look.water <= 0 ? -9 : -0.62 + 0.62 * smooth(0.3, 1, look.water);
  const wet = smooth(0, 0.5, look.water);
  const cover = look.green;
  const pond = look.lakes * wet * 0.42;
  const sx = geo.w / w;
  const sy = geo.h / h;
  const snowAt = 0.86 - 0.18 * look.relief;
  const mask = geo.w - 1;
  glow.fill(0);
  for (let j = 0; j < h; j++) {
    const lat = ((j + 0.5) / h - 0.5) * Math.PI;
    const y = Math.sin(lat);
    const ay = Math.abs(y);
    const gy = Math.max(0, (j + 0.5) * sy - 0.5);
    const j0 = Math.floor(gy);
    const fy = gy - j0;
    const r0 = j0 * geo.w;
    const r1 = Math.min(geo.h - 1, j0 + 1) * geo.w;
    for (let i = 0; i < w; i++) {
      const gx = i * sx;
      const i0 = Math.floor(gx);
      const fx = gx - i0;
      const a = r0 + i0;
      const b = r0 + ((i0 + 1) & mask);
      const c = r1 + i0;
      const d = r1 + ((i0 + 1) & mask);
      const wa = (1 - fx) * (1 - fy);
      const wb = fx * (1 - fy);
      const wc = (1 - fx) * fy;
      const wd = fx * fy;
      const H = geo.height[a] * wa + geo.height[b] * wb + geo.height[c] * wc + geo.height[d] * wd;
      const C = geo.crater[a] * wa + geo.crater[b] * wb + geo.crater[c] * wc + geo.crater[d] * wd;
      const D = geo.lake[a] * wa + geo.lake[b] * wb + geo.lake[c] * wc + geo.lake[d] * wd;
      const M = geo.moist[a] * wa + geo.moist[b] * wb + geo.moist[c] * wc + geo.moist[d] * wd;
      const p = j * w + i;
      const n1 = gr[p * 2] / 127;
      const n2 = gr[p * 2 + 1] / 127;
      const grain = n1 * 0.6 + n2 * 0.4;
      const e = H * kh + C * kc + grain * 0.045;
      let k = e - level;
      // озёра: чем больше заметок, тем шире
      if (pond && k > 0.03) {
        const f = D + pond - 0.42;
        if (f > -0.05) k = Math.min(k, -f * 0.9);
      }
      const o = p * 4;
      let r: number;
      let g: number;
      let bl: number;
      let gloss = 0;
      if (k < 0) {
        // вода: у берега светлая, дальше темнеет
        const deep = Math.min(1, -k * (look.s < 4 ? 2.6 : 1.9));
        const f = smooth(0, 0.3, deep);
        const f2 = smooth(0.25, 1, deep);
        const c1 = pal.shallow;
        const c2 = pal.sea;
        const c3 = pal.deep;
        r = c1[0] + (c2[0] - c1[0]) * f;
        g = c1[1] + (c2[1] - c1[1]) * f;
        bl = c1[2] + (c2[2] - c1[2]) * f;
        r += (c3[0] - r) * f2;
        g += (c3[1] - g) * f2;
        bl += (c3[2] - bl) * f2;
        const v = 1 + n1 * 0.05;
        r *= v;
        g *= v;
        bl *= v;
        gloss = 1;
        elev[p] = level + n2 * 0.004;
      } else {
        const v = (clamp01(0.44 + H * 0.36 * kh + C * 0.5 * kc + grain * 0.24) * 255) | 0;
        r = rock[v * 3];
        g = rock[v * 3 + 1];
        bl = rock[v * 3 + 2];
        // пески у берега и в сухих местах
        const sand = Math.max(smooth(0.05, 0.005, k) * wet, smooth(0.42, 0.2, M + grain * 0.1 + look.meadows * 0.2) * 0.5 * smooth(0.6, 1, look.water));
        if (sand) {
          r += (pal.sand[0] - r) * sand;
          g += (pal.sand[1] - g) * sand;
          bl += (pal.sand[2] - bl) * sand;
        }
        if (cover) {
          // зелень идёт от воды и влажных мест, на вершины не поднимается
          const near = smooth(0.5, 0, k) * 0.25;
          const t0 = 0.98 - cover * (0.76 + 0.24 * look.meadows);
          const veg = smooth(t0, t0 + 0.2, M + near + grain * 0.18) * smooth(0.82, 0.5, k) * smooth(0.012, 0.035, k);
          if (veg) {
            const f = smooth(0.42, 0.78, M + grain * 0.22) * smooth(0.45, 1, cover);
            const v2 = 0.93 + n2 * 0.22;
            r += ((pal.grass[0] + (pal.forest[0] - pal.grass[0]) * f) * v2 - r) * veg;
            g += ((pal.grass[1] + (pal.forest[1] - pal.grass[1]) * f) * v2 - g) * veg;
            bl += ((pal.grass[2] + (pal.forest[2] - pal.grass[2]) * f) * v2 - bl) * veg;
            // цветущие луга
            const m = look.meadows * smooth(0.12, 0.34, geo.bloom[a] * wa + geo.bloom[b] * wb + geo.bloom[c] * wc + geo.bloom[d] * wd + n2 * 0.22) * veg * 0.62;
            if (m > 0.01) {
              r += (pal.trees[2][0] - r) * m;
              g += (pal.trees[2][1] - g) * m;
              bl += (pal.trees[2][2] - bl) * m;
            }
          }
        }
        elev[p] = e + Math.max(0, H - 0.25) * look.relief * (0.5 - Math.abs(n1)) * 0.9;
      }
      if (look.snow) {
        const pole = smooth(0.84, 0.92, ay + grain * 0.06);
        const peak = k > 0 ? smooth(snowAt, snowAt + 0.14, k + grain * 0.12 + ay * 0.12) : 0;
        const s = Math.max(pole, peak) * look.snow;
        if (s) {
          r += (242 - r) * s;
          g += (248 - g) * s;
          bl += (255 - bl) * s;
          gloss *= 1 - s * 0.7;
          if (k < 0 && s > 0.5) elev[p] = level + 0.02 + grain * 0.02;
        }
      }
      rgb[o] = r;
      rgb[o + 1] = g;
      rgb[o + 2] = bl;
      rgb[o + 3] = gloss * 255;
      // светящийся планктон у берегов
      if (look.fireflies && k < 0 && k > -0.16) {
        const f = smooth(-0.16, -0.01, k) * smooth(0.05, 0.4, n1 + 0.25) * look.fireflies * 0.55;
        const c1 = pal.aurora[0];
        glow[o] = c1[0] * f * 0.45;
        glow[o + 1] = c1[1] * f * 0.8;
        glow[o + 2] = Math.min(255, c1[2] * f + 40 * f);
      }
    }
    if (j % 4 === 3) yield;
  }
  const draft: Skin = { ...skin, rgb, glow };
  if (wet) yield* stampRivers(draft, elev, world, look);
  yield* stampCities(draft, world, look);
  skin.next = { rgb: skin.rgb, glow: skin.glow };
  skin.rgb = rgb;
  skin.glow = glow;
  // наклон: разница высот с соседями, на восток — с поправкой на широту
  const bump = (w / 512) * 300 * (0.75 + 0.35 * look.relief);
  for (let j = 0; j < h; j++) {
    const lat = ((j + 0.5) / h - 0.5) * Math.PI;
    const q = Math.max(0.2, Math.cos(lat));
    // у полюса сетка сходится: рельеф там дал бы полосы
    const flat = smooth(0.985, 0.86, Math.abs(Math.sin(lat)));
    const up = Math.max(0, j - 1) * w;
    const dn = Math.min(h - 1, j + 1) * w;
    for (let i = 0; i < w; i++) {
      const p = j * w + i;
      slope[p * 2] = 128 + ((elev[j * w + ((i + 1) & (w - 1))] - elev[j * w + ((i - 1) & (w - 1))]) / q) * bump * flat;
      slope[p * 2 + 1] = 128 + (elev[dn + i] - elev[up + i]) * bump * flat;
    }
    if (j % 16 === 15) yield;
  }
}

/** Раскрасить сразу целиком */
export function paintSkin(skin: Skin, geo: Geo, world: World, look: Look) {
  for (const _ of paintSteps(skin, geo, world, look));
}

/** Пройти по точкам сетки вокруг места: каждой — расстояние до него */
function near(skin: Skin, p: Vec, reach: number, fn: (i: number, d: number, x: number, y: number, z: number) => void) {
  const { w, h } = skin;
  const lat = Math.asin(p[1]);
  const j0 = Math.max(0, Math.floor(((lat - reach) / Math.PI + 0.5) * h));
  const j1 = Math.min(h - 1, Math.ceil(((lat + reach) / Math.PI + 0.5) * h));
  const lon = Math.atan2(p[0], p[2]);
  for (let j = j0; j <= j1; j++) {
    const la = ((j + 0.5) / h - 0.5) * Math.PI;
    const y = Math.sin(la);
    const q = Math.cos(la);
    const half = Math.min(w / 2, Math.ceil((reach / Math.max(0.05, q) / (Math.PI * 2)) * w) + 1);
    const c = Math.round((lon / (Math.PI * 2)) * w);
    for (let i = c - half; i < c + half; i++) {
      const ii = ((i % w) + w) % w;
      const lo = (ii / w) * Math.PI * 2;
      const x = q * Math.sin(lo);
      const z = q * Math.cos(lo);
      const d = Math.acos(Math.min(1, x * p[0] + y * p[1] + z * p[2]));
      if (d <= reach) fn(j * w + ii, d, x, y, z);
    }
  }
}

function* stampRivers(skin: Skin, elev: Float32Array, world: World, look: Look): Generator<void, void> {
  const { rgb } = skin;
  const { pal } = world;
  const px = (Math.PI * 2) / skin.w;
  for (const path of world.rivers.slice(0, look.rivers)) {
    path.forEach((p, i) => {
      const k = i / path.length;
      const wide = Math.max(px * 0.8, (0.0055 + 0.0085 * k) * (1 + 0.5 * look.lakes));
      near(skin, p, wide * 2.6, (t, d) => {
        const o = t * 4;
        if (rgb[o + 3] > 200) return;
        // берега зеленее
        const bank = smooth(wide * 2.6, wide, d) * 0.5 * look.green;
        const f = smooth(wide * 1.25, wide * 0.6, d);
        for (let c = 0; c < 3; c++) {
          const v = rgb[o + c] + (pal.grass[c] - rgb[o + c]) * bank;
          rgb[o + c] = v + ((pal.shallow[c] * 0.55 + pal.sea[c] * 0.45) - v) * f;
        }
        if (f > 0.5) {
          rgb[o + 3] = 190;
          elev[t] -= 0.012;
        }
      });
    });
    yield;
  }
}

const LAMP: RGB = [255, 190, 104];

function* stampCities(skin: Skin, world: World, look: Look): Generator<void, void> {
  const { rgb, glow, w } = skin;
  const { noise: n, cities } = world;
  const px = (Math.PI * 2) / w;
  const homes = world.houses.slice(0, look.buildings);
  const add = (o: number, c: RGB, k: number) => {
    for (let i = 0; i < 3; i++) glow[o + i] = Math.min(255, glow[o + i] + c[i] * k);
  };
  // дороги: светлая нитка днём, фонари ночью
  for (const path of world.roads.slice(0, look.roads)) {
    path.forEach((p, i) => {
      if (world.height(...p) < 0.01) return;
      near(skin, p, Math.max(0.012, px * 1.6), (t, d) => {
        const o = t * 4;
        if (rgb[o + 3] > 60) return;
        const f = smooth(Math.max(0.0085, px * 1.2), px * 0.4, d) * 0.55;
        rgb[o] += (226 - rgb[o]) * f;
        rgb[o + 1] += (205 - rgb[o + 1]) * f;
        rgb[o + 2] += (172 - rgb[o + 2]) * f;
        add(o, LAMP, smooth(0.012, 0, d) * (i % 2 ? 0.1 : 0.42) * (0.35 + 0.65 * look.city));
      });
    });
    yield;
  }
  // земля под городом и зарево над ним
  for (const [i, c] of cities.entries()) {
    yield;
    const mine = homes.filter((x) => x.city === i);
    if (mine.length < 3) continue;
    const reach = Math.max(...mine.map((x) => x.dist)) + 0.02;
    near(skin, c, reach * 2.3, (t, d, x, y, z) => {
      const o = t * 4;
      const halo = Math.pow(Math.max(0, 1 - d / (reach * 2.3)), 2.4) * look.city;
      add(o, LAMP, halo * 0.62);
      if (rgb[o + 3] > 200) return;
      const block = n(x * 46, y * 46, z * 46);
      const inside = smooth(reach * 1.15, reach * 0.5, d + block * 0.02);
      const f = inside * 0.62 * smooth(4, 30, mine.length);
      const tone = 186 + block * 66;
      rgb[o] += (tone + 8 - rgb[o]) * f;
      rgb[o + 1] += (tone - 4 - rgb[o + 1]) * f;
      rgb[o + 2] += (tone - 14 - rgb[o + 2]) * f;
      const lit = smooth(0.1, 0.42, n(x * 60 + 7, y * 60, z * 60)) * inside * look.city;
      add(o, LAMP, lit * 0.95);
    });
  }
  // у каждого дома свой огонёк
  for (const x of homes) near(skin, x.p, 0.02, (t, d) => add(t * 4, LAMP, smooth(0.02, 0, d) * 0.7));
  // порт: огни на воде у лодок
  for (const b of world.boats.slice(0, look.boats)) near(skin, b.p, 0.05, (t, d) => add(t * 4, [255, 214, 150], Math.pow(1 - d / 0.05, 2) * 0.4));
}

export { dot };
