/**
 * «Галактика фокуса»: типы планет, их открытие и облик — чистые вычисления (tests/focusPlanets.test.ts).
 * Ничего не хранится: галактика целиком собирается из сессий фокуса (data.focus), как опыт в progress/model.
 */
import { t } from '../i18n/index';
import type { FocusSession } from '../tasks/model';
import { addDaysYmd, fromYmd, toYmd } from '../utils/mapTasks';

export type PlanetId = 'basalt' | 'oasis' | 'amber' | 'frost' | 'forge' | 'azure' | 'vortex' | 'crown' | 'gem' | 'firefly' | 'aurora' | 'eclipse';

export interface PlanetType {
  id: PlanetId;
  name: string;
  about: string;
  /** открывается после стольких часов фокуса за всё время */
  hours: number;
  /** цвет свечения и точки, пока картинка не готова */
  color: string;
}

export const PLANETS: PlanetType[] = [
  { id: 'basalt', name: t('Базальт'), about: t('Древний камень в кратерах'), hours: 0, color: '#b3a79c' },
  { id: 'oasis', name: t('Оазис'), about: t('Материки, моря и облака'), hours: 0, color: '#4fa3c9' },
  { id: 'amber', name: t('Янтарь'), about: t('Песчаные волны и каньоны'), hours: 1, color: '#e0a352' },
  { id: 'frost', name: t('Изморозь'), about: t('Лёд в синих трещинах'), hours: 3, color: '#b9dcf2' },
  { id: 'forge', name: t('Горнило'), about: t('Вулканы и реки лавы'), hours: 6, color: '#ff7a3c' },
  { id: 'azure', name: t('Лазурь'), about: t('Бескрайний океан с островами'), hours: 10, color: '#2f9be6' },
  { id: 'vortex', name: t('Вихрь'), about: t('Газовый великан с вечной бурей'), hours: 20, color: '#d99a6c' },
  { id: 'crown', name: t('Венец'), about: t('Великан в сияющих кольцах'), hours: 35, color: '#d9c48f' },
  { id: 'gem', name: t('Самоцвет'), about: t('Мир из цветных кристаллов'), hours: 50, color: '#b07cf0' },
  { id: 'firefly', name: t('Светлячок'), about: t('Ночные леса, которые светятся'), hours: 75, color: '#4fe3b0' },
  { id: 'aurora', name: t('Сияние'), about: t('Полярные огни вокруг полюсов'), hours: 100, color: '#7fe0c8' },
  { id: 'eclipse', name: t('Затмение'), about: t('Тёмный мир в огненной короне'), hours: 150, color: '#ffc46b' },
];

const BY_ID = new Map<string, PlanetType>(PLANETS.map((p) => [p.id, p]));
export const planetType = (id: string | undefined): PlanetType | undefined => (id ? BY_ID.get(id) : undefined);

/** Меньше — планета не успевает собраться; у полностью пройденной короткой сессии порог ниже */
export const MIN_PLANET_MIN = 10;
export const MIN_FULL_MIN = 5;

// ---------- Случайность по зерну ----------

