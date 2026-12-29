/**
 * «Своя планета»: одна на человека, растёт от всех дел. Чистые вычисления (tests/planet.test.ts).
 * Ступень и облик — функция опыта по сферам (progress/model) и зерна, поэтому планета одинакова на всех устройствах.
 * Хранятся только имя, зерно, день рождения и достигнутый максимум опыта: удалили задачу — планета не уменьшается.
 */
import { t, nw } from '../i18n/index';
import type { AreaId } from '../progress/model';
import { daysBetween } from '../tasks/model';
import { smooth } from '../focus/noise';
import { hash2 } from '../focus/planets';

export type AreaXp = Record<AreaId, number>;
export const AREAS7: AreaId[] = ['tasks', 'habits', 'goals', 'focus', 'journal', 'finance', 'knowledge'];
export const noXp = (): AreaXp => ({ tasks: 0, habits: 0, goals: 0, focus: 0, journal: 0, finance: 0, knowledge: 0 });

// ================= Что хранится =================

export interface PlanetData {
  /** зерно облика; при слиянии побеждает более старое (seedAt) — планета не меняется от входа на новом устройстве */
  seed: number;
  seedAt: number;
  /** первый день с делом, ГГГГ-ММ-ДД; при слиянии — более ранний */
  born?: string;
  /** имя, данное человеком; пустое — вернулось готовое. При слиянии — более свежее */
  name?: string;
  nameAt?: number;
  /** наибольший опыт по сферам: при слиянии побеждает большее */
  max: Partial<AreaXp>;
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);

export function normalizePlanet(raw: unknown): PlanetData | null {
  const o = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : null) as Partial<PlanetData> | null;
  if (!o || !num(o.seed)) return null;
  const max: Partial<AreaXp> = {};
  for (const a of AREAS7) {
    const v = num((o.max as Partial<AreaXp> | undefined)?.[a]);
    if (v) max[a] = v;
  }
  return {
    ...o,
    seed: num(o.seed),
    seedAt: num(o.seedAt),
    ...(typeof o.born === 'string' ? { born: o.born } : {}),
    ...(typeof o.name === 'string' ? { name: o.name, nameAt: num(o.nameAt) } : {}),
    max,
  };
}

/** Слияние двух устройств: зерно и день рождения — старшие, имя — свежее, опыт — больший. Порядок не важен */
export function mergePlanet(local: unknown, remote: unknown): unknown {
  const a = normalizePlanet(local);
  const b = normalizePlanet(remote);
  if (!a || !b) return a ?? b ?? remote ?? local;
  const old = b.seedAt < a.seedAt || (b.seedAt === a.seedAt && b.seed < a.seed) ? b : a;
  const named = (b.nameAt ?? 0) > (a.nameAt ?? 0) || ((b.nameAt ?? 0) === (a.nameAt ?? 0) && (b.name ?? '') > (a.name ?? '')) ? b : a;
  const born = a.born && b.born ? (a.born < b.born ? a.born : b.born) : (a.born ?? b.born);
  const max: Partial<AreaXp> = {};
  for (const x of AREAS7) {
    const v = Math.max(a.max[x] ?? 0, b.max[x] ?? 0);
    if (v) max[x] = v;
  }
  const out: PlanetData = { ...b, ...a, seed: old.seed, seedAt: old.seedAt, max };
  delete out.name;
  delete out.nameAt;
  if (named.name !== undefined) Object.assign(out, { name: named.name, nameAt: named.nameAt });
  if (born) out.born = born;
  return out;
}

/** Опыт, которым живёт планета: сейчас или в лучшие времена */
export function grown(xp: AreaXp, max: Partial<AreaXp> | undefined): AreaXp {
  const out = noXp();
  for (const a of AREAS7) out[a] = Math.max(num(xp[a]), num(max?.[a]));
  return out;
}

// ================= Дела и ступени =================

