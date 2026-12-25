/**
 * Режим движения: «Авто / Полный / Лёгкий». Свой у каждого устройства (в общие настройки не входит).
 * Лёгкий — атрибут data-motion="lite" на <html>: по нему CSS выключает размытие, лишние анимации и слои сферы.
 */
import { useSyncExternalStore } from 'react';
import { lowMemory } from '../store/session';

export type MotionPref = 'auto' | 'full' | 'lite';
export type MotionMode = 'full' | 'lite';

export interface MotionEnv {
  /** в системе включено «Уменьшение движения» */
  reduced: boolean;
  /** телефон недавно сам закрывал открытое приложение — памяти не хватает (store/session.ts) */
  lowMemory?: boolean;
  /** navigator.deviceMemory, ГБ (есть только в Chromium) */
  memory?: number;
  /** navigator.hardwareConcurrency */
  cores?: number;
  /** заряд, если Battery API его отдал: level 0…1 */
  battery?: { level: number; charging: boolean } | null;
}

/** Заряд, ниже которого «Авто» включает лёгкий режим (если устройство не заряжается) */
const LOW_BATTERY = 0.2;

/** Какой режим включить. Чего устройство не сообщает — не повод упрощать */
export function pickMotion(pref: MotionPref, env: MotionEnv): MotionMode {
  if (pref !== 'auto') return pref;
  if (env.reduced || env.lowMemory) return 'lite';
  const { memory, cores, battery } = env;
  // главный признак — память; ядрам верим только рядом с ней: Safari намеренно занижает их число.
  // браузер округляет память: «4» сообщают и обычные телефоны с 6 ГБ — им красоту не выключаем
  if (memory && memory > 0 && (memory <= 2 || (!!cores && (cores <= 2 || (memory <= 4 && cores <= 4))))) return 'lite';
  if (battery && !battery.charging && battery.level <= LOW_BATTERY) return 'lite';
  return 'full';
}

const KEY = 'sm-motion';

export function parseMotionPref(v: string | null): MotionPref {
  return v === 'full' || v === 'lite' ? v : 'auto';
}

function readPref(): MotionPref {
  try {
    return parseMotionPref(localStorage.getItem(KEY));
  } catch {
    return 'auto';
  }
}

interface BatteryManager extends EventTarget {
  level: number;
  charging: boolean;
}
type Nav = Navigator & { deviceMemory?: number; getBattery?: () => Promise<BatteryManager> };

export interface MotionState {
  pref: MotionPref;
  mode: MotionMode;
  /** «Авто» умеет узнавать слабое устройство / заряд здесь — чтобы подпись не обещала лишнего */
  knowsDevice: boolean;
  knowsBattery: boolean;
  /** «Авто» включил лёгкий режим, потому что телефону не хватило памяти */
  lowMemory: boolean;
}

let state: MotionState = { pref: 'auto', mode: 'full', knowsDevice: false, knowsBattery: false, lowMemory: false };
let battery: BatteryManager | null = null;
/** номер подписки на заряд: ответ, пришедший после отписки, не нужен */
let batteryRun = 0;
let batteryOn = false;
let started = false;
const subs = new Set<() => void>();

const reducedMq = () => window.matchMedia?.('(prefers-reduced-motion: reduce)');

function apply() {
  const nav = navigator as Nav;
  const low = lowMemory();
  const mode = pickMotion(state.pref, {
    reduced: reducedMq()?.matches ?? false,
    lowMemory: low,
    memory: nav.deviceMemory,
    cores: nav.hardwareConcurrency,
    battery,
  });
  const root = document.documentElement;
  // 'full' — только по выбору человека: с ним фон и сфера движутся без остановки (appearance.css, button.css)
  if (mode === 'lite' || state.pref === 'full') root.dataset.motion = mode;
  else delete root.dataset.motion;
  state = { ...state, mode, knowsDevice: !!nav.deviceMemory, knowsBattery: !!battery, lowMemory: low && state.pref === 'auto' };
  subs.forEach((f) => f());
}

function watchBattery(on: boolean) {
  if (on === batteryOn) return;
  batteryOn = on;
  const run = ++batteryRun;
  if (!on) {
    battery?.removeEventListener('levelchange', apply);
    battery?.removeEventListener('chargingchange', apply);
    battery = null;
    return;
  }
  const nav = navigator as Nav;
  if (typeof nav.getBattery !== 'function') return;
  // асинхронно, чтобы и синхронная ошибка (запрещено политикой страницы) попала в catch
  void (async () => {
    const b = await nav.getBattery!();
    if (run !== batteryRun || !b) return;
    battery = b;
    b.addEventListener('levelchange', apply);
    b.addEventListener('chargingchange', apply);
    apply();
  })().catch(() => {
    /* заряд узнать нельзя — решаем без него */
  });
}

/** До первой отрисовки (App.tsx), чтобы тяжёлый фон не мелькнул */
export function initMotion() {
  if (started) return;
  started = true;
  state = { ...state, pref: readPref() };
  apply();
  reducedMq()?.addEventListener?.('change', apply);
  watchBattery(state.pref === 'auto');
}

export function setMotionPref(pref: MotionPref) {
  try {
    if (pref === 'auto') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, pref);
  } catch {
    /* хранилище недоступно — до перезапуска */
  }
  state = { ...state, pref };
  watchBattery(pref === 'auto');
  apply();
}

/** Включён ли сейчас лёгкий режим — для анимаций из JS (canvas и т. п.) */
export const motionLite = () => typeof document !== 'undefined' && document.documentElement.dataset.motion === 'lite';

const subscribe = (f: () => void) => {
  subs.add(f);
  return () => {
    subs.delete(f);
  };
};
export const useMotion = (): MotionState => useSyncExternalStore(subscribe, () => state);
