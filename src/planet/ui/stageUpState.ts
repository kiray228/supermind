/** Состояние карточки новой ступени (одна на приложение): показывает ProgressWatcher, рисует — StageUp */
export interface StageUpInfo {
  name: string;
  /** «Выросли леса» */
  got: string;
  src: string;
  /** вместе с новым уровнем — одной карточкой */
  level?: number;
}

export const STAGEUP_MS = 4600;

let current: StageUpInfo | null = null;
const subs = new Set<() => void>();
const set = (x: StageUpInfo | null) => {
  if (x === current) return;
  current = x;
  subs.forEach((f) => f());
};
export const showStageUp = (info: StageUpInfo) => set(info);
export const hideStageUp = () => set(null);
export const stageUpNow = () => current;
export function subscribeStageUp(f: () => void) {
  subs.add(f);
  return () => void subs.delete(f);
}
