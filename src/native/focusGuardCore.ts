/** Строгий фокус: разбор того, что присылает нативная часть (без зависимостей — проверяется тестами) */

/** Одно отсутствие: человек вышел из приложения и вернулся */
export interface GuardAway {
  /** когда ушёл, мс */
  from: number;
  /** когда вернулся, мс */
  to: number;
  /** это не уход: погас/заблокирован экран, идёт звонок, или отличить нельзя (iPhone без код-пароля) */
  excused: boolean;
}

/** что умеет устройство */
export interface GuardCaps {
  /** Android: закрепление экрана — кнопки «Домой», «Недавние» и шторка не работают до конца таймера */
  pin: boolean;
  /** приложение надёжно замечает уход в другое приложение (Android и iPhone; на сайте и Windows — false) */
  leave: boolean;
}

/** Возможности по платформе Capacitor и наличию плагина (старая сборка приложения — без охраны) */
export function capsFor(platform: string, available: boolean): GuardCaps {
  if (!available) return { pin: false, leave: false };
  return { pin: platform === 'android', leave: platform === 'android' || platform === 'ios' };
}

/** Ответ нативной части → отсутствие; пусто или мусор — null. Неясное считаем «не уходом» */
export function parseAway(raw: unknown): GuardAway | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const { from, to } = r;
  if (typeof from !== 'number' || typeof to !== 'number' || !Number.isFinite(from) || !Number.isFinite(to) || from <= 0) return null;
  return { from, to: Math.max(from, to), excused: r.excused !== false };
}
