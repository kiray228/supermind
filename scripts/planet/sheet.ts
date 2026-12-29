/**
 * Листы «своей планеты» для просмотра глазами: все ступени, разные характеры, разные зёрна.
 * Работает в странице dev-сервера, вызывает sheet.mjs: node scripts/planet/sheet.mjs <папка> [порт CDP]
 */
import { deedsOf, growthOf, lookOf, noXp, STAGES, sumDeeds, type AreaXp } from '../../src/planet/model';
import { stillGlobe, reachOf } from '../../src/planet/globe';
import type { AreaId } from '../../src/progress/model';
import { rng } from '../../src/focus/planets';

const EVEN: AreaXp = { tasks: 0.3, habits: 0.28, goals: 0.06, focus: 0.12, journal: 0.09, finance: 0.07, knowledge: 0.08 };
/** Дела поровну (или по долям) на сумму n */
export const mixOf = (n: number, w: Partial<AreaXp> = EVEN): AreaXp => {
  const out = noXp();
  const sum = Object.values(w).reduce((a, b) => a + b, 0);
  for (const [k, v] of Object.entries(w)) out[k as AreaId] = (n * v) / sum;
  return out;
};

export interface Cell {
  label: string;
  deeds: AreaXp;
  seed: number;
  yaw?: number;
  day?: number;
  time?: number;
}

export function sheet(cells: Cell[], cols: number, R: number, o: { bg?: string; tex?: number; geo?: number; props?: number; crowd?: number; ball?: number; box?: number; dx?: number } = {}): string {
  const box = o.box ?? Math.round(R * 3.9);
  const cap = R > 30 ? 30 : 0;
  const rows = Math.ceil(cells.length / cols);
  const cv = document.createElement('canvas');
  cv.width = cols * box;
  cv.height = rows * (box * 0.86 + cap);
  const ctx = cv.getContext('2d')!;
  ctx.fillStyle = o.bg ?? '#060818';
  ctx.fillRect(0, 0, cv.width, cv.height);
  if (!o.bg) {
    const r = rng(9);
    for (let i = 0; i < cv.width * cv.height * 0.0004; i++) {
      ctx.fillStyle = `rgba(255,255,255,${0.15 + r() * 0.6})`;
      ctx.fillRect(r() * cv.width, r() * cv.height, 1.4, 1.4);
    }
  }
  const times: number[] = [];
  cells.forEach((c, i) => {
    const look = lookOf(c.deeds, c.seed);
    const t0 = performance.now();
    const g = stillGlobe(look, { R, tex: o.tex ?? 1024, geo: o.geo ?? 512, props: o.props, crowd: o.crowd, ball: o.ball });
    const t1 = performance.now();
    const x = (i % cols) * box + box / 2;
    const y = Math.floor(i / cols) * (box * 0.86 + cap) + (box * 0.86) / 2;
    g.draw(ctx, x, y, { yaw: g.faceYaw + (c.yaw ?? 0), time: c.time ?? 0, day: c.day });
    const t2 = performance.now();
    g.draw(document.createElement('canvas').getContext('2d')!, 0, 0, { yaw: g.faceYaw + 0.1, time: 1, day: c.day });
    times.push(t1 - t0, t2 - t1, performance.now() - t2);
    g.destroy();
    if (cap) {
      ctx.fillStyle = o.bg ? '#222' : '#dfe6ff';
      ctx.font = '600 17px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(c.label, x, y + (box * 0.86) / 2 + 18);
    }
  });
  (window as unknown as { __times: number[] }).__times = times;
  return cv.toDataURL('image/jpeg', 0.92);
}

/** Все ступени: середина каждой */
export const stageCells = (seed: number, w?: Partial<AreaXp>, at = 0.4): Cell[] =>
  STAGES.map((s, i) => {
    const next = STAGES[i + 1]?.at ?? 2600;
    const n = i === 0 ? 0 : s.at + (next - s.at) * at;
    return { label: `${i}. ${s.name} · ${Math.round(n * 10) / 10}`, deeds: mixOf(n, w), seed };
  });

export const only = (a: AreaId, n: number, rest = 0.12): AreaXp => {
  const out = mixOf(n * rest);
  out[a] += n * (1 - rest);
  return out;
};
export { deedsOf, growthOf, lookOf, reachOf, sumDeeds };

/** Сколько мест нашлось и сколько это заняло */
export async function stats(seeds: number[]) {
  const { buildWorld } = await import('../../src/planet/terrain');
  const { geoBuilder, paintSkin, skinBuilder } = await import('../../src/planet/surface');
  return seeds.map((seed) => {
    const t0 = performance.now();
    const w = buildWorld(seed);
    const t1 = performance.now();
    const g = geoBuilder(w, 256).step(1e9)!;
    const t2 = performance.now();
    const g2 = geoBuilder(w, 512).step(1e9)!;
    const t3 = performance.now();
    const s = skinBuilder(w, 1024).step(1e9)!;
    const t35 = performance.now();
    paintSkin(s, g2, w, lookOf(mixOf(700), seed));
    const t4 = performance.now();
    void g;
    return { seed, pal: w.pal.id, мир: Math.round(t1 - t0), поля256: Math.round(t2 - t1), поля512: Math.round(t3 - t2), зерно: Math.round(t35 - t3), краска: Math.round(t4 - t35), trees: w.trees.length, houses: w.houses.length, mountains: w.mountains.length, rivers: w.rivers.length, cities: w.cities.length, boats: w.boats.length, beacons: w.beacons.length, rainbows: w.rainbows.length, roads: w.roads.length };
  });
}
