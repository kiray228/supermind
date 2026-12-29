/**
 * Живая планета на canvas 2D. Кадр: свечение → дальние кольца, луна и вершины за краем → шар (выборка из готовой
 * раскраски по таблице, со светом и рельефом) → горы, деревья, дома → облака → сияние, лучи, корабли → ближние кольца.
 * Без библиотек и картинок. Тяжёлое (поля высот) считается один раз кусочками, см. surface.ts.
 */
import { canvasOf, clamp01, fbm, makeNoise, points, smooth, type RGB } from '../focus/noise';
import { hash2, rng } from '../focus/planets';
import type { Look } from './model';
import { buildAtlas, PROP_SIZE, type Atlas, type PropKind } from './props';
import { geoBuilder, paintSteps, skinBuilder, type Geo, type Skin } from './surface';
import { worldSteps, type Vec, type World } from './terrain';

// ================= Взгляд и свет =================

/** Смотрим чуть сверху: видно северный полюс, а кольца — эллипс */
const PITCH = 0.3;
const SA = Math.sin(PITCH);
const CA = Math.cos(PITCH);
/** Солнце слева сверху; у спящей планеты — почти за ней */
const DAY: Vec = unit([-0.68, -0.44, 0.56]);
const NIGHT: Vec = unit([-0.72, -0.5, -0.62]);

function unit([x, y, z]: Vec): Vec {
  const l = Math.hypot(x, y, z);
  return [x / l, y / l, z / l];
}
/** Свет от сна (0) до дня (1) */
function sunAt(k: number): Vec {
  const a = Math.acos(DAY[0] * NIGHT[0] + DAY[1] * NIGHT[1] + DAY[2] * NIGHT[2]);
  const p = Math.sin((1 - k) * a) / Math.sin(a);
  const q = Math.sin(k * a) / Math.sin(a);
  return unit([NIGHT[0] * p + DAY[0] * q, NIGHT[1] * p + DAY[1] * q, NIGHT[2] * p + DAY[2] * q]);
}

/** Докуда доходит планета со всем вокруг, в радиусах */
export const reachOf = (l: Look) => (l.moons ? 1.86 : l.ring ? 1.82 : l.sats || l.ships || l.beacons ? 1.45 : 1.28);

// ================= Рисунки, общие для всех =================

const RING_IN = 1.3;
const RING_OUT = 1.78;
/** Плотность кольца на расстоянии d от центра: полосы и щель */
function ringTone(seed: number): (d: number) => number {
  const n = makeNoise(hash2(seed, 91));
  return (d) => {
    const k = (d - RING_IN) / (RING_OUT - RING_IN);
    if (k <= 0 || k >= 1) return 0;
    const v = 0.62 + n(d * 13, 1.5, 2.5) * 0.7 + n(d * 41, 7.5, 2.5) * 0.35;
    const gap = smooth(0.03, 0.055, Math.abs(k - 0.66));
    return clamp01(v) * gap * smooth(0, 0.08, k) * smooth(1, 0.9, k);
  };
}

function glowDot(size: number, stops: [number, string][]) {
  const c = canvasOf(size, size);
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [at, col] of stops) g.addColorStop(at, col);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return c;
}
function strip(stops: [number, string][], soft: boolean) {
  const c = canvasOf(12, 64);
  const ctx = c.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 64, 0, 0);
  for (const [at, col] of stops) g.addColorStop(at, col);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 12, 64);
  if (soft) {
    const m = ctx.createLinearGradient(0, 0, 12, 0);
    m.addColorStop(0, 'transparent');
    m.addColorStop(0.5, '#000');
    m.addColorStop(1, 'transparent');
    ctx.globalCompositeOperation = 'destination-in';
    ctx.fillStyle = m;
    ctx.fillRect(0, 0, 12, 64);
  }
  return c;
}
const rgba = (c: RGB, a: number) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;

// ================= Шар =================

export interface GlobeOptions {
  /** радиус шара в точках холста */
  R: number;
  /** ширина раскраски (степень двойки) */
  tex: number;
  /** ширина полей высот */
  geo: number;
  /** насколько крупнее обычного деревья и дома (значок) */
  props?: number;
  /** доля деревьев и домов, которые рисуются */
  crowd?: number;
  /** поверхность мельче, чем шар на экране (0.7): втрое меньше работы на кадр, деревья и огни остаются чёткими */
  ball?: number;
  /** шар нарисуют один раз: второй буфер раскраски не нужен */
  once?: boolean;
}

interface Item {
  kind: PropKind;
  p: Vec;
  scale: number;
  /** когда появился (мс performance.now) — вырастает на глазах; 0 — давно */
  at: number;
  key: string;
}
interface Placed {
  it: Item;
  x: number;
  y: number;
  z: number;
  d: number;
}

export interface Frame {
  /** поворот, рад */
  yaw: number;
  /** время, с: облака, луна, мерцание */
  time: number;
  /** 0 — спит, 1 — день */
  day?: number;
}

/** Первые n мест не ближе far радиан друг к другу */
function apart<T extends { p: Vec }>(list: T[], n: number, far: number): T[] {
  const out: T[] = [];
  for (const x of list) {
    if (out.length >= n) break;
    if (out.every((y) => x.p[0] * y.p[0] + x.p[1] * y.p[1] + x.p[2] * y.p[2] < Math.cos(far))) out.push(x);
  }
  return out;
}

/** Поля высот последнего мира: вернулись на экран — считать заново не надо (меньше 1 МБ) */
const lastGeo = new Map<number, { world: World; geo: Geo }>();
/** Последний мир: тот же человек видит одну и ту же планету — места гор и деревьев заново не ищутся */
let lastWorld: World | null = null;
/** Мир кусочками: null — ещё не готов */
export function worldMaker(seed: number): { step: (ms: number) => World | null } {
  const it = lastWorld?.seed === seed ? null : worldSteps(seed);
  return {
    step(ms) {
      if (!it) return lastWorld?.seed === seed ? lastWorld : null;
      const until = performance.now() + ms;
      do {
        const s = it.next();
        if (s.done) {
          if (s.value) lastWorld = s.value;
          return lastWorld;
        }
      } while (performance.now() < until);
      return null;
    },
  };
}

