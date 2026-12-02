/** Чистая часть тактильного отклика: что чем воспроизвести и ограничение частоты (без Capacitor и DOM — проверяется тестом) */

/**
 * tick — порог жеста, удаление; select — взяли, открыли удержанием; success — выполнено, добавлено; warn — ошибка;
 * selection — тихий щелчок выбора (вкладка, сегмент, день, пункт меню, переключатель); wheel — щелчки ленты и барабана
 */
export type HapticKind = 'tick' | 'select' | 'success' | 'warn' | 'selection' | 'wheel';

/** Минимальный промежуток между откликами, мс */
export const HAPTIC_GAP_MS = 40;
/** Лента на инерции проскакивает десятки значений в секунду: чаще — уже не щелчки, а гул */
const WHEEL_GAP_MS = 55;
export const hapticGap = (kind: HapticKind) => (kind === 'wheel' ? WHEEL_GAP_MS : HAPTIC_GAP_MS);

/** Отклик плагина @capacitor/haptics (iPhone Taptic, Android) */
export type NativePlan =
  | { type: 'selection' }
  | { type: 'impact'; style: 'Light' | 'Medium' }
  | { type: 'notification'; style: 'Success' | 'Warning' | 'Error' };

export function nativePlan(kind: HapticKind): NativePlan {
  switch (kind) {
    case 'selection':
    case 'wheel':
      return { type: 'selection' };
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
    case 'wheel':
      return 3;
    case 'selection':
      return 5;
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
