/**
 * Колесо над картой: мышь масштабирует вокруг курсора, тачпад двигает карту двумя пальцами
 * (щипок тачпада и Ctrl+колесо приходят с ctrlKey — это всегда масштаб).
 */

export interface WheelLike {
  deltaX: number;
  deltaY: number;
  deltaMode: number;
  /** устаревшее поле Chrome/Safari: у щелчка колеса кратно 120, у тачпада = −3·deltaY */
  wheelDeltaY?: number;
}

/** Сколько после признаков тачпада считать его продолжением жеста (его рывок не должен стать масштабом) */
export const PAD_HOLD_MS = 600;

/** Похоже ли это событие на щелчок колеса мыши (а не на прокрутку тачпадом) */
export function looksLikeMouse(e: WheelLike): boolean {
  if (e.deltaMode !== 0) return true; // строками или страницами шлёт только колесо (Firefox)
  if (e.deltaX !== 0) return false; // колесо не двигает вбок
  const legacy = e.wheelDeltaY;
  if (legacy) {
    if (legacy === -3 * e.deltaY) return false; // тачпад в Chrome и Safari
    return Math.abs(legacy) % 120 === 0;
  }
  return Number.isInteger(e.deltaY) && Math.abs(e.deltaY) >= 50;
}

/** Шаг колеса в пикселях: строки и страницы приводим к пикселям, один рывок не больше 2 щелчков */
export function wheelPixels(e: Pick<WheelLike, 'deltaY' | 'deltaMode'>): number {
  const px = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaMode === 2 ? e.deltaY * 600 : e.deltaY;
  return Math.max(-240, Math.min(240, px));
}

/** Во сколько раз изменить масштаб: один щелчок (100 px) ≈ ×1,2 */
export const wheelZoomFactor = (px: number) => Math.exp(-px * 0.0018);

/** Масштаб в границах карты */
export const clampZoom = (k: number) => Math.max(0.08, Math.min(4, k));