/** Сколько опыта в одном обычном деле: задача, привычка, 25 минут фокуса, запись… */
export const DEED: AreaXp = { tasks: 10, habits: 5, goals: 15, focus: 25, journal: 10, finance: 6, knowledge: 5 };

export const deedsOf = (xp: AreaXp): AreaXp => {
  const out = noXp();
  for (const a of AREAS7) out[a] = xp[a] / DEED[a];
  return out;
};
export const sumDeeds = (d: AreaXp) => AREAS7.reduce((s, a) => s + d[a], 0);

export interface Stage {
  /** с какого числа дел */
  at: number;
  name: string;
  /** что случилось, когда ступень открылась */
  got: string;
  /** «Ещё 4 дела — появится вода» */
  soon: (deeds: string) => string;
}

export const STAGES: Stage[] = [
  { at: 0, name: t('Камень'), got: t('Пока это серый камень'), soon: () => '' },
  { at: 0.05, name: t('Рассвет@@planet'), got: t('У планеты появились воздух и рассвет'), soon: (deeds) => t('Ещё {deeds} — появится воздух', { deeds }) },
  { at: 2.5, name: t('Первая вода'), got: t('В кратерах заблестела вода'), soon: (deeds) => t('Ещё {deeds} — появится вода', { deeds }) },
  { at: 7, name: t('Мхи'), got: t('На камне проступила зелень'), soon: (deeds) => t('Ещё {deeds} — появится зелень', { deeds }) },
  { at: 14, name: t('Моря и облака'), got: t('Разлились моря, поплыли облака'), soon: (deeds) => t('Ещё {deeds} — разольются моря', { deeds }) },
  { at: 26, name: t('Леса'), got: t('Выросли леса'), soon: (deeds) => t('Ещё {deeds} — вырастут леса', { deeds }) },
  { at: 45, name: t('Светлячки'), got: t('В лесах зажглись светлячки'), soon: (deeds) => t('Ещё {deeds} — зажгутся светлячки', { deeds }) },
  { at: 80, name: t('Посёлок'), got: t('Построен первый посёлок'), soon: (deeds) => t('Ещё {deeds} — появится посёлок', { deeds }) },
  { at: 140, name: t('Город'), got: t('Вырос город, ночью он светится'), soon: (deeds) => t('Ещё {deeds} — вырастет город', { deeds }) },
  { at: 250, name: t('Луна'), got: t('Над планетой взошла луна'), soon: (deeds) => t('Ещё {deeds} — взойдёт луна', { deeds }) },
  { at: 450, name: t('Кольца'), got: t('Вокруг планеты выросли кольца'), soon: (deeds) => t('Ещё {deeds} — появятся кольца', { deeds }) },
  { at: 800, name: t('Корабли'), got: t('Взлетели первые корабли'), soon: (deeds) => t('Ещё {deeds} — взлетят корабли', { deeds }) },
  { at: 1400, name: t('Созвездие'), got: t('Над планетой зажглось созвездие'), soon: (deeds) => t('Ещё {deeds} — зажжётся созвездие', { deeds }) },
];
export const LAST = STAGES.length - 1;

/** После последней ступени: новая звезда за столько дел */
export const STAR_EVERY = 100;
export const MAX_STARS = 60;

export interface Growth {
  /** дел всего */
  deeds: number;
  /** номер ступени */
  stage: number;
  /** ступень с долей: 3.5 — на полпути от третьей к четвёртой */
  s: number;
  /** доля пути до следующей ступени (или звезды), 0..1 */
  pct: number;
  /** сколько дел осталось, целое, не меньше 1 */
  left: number;
  /** звёзд сверх последней ступени */
  stars: number;
}