export class Globe {
  readonly world: World;
  readonly R: number;
  look: Look | null = null;
  private o: Required<GlobeOptions>;
  private builder: ReturnType<typeof geoBuilder> | null;
  private painter: ReturnType<typeof skinBuilder> | null;
  private geo: Geo | null = null;
  private skin: Skin | null = null;
  /** идущая перекраска */
  private brush: Generator<void, void> | null = null;
  private atlas: Atlas;
  private items: Item[] = [];
  /** таблицы точек шара и облаков, которые ещё не посчитаны */
  private tables: (() => void)[] = [];
  // таблица точек диска
  private n = 0;
  private buf: HTMLCanvasElement;
  private img: ImageData;
  private at: Int32Array;
  private lon: Int16Array;
  private row: Int32Array;
  private pos: Float32Array;
  private light: Float32Array;
  private east: Float32Array;
  private south: Float32Array;
  private spec: Float32Array;
  private rim: Float32Array;
  private shade: Float32Array;
  // облака: отдельный слой чуть выше поверхности, вполовину мельче
  private cn = 0;
  private cbuf: HTMLCanvasElement;
  private cimg: ImageData;
  private cat: Int32Array;
  private clon: Int16Array;
  private crow: Int32Array;
  private clight: Float32Array;
  private cedge: Float32Array;
  private cpos: Float32Array;
  private calpha = new Float32Array(256);
  private halo = canvasOf(176, 176);
  private ring: HTMLCanvasElement | null = null;
  private moons: HTMLCanvasElement[] = [];
  private lut = new Float32Array(400 * 4);
  private sun: Vec = DAY;
  private day = -1;
  private litFor = '';
  private ringDue = false;
  private tone: (d: number) => number;
  private ct: number;
  private st: number;
  private dot: HTMLCanvasElement;
  private beam: HTMLCanvasElement;
  private curtain: HTMLCanvasElement;
  private spark: HTMLCanvasElement;

  constructor(world: World, o: GlobeOptions) {
    this.world = world;
    const { seed } = world;
    this.o = { ...o, props: o.props ?? 1, crowd: o.crowd ?? 1, ball: o.ball ?? 1, once: !!o.once };
    this.R = Math.max(8, Math.round(o.R));
    this.geo = lastGeo.get(o.geo)?.world === world ? lastGeo.get(o.geo)!.geo : null;
    this.builder = this.geo ? null : geoBuilder(world, o.geo);
    this.painter = skinBuilder(world, o.tex, !!o.once);
    const { pal, tilt } = this.world;
    this.ct = Math.cos(tilt);
    this.st = Math.sin(tilt);
    this.tone = ringTone(seed);
    this.atlas = buildAtlas(pal, this.R, this.o.props);
    this.dot = glowDot(32, [[0, 'rgba(255,255,240,1)'], [0.18, 'rgba(255,240,180,.85)'], [0.5, rgba(pal.aurora[0], 0.28)], [1, rgba(pal.aurora[0], 0)]]);
    this.spark = glowDot(48, [[0, 'rgba(255,255,255,1)'], [0.2, 'rgba(255,244,214,.7)'], [0.55, 'rgba(255,214,140,.2)'], [1, 'rgba(255,214,140,0)']]);
    this.beam = strip([[0, 'rgba(255,248,214,.95)'], [0.35, 'rgba(255,232,170,.4)'], [1, 'rgba(255,225,160,0)']], true);
    this.curtain = strip([[0, rgba(pal.aurora[0], 0)], [0.1, rgba(pal.aurora[0], 0.85)], [0.45, rgba(pal.aurora[0], 0.32)], [0.75, rgba(pal.aurora[1], 0.26)], [1, rgba(pal.aurora[1], 0)]], true);

    const br = Math.max(8, Math.round(this.R * this.o.ball));
    const size = br * 2 + 4;
    this.buf = canvasOf(size, size);
    this.img = new ImageData(size, size);
    const cap = Math.ceil(Math.PI * (br + 2) * (br + 2)) + 64;
    this.at = new Int32Array(cap);
    this.lon = new Int16Array(cap);
    this.row = new Int32Array(cap);
    this.pos = new Float32Array(cap * 3);
    this.light = new Float32Array(cap);
    this.east = new Float32Array(cap);
    this.south = new Float32Array(cap);
    this.spec = new Float32Array(cap);
    this.rim = new Float32Array(cap);
    this.shade = new Float32Array(cap).fill(1);
    this.tables.push(() => (this.n = this.disc(size, br, o.tex, this.img, this.at, this.lon, this.row, this.pos, true)));

    const cr = Math.max(8, Math.round(this.R * (this.R > 60 ? Math.min(0.8, this.o.ball) : 1)));
    const cs = cr * 2 + 4;
    this.cbuf = canvasOf(cs, cs);
    this.cimg = new ImageData(cs, cs);
    const ccap = Math.ceil(Math.PI * (cr + 2) * (cr + 2)) + 64;
    this.cat = new Int32Array(ccap);
    this.clon = new Int16Array(ccap);
    this.crow = new Int32Array(ccap);
    this.clight = new Float32Array(ccap);
    this.cedge = new Float32Array(ccap);
    this.cpos = new Float32Array(ccap * 3);
    this.tables.push(() => (this.cn = this.disc(cs, cr, o.geo * 2, this.cimg, this.cat, this.clon, this.crow, this.cpos, false, this.cedge)));
  }

  /** Точки диска: номер пикселя, место на раскраске, положение на шаре */
  private disc(size: number, R: number, w: number, img: ImageData, at: Int32Array, lon: Int16Array, row: Int32Array, pos: Float32Array, solid: boolean, edge?: Float32Array): number {
    const c = size / 2 - 0.5;
    const h = w / 2;
    let n = 0;
    for (let py = 0; py < size; py++) {
      for (let px = 0; px < size; px++) {
        let x = (px - c) / R;
        let y = (py - c) / R;
        const d = Math.hypot(x, y);
        const cover = clamp01((1 - d) * R + 0.5);
        if (!cover) continue;
        if (d > 0.9995) {
          x *= 0.9995 / d;
          y *= 0.9995 / d;
        }
        const z = Math.sqrt(Math.max(0, 1 - x * x - y * y));
        const i = py * size + px;
        at[n] = i * 4;
        if (solid) img.data[i * 4 + 3] = cover * 255;
        if (edge) edge[n] = cover;
        const [ax, ay, az] = this.toAxis(x, y, z);
        lon[n] = Math.floor(((Math.atan2(ax, az) / (Math.PI * 2) + 1) % 1) * w);
        row[n] = Math.min(h - 1, Math.floor((Math.asin(Math.max(-1, Math.min(1, ay))) / Math.PI + 0.5) * h)) * w;
        pos[n * 3] = x;
        pos[n * 3 + 1] = y;
        pos[n * 3 + 2] = z;
        n++;
      }
    }
    return n;
  }

