/**
 * Мир по зерну: материки, места гор, городов, деревьев, русла рек. Не зависит от числа дел — дела только открывают
 * всё больше этого мира, поэтому выросшее никогда не переезжает.
 * Планета: ось — y (вниз — юг), точка — единичный вектор, долгота φ: x = cos·sin φ, z = cos·cos φ.
 */
import { clamp01, fbm, makeNoise, points, type Noise, type RGB } from '../focus/noise';
import { hash2, rng } from '../focus/planets';

export type Vec = [number, number, number];

// ================= Цвета =================

export interface Palette {
  id: string;
  rock: [RGB, RGB, RGB];
  sand: RGB;
  grass: RGB;
  forest: RGB;
  deep: RGB;
  sea: RGB;
  shallow: RGB;
  air: RGB;
  /** рассветная полоса */
  dawn: RGB;
  /** деревья: хвойные, лиственные, цветущие */
  trees: [RGB, RGB, RGB];
  ring: RGB;
  /** полярное сияние: низ и верх */
  aurora: [RGB, RGB];
}

const h = (v: number): RGB => [(v >> 16) & 255, (v >> 8) & 255, v & 255];
const pal = (id: string, rock: [number, number, number], sand: number, grass: number, forest: number, deep: number, sea: number, shallow: number, air: number, dawn: number, trees: [number, number, number], ring: number, aurora: [number, number]): Palette => ({
  id,
  rock: [h(rock[0]), h(rock[1]), h(rock[2])],
  sand: h(sand),
  grass: h(grass),
  forest: h(forest),
  deep: h(deep),
  sea: h(sea),
  shallow: h(shallow),
  air: h(air),
  dawn: h(dawn),
  trees: [h(trees[0]), h(trees[1]), h(trees[2])],
  ring: h(ring),
  aurora: [h(aurora[0]), h(aurora[1])],
});

export const PALETTES: Palette[] = [
  pal('terra', [0x54382a, 0xa06a45, 0xd9a873], 0xecd9a3, 0x8fbf4f, 0x2f7d3b, 0x0a2f66, 0x1767ab, 0x55cfd6, 0x78c6ff, 0xff9a5c, [0x2c7a45, 0x5fae45, 0xff9ec4], 0xe8cfa2, [0x59ffb0, 0xa66bff]),
  pal('lagoon', [0x4d3a35, 0x9c7259, 0xd8b491], 0xf6e5b8, 0x7fcf7a, 0x178a66, 0x063a5c, 0x0b87a6, 0x6fe9d8, 0x7fe3ff, 0xffa77a, [0x17805f, 0x43b87a, 0xffd36b], 0xbfe3e0, [0x4dffd2, 0x5aa9ff]),
  pal('autumn', [0x4a2f2c, 0x93604a, 0xd3a27a], 0xf0d8a8, 0xd9b24a, 0xb5552b, 0x0c2b52, 0x1c5f92, 0x5fc3cf, 0xffc9a3, 0xff8f5a, [0xa8442b, 0xe08a2e, 0xffd45e], 0xf0c08a, [0xffc861, 0xff6bb0]),
  pal('lavender', [0x3f3350, 0x7d6590, 0xb9a0c8], 0xeedcec, 0xa58fe0, 0x5b3fa6, 0x181f5c, 0x3a4fb0, 0x86c4f5, 0xc7a8ff, 0xff9fb8, [0x5a3da3, 0x9a6fdc, 0xffa9df], 0xd9c2f5, [0x7dfff0, 0xd36bff]),
  pal('jungle', [0x3b3a2c, 0x7c7350, 0xbfb283], 0xead9a0, 0x9ccc3c, 0x1d6b2c, 0x05332f, 0x0b6f6a, 0x57d9b5, 0xa4f0c4, 0xffb35c, [0x1f6b33, 0x63b02f, 0xff7fa0], 0xd8dba0, [0x9dff6b, 0x35d6ff]),
  pal('sakura', [0x55383f, 0xa06d72, 0xdcaeaa], 0xf8e4d2, 0xb7d680, 0x4f9a5e, 0x152d6b, 0x2f78c4, 0x8fdcf2, 0xffc4dc, 0xff9a86, [0x3f8f63, 0xf59ac0, 0xffd0e2], 0xf6c6cf, [0xff8fd0, 0x8f8bff]),
];

// ================= Мир =================

/** Место на планете: направление и порядковый жребий (размер, вид) */
export interface Spot {
  p: Vec;
  /** 0..1 */
  k: number;
  /** ещё один жребий: вид */
  v: number;
}

