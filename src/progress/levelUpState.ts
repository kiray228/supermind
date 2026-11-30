/** Состояние анимации нового уровня (одна на приложение): кто показывает — ProgressWatcher, рисует — LevelUp */
export interface LevelUpInfo {
  from: number;
  to: number;
  title: string;
  /** доля нового уровня, уже набранная сверх порога */
  pct: number;
}

/** сколько показывается анимация, мс (очередь поздравлений ждёт столько же) */
export const LEVELUP_MS = 4400;

let current: LevelUpInfo | null = null;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

export function showLevelUp(info: LevelUpInfo) {
  current = info;
  emit();
}
export const currentLevelUp = () => current;
export function subscribeLevelUp(f: () => void) {
  subs.add(f);
  return () => void subs.delete(f);
}
export function hideLevelUp() {
  if (!current) return;
  current = null;
  emit();
}