  /** Экран → оси планеты (без вращения) */
  private toAxis(x: number, y: number, z: number): Vec {
    const x1 = x * this.ct + y * this.st;
    const y1 = -x * this.st + y * this.ct;
    return [x1, y1 * CA - z * SA, y1 * SA + z * CA];
  }
  /** Оси планеты → экран */
  private toView(x: number, y: number, z: number): Vec {
    const y1 = y * CA + z * SA;
    const z1 = z * CA - y * SA;
    return [x * this.ct - y1 * this.st, x * this.st + y1 * this.ct, z1];
  }

  /** Посчитать поля высот и зерно. true — можно красить */
  prepare(ms: number): boolean {
    const table = this.tables.pop();
    if (table) {
      table();
      return false;
    }
    if (this.builder) {
      this.geo = this.builder.step(ms);
      if (!this.geo) return false;
      this.builder = null;
      lastGeo.set(this.o.geo, { world: this.world, geo: this.geo });
    } else if (this.painter) {
      this.skin = this.painter.step(ms);
      if (this.skin) this.painter = null;
    }
    return !!this.geo && !!this.skin;
  }

  /** Докрасить поверхность. true — готово */
  paint(ms: number): boolean {
    const until = performance.now() + ms;
    while (this.brush) {
      if (this.brush.next().done) this.brush = null;
      else if (performance.now() >= until) return false;
    }
    return true;
  }

  /** Новый облик: красится по частям через paint(). grow — появившееся вырастает на глазах, всё вместе за столько мс */
  setLook(look: Look, grow = 0) {
    if (!this.geo || !this.skin) return;
    const was = new Set(grow ? this.items.map((x) => x.key) : []);
    this.look = look;
    this.brush = paintSteps(this.skin, this.geo, this.world, look);
    const thr = 0.8 - 0.34 * look.clouds;
    for (let i = 0; i < 256; i++) this.calpha[i] = look.clouds ? smooth(thr, thr + 0.24, i / 255) * 0.94 : 0;
    this.items = this.place(look);
    if (grow) {
      const now = performance.now();
      const fresh = this.items.filter((it) => !was.has(it.key));
      fresh.forEach((it, k) => (it.at = now + 120 + (k / fresh.length) * grow));
    }
    // свет пересчитает следующий кадр
    this.litFor = '';
    while (this.moons.length < look.moons) this.moons.push(this.paintMoon(this.moons.length));
  }

  private place(look: Look): Item[] {
    const { world: w, o } = this;
    const out: Item[] = [];
    const put = (kind: PropKind, p: Vec, scale: number, key: string) => out.push({ kind, p, scale: scale * o.props, at: 0, key });
    const some = (n: number) => Math.max(Math.min(n, 3), Math.round(n * o.crowd));
    const early = look.s < 3.4;
    w.mountains.slice(0, look.mountains).forEach((m, i) => put(early ? 'crag' : m.v < 0.55 ? 'peak' : 'peak2', m.p, 0.62 + 0.34 * m.k + Math.max(0, look.relief - 0.5) * (0.4 + 0.8 * m.k), 'm' + i));
    w.trees.slice(0, some(look.trees)).forEach((x, i) => put(look.s < 3 ? 'sprout' : x.v < look.bloom ? 'bloom' : x.v > 0.62 || Math.abs(x.p[1]) > 0.6 ? 'fir' : 'oak', x.p, 0.72 + 0.5 * x.k, 't' + i));
    // до посёлка — юрты поодаль друг от друга, дальше на том же месте строится город
    const camp = look.s < 6.9 && look.buildings < 14;
    const homes = camp ? apart(w.houses, Math.min(3, look.buildings), 0.17) : w.houses.slice(0, some(look.buildings));
    homes.forEach((x, i) => {
      const tall = look.city * 1.1 - x.dist * 4.6 + x.v * 0.42;
      const kind: PropKind = camp ? 'hut' : tall > 0.92 ? 'spire' : tall > 0.68 ? 'tower' : tall > 0.42 ? 'block' : 'house';
      put(kind, x.p, (0.78 + 0.34 * x.k) * (1 + 0.3 * look.city), (camp ? 'u' : 'h') + i);
    });
    w.beacons.slice(0, look.beacons).forEach((x, i) => put('beacon', x.p, 0.9 + 0.25 * x.k, 'b' + i));
    w.rainbows.slice(0, look.rainbows).forEach((x, i) => put('rainbow', x.p, 0.8 + 0.4 * x.k, 'r' + i));
    if (look.s >= 3.2) w.boats.slice(0, look.boats).forEach((x, i) => put('boat', x.p, 1 + 0.35 * x.k, 's' + i));
    return out;
  }

  // ---------- Свет ----------

  /** Пересчитать свет: сменились облик (воздух, кольцо) или положение солнца */
  private lights() {
    const look = this.look!;
    const key = `${look.air.toFixed(2)}:${look.ring.toFixed(2)}:${this.day}`;
    if (key === this.litFor) return;
    this.litFor = key;
    const L = this.sun;
    const [lx, ly, lz] = L;
    const La = this.toAxis(lx, ly, lz);
    const hl = Math.hypot(lx, ly, lz + 1);
    const H: Vec = [lx / hl, ly / hl, (lz + 1) / hl];
    const { pos } = this;
    const spin = look.ring && La[1];
    for (let i = 0; i < this.n; i++) {
      const x = pos[i * 3];
      const y = pos[i * 3 + 1];
      const z = pos[i * 3 + 2];
      this.light[i] = x * lx + y * ly + z * lz;
      const [ax, ay, az] = this.toAxis(x, y, z);
      const q = Math.max(0.05, Math.sqrt(ax * ax + az * az));
      this.east[i] = (az * La[0] - ax * La[2]) / q;
      this.south[i] = (-ay * ax * La[0]) / q + q * La[1] - (ay * az * La[2]) / q;
      const gl = x * H[0] + y * H[1] + z * H[2];
      this.spec[i] = gl > 0.93 ? Math.pow(gl, 90) * 120 : 0;
      this.rim[i] = look.air && z < 0.95 ? Math.pow(1 - z, 2.3) * look.air : 0;
      let sh = 1;
      if (spin) {
        // тень кольца: луч к солнцу пересекает его плоскость
        const t = -ay / La[1];
        if (t > 0) sh = 1 - this.tone(Math.hypot(ax + La[0] * t, az + La[2] * t)) * 0.62 * look.ring;
      }
      this.shade[i] = sh;
    }
    for (let i = 0; i < this.cn; i++) this.clight[i] = this.cpos[i * 3] * lx + this.cpos[i * 3 + 1] * ly + this.cpos[i * 3 + 2] * lz;
    this.paintLut(look.air);
    this.paintHalo(look.air);
    this.ringDue = look.ring > 0;
  }

