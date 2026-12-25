/**
 * Сеанс приложения на этом устройстве: где человек сейчас и закрыл ли приложение он сам или система (sessionCore.ts).
 * Модуль лёгкий и читает запись сразу при загрузке: от неё зависят первый экран и лёгкий режим.
 * Телефон — localStorage (экран, закрытый системой, открывается новым окном). Сайт — sessionStorage: у каждой вкладки своё место.
 */
import { Capacitor } from '@capacitor/core';
import { BEAT, judge, parseKill, parseSession, type Ended, type Launch, type Place, type SessionRecord } from './sessionCore';

const KEY = 'sm-session';
/** когда систему последний раз поймали на закрытии открытого экрана */
const KILL_KEY = 'sm-killed';

declare const __BUILD_ID__: string;
const BUILD = typeof __BUILD_ID__ === 'string' ? __BUILD_ID__ : 'dev';
const native = Capacitor.isNativePlatform();

const store = (): Storage | null => {
  try {
    return native ? localStorage : sessionStorage;
  } catch {
    return null;
  }
};
const read = (s: Storage | null, k: string) => {
  try {
    return s?.getItem(k) ?? null;
  } catch {
    return null;
  }
};

/** Ответ Android о прошлом экране (LaunchPlugin.java); на остальных системах спросить некого */
function ended(): Ended | undefined {
  if (Capacitor.getPlatform() !== 'android') return undefined;
  try {
    return (window as { smLaunch?: { ended(): Ended } }).smLaunch?.ended() ?? '';
  } catch {
    return '';
  }
}

const now = Date.now();
/** Как закончился прошлый сеанс — до того, как его запись перепишет этот */
export const launch: Launch = judge(parseSession(read(store(), KEY)), now, BUILD, native, ended());
if (launch.killed) {
  try {
    localStorage.setItem(KILL_KEY, String(now));
  } catch {
    /* хранилище недоступно — лёгкий режим только на этот запуск */
  }
}

/** Телефон недавно закрывал открытое приложение: памяти не хватает — «Авто» включает лёгкий режим */
export const lowMemory = (): boolean => {
  if (launch.killed) return true;
  try {
    return native && parseKill(localStorage.getItem(KILL_KEY), Date.now());
  } catch {
    return false;
  }
};

let rec: SessionRecord = { start: now, at: now, on: true, build: BUILD, quick: launch.quick };

function write() {
  try {
    store()?.setItem(KEY, JSON.stringify(rec));
  } catch {
    /* места нет — просто не запомним */
  }
}

/** Где человек сейчас. undefined у поля — закрыто */
export function setPlace(patch: Place) {
  const next = { ...rec, ...patch };
  if ((Object.keys(patch) as (keyof Place)[]).every((k) => rec[k] === next[k])) return;
  rec = { ...next, at: Date.now() };
  write();
}

let started = false;
export function startSession() {
  if (started) return;
  started = true;
  write();
  const beat = (on: boolean) => {
    rec = { ...rec, on, at: Date.now() };
    write();
  };
  document.addEventListener('visibilitychange', () => beat(document.visibilityState === 'visible'));
  // перезагрузка и закрытие страницы — не вылет. Обычное событие (persisted) или наше же «сохрани всё» (appUpdate)
  window.addEventListener('pagehide', (e) => e.isTrusted && beat(false));
  window.addEventListener('pageshow', (e) => e.persisted && beat(true));
  setInterval(() => {
    if (document.visibilityState !== 'visible') return;
    // минуту проработали — прошлые быстрые вылеты позади
    if (rec.quick && Date.now() - rec.start > 60_000) rec = { ...rec, quick: 0 };
    beat(true);
  }, BEAT);
}
