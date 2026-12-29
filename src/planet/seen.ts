/** Что человек уже видел на своей планете — только на этом устройстве: новое вырастает у него на глазах */
import { AREAS7, noXp, num, type AreaXp } from './data';
import { isAsleep } from './model';
import type { ProgressStats } from '../progress/model';
import { takeVisit } from './pref';

const SEEN = 'sm-planet-seen';
const STAGE = 'sm-planet-stage';

const read = (key: string): unknown => {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null');
  } catch {
    return null;
  }
};
const write = (key: string, v: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* без памяти */
  }
};

/** Дела, с которыми планету видели в прошлый раз. null — ещё не видели */
export function seenDeeds(seed: number): AreaXp | null {
  const v = read(SEEN) as { seed?: number; deeds?: Partial<AreaXp> } | null;
  if (!v?.deeds) return null;
  const out = noXp();
  // планета другого человека на том же устройстве: сравнивать не с чем
  for (const a of AREAS7) out[a] = v.seed === seed ? num(v.deeds[a]) : Infinity;
  return out;
}
export const markSeen = (seed: number, deeds: AreaXp) => write(SEEN, { seed, deeds });

export interface Rise {
  stage: number;
  stars: number;
}
/** Новая ступень с прошлого раза. Первый запуск на устройстве — только запомнить */
export function takeRise(seed: number, now: Rise): Rise | null {
  const was = read(STAGE) as (Rise & { seed?: number }) | null;
  if (was && was.seed === seed && was.stage === now.stage && was.stars === now.stars) return null;
  write(STAGE, { seed, ...now });
  if (!was || was.seed !== seed) return null;
  return now.stage > was.stage || (now.stage === was.stage && now.stars > was.stars) ? now : null;
}

let slept: { day: string; was: boolean } | null = null;
/** Спала ли планета до сегодняшнего захода: прошлый заход и последнее дело (на любом устройстве) — раньше трёх дней назад */
export function sleptBefore(p: ProgressStats): boolean {
  if (slept?.day !== p.today) {
    let last = takeVisit(p.today) ?? '';
    for (const [day, xp] of p.dayTotal) if (xp > 0 && day < p.today && day > last) last = day;
    slept = { day: p.today, was: isAsleep(last || null, p.today) };
  }
  return slept.was;
}

let greeted = '';
/** Показать рассвет на экране Прогресса: после сна, один раз за день (показали — dawnShown) */
export const dawnDue = (p: ProgressStats): boolean => sleptBefore(p) && greeted !== p.today;
export const dawnShown = (p: ProgressStats) => void (greeted = p.today);