export function growthOf(deeds: number): Growth {
  let stage = 0;
  while (stage < LAST && deeds >= STAGES[stage + 1].at) stage++;
  if (stage === LAST) {
    const over = deeds - STAGES[LAST].at;
    const stars = Math.floor(over / STAR_EVERY);
    const rest = over - stars * STAR_EVERY;
    return { deeds, stage, s: LAST + Math.min(0.99, over / 3000), pct: rest / STAR_EVERY, left: Math.max(1, Math.ceil(STAR_EVERY - rest)), stars };
  }
  const from = STAGES[stage].at;
  const to = STAGES[stage + 1].at;
  // камень ждёт одного дела: доли у него нет
  const pct = stage === 0 ? 0 : Math.min(1, (deeds - from) / (to - from));
  return { deeds, stage, s: stage + Math.min(0.999, pct), pct, left: Math.max(1, Math.ceil(to - deeds)), stars: 0 };
}

/** «Ещё 4 дела — появится вода» */
export function nextLine(g: Growth): string {
  const deeds = nw(g.left, 'дело', 'дела', 'дел');
  return g.stage < LAST ? STAGES[g.stage + 1].soon(deeds) : t('Ещё {deeds} — загорится новая звезда', { deeds });
}

// ================= Облик =================

/** Всё, что видно на планете. Каждое число только растёт вместе с делами */
export interface Look {
  seed: number;
  s: number;
  /** воздух и рассвет */
  air: number;
  /** от холодного серого камня к тёплому */
  warm: number;
  /** уровень воды: 0 — сухо, 1 — моря на своих местах */
  water: number;
  green: number;
  snow: number;
  clouds: number;
  /** высота гор на поверхности */
  relief: number;
  mountains: number;
  trees: number;
  /** доля цветущих деревьев, 0..0.5 */
  bloom: number;
  buildings: number;
  /** насколько ярок город: свет ночью, высота домов */
  city: number;
  roads: number;
  rivers: number;
  /** озёра на суше, 0..1 */
  lakes: number;
  /** цветущие луга, 0..1 */
  meadows: number;
  rainbows: number;
  boats: number;
  beacons: number;
  sats: number;
  fireflies: number;
  aurora: number;
  moons: number;
  ring: number;
  ships: number;
  constellations: number;
  stars: number;
}

/** 0..1, растёт быстро в начале и всё медленнее потом: 10 дел — 0.27, 100 — 0.7, 400 — 1 */
const much = (n: number) => Math.min(1, Math.log1p(n / 4) / Math.log1p(100));

export function lookOf(deeds: AreaXp, seed: number): Look {
  const g = growthOf(sumDeeds(deeds));
  const { s } = g;
  const st = (a: number, b: number) => smooth(a, b, s);
  const { habits, tasks, focus, goals, knowledge, finance, journal } = deeds;
  const some = (n: number, k: number, p: number) => Math.floor(k * Math.pow(n, p) + 1e-6);
  return {
    seed,
    s,
    air: s >= 1 ? 0.55 + 0.45 * st(1, 2.6) : 0,
    warm: s >= 1 ? 0.4 + 0.6 * st(1, 2.4) : 0,
    water: s >= 2 ? 0.4 + 0.6 * st(2, 4.35) : 0,
    green: Math.min(1, 0.5 * st(2.75, 3.6) + 0.5 * st(3.6, 5.6) + 0.12 * Math.min(1, habits / 3) * st(1, 2)),
    snow: st(2.6, 4.6),
    clouds: Math.min(1, 0.42 * st(3.5, 4.5) + 0.12 * Math.min(1, journal / 2) + 0.5 * much(journal)),
    relief: 0.35 + 0.65 * much(focus),
    mountains: Math.min(70, some(focus, 1.6, 0.62) + Math.floor(9 * st(3.8, 7))),
    trees: Math.min(760, some(habits, 3, 0.8) + Math.floor(170 * st(4.5, 5.5) + 60 * st(6, 12))),
    bloom: 0.06 + 0.32 * much(habits),
    buildings: Math.min(260, some(tasks, 1.2, 0.78) + Math.floor(12 * st(6.9, 7.15) + 46 * st(7.6, 8.3) + 34 * st(8.3, 12))),
    city: Math.min(1, 0.45 * st(6.9, 9) + 0.55 * much(tasks)),
    roads: Math.min(12, some(tasks, 0.5, 0.55) + Math.floor(4 * st(7.4, 8.6))),
    rivers: Math.min(18, some(knowledge, 1.1, 0.62) + Math.floor(3 * st(4, 7))),
    lakes: 0.15 * st(3, 5) + 0.85 * much(knowledge),
    meadows: much(habits),
    rainbows: s >= 2 ? Math.min(3, some(journal, 0.36, 0.5)) : 0,
    boats: Math.min(34, some(finance, 1.2, 0.62) + Math.floor(3 * st(8, 11))),
    beacons: Math.min(9, some(goals, 0.8, 0.5)),
    sats: Math.min(5, Math.floor(5.2 * much(goals) * (goals >= 4 ? 1 : 0))),
    fireflies: Math.min(1, 0.55 * st(5.85, 6.2) + 0.45 * st(6.2, 12)),
    aurora: Math.min(1, 0.72 * much(focus) * (focus >= 3 ? 1 : 0) + 0.4 * st(11.6, 12.1)),
    moons: s >= 9 ? (s >= LAST ? 2 : 1) : 0,
    ring: s >= 10 ? 0.45 + 0.55 * st(10, 11) : 0,
    ships: Math.min(10, (s >= 11 ? 4 : 0) + (s >= 5 ? Math.floor(5.6 * much(finance)) : 0)),
    constellations: Math.min(6, Math.floor(4.3 * much(knowledge)) + (s >= LAST ? 2 : 0)),
    stars: Math.min(MAX_STARS, g.stars),
  };
}