export interface World {
  seed: number;
  pal: Palette;
  noise: Noise;
  /** высота суши (море ниже 0), примерно −1..1 */
  height: (x: number, y: number, z: number) => number;
  /** влажность: где леса гуще, 0..1 */
  moist: (x: number, y: number, z: number) => number;
  /** кратеры: чаша ниже нуля, вал выше */
  crater: (x: number, y: number, z: number) => number;
  /** глубина озера: больше нуля — вода при полных озёрах */
  lake: (x: number, y: number, z: number) => number;
  /** долгота, с которой планета показывается лицом */
  face: number;
  tilt: number;
  cities: Vec[];
  mountains: Spot[];
  trees: Spot[];
  houses: (Spot & { city: number; dist: number })[];
  beacons: Spot[];
  boats: Spot[];
  rainbows: Spot[];
  flies: Spot[];
  rivers: Vec[][];
  roads: Vec[][];
}

const norm = (x: number, y: number, z: number): Vec => {
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
};
export const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const lerp = (a: Vec, b: Vec, k: number): Vec => norm(a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k);

/** Точка на расстоянии d (рад) от c в сторону a */
function around(c: Vec, d: number, a: number): Vec {
  const up: Vec = Math.abs(c[1]) > 0.95 ? [1, 0, 0] : [0, 1, 0];
  const e = norm(up[1] * c[2] - up[2] * c[1], up[2] * c[0] - up[0] * c[2], up[0] * c[1] - up[1] * c[0]);
  const n: Vec = [c[1] * e[2] - c[2] * e[1], c[2] * e[0] - c[0] * e[2], c[0] * e[1] - c[1] * e[0]];
  const s = Math.sin(d);
  const q = Math.cos(d);
  const ca = Math.cos(a) * s;
  const sa = Math.sin(a) * s;
  return norm(c[0] * q + e[0] * ca + n[0] * sa, c[1] * q + e[1] * ca + n[1] * sa, c[2] * q + e[2] * ca + n[2] * sa);
}

