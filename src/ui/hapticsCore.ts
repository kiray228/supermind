/** Чистая часть тактильного отклика: что чем воспроизвести и ограничение частоты (без Capacitor и DOM — проверяется тестом) */

/** tick — лёгкое касание, select — выбор/долгое нажатие, success — выполнено, warn — ошибка */
export type HapticKind = 'tick' | 'select' | 'success' | 'warn';

/** Минимальный промежуток между откликами, мс */
export const HAPTIC_GAP_MS = 40;

/** Отклик плагина @capacitor/haptics (iPhone Taptic, Android) */
export type NativePlan =
  | { type: 'impact'; style: 'Light' | 'Medium' }
  | { type: 'notification'; style: 'Success' | 'Warning' | 'Error' };

export function nativePlan(kind: HapticKind): NativePlan {
  switch (kind) {
    case 'select':
      return { type: 'impact', style: 'Medium' };
    case 'success':
      return { type: 'notification', style: 'Success' };
    case 'warn':
      return { type: 'notification', style: 'Error' };
    default:
      return { type: 'impact', style: 'Light' };
  }
}

/** Запасной вариант: navigator.vibrate (мс или рисунок «вибрация, пауза, вибрация…») */
export function vibratePlan(kind: HapticKind): number | number[] {
  switch (kind) {
    case 'select':
      return 12;
    case 'success':
      return [10, 40, 14];
    case 'warn':
      return [30, 50, 30];
    default:
      return 6;
  }
}

/** Можно ли сейчас воспроизвести отклик: прошло ли ≥ gap мс с прошлого. last — момент прошлого (0 — ещё не было) */
export function gapPassed(last: number, now: number, gap = HAPTIC_GAP_MS): boolean {
  return last <= 0 || now < last || now - last >= gap;
}

/** Старый вызов haptic(ms) из редактора: длиннее ~11 мс — это «выбор», короче — лёгкое касание */
export function kindForMs(ms: number): HapticKind {
  return ms >= 11 ? 'select' : 'tick';
}
