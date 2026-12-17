/**
 * Громкость голоса → сфера в окне голосовой команды «дышит» в такт речи (модуль чистый — тесты гоняют его в Node).
 * Распознаватель Android присылает громкость раз в 80 мс. Раньше каждое значение писалось CSS-переменной на кнопку
 * сферы: пересчёт стилей всех её слоёв и новый переход на каждое событие. Теперь — не чаще кадра, только заметная
 * перемена и только масштаб одного слоя: его двигает композитор, окно не перерисовывается.
 */

/** Насколько сфера вырастает на самом громком звуке */
export const LEVEL_GROW = 0.14;
/** Шагов громкости от тишины до крика: колебания мельче шага не пишем */
export const LEVEL_STEPS = 20;

/** Громкость 0…1 → номер шага */
export function levelStep(level: number): number {
  if (!Number.isFinite(level)) return 0;
  return Math.round(Math.max(0, Math.min(1, level)) * LEVEL_STEPS);
}

/** Номер шага → масштаб сферы (1 — в покое) */
export const stepScale = (step: number) => +(1 + (step / LEVEL_STEPS) * LEVEL_GROW).toFixed(3);

export interface LevelMeter {
  /** пришла громкость 0…1 */
  set(level: number): void;
  /** сфера в покое — сразу (распознавание закончилось) */
  reset(): void;
}

/**
 * apply — записать масштаб; frame — выполнить перед следующим кадром (в браузере requestAnimationFrame, в тестах — подделка).
 * Сколько бы громкостей ни пришло за кадр, на экран попадает одна — последняя, и только если шаг сменился.
 */
export function levelMeter(apply: (scale: number) => void, frame: (fn: () => void) => void = (fn) => void requestAnimationFrame(fn)): LevelMeter {
  /** шаг на экране и последний пришедший */
  let shown = 0;
  let want = 0;
  let queued = false;
  const flush = () => {
    queued = false;
    if (want === shown) return;
    shown = want;
    apply(stepScale(shown));
  };
  return {
    set(level) {
      want = levelStep(level);
      if (queued || want === shown) return;
      queued = true;
      frame(flush);
    },
    reset() {
      want = 0;
      if (shown === 0) return;
      shown = 0;
      apply(1);
    },
  };
}
