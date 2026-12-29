/**
 * Планета в приложении: ключ 'planet' (синхронизируется, слияние — data.ts) и хук usePlanet.
 * Рост считается из опыта (progress/hooks) на лету; записывается только достигнутый максимум.
 */
import { useEffect, useMemo } from 'react';
import { create } from 'zustand';
import { get, set } from '../store/kv';
import { useCloud } from '../store/cloud';
import type { ProgressStats } from '../progress/model';
import { ageOf, deedsOf, grown, growthOf, mergePlanet, normalizePlanet, planetNameOf, rememberGrowth, seedFromId, sumDeeds, type AreaXp, type Growth, type PlanetData } from './model';

const KEY = 'planet';
/** Без аккаунта максимум записывается не чаще (с аккаунтом — вместе с синхронизацией) */
const SAVE_MS = 60_000;
/** После смены аккаунта или восстановления копии разделы перечитываются не разом: чужой опыт запоминать нельзя */
const SETTLE_MS = 6000;

export const usePlanetStore = create<{ data: PlanetData | null }>(() => ({ data: null }));

let loading: Promise<void> | null = null;
let unsaved = false;
let timer: ReturnType<typeof setTimeout> | null = null;
let settledAt = 0;
let last: ProgressStats | null = null;
let wired = false;

function newborn(): PlanetData {
  const id = useCloud.getState().account?.user.id;
  return { seed: id ? seedFromId(id) : 1 + Math.floor(Math.random() * 0x7ffffffe), seedAt: Date.now(), max: {} };
}

export function ensurePlanet(): Promise<void> {
  if (!wired && typeof document !== 'undefined') {
    wired = true;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') void flushPlanet();
    });
  }
  return (loading ??= (async () => {
    const disk = normalizePlanet(await get(KEY).catch(() => undefined));
    usePlanetStore.setState({ data: disk ?? newborn() });
    if (last) growPlanet(last);
    if (!disk) keepNewborn();
  })());
}

/** Зерно — на диск сразу: приложение закрыли в первую минуту, а планета должна остаться той же */
function keepNewborn() {
  save();
  void flushPlanet();
}

function save() {
  unsaved = true;
  timer ??= setTimeout(() => void flushPlanet(), SAVE_MS);
}

/** Идущая запись: сброс и следующая запись её дожидаются, иначе она вернула бы удалённое */
let writing: Promise<void> = Promise.resolve();

/** Записать максимум (перед синхронизацией, при уходе из приложения, раз в минуту) */
export function flushPlanet(): Promise<void> {
  if (timer) clearTimeout(timer);
  timer = null;
  const { data } = usePlanetStore.getState();
  if (!unsaved || !data) return writing;
  unsaved = false;
  // другая вкладка могла записать своё
  return (writing = writing.then(async () => set(KEY, mergePlanet(data, await get(KEY).catch(() => undefined)))).catch(() => undefined));
}

/** Перечитать после синхронизации. reset — данные устройства сменились целиком (другой аккаунт, копия) */
export async function reloadPlanet(reset = false) {
  if (reset) {
    unsaved = false;
    settledAt = Date.now() + SETTLE_MS;
    setTimeout(() => last && growPlanet(last), SETTLE_MS + 50);
  }
  await writing;
  const disk = normalizePlanet(await get(KEY).catch(() => undefined));
  const mem = reset ? null : usePlanetStore.getState().data;
  if (disk) usePlanetStore.setState({ data: normalizePlanet(mergePlanet(disk, mem)) });
  else if (reset && loading) {
    usePlanetStore.setState({ data: newborn() });
    keepNewborn();
  }
}

/** Запомнить новый максимум и день рождения. Вызывает ProgressWatcher при каждом пересчёте опыта */
export function growPlanet(p: ProgressStats) {
  last = p;
  const { data } = usePlanetStore.getState();
  if (!data || Date.now() < settledAt) return;
  let first: string | undefined;
  for (const [day, xp] of p.dayTotal) if (xp > 0 && (!first || day < first)) first = day;
  const next = rememberGrowth(data, p.byArea, first);
  if (next === data) return;
  usePlanetStore.setState({ data: next });
  save();
}

export function setPlanetName(name: string) {
  const { data } = usePlanetStore.getState();
  if (!data) return;
  usePlanetStore.setState({ data: { ...data, name: name.trim(), nameAt: Date.now() } });
  save();
  void flushPlanet();
}

export interface PlanetView {
  seed: number;
  name: string;
  /** имя дал человек */
  named: boolean;
  /** «день 42» */
  day: number;
  deeds: AreaXp;
  growth: Growth;
}

export function planetView(data: PlanetData, p: ProgressStats): PlanetView {
  const deeds = deedsOf(grown(p.byArea, data.max));
  return { seed: data.seed, name: planetNameOf(data), named: !!data.name?.trim(), day: ageOf(data.born, p.today), deeds, growth: growthOf(sumDeeds(deeds)) };
}

/** Планета человека сейчас. null — опыт или сама планета ещё загружаются */
export function usePlanet(p: ProgressStats | null): PlanetView | null {
  useEffect(() => void ensurePlanet(), []);
  const data = usePlanetStore((s) => s.data);
  return useMemo(() => (data && p ? planetView(data, p) : null), [data, p]);
}