  /** Освещённость → множители цвета и сила ночных огней. Без воздуха — резкая чёрная тень, с ним — тёплая заря */
  private paintLut(air: number) {
    const d = this.world.pal.dawn;
    const warm: RGB = [d[0] / 255, d[1] / 255, d[2] / 255];
    for (let i = 0; i < 400; i++) {
      const l = i / 200 - 0.7;
      const bare = 0.045 + 1.12 * smooth(-0.03, 0.92, l);
      const lit = 0.05 + 1.1 * smooth(-0.2, 0.86, l);
      const zar = Math.exp(-(((l - 0.06) / 0.17) ** 2));
      const night = smooth(0.12, -0.25, l);
      const c = [lit * (1 + 0.1 * smooth(0.2, 0.7, l)) + zar * 0.34 * warm[0] + night * 0.012, lit * 1.04 + zar * 0.2 * warm[1] + night * 0.03, lit * (1 - 0.12 * zar) + zar * 0.12 * warm[2] + night * 0.085];
      for (let k = 0; k < 3; k++) this.lut[i * 4 + k] = bare + (c[k] - bare) * air;
      this.lut[i * 4 + 3] = smooth(0.24, -0.06, l);
    }
  }

  /** Свечение воздуха вокруг: ярче с дневной стороны, у границы дня и ночи — рассветное */
  private paintHalo(air: number) {
    const S = this.halo.width;
    const img = new ImageData(S, S);
    const { air: ac, dawn } = this.world.pal;
    const L = this.sun;
    const flat = Math.hypot(L[0], L[1]);
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const px = ((x + 0.5) / S - 0.5) * 3;
        const py = ((y + 0.5) / S - 0.5) * 3;
        const d = Math.hypot(px, py);
        if (d < 0.93 || d > 1.5) continue;
        const to = (px * L[0] + py * L[1]) / d;
        const side = smooth(-0.62 * flat, 0.55, to + Math.max(0, L[2]) * 0.18);
        const f = Math.max(0, d - 1);
        const a = air * side * (0.8 * Math.exp(-f / 0.042) + 0.3 * Math.exp(-f / 0.15)) * smooth(1.5, 1.2, d);
        const w = smooth(0.42, -0.12, to) * 0.85 + 0.12;
        const o = (y * S + x) * 4;
        img.data[o] = ac[0] + (dawn[0] - ac[0]) * w;
        img.data[o + 1] = ac[1] + (dawn[1] - ac[1]) * w;
        img.data[o + 2] = ac[2] + (dawn[2] - ac[2]) * w;
        img.data[o + 3] = clamp01(a) * 255;
      }
    }
    this.halo.getContext('2d')!.putImageData(img, 0, 0);
  }

  /** Кольцо под нынешний свет, если оно ещё не готово */
  freshRing() {
    if (!this.ringDue) return;
    this.ringDue = false;
    this.ring = this.paintRing();
  }

  private paintRing(): HTMLCanvasElement {
    const look = this.look!;
    const k = Math.min(1, 150 / this.R);
    const S = Math.ceil(RING_OUT * this.R * 2 * k) + 4;
    const cv = this.ring && this.ring.width === S ? this.ring : canvasOf(S, S);
    const img = new ImageData(S, S);
    const La = this.toAxis(...this.sun);
    const c = this.world.pal.ring;
    const m = S / 2 - 0.5;
    const grain = makeNoise(hash2(this.world.seed, 92));
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const px = (x - m) / (this.R * k);
        const py = (y - m) / (this.R * k);
        const ax = px * this.ct + py * this.st;
        // точка плоскости колец под этим пикселем: y1 = z·sin(наклона)
        const az = (-px * this.st + py * this.ct) / SA;
        const d = Math.hypot(ax, az);
        const a = this.tone(d);
        if (!a) continue;
        // тень планеты на кольце
        const along = ax * La[0] + az * La[2];
        const off = Math.sqrt(Math.max(0, d * d - along * along));
        const dark = along < 0 ? smooth(1.06, 0.9, off) : 0;
        const l = (0.86 + grain(d * 30, 3, 1) * 0.28) * (1 - dark * 0.9) * (0.35 + 0.65 * smooth(-0.6, 0.2, this.sun[2]));
        const o = (y * S + x) * 4;
        img.data[o] = c[0] * l;
        img.data[o + 1] = c[1] * l;
        img.data[o + 2] = c[2] * l;
        img.data[o + 3] = a * 235 * look.ring * (1 - dark * 0.35);
      }
    }
    cv.getContext('2d')!.putImageData(img, 0, 0);
    return cv;
  }

  private paintMoon(i: number): HTMLCanvasElement {
    const r = Math.max(3, Math.round(this.R * (i ? 0.1 : 0.2)));
    const cv = canvasOf(r * 2 + 2, r * 2 + 2);
    const img = new ImageData(cv.width, cv.height);
    const seed = hash2(this.world.seed, 101 + i);
    const n = makeNoise(seed);
    const N = 16;
    const c = points(rng(seed), N);
    const q = rng(seed + 1);
    const rad = Array.from({ length: N }, () => 0.12 + q() * 0.3);
    const tint: RGB = i ? this.world.pal.ring : [214, 210, 204];
    const height = (x: number, y: number, z: number) => {
      let h = fbm(n, x * 2, y * 2, z * 2, 3) * 0.5;
      for (let k = 0; k < N; k++) {
        const d = Math.sqrt(Math.max(0, 2 - 2 * (x * c[k * 3] + y * c[k * 3 + 1] + z * c[k * 3 + 2]))) / rad[k];
        if (d < 1.3) h += (d < 1 ? -0.3 * (1 - d * d) : 0) + 0.14 * Math.exp(-(((d - 1.02) / 0.15) ** 2));
      }
      return h;
    };
    const m = cv.width / 2 - 0.5;
    for (let y = 0; y < cv.height; y++) {
      for (let x = 0; x < cv.width; x++) {
        const px = (x - m) / r;
        const py = (y - m) / r;
        const d = Math.hypot(px, py);
        const cover = clamp01((1 - d) * r + 0.5);
        if (!cover) continue;
        const z = Math.sqrt(Math.max(0, 1 - Math.min(1, d * d)));
        const h = height(px, py, z);
        const e = 0.06;
        const bump = (h - height(px + e, py, z)) * -0.9 * -1 * DAY[0] * 3 + (h - height(px, py + e, z)) * 3 * 0.9 * DAY[1];
        const l = px * DAY[0] + py * DAY[1] + z * DAY[2] + bump * 0.5;
        const v = (0.05 + 1.1 * smooth(-0.1, 0.8, l)) * (0.82 + h * 0.45);
        const o = (y * cv.width + x) * 4;
        img.data[o] = tint[0] * v;
        img.data[o + 1] = tint[1] * v;
        img.data[o + 2] = tint[2] * v + 6;
        img.data[o + 3] = cover * 255;
      }
    }
    cv.getContext('2d')!.putImageData(img, 0, 0);
    return cv;
  }

  // ---------- Кадр ----------

  /** Солнце и свет под этот облик. Вызванный заранее, снимает работу с первого кадра */
  shine(k: number) {
    const look = this.look;
    if (!look) return;
    // первый рассвет: солнце ещё только выходит из-за края
    // а у ступени светлячков вечер: ночная сторона шире, огоньки видны
    const day = k * (look.s >= 1 ? 0.7 + 0.3 * smooth(1.2, 2, look.s) - 0.16 * smooth(5.95, 6.1, look.s) * smooth(7.1, 6.95, look.s) : 1);
    if (day !== this.day) {
      this.day = day;
      this.sun = sunAt(day);
    }
    this.lights();
  }

  /** Нарисовать с центром (cx, cy). Возвращает true, если что-то ещё вырастает */
  draw(ctx: CanvasRenderingContext2D, cx: number, cy: number, f: Frame): boolean {
    const { look, R, skin, geo } = this;
    if (!look || !skin || !geo) return false;
    const day = f.day ?? 1;
    this.shine(day);
    // на рассвете тень на кольце догоняет солнце редкими шагами: рисовать кольцо дорого
    if (!this.ring || day >= 1 || Math.round(day * 40) % 8 === 0) this.freshRing();
    const now = performance.now();
    ctx.save();
    ctx.translate(cx, cy);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    if (look.air) ctx.drawImage(this.halo, -1.5 * R, -1.5 * R, 3 * R, 3 * R);
    this.drawSky(ctx, f.time);
    this.drawRing(ctx, true);
    this.drawMoons(ctx, f.time, true);
    this.drawCraft(ctx, f, true);

    const { back, front, growing } = this.project(f.yaw, now);
    this.drawItems(ctx, back, now, f.time);
    this.paintBall(skin, geo, f);
    const b = (R * this.buf.width) / (this.buf.width - 4);
    ctx.drawImage(this.buf, -b, -b, b * 2, b * 2);
    this.drawItems(ctx, front, now, f.time);
    if (look.clouds) {
      this.paintClouds(geo, f);
      const s = (R * 1.032 * this.cbuf.width) / (this.cbuf.width - 4);
      ctx.drawImage(this.cbuf, -s, -s, s * 2, s * 2);
    }
    ctx.globalCompositeOperation = 'lighter';
    this.drawFlies(ctx, f);
    this.drawAurora(ctx, f);
    this.drawBeams(ctx, front, back, f.time);
    this.drawSun(ctx);
    ctx.globalCompositeOperation = 'source-over';
    this.drawRing(ctx, false);
    this.drawMoons(ctx, f.time, false);
    this.drawCraft(ctx, f, false);
    ctx.restore();
    return growing;
  }

  private paintBall(skin: Skin, geo: Geo, f: Frame) {
    const { at, lon, row, light, east, south, spec, rim, shade, lut } = this;
    const { rgb, slope, glow, w } = skin;
    const out = this.img.data;
    const mask = w - 1;
    const turn = ((Math.floor((f.yaw / (Math.PI * 2)) * w) % w) + w) % w;
    const { air: ac, dawn: dc } = this.world.pal;
    // тень облаков: чуть в стороне от солнца
    const clouds = this.look!.clouds > 0;
    const { cw } = geo;
    const cm = cw - 1;
    const ratio = cw / w;
    const drift = (((Math.floor(((f.yaw + f.time * 0.012) / (Math.PI * 2)) * cw) - Math.round(cw * 0.012)) % cw) + cw) % cw;
    const ch = cw / 2;
    const dy = Math.round(ch * 0.014);
    const { cloud } = geo;
    const { calpha } = this;
    for (let i = 0; i < this.n; i++) {
      const p = row[i] + ((lon[i] + turn) & mask);
      const j = p * 4;
      let l = light[i] - ((slope[p * 2] - 128) * east[i] + (slope[p * 2 + 1] - 128) * south[i]) * 0.0085;
      l = ((l + 0.7) * 200) | 0;
      if (l < 0) l = 0;
      else if (l > 399) l = 399;
      l *= 4;
      let sh = shade[i];
      if (clouds) {
        const cr = Math.max(0, ((row[i] / w) * ratio) | 0) - dy;
        sh *= 1 - 0.42 * calpha[cloud[(cr < 0 ? 0 : cr) * cw + ((((lon[i] * ratio) | 0) + drift + cw) & cm)]];
      }
      const e = lut[l + 3];
      const gl = (rgb[j + 3] / 255) * spec[i] * sh;
      let r = rgb[j] * lut[l] * sh + gl + glow[j] * e;
      let g = rgb[j + 1] * lut[l + 1] * sh + gl * 0.96 + glow[j + 1] * e;
      let b = rgb[j + 2] * lut[l + 2] * sh + gl * 0.88 + glow[j + 2] * e;
      const a0 = rim[i];
      if (a0 > 0.01) {
        const q = light[i];
        const lit = q > 0.5 ? 1 : q < -0.3 ? 0.04 : 0.04 + (q + 0.3) * 1.2;
        const a = a0 * lit * 0.86;
        const k = q > 0.45 ? 0 : q < 0 ? 0.9 : 0.9 - q * 2;
        r += (ac[0] + (dc[0] - ac[0]) * k - r) * a;
        g += (ac[1] + (dc[1] - ac[1]) * k - g) * a;
        b += (ac[2] + (dc[2] - ac[2]) * k - b) * a;
      }
      const o = at[i];
      out[o] = r;
      out[o + 1] = g;
      out[o + 2] = b;
    }
    this.buf.getContext('2d')!.putImageData(this.img, 0, 0);
  }

  private paintClouds(geo: Geo, f: Frame) {
    const { cat, clon, crow, clight, cedge, calpha, lut } = this;
    const { cloud, cw: w } = geo;
    const mask = w - 1;
    const out = this.cimg.data;
    const turn = ((Math.floor(((f.yaw + f.time * 0.012) / (Math.PI * 2)) * w) % w) + w) % w;
    const step = Math.max(1, w >> 7);
    const top = w * step;
    for (let i = 0; i < this.cn; i++) {
      const x = (clon[i] + turn) & mask;
      const v = cloud[crow[i] + x];
      const a = calpha[v];
      const o = cat[i];
      if (a < 0.01) {
        out[o + 3] = 0;
        continue;
      }
      // объём: сторона к солнцу светлее
      const up = crow[i] - top;
      const relief = (v - cloud[(up < 0 ? 0 : up) + ((x - step) & mask)]) * 0.0032;
      let l = ((clight[i] + 0.06 + relief + 0.7) * 200) | 0;
      if (l < 0) l = 0;
      else if (l > 399) l = 399;
      l *= 4;
      const s = 226 + Math.min(26, a * 28);
      out[o] = s * lut[l] + 3;
      out[o + 1] = s * lut[l + 1] + 4;
      out[o + 2] = (s + 6) * lut[l + 2] + 8;
      // ночью облака почти прозрачны: сквозь них видно города
      out[o + 3] = 255 * a * cedge[i] * (1 - 0.72 * lut[l + 3]);
    }
    this.cbuf.getContext('2d')!.putImageData(this.cimg, 0, 0);
  }

  /** Где сейчас горы и деревья: за краем шара и перед ним */
  private project(yaw: number, now: number) {
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const back: Placed[] = [];
    const front: Placed[] = [];
    let growing = false;
    for (const it of this.items) {
      if (it.at) {
        if (now - it.at > 900) it.at = 0;
        else growing = true;
      }
      const [px, py, pz] = it.p;
      const v = this.toView(px * c - pz * s, py, pz * c + px * s);
      if (v[2] < -0.42) continue;
      (v[2] < 0 ? back : front).push({ it, x: v[0], y: v[1], z: v[2], d: v[2] + v[1] * 0.42 });
    }
    const by = (a: Placed, b: Placed) => a.d - b.d;
    return { back: back.sort(by), front: front.sort(by), growing };
  }

  private drawItems(ctx: CanvasRenderingContext2D, list: Placed[], now: number, time: number) {
    const { R, sun } = this;
    for (const { it, x, y, z } of list) {
      let k = it.scale;
      if (it.at) {
        const t = (now - it.at) / 620;
        if (t <= 0) continue;
        // вырастает с небольшим перелётом
        const e = Math.min(1, t) - 1;
        k *= 1 + 2.4 * e * e * e + 1.4 * e * e;
      }
      const l = x * sun[0] + y * sun[1] + z * sun[2];
      let lv = l < -0.06 ? 0 : l < 0.14 ? 1 : l < 0.36 ? 2 : l < 0.66 ? 3 : 4;
      const hut = it.kind === 'hut';
      if (hut && lv) lv = Math.min(4, lv + 2);
      const cell = this.atlas.at[it.kind];
      // «вверх» — от центра шара, но в середине диска рисунок не ложится плашмя, а стоит
      const uy = y - 0.5 * z;
      const len = Math.hypot(x, uy) || 1;
      const ux = x / len;
      const vy = uy / len;
      const tall = Math.min(1, (hut ? 0.8 : 0.36) + len * 0.72);
      const [hh, ww] = PROP_SIZE[it.kind];
      const h = hh * R * k * tall;
      const w = ww * R * k;
      // свет слева у рисунка: если солнце с другой стороны — отразить
      const side = sun[0] * -vy + sun[1] * ux > 0 ? -1 : 1;
      const bob = it.kind === 'boat' ? Math.sin(time * 1.3 + it.scale * 40) * 0.05 : 0;
      ctx.save();
      ctx.translate(x * R, y * R);
      ctx.transform(-vy, ux, -ux, -vy, 0, 0);
      if (bob) ctx.rotate(bob);
      if (lv > 1 && z > 0.1 && it.kind !== 'rainbow') {
        // тень на земле, в сторону от солнца
        ctx.globalAlpha = 0.2;
        ctx.fillStyle = '#06101c';
        ctx.beginPath();
        ctx.ellipse(-side * w * -0.24, 0, w * 0.56, w * 0.17, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
      ctx.scale(side, 1);
      ctx.drawImage(this.atlas.cv, lv * cell.w, cell.y, cell.w, cell.h, -w / 2, -h, w, h * 1.04);
      ctx.restore();
    }
  }

  /** Созвездия вокруг планеты и звёзды сверх последней ступени */
  private drawSky(ctx: CanvasRenderingContext2D, time: number) {
    const { constellations, stars } = this.look!;
    const { R } = this;
    if (R < 40 || (!constellations && !stars)) return;
    const r = rng(hash2(this.world.seed, 111));
    const star = (x: number, y: number, s: number, tw: number) => {
      const g = s * (0.85 + 0.15 * Math.sin(time * 1.4 + tw * 20));
      ctx.drawImage(this.spark, x - g, y - g, g * 2, g * 2);
    };
    for (let i = 0; i < 6; i++) {
      // шесть мест по кругу; точки цепочкой, одна ветка вбок
      const a0 = [-2.3, 0.75, -0.75, 2.45, -1.55, 1.6][i] + (r() - 0.5) * 0.3;
      let a = a0 - 0.32;
      const pts: [number, number][] = [];
      const n = 5 + Math.floor(r() * 2);
      for (let k = 0; k < n; k++) {
        const d = 1.3 + 0.36 * r();
        pts.push([Math.cos(a) * d * R, Math.sin(a) * d * R]);
        a += 0.1 + r() * 0.1;
      }
      const branch = 1 + Math.floor(r() * (n - 2));
      const [bx, by] = pts[branch];
      const side: [number, number] = [bx * 1.13 + (r() - 0.5) * 0.1 * R, by * 1.13 + (r() - 0.5) * 0.1 * R];
      if (i >= constellations) continue;
      ctx.strokeStyle = rgba([176, 206, 255], 0.5);
      ctx.lineWidth = Math.max(0.7, R * 0.006);
      ctx.beginPath();
      pts.forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.moveTo(bx, by);
      ctx.lineTo(side[0], side[1]);
      ctx.stroke();
      [...pts, side].forEach(([x, y], k) => star(x, y, R * (0.034 + 0.022 * ((k * 7 + i) % 3)), k + i));
    }
    const s = rng(hash2(this.world.seed, 112));
    for (let i = 0; i < stars; i++) {
      const a = s() * Math.PI * 2;
      const d = 1.24 + 0.6 * s();
      star(Math.cos(a) * d * R, Math.sin(a) * d * R, R * (0.03 + 0.04 * s()), i);
    }
  }

  private drawRing(ctx: CanvasRenderingContext2D, back: boolean) {
    if (!this.ring || !this.look!.ring) return;
    const s = RING_OUT * this.R + 2 * Math.max(1, this.R / 150);
    ctx.save();
    ctx.beginPath();
    // граница «за» и «перед» — большая ось эллипса
    ctx.save();
    ctx.transform(this.ct, this.st, -this.st, this.ct, 0, 0);
    ctx.rect(-s * 1.2, back ? -s : 0, s * 2.4, s);
    ctx.restore();
    ctx.clip();
    ctx.drawImage(this.ring, -s, -s, s * 2, s * 2);
    ctx.restore();
  }

  private drawMoons(ctx: CanvasRenderingContext2D, time: number, back: boolean) {
    for (let i = 0; i < Math.min(this.look!.moons, this.moons.length); i++) {
      const a = (i ? 3.75 : 5.95) + time * (i ? -0.045 : 0.07);
      const D = i ? 1.4 : 1.62;
      const v = this.toView(Math.cos(a) * D, Math.sin(a) * D * (i ? -0.32 : 0.16), Math.sin(a) * D);
      if (v[2] < 0 !== back) continue;
      const img = this.moons[i];
      const k = 1 + v[2] * 0.08;
      ctx.drawImage(img, v[0] * this.R - (img.width * k) / 2, v[1] * this.R - (img.height * k) / 2, img.width * k, img.height * k);
    }
  }

  private drawFlies(ctx: CanvasRenderingContext2D, f: Frame) {
    const { fireflies } = this.look!;
    if (!fireflies) return;
    const c = Math.cos(f.yaw);
    const s = Math.sin(f.yaw);
    const list = this.world.flies;
    const n = Math.round(list.length * Math.min(1, 0.45 + 0.55 * fireflies) * Math.max(0.35, this.o.crowd));
    for (let i = 0; i < n; i++) {
      const { p, k, v } = list[i];
      const w = this.toView(p[0] * c - p[2] * s, p[1], p[2] * c + p[0] * s);
      if (w[2] < -0.1) continue;
      const l = w[0] * this.sun[0] + w[1] * this.sun[1] + w[2] * this.sun[2];
      const dark = smooth(0.45, -0.05, l);
      const blink = 0.55 + 0.45 * Math.sin(f.time * (0.8 + k) + v * 40);
      const a = (0.42 + 0.58 * dark) * blink;
      if (a < 0.05) continue;
      const up = 1.03 + 0.05 * k + 0.012 * Math.sin(f.time * 0.7 + k * 30);
      const r = this.R * (0.034 + 0.024 * v) * Math.min(1.8, this.o.props);
      ctx.globalAlpha = a;
      ctx.drawImage(this.dot, w[0] * up * this.R - r, w[1] * up * this.R - r, r * 2, r * 2);
    }
    ctx.globalAlpha = 1;
  }

  private drawAurora(ctx: CanvasRenderingContext2D, f: Frame) {
    const { aurora } = this.look!;
    if (aurora < 0.05) return;
    const { noise } = this.world;
    const N = this.R > 60 ? 110 : 44;
    const c = Math.cos(f.yaw);
    const s = Math.sin(f.yaw);
    for (let k = 0; k < N; k++) {
      const a = (k / N) * Math.PI * 2;
      const x0 = Math.sin(a);
      const z0 = Math.cos(a);
      // лента вокруг полюса: то ближе, то дальше
      const q = 0.47 + 0.12 * noise(x0 * 1.6 + 3, 4, z0 * 1.6 + f.time * 0.03);
      const y = -Math.sqrt(1 - q * q);
      const px = q * x0;
      const pz = q * z0;
      const v = this.toView(px * c - pz * s, y, pz * c + px * s);
      if (v[2] < -0.5) continue;
      const pulse = 0.5 + 0.9 * noise(x0 * 3 + 8, f.time * 0.12, z0 * 3);
      const dark = smooth(0.5, -0.1, v[0] * this.sun[0] + v[1] * this.sun[1] + v[2] * this.sun[2]);
      const al = clamp01(pulse) * aurora * (v[2] < 0 ? 0.6 : 1) * (0.3 + 0.7 * dark);
      if (al < 0.03) continue;
      const uy = v[1] - 0.3 * v[2];
      const len = Math.hypot(v[0], uy) || 1;
      const h = this.R * (0.2 + 0.1 * noise(x0 * 4, 2, z0 * 4 + f.time * 0.06)) * (0.65 + 0.35 * len);
      const w = this.R * 0.085;
      ctx.save();
      ctx.globalAlpha = al * 0.85;
      ctx.translate(v[0] * this.R, v[1] * this.R);
      ctx.transform(-uy / len, v[0] / len, -v[0] / len, -uy / len, 0, 0);
      ctx.drawImage(this.curtain, -w / 2, -h, w, h);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  /** Солнце у самого края: вспыхивает на рассвете */
  private drawSun(ctx: CanvasRenderingContext2D) {
    const [x, y, z] = this.sun;
    const k = smooth(-0.45, 0, z) * smooth(0.42, 0.05, z) * this.look!.air;
    if (k < 0.02) return;
    const l = Math.hypot(x, y);
    const { R } = this;
    const cx = (x / l) * R * 1.01;
    const cy = (y / l) * R * 1.01;
    ctx.globalAlpha = k;
    for (const s of [0.95, 0.42, 0.2]) ctx.drawImage(this.spark, cx - R * s, cy - R * s, R * s * 2, R * s * 2);
    // блик вдоль края
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(Math.atan2(y, x) + Math.PI / 2);
    ctx.drawImage(this.spark, -R * 1.1, -R * 0.035, R * 2.2, R * 0.07);
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  /** Лучи маяков: столб света вверх; у лодок — золотые огоньки порта */
  private drawBeams(ctx: CanvasRenderingContext2D, front: Placed[], back: Placed[], time: number) {
    const { beacons, boats } = this.look!;
    if (boats)
      for (const { it, x, y } of front) {
        if (it.kind !== 'boat' || it.at) continue;
        const r = this.R * 0.05 * it.scale;
        ctx.globalAlpha = 0.5 + 0.3 * Math.sin(time * 1.9 + it.scale * 60);
        ctx.drawImage(this.spark, x * this.R - r, y * this.R - r * 1.3, r * 2, r * 2);
      }
    ctx.globalAlpha = 1;
    if (!beacons) return;
    for (const { it, x, y, z } of [...front, ...back]) {
      if (it.kind !== 'beacon' || it.at || z < -0.3) continue;
      const uy = y - 0.5 * z;
      const len = Math.hypot(x, uy) || 1;
      const l = x * this.sun[0] + y * this.sun[1] + z * this.sun[2];
      const tall = Math.min(1, 0.36 + len * 0.72);
      const from = PROP_SIZE.beacon[0] * this.R * it.scale * tall * 0.78;
      const h = this.R * 0.6 * tall;
      const w = this.R * 0.11 * Math.min(1.5, this.o.props);
      ctx.save();
      ctx.globalAlpha = (0.42 + 0.5 * smooth(0.5, -0.1, l)) * (0.85 + 0.15 * Math.sin(time * 1.7 + it.scale * 50));
      ctx.translate(x * this.R, y * this.R);
      ctx.transform(-uy / len, x / len, -x / len, -uy / len, 0, 0);
      ctx.drawImage(this.beam, -w / 2, -from - h, w, h);
      const r = w * 1.1;
      ctx.drawImage(this.spark, -r, -from - r, r * 2, r * 2);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  /** Спутники-маячки и корабли со следами */
  private drawCraft(ctx: CanvasRenderingContext2D, f: Frame, back: boolean) {
    const { sats, ships } = this.look!;
    const { R } = this;
    const at = (a: number, D: number, inc: number, node: number): Vec => {
      const x = Math.cos(a) * D;
      const y0 = Math.sin(a) * D * Math.sin(inc);
      const z0 = Math.sin(a) * D * Math.cos(inc);
      return this.toView(x * Math.cos(node) - z0 * Math.sin(node), y0, z0 * Math.cos(node) + x * Math.sin(node));
    };
    const trail = (n: number, get: (k: number) => Vec, col: RGB, w: number, al: number) => {
      ctx.lineCap = 'butt';
      for (let k = 0; k < n; k++) {
        const p = get(k / n);
        const q = get((k + 1) / n);
        if (p[2] < 0 !== back) continue;
        ctx.strokeStyle = rgba(col, al * (1 - k / n) ** 1.6);
        ctx.lineWidth = w * (1 - 0.6 * (k / n));
        ctx.beginPath();
        ctx.moveTo(p[0] * R, p[1] * R);
        ctx.lineTo(q[0] * R, q[1] * R);
        ctx.stroke();
      }
    };
    for (let i = 0; i < sats; i++) {
      const r = rng(hash2(this.world.seed, 130 + i));
      const D = 1.2 + 0.045 * i + r() * 0.03;
      const inc = (r() - 0.5) * 2.2;
      const node = r() * 6.28;
      const a = r() * 6.28 + f.time * (0.16 + r() * 0.1);
      trail(20, (k) => at(a - k * 1.5, D, inc, node), [150, 214, 255], Math.max(0.8, R * 0.009), 0.7);
      const v = at(a, D, inc, node);
      if (v[2] < 0 !== back) continue;
      const u = R * 0.036 * Math.min(1.6, this.o.props);
      ctx.save();
      ctx.translate(v[0] * R, v[1] * R);
      ctx.rotate(a * 0.4 + i);
      ctx.fillStyle = '#5d93e6';
      ctx.fillRect(-u * 2.5, -u * 0.55, u * 1.8, u * 1.1);
      ctx.fillRect(u * 0.7, -u * 0.55, u * 1.8, u * 1.1);
      ctx.fillStyle = '#f2f5fb';
      ctx.fillRect(-u * 0.6, -u * 0.75, u * 1.2, u * 1.5);
      ctx.restore();
      ctx.globalAlpha = 0.45 + 0.55 * Math.max(0, Math.sin(f.time * 2.4 + i * 2));
      const g = u * 3.2;
      ctx.drawImage(this.spark, v[0] * R - g, v[1] * R - g, g * 2, g * 2);
      ctx.globalAlpha = 1;
    }
    for (let i = 0; i < ships; i++) {
      const r = rng(hash2(this.world.seed, 160 + i));
      const inc = (r() - 0.5) * 1.5;
      const node = r() * 6.28;
      const a0 = r() * 6.28;
      const speed = (0.3 + r() * 0.22) * (r() < 0.5 ? -1 : 1);
      const hi = 0.12 + r() * 0.26;
      const w = r() * 6;
      const col: RGB = i % 2 ? [255, 196, 120] : [140, 232, 255];
      // то ближе к планете, то дальше: взлёт и посадка
      const path = (k: number) => {
        const a = a0 + f.time * speed - Math.sign(speed) * k * 0.85;
        return at(a, 1.05 + hi * (0.5 + 0.5 * Math.sin(a * 1.0 + w)), inc, node);
      };
      trail(18, path, col, Math.max(1, R * 0.018), 0.95);
      const v = path(0);
      if (v[2] < 0 !== back) continue;
      const g = R * 0.065 * Math.min(1.6, this.o.props);
      ctx.drawImage(this.spark, v[0] * R - g, v[1] * R - g, g * 2, g * 2);
    }
  }

  /** Где сейчас на экране место, где растёт эта сфера (для вспышки), в радиусах от центра */
  spotOf(p: Vec, yaw: number): Vec {
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    return this.toView(p[0] * c - p[2] * s, p[1], p[2] * c + p[0] * s);
  }

  /** Поворот, при котором планета смотрит лицом: главный город чуть правее середины, у границы ночи */
  get faceYaw() {
    return this.world.face - 0.2;
  }

  destroy() {
    for (const c of [this.atlas.cv, this.buf, this.cbuf, this.halo, this.dot, this.beam, this.curtain, this.spark, ...(this.ring ? [this.ring] : []), ...this.moons]) c.width = c.height = 0;
    this.geo = this.skin = this.ring = this.builder = this.painter = this.brush = null;
    this.items = this.moons = [];
    this.look = null;
  }
}

const rest = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Построить шар, не занимая поток: работа по work мс, между ними передышка pause. null — больше не нужен (alive) */
export async function growGlobe(look: Look, o: GlobeOptions, { work = 10, pause = 0, alive = () => true, day = 1 }: { work?: number; pause?: number; alive?: () => boolean; day?: number } = {}): Promise<Globe | null> {
  const maker = worldMaker(look.seed);
  let world = maker.step(work);
  while (!world) {
    await rest(pause);
    if (!alive()) return null;
    world = maker.step(work);
  }
  await rest(pause);
  const g = new Globe(world, o);
  let ready = false;
  while (!ready || !g.paint(work)) {
    await rest(pause);
    if (!alive()) {
      g.destroy();
      return null;
    }
    if (!ready && g.prepare(work)) {
      ready = true;
      g.setLook(look);
    }
  }
  // свет и кольцо — своими шагами, чтобы первый кадр был лёгким
  g.shine(day);
  await rest(pause);
  g.freshRing();
  await rest(pause);
  return g;
}

/** Готовый неподвижный шар — сразу, без кусочков (листы ступеней) */
export function stillGlobe(look: Look, o: GlobeOptions): Globe {
  const maker = worldMaker(look.seed);
  let world: World | null = null;
  while (!world) world = maker.step(1000);
  const g = new Globe(world, o);
  while (!g.prepare(1000));
  g.setLook(look);
  g.paint(1e9);
  return g;
}