/** Собрать мир кусочками: каждый yield — место, где можно отдать кадр экрану */
export function* worldSteps(seed: number): Generator<void, World, void> {
  const noise = makeNoise(hash2(seed, 71));
  const r = rng(hash2(seed, 73));
  const pal = PALETTES[hash2(seed, 77) % PALETTES.length];
  const raw = (x: number, y: number, z: number) => {
    const wx = noise(x * 1.1 + 11, y * 1.1, z * 1.1) * 0.6;
    const wy = noise(x * 1.1, y * 1.1 + 23, z * 1.1) * 0.6;
    return fbm(noise, x * 1.3 + wx, y * 1.3 + wy, z * 1.3 + 3, 5);
  };
  // уровень моря — чтобы суши было чуть меньше половины при любом зерне
  const probe = points(rng(5), 900);
  const hs: number[] = [];
  for (let i = 0; i < 900; i++) hs.push(raw(probe[i * 3], probe[i * 3 + 1], probe[i * 3 + 2]));
  yield;
  hs.sort((a, b) => a - b);
  const sea = hs[Math.floor(900 * 0.53)];
  const span = Math.max(0.12, hs[880] - sea);
  const height = (x: number, y: number, z: number) => {
    const v = (raw(x, y, z) - sea) / span;
    return v > 0 ? v * 0.8 : v * 0.9;
  };
  const moist = (x: number, y: number, z: number) => clamp01(0.52 + fbm(noise, x * 2.3 + 40, y * 2.3, z * 2.3, 3) * 1.5 - Math.pow(Math.abs(y), 5) * 0.5);

  const N = 58;
  const cr = points(rng(hash2(seed, 79)), N);
  const rr = rng(hash2(seed, 80));
  const rad = Array.from({ length: N }, (_, i) => (i < 9 ? 0.2 + rr() * 0.15 : 0.05 + rr() * 0.11));
  const crater = (x: number, y: number, z: number) => {
    let c = 0;
    for (let i = 0; i < N; i++) {
      const d2 = 2 - 2 * (x * cr[i * 3] + y * cr[i * 3 + 1] + z * cr[i * 3 + 2]);
      const q = rad[i];
      if (d2 > q * q * 1.7) continue;
      const d = Math.sqrt(Math.max(0, d2)) / q;
      if (d < 0.95) c -= (0.35 + q) * (1 - d * d * d * d);
      const e = (d - 1.02) / 0.16;
      c += 0.24 * Math.exp(-e * e);
    }
    return c;
  };

  const lake = (x: number, y: number, z: number) => noise(x * 4.6 + 60, y * 4.6, z * 4.6) + noise(x * 13, y * 13 + 7, z * 13) * 0.12 - 0.3;

  // ---------- Города ----------
  // первый — там, где больше суши вокруг: туда планета и повёрнута лицом
  const cand: { p: Vec; land: number }[] = [];
  for (let i = 0; i < 260; i++) {
    if (i % 20 === 19) yield;
    const p = norm(r() * 2 - 1, (r() * 2 - 1) * 0.62, r() * 2 - 1);
    const e = height(...p);
    if (e < 0.06 || e > 0.42 || lake(...p) > -0.12) continue;
    // вокруг — суша, подальше — и море: с одной сушей планета скучная
    // и с дневной стороны (западнее) — тоже больше суши
    let land = 0;
    const lon = Math.atan2(p[0], p[2]) - 0.32;
    const q = Math.sqrt(1 - p[1] * p[1]);
    const lit: Vec = [q * Math.sin(lon), p[1], q * Math.cos(lon)];
    for (let k = 0; k < 24; k++) if (height(...around(lit, 0.12 + 0.62 * Math.sqrt(k / 24), k * 2.4)) > 0) land++;
    cand.push({ p, land: -Math.abs(land / 24 - 0.64) * 10 - Math.abs(p[1] + 0.02) * 4 });
  }
  cand.sort((a, b) => b.land - a.land);
  const cities: Vec[] = [];
  if (cand.length) cities.push(cand[0].p);
  else cities.push([0, 0, 1]);
  const face = Math.atan2(cities[0][0], cities[0][2]);
  const take = (min: number, max: number, from = -Math.PI, to = Math.PI) => {
    const c = cand.find((x) => {
      const d = Math.acos(Math.min(1, dot(x.p, cities[0])));
      let lon = Math.atan2(x.p[0], x.p[2]) - face;
      if (lon > Math.PI) lon -= Math.PI * 2;
      if (lon < -Math.PI) lon += Math.PI * 2;
      return d >= min && d <= max && lon >= from && lon <= to && cities.every((y) => dot(x.p, y) < Math.cos(0.34));
    });
    if (c) cities.push(c.p);
  };
  // второй — восточнее: когда планета повёрнута лицом, он в темноте и светится
  take(0.4, 1.1, 0.3, 1);
  take(0.5, 1.2, -1.2, 0.1);
  take(1.0, 2.0);
  take(1.4, 3.2);
  take(1.4, 3.2);
  take(0.34, 3.2);
  const front = norm(Math.sin(face - 0.25), cities[0][1] * 0.5 - 0.08, Math.cos(face - 0.25));

  // ---------- Места ----------
  /** Перебрать точки: первые — ближе к лицевой стороне, дальше — по всей планете */
  const scatter = function* (n: number, near: number, ok: (p: Vec, i: number) => boolean, from: () => Vec | null = () => null, gap = 0): Generator<void, Spot[], void> {
    const out: Spot[] = [];
    for (let tries = 0; out.length < n && tries < n * 60; tries++) {
      if (tries % 400 === 399) yield;
      const reach = near + (Math.PI - near) * Math.min(1, (out.length / n) * 1.6);
      const c = from();
      const p = c ?? around(front, Math.acos(1 - r() * (1 - Math.cos(reach))), r() * Math.PI * 2);
      if (!ok(p, out.length)) continue;
      if (gap && out.some((o) => dot(o.p, p) > Math.cos(gap))) continue;
      out.push({ p, k: r(), v: r() });
    }
    return out;
  };
  const farFrom = (list: { p: Vec }[], p: Vec, d: number) => {
    const c = Math.cos(d);
    for (const o of list) if (dot(o.p, p) > c) return false;
    return true;
  };
  const inCity = (p: Vec, d: number) => cities.some((c) => dot(c, p) > Math.cos(d));

  // горы — цепями: от первой точки цепи идём вбок
  let chain: Vec | null = null;
  let left = 0;
  let dir = 0;
  const mountains = yield* scatter(
    70,
    0.75,
    (p) => {
      const e = height(...p);
      const fine = e > 0.1 && lake(...p) < -0.08 && !inCity(p, 0.19) && Math.abs(p[1]) < 0.9;
      if (fine && left <= 0) {
        chain = p;
        left = 3 + Math.floor(r() * 5);
        dir = r() * Math.PI * 2;
      } else if (fine) chain = p;
      left--;
      return fine;
    },
    () => (chain && left > 0 ? around(chain, 0.095 + r() * 0.05, dir + (r() - 0.5) * 1.1) : null),
    0.078,
  );
  const beacons = yield* scatter(9, 0.8, (p) => {
    const e = height(...p);
    return e > 0.02 && e < 0.3 && lake(...p) < -0.05 && !inCity(p, 0.12) && farFrom(mountains, p, 0.09);
  }, undefined, 0.42);

  const houses: World['houses'] = [];
  for (let i = 0, tries = 0; houses.length < 260 && tries < 9000; tries++) {
    if (tries % 300 === 299) yield;
    // первый город растёт первым, потом дома делятся между остальными
    const city = i < 14 ? 0 : i < 26 ? (r() < 0.55 ? 0 : 1) : Math.floor(Math.pow(r(), 1.35) * cities.length);
    const c = cities[Math.min(city, cities.length - 1)];
    const n = houses.reduce((a, x) => a + (x.city === city ? 1 : 0), 0);
    const reach = 0.06 + Math.sqrt(n) * 0.026;
    const d = reach * Math.sqrt(r());
    const p = around(c, d, r() * Math.PI * 2);
    if (height(...p) < 0.015 || lake(...p) > -0.03 || houses.some((o) => dot(o.p, p) > Math.cos(0.037)) || !farFrom(mountains, p, 0.06)) continue;
    houses.push({ p, k: r(), v: r(), city, dist: d });
    i++;
  }
  const trees = yield* scatter(760, 0.6, (p, i) => {
    const e = height(...p);
    if (e < 0.025 || e > 0.85 || lake(...p) > -0.02 || Math.abs(p[1]) > 0.88) return false;
    // первые леса — во влажных местах, потом зеленеет и остальное
    return moist(...p) > 0.44 + r() * 0.22 - 0.3 * (i / 760) && farFrom(mountains, p, 0.05) && farFrom(beacons, p, 0.045) && !inCity(p, 0.15 + r() * 0.07);
  }, undefined, 0.025);
  const rainbows = yield* scatter(3, 0.6, (p) => height(...p) > 0.03 && !inCity(p, 0.25), undefined, 0.5);
  const boats = yield* scatter(34, 0.85, (p) => {
    const e = height(...p);
    return e < -0.09 && e > -0.75 && Math.abs(p[1]) < 0.75;
  }, undefined, 0.1);
  const flies = yield* scatter(130, 0.95, (p) => height(...p) > -0.05 && Math.abs(p[1]) < 0.85);

  // ---------- Реки: от гор вниз, к морю ----------
  const rivers: Vec[][] = [];
  const sources = yield* scatter(60, 0.8, (p) => height(...p) > 0.3 && !inCity(p, 0.1));
  for (const s of sources) {
    if (rivers.length >= 18) break;
    yield;
    let p = s.p;
    let a = r() * Math.PI * 2;
    const path: Vec[] = [p];
    let sunk = false;
    for (let k = 0; k < 70; k++) {
      let best = a;
      let low = Infinity;
      for (let j = -3; j <= 3; j++) {
        const b = a + j * 0.42;
        const q = around(p, 0.045, b);
        const e = height(...q) + Math.abs(j) * 0.004 + noise(q[0] * 9, q[1] * 9, q[2] * 9) * 0.05;
        if (e < low) {
          low = e;
          best = b;
        }
      }
      const next = around(p, 0.02, best);
      // направление в новой точке: around считает угол от своих осей, поэтому берём курс заново
      a = best;
      p = next;
      path.push(p);
      if (height(...p) < -0.03) {
        sunk = true;
        break;
      }
    }
    if (sunk && path.length > 9 && rivers.every((o) => dot(o[0], path[0]) < Math.cos(0.12))) rivers.push(path);
  }

  // ---------- Дороги между городами ----------
  const roads: Vec[][] = [];
  const link = (a: Vec, b: Vec) => {
    const d = Math.acos(Math.min(1, dot(a, b)));
    const n = Math.max(4, Math.round(d / 0.02));
    const path: Vec[] = [];
    for (let i = 0; i <= n; i++) {
      const p = lerp(a, b, i / n);
      const w = Math.sin((i / n) * Math.PI) * 0.09;
      path.push(norm(p[0] + noise(p[0] * 3 + 5, p[1] * 3, p[2] * 3) * w, p[1] + noise(p[0] * 3, p[1] * 3 + 5, p[2] * 3) * w, p[2]));
    }
    roads.push(path);
  };
  const pairs: [number, number, number][] = [];
  for (let i = 0; i < cities.length; i++) for (let j = i + 1; j < cities.length; j++) pairs.push([i, j, Math.acos(Math.min(1, dot(cities[i], cities[j])))]);
  pairs.sort((a, b) => a[0] - b[0] || a[2] - b[2]);
  // улицы первого города, потом дороги к соседям
  for (let i = 0; i < 3; i++) link(around(cities[0], 0.14, i * 2.1 + 0.4), around(cities[0], 0.12, i * 2.1 + 0.4 + Math.PI));
  for (const [i, j, d] of pairs) if (d < 1.5 && roads.length < 12) link(cities[i], cities[j]);

  return { seed, pal, noise, height, moist, crater, lake, face, tilt: (r() - 0.5) * 0.5 + (r() < 0.5 ? -0.16 : 0.16), cities, mountains, trees, houses, beacons, boats, rainbows, flies, rivers, roads };
}

/** Сразу, без кусочков */
export function buildWorld(seed: number): World {
  const it = worldSteps(seed);
  for (;;) {
    const s = it.next();
    if (s.done) return s.value;
  }
}
