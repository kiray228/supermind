/**
 * Строгий фокус — нативная охрана рабочей фазы (плагин FocusGuard: FocusGuardPlugin.java и FocusGuardPlugin.swift).
 * Android: закрепление экрана (снимается само к endAt) и замеченный уход из приложения; iPhone — только уход.
 * На сайте, в программе для Windows и в старой сборке приложения всё это тихо ничего не делает.
 */
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { capsFor, parseAway, type GuardAway, type GuardCaps } from './focusGuardCore';

export type { GuardAway, GuardCaps } from './focusGuardCore';

export interface GuardStart {
  /** момент окончания рабочей фазы, мс: к нему нативная часть сама снимает закрепление, даже если JS спит */
  endAt: number;
  /** просить закрепление экрана (Android) */
  pin: boolean;
  /** сколько можно отсутствовать, мс */
  graceMs: number;
  /** тексты уведомления «Вернитесь» (уже переведены) */
  warnTitle: string;
  warnBody: string;
  channel: string;
}

interface FocusGuardPlugin {
  start(o: GuardStart): Promise<{ pinned?: boolean }>;
  stop(): Promise<void>;
  pinned(): Promise<{ pinned?: boolean }>;
  /** away — объект отсутствия; нет его — не было */
  takeLastAway(): Promise<{ away?: unknown }>;
  keepAwake(o: { on: boolean }): Promise<void>;
  addListener(event: 'away', fn: (a: unknown) => void): Promise<PluginListenerHandle>;
}
const FocusGuard = registerPlugin<FocusGuardPlugin>('FocusGuard');

/** Плагин есть в этой сборке приложения */
const available = () => Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('FocusGuard');

/** Что умеет устройство — сразу, по платформе */
export function guardCaps(): GuardCaps {
  return capsFor(Capacitor.getPlatform(), available());
}

/** Включить охрану рабочей фазы. pinned — система закрепила экран (человек подтвердил системное окно) */
export async function guardStart(o: GuardStart): Promise<{ pinned: boolean }> {
  if (!available()) return { pinned: false };
  try {
    return { pinned: (await FocusGuard.start(o)).pinned === true };
  } catch {
    return { pinned: false };
  }
}

/** Снять охрану и закрепление (конец, сдался, перерыв). Можно звать повторно и без guardStart */
export async function guardStop(): Promise<void> {
  if (!available()) return;
  await FocusGuard.stop().catch(() => {});
}

/** Не гасить экран (приложение на телефоне). false — плагина нет или он старый: пусть пробует браузерный способ */
export async function keepScreenOn(on: boolean): Promise<boolean> {
  if (!available()) return false;
  try {
    await FocusGuard.keepAwake({ on });
    return true;
  } catch {
    return false;
  }
}

/** Закреплён ли экран сейчас (человек мог открепить жестом) */
export async function guardPinned(): Promise<boolean> {
  if (!guardCaps().pin) return false;
  try {
    return (await FocusGuard.pinned()).pinned === true;
  } catch {
    return false;
  }
}

/** Вызывается при каждом возвращении в приложение, пока охрана включена */
export function onGuardAway(cb: (a: GuardAway) => void): () => void {
  if (!available()) return () => {};
  let off = false;
  let handle: PluginListenerHandle | undefined;
  FocusGuard.addListener('away', (raw) => {
    const a = off ? null : parseAway(raw);
    if (a) cb(a);
  })
    .then((h) => {
      // отписались раньше, чем плагин ответил
      if (off) void h.remove();
      else handle = h;
    })
    .catch(() => {});
  return () => {
    off = true;
    void handle?.remove();
    handle = undefined;
  };
}

/** После запуска приложения: было ли отсутствие, во время которого приложение закрыли/убили (отдаёт один раз и забывает) */
export async function takeLastAway(): Promise<GuardAway | null> {
  if (!available()) return null;
  try {
    return parseAway((await FocusGuard.takeLastAway()).away);
  } catch {
    return null;
  }
}