/** Хеш двух чисел → 32-битное зерно */
export function hash2(a: number, b = 0): number {
  let h = (Math.floor(a / 4294967296) ^ (a >>> 0) ^ Math.imul(b | 0, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

/** Генератор 0..1 (mulberry32): одинаковое зерно — одинаковая планета на всех устройствах */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- Открытие типов ----------

export const totalMinutes = (focus: readonly FocusSession[]) => focus.reduce((a, s) => a + (s.minutes > 0 ? s.minutes : 0), 0);

export const unlockedTypes = (minutes: number): PlanetType[] => PLANETS.filter((p) => minutes >= p.hours * 60);

/** Сколько часов осталось до открытия (вверх до целого) */
export const hoursLeft = (p: PlanetType, minutes: number) => Math.max(0, Math.ceil((p.hours * 60 - minutes) / 60));

/** Что открылось, когда общее время выросло с before до after */
export const newlyUnlocked = (before: number, after: number) => PLANETS.filter((p) => before < p.hours * 60 && after >= p.hours * 60);

/** Тип для сессии: выбранный, если открыт, иначе — случайный из открытых (по началу сессии) */
export function pickPlanet(choice: string | undefined, minutes: number, start: number): PlanetId {
  const open = unlockedTypes(minutes);
  return (open.find((p) => p.id === choice) ?? open[hash2(start, 7) % open.length]).id;
}

// ---------- Облик ----------

export interface Traits {
  seed: number;
  /** размер относительно самой большой планеты, 0.5..1 */
  size: number;
  /** наклон оси, рад */
  tilt: number;
  /** сдвиг оттенка, градусы */
  hue: number;
  /** облака 0..1 */
  clouds: number;
  ring: { inner: number; outer: number; tilt: number; bands: number } | null;
  moons: { r: number; dist: number; phase: number; speed: number; tint: number }[];
}

const CLOUDY: Partial<Record<PlanetId, number>> = { oasis: 0.75, azure: 0.95, firefly: 0.35, amber: 0.2 };

/** Облик планеты: чем дольше сессия, тем крупнее и богаче */
export function planetTraits(type: PlanetId, seed: number, minutes: number): Traits {
  const r = rng(hash2(seed, 11));
  const m = Math.min(120, Math.max(0, minutes));
  const size = 0.5 + 0.5 * Math.sqrt(m / 120);
  const tilt = (r() - 0.5) * 0.9;
  const hue = (r() - 0.5) * 36;
  const clouds = (CLOUDY[type] ?? 0) * (0.65 + 0.35 * r());
  const [ringRoll, ringShape, ringTilt, ringBands] = [r(), r(), r(), r()];
  const hasRing = type === 'crown' || (type !== 'eclipse' && m >= 20 && ringRoll < (type === 'vortex' ? 0.35 : 0.12) + m / 500);
  const inner = 1.28 + ringShape * 0.16;
  const ring = hasRing
    ? { inner, outer: inner + (type === 'crown' ? 0.62 : 0.26 + ringShape * 0.2), tilt: (ringTilt - 0.5) * 0.7 - 0.12, bands: 5 + Math.floor(ringBands * 5) }
    : null;
  // спутники: с 25 минут — возможен один, с 45 и 90 — точно больше
  const extra = r() < 0.45;
  const n = Math.min(3, (m >= 25 && extra ? 1 : 0) + (m >= 45 ? 1 : 0) + (m >= 90 ? 1 : 0));
  const moons = Array.from({ length: n }, (_, i) => ({
    r: 0.07 + r() * 0.07,
    dist: (ring ? ring.outer + 0.14 : 1.42) + i * 0.26 + r() * 0.08,
    phase: r() * Math.PI * 2,
    speed: (0.16 - i * 0.04) * (r() < 0.5 ? -1 : 1),
    tint: r(),
  }));
  return { seed, size, tilt, hue, clouds, ring, moons };
}

/** Докуда доходят свечение, кольца и спутники (в радиусах планеты) — чтобы картинка поместилась целиком */
export const planetReach = (tr: Traits) => Math.max(1.25, tr.ring ? tr.ring.outer + 0.04 : 0, ...tr.moons.map((m) => m.dist + m.r + 0.02));

// ---------- Этапы роста ----------

const STAGES = [
  { from: 0, label: t('Собирается звёздная пыль') },
  { from: 0.12, label: t('Разгорается ядро') },
  { from: 0.34, label: t('Остывает поверхность') },
  { from: 0.66, label: t('Рождается атмосфера') },
  { from: 0.9, label: t('Мир почти готов') },
];
export const stageLabel = (p: number) => STAGES.reduce((a, s) => (p >= s.from ? s : a)).label;

// ---------- Галактика ----------

export interface GalaxyItem {
  id: string;
  start: number;
  minutes: number;
  taskId?: string;
  type: PlanetId;
}

export interface Galaxy {
  planets: GalaxyItem[];
  /** рассыпавшиеся */
  broken: FocusSession[];
}

/** Становится ли сессия планетой */
export function isPlanet(s: Pick<FocusSession, 'minutes' | 'broken' | 'planet'>): boolean {
  if (s.broken || !(s.minutes > 0)) return false;
  return s.minutes >= (s.planet ? MIN_FULL_MIN : MIN_PLANET_MIN);
}

/** «Лазурь-417»: имя по типу и номер в каталоге — по началу сессии */
export const planetName = (x: Pick<GalaxyItem, 'type' | 'start'>) => `${planetType(x.type)!.name}-${100 + (hash2(x.start, 3) % 900)}`;

/** Все планеты по порядку. У старых сессий (и неизвестных типов) тип — из открытых к тому моменту */
export function buildGalaxy(focus: readonly FocusSession[]): Galaxy {
  const planets: GalaxyItem[] = [];
  const broken: FocusSession[] = [];
  let sum = 0;
  for (const s of [...focus].sort((a, b) => a.start - b.start)) {
    if (!(s.minutes > 0)) continue;
    const before = sum;
    sum += s.minutes;
    if (s.broken) broken.push(s);
    else if (isPlanet(s)) {
      planets.push({
        id: s.id,
        start: s.start,
        minutes: s.minutes,
        ...(s.taskId ? { taskId: s.taskId } : {}),
        type: planetType(s.planet)?.id ?? pickPlanet(undefined, before, s.start),
      });
    }
  }
  return { planets, broken };
}

export type Period = 'day' | 'week' | 'month' | 'year' | 'all';

/** Границы периода (даты включительно); back — на сколько периодов назад */
export function periodRange(kind: Period, back: number, today: string): { from: string; to: string } {
  const d = fromYmd(today);
  if (kind === 'day') {
    const x = addDaysYmd(today, -back);
    return { from: x, to: x };
  }
  if (kind === 'week') {
    const monday = addDaysYmd(today, -((d.getDay() + 6) % 7) - back * 7);
    return { from: monday, to: addDaysYmd(monday, 6) };
  }
  if (kind === 'month') return { from: toYmd(new Date(d.getFullYear(), d.getMonth() - back, 1)), to: toYmd(new Date(d.getFullYear(), d.getMonth() - back + 1, 0)) };
  if (kind === 'year') return { from: toYmd(new Date(d.getFullYear() - back, 0, 1)), to: toYmd(new Date(d.getFullYear() - back, 11, 31)) };
  return { from: '0000-01-01', to: '9999-12-31' };
}

export interface GalaxyStats {
  planets: number;
  /** минуты фокуса за период — все, в том числе без планет */
  minutes: number;
  broken: number;
  bestDay: { day: string; minutes: number } | null;
}

export function galaxyStats(focus: readonly FocusSession[], from: string, to: string): GalaxyStats {
  const days = new Map<string, number>();
  const out: GalaxyStats = { planets: 0, minutes: 0, broken: 0, bestDay: null };
  for (const s of focus) {
    if (!(s.minutes > 0)) continue;
    const day = toYmd(new Date(s.start));
    if (day < from || day > to) continue;
    out.minutes += s.minutes;
    if (s.broken) out.broken++;
    else if (isPlanet(s)) out.planets++;
    days.set(day, (days.get(day) ?? 0) + s.minutes);
  }
  for (const [day, minutes] of days) {
    const b = out.bestDay;
    if (!b || minutes > b.minutes || (minutes === b.minutes && day > b.day)) out.bestDay = { day, minutes };
  }
  return out;
}

// ---------- Расположение в сцене ----------

export interface Spot {
  /** радиус орбиты (доля от большого радиуса сцены) и угол */
  a: number;
  angle: number;
  /** радиан в секунду */
  speed: number;
}

export interface Layout {
  kind: 'orbits' | 'spiral';
  spots: Spot[];
  /** орбиты, которые видно линией */
  rings: number[];
  /** радиус самой большой планеты, px, для сцены шириной ~360 */
  maxR: number;
}

/** Если планет больше — вместо орбит спиральная галактика */
export const SPIRAL_FROM = 90;

/** Где стоят планеты: первые — ближе к звезде. Зависит только от самих сессий — сцена не «прыгает» */
export function galaxyLayout(starts: readonly number[]): Layout {
  const n = starts.length;
  if (n > SPIRAL_FROM) {
    const arms = 3;
    const spots = starts.map((s, i) => {
      const r = rng(hash2(s, 21));
      const k = Math.sqrt((i + 1) / n);
      const a = 0.17 + 0.79 * k + (r() - 0.5) * 0.06;
      return { a, angle: ((i % arms) / arms) * Math.PI * 2 + k * 4.6 + (r() - 0.5) * 0.62, speed: 0.012 };
    });
    return { kind: 'spiral', spots, rings: [], maxR: n > 400 ? 3.6 : n > 200 ? 5 : 6.5 };
  }
  if (!n) return { kind: 'orbits', spots: [], rings: [], maxR: 30 };
  const orbits = n <= 5 ? n : n <= 14 ? 5 : n <= 36 ? 6 : 7;
  const rings = Array.from({ length: orbits }, (_, i) => (orbits === 1 ? 0.66 : 0.32 + (0.63 * i) / (orbits - 1)));
  // мест на орбите — по её длине, остаток — на внешние
  const sum = rings.reduce((a, b) => a + b, 0);
  const counts = rings.map((a) => Math.max(1, Math.floor((n * a) / sum)));
  let left = n - counts.reduce((a, b) => a + b, 0);
  for (let i = orbits - 1; left > 0; i = (i || orbits) - 1, left--) counts[i]++;
  for (let i = 0; left < 0; i = (i + 1) % orbits) {
    if (counts[i] > 1) {
      counts[i]--;
      left++;
    }
  }
  const spots: Spot[] = [];
  rings.forEach((a, o) => {
    const base = rng(hash2(starts[spots.length], 31))() * Math.PI * 2;
    const speed = 0.05 / Math.pow(a / 0.32, 1.5);
    for (let i = 0; i < counts[o]; i++) spots.push({ a, angle: base + (i / counts[o]) * Math.PI * 2, speed });
  });
  return { kind: 'orbits', spots, rings, maxR: n <= 3 ? 30 : n <= 6 ? 25 : n <= 14 ? 19 : n <= 36 ? 14 : 10 };
}