// ================= Характер =================

/** Чего на планете больше: сфера, которая заметно впереди, 'even' — всего поровну, null — дел ещё мало */
export function character(deeds: AreaXp): AreaId | 'even' | null {
  const total = sumDeeds(deeds);
  if (total < 5) return null;
  const [a, b] = AREAS7.map((x) => [x, deeds[x]] as const).sort((x, y) => y[1] - x[1]);
  return a[1] / total >= 0.3 && a[1] >= b[1] * 1.15 ? a[0] : 'even';
}

const CHARACTER: Record<AreaId | 'even', string> = {
  habits: t('Больше всего здесь лесов и садов: их растят ваши привычки.'),
  tasks: t('Больше всего здесь домов и дорог: их строят ваши задачи.'),
  focus: t('Выше всего здесь горы: их поднимает ваш фокус.'),
  goals: t('Ярче всего здесь маяки: их зажигают ваши цели.'),
  knowledge: t('Больше всего здесь рек и созвездий: они от заметок и карт.'),
  finance: t('Больше всего здесь портов и лодок: они от учёта финансов.'),
  journal: t('Больше всего здесь облаков: их приносит ваш дневник.'),
  even: t('Здесь всего понемногу: леса от привычек, города от задач, горы от фокуса.'),
};
export const characterLine = (deeds: AreaXp) => {
  const c = character(deeds);
  return c ? CHARACTER[c] : t('Привычки растят леса, задачи строят города, фокус поднимает горы. Поэтому планеты у всех разные.');
};

// ================= Имя, возраст, сон =================

const NAMES = [t('Ория'), t('Лумея'), t('Вайра'), t('Сильва'), t('Мирта'), t('Кайра'), t('Тави'), t('Сорена')];
export const NAME_MAX = 24;
export const readyName = (seed: number) => NAMES[hash2(seed, 5) % NAMES.length];
export const planetNameOf = (p: Pick<PlanetData, 'seed' | 'name'>) => p.name?.trim() || readyName(p.seed);

/** «День 42»: первый день с делом — первый */
export const ageOf = (born: string | undefined, today: string) => (born && born <= today ? daysBetween(born, today) + 1 : 1);

/** Не заходил столько дней — планета спит */
export const SLEEP_DAYS = 3;
export const isAsleep = (lastDay: string | null, today: string) => !!lastDay && lastDay < today && daysBetween(lastDay, today) >= SLEEP_DAYS;
