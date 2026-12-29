/**
 * Что хранится о планете (ключ 'planet'): имя, зерно, день рождения и достигнутый максимум опыта —
 * удалили задачу, планета не уменьшается. Без текстов и экрана: это нужно и слиянию устройств (store/merge.ts).
 */
import type { AreaId } from '../progress/model';

export type AreaXp = Record<AreaId, number>;
export const AREAS7: AreaId[] = ['tasks', 'habits', 'goals', 'focus', 'journal', 'finance', 'knowledge'];
export const noXp = (): AreaXp => ({ tasks: 0, habits: 0, goals: 0, focus: 0, journal: 0, finance: 0, knowledge: 0 });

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

export const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);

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

/** Зерно от аккаунта: на всех устройствах одно и то же ещё до первой синхронизации */
export function seedFromId(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193) >>> 0;
  return (h & 0x7fffffff) || 1;
}

/** Запомнить опыт и первый день. Ничего нового — тот же объект; удалённые дела ничего не уменьшают */
export function rememberGrowth(p: PlanetData, xp: AreaXp, firstDay: string | undefined): PlanetData {
  const max: Partial<AreaXp> = { ...p.max };
  let changed = false;
  for (const a of AREAS7) {
    if (num(xp[a]) > (max[a] ?? 0)) {
      max[a] = num(xp[a]);
      changed = true;
    }
  }
  const born = firstDay && (!p.born || firstDay < p.born) ? firstDay : p.born;
  if (!changed && born === p.born) return p;
  return { ...p, max, ...(born ? { born } : {}) };
}
