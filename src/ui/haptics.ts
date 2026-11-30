/**
 * Единый слой тактильного отклика: tick / select / success / warn.
 * В приложении на телефоне — @capacitor/haptics (iPhone Taptic, Android), иначе navigator.vibrate.
 * На компьютере с мышью отклика нет. Выключатель свой у каждого устройства («Вибрация при нажатиях»).
 * Никогда не бросает ошибок и не задерживает действие: всё уходит «в фоне».
 * Будильник и конец фазы фокуса вибрируют напрямую — это сигнал, а не отклик.
 */
import { Capacitor } from '@capacitor/core';
import { gapPassed, nativePlan, vibratePlan, type HapticKind } from './hapticsCore';

export type { HapticKind } from './hapticsCore';

const KEY = 'sm-haptics';

/** Включён ли отклик (по умолчанию да; для каждого устройства отдельно, в общие настройки не попадает) */
export function hapticsOn(): boolean {
  try {
    return localStorage.getItem(KEY) !== '0';
  } catch {
    return true;
  }
}

export function setHaptics(on: boolean) {
  try {
    if (on) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, '0');
  } catch {
    /* хранилище недоступно */
  }
}

/** Телефон/планшет: палец, а не мышь */
const touchDevice = () => {
  try {
    return typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;
  } catch {
    return false;
  }
};

const nativeAvailable = () => {
  try {
    return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('Haptics');
  } catch {
    return false;
  }
};

/** Может ли это устройство откликнуться: на компьютере и в Safari на iPhone выключатель был бы пустым */
export const hapticsSupported = () => nativeAvailable() || (touchDevice() && typeof navigator.vibrate === 'function');

type HapticsMod = typeof import('@capacitor/haptics');
let mod: Promise<HapticsMod | null> | null = null;
const loadNative = () => (mod ??= import('@capacitor/haptics').catch(() => null));

let last = 0;

function play(kind: HapticKind) {
  if (nativeAvailable()) {
    void loadNative().then((m) => {
      if (!m) return;
      const p = nativePlan(kind);
      const run =
        p.type === 'impact'
          ? m.Haptics.impact({ style: m.ImpactStyle[p.style] })
          : m.Haptics.notification({ type: m.NotificationType[p.style] });
      run.catch(() => {});
    });
    return;
  }
  navigator.vibrate?.(vibratePlan(kind));
}

/** Отклик. force — для примера в настройках (игнорирует выключатель) */
export function haptic(kind: HapticKind, force = false) {
  try {
    if (!force && !hapticsOn()) return;
    if (!hapticsSupported()) return;
    const now = Date.now();
    if (!gapPassed(last, now)) return;
    last = now;
    play(kind);
  } catch {
    /* отклик не должен ломать действие */
  }
}

export const hapticTick = () => haptic('tick');
export const hapticSelect = () => haptic('select');
export const hapticSuccess = () => haptic('success');
export const hapticWarn = () => haptic('warn');
