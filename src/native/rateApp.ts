/**
 * Просьба оценить приложение в магазине — только системным окном: App Store (StoreKit) и Google Play
 * (In-App Review), плагин StoreReview (StoreReviewPlugin.swift / StoreReviewPlugin.java). Своих окон
 * «Поставьте 5 звёзд» нет: магазины запрещают уговаривать и отбирать довольных.
 * Только в приложениях для iPhone и Android и только после хорошего момента — правила в rateAppCore.ts.
 * Никогда — поверх голосовой команды, фокуса, знакомства с приложением, «Что нового» или экрана блокировки;
 * «Отменить» и поздравление сначала закрываются.
 * Лёгкий модуль: его подключают хранилища задач, целей и привычек. Остальное грузится только в приложении на телефоне.
 *
 * Проверка: в консоли (Safari → Разработка для iPhone; chrome://inspect для Android) выполнить
 * localStorage.setItem('sm-rate', JSON.stringify({ first: 0, asks: [], tasks: 9 })) и выполнить задачу —
 * через 2–3 с откроется окно. iPhone: показывается только в отладочной сборке из Xcode (в TestFlight — никогда,
 * в App Store — как решит iOS). Android: только у установленного из Play — внутреннее тестирование или
 * внутренний обмен приложениями (там кнопка «Отправить» неактивна).
 */
import { Capacitor, registerPlugin } from '@capacitor/core';
import { lsGet, lsSet, ONBOARDED_KEY, useWhatsNew } from '../onboarding/state';
import { canAsk, firstUse, habitMoment, markAsked, readRateState, taskMoment, withTask } from './rateAppCore';
import type { RateState } from './rateAppCore';

const KEY = 'sm-rate';
/** пусть сначала отыграют уведомление и конфетти, мс */
const SETTLE_MS = 2500;
/** сколько ждать, пока закроются «Отменить» и поздравления; дольше — момент упущен, мс */
const WAIT_MS = 15000;
const STEP_MS = 500;
/** задачу выполнили только что в приложении, а не раньше — в виджете или уведомлении, мс */
const FRESH_MS = 10000;

interface StoreReviewPlugin {
  requestReview(): Promise<{ launched?: boolean }>;
}
const StoreReview = registerPlugin<StoreReviewPlugin>('StoreReview');

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Нативное приложение, не тестовая сборка (на сайте и в программе для Windows не спрашиваем) */
const nativeApp = () => Capacitor.isNativePlatform() && import.meta.env.VITE_SELFTEST !== '1';

function load(now: number): RateState {
  const raw = lsGet(KEY);
  const s = readRateState(raw, now, firstUse(lsGet(ONBOARDED_KEY), now));
  // запомнить начало знакомства сразу, а не в момент первой просьбы
  if (!raw) save(s);
  return s;
}
const save = (s: RateState) => lsSet(KEY, JSON.stringify(s));

/** Сейчас мешать нельзя: приложение свёрнуто, голосовая команда, фокус, знакомство, «Что нового», блокировка */
async function busy(): Promise<boolean> {
  if (document.visibilityState !== 'visible') return true;
  if (document.querySelector('.ob-root, .wn-sheet, .foz-layer')) return true;
  if (!lsGet(ONBOARDED_KEY)) return true;
  const [{ useVoice }, { useFocus }, { useLock }] = await Promise.all([import('../voice/state'), import('../tasks/focusTimer'), import('../ui/lock')]);
  const f = useFocus.getState();
  return useVoice.getState().open || f.sessionStart != null || !!f.result || !!useWhatsNew.getState().open || useLock.getState().locked;
}

/** На экране ещё «Отменить» или поздравление (цель, новый уровень) */
async function covered(): Promise<boolean> {
  const [{ useApp }, { useGoals }, { currentLevelUp }] = await Promise.all([
    import('../store/appStore'),
    import('../goals/store'),
    import('../progress/levelUpState'),
  ]);
  return !!useApp.getState().toastAction || !!useGoals.getState().celebrate || !!currentLevelUp();
}

let pending = false;

async function ask(stillValid: () => boolean) {
  if (pending || !canAsk(load(Date.now()), Date.now())) return;
  pending = true;
  try {
    const { isAndroidApp, isIOSApp } = await import('../platform');
    if (!(isIOSApp() || isAndroidApp()) || !Capacitor.isPluginAvailable('StoreReview')) return;
    // отметка из голосовой команды, фокуса или знакомства — не повод, даже когда они закроются
    if (await busy()) return;
    await sleep(SETTLE_MS);
    for (const until = Date.now() + WAIT_MS; await covered(); await sleep(STEP_MS)) if (Date.now() > until) return;
    // отменили отметку, ушли в фокус или голос — момент прошёл, дождёмся следующего
    if ((await busy()) || !stillValid()) return;
    const now = Date.now();
    const s = load(now);
    if (!canAsk(s, now)) return;
    // записать до вызова: даже если окно не откроется, не спрашивать снова на каждой задаче
    save(markAsked(s, now));
    await StoreReview.requestReview();
  } catch {
    /* нет магазина или плагина — спросим в другой раз */
  } finally {
    pending = false;
  }
}

/**
 * Выполнена задача (at — когда отметили). Каждая десятая, выполненная только что, — повод попросить оценку.
 * stillDone — отметку не отменили, пока ждали
 */
export function rateTaskDone(at: number, stillDone: () => boolean) {
  if (!nativeApp()) return;
  const s = withTask(load(Date.now()));
  save(s);
  if (taskMoment(s.tasks) && Math.abs(Date.now() - at) < FRESH_MS) void ask(stillDone);
}

/** Цель достигнута; stillDone — её не вернули в работу кнопкой «Отменить» */
export function rateGoalDone(stillDone: () => boolean) {
  if (nativeApp()) void ask(stillDone);
}

/** Привычку отметили сегодня; streak — её серия теперь (7, 14… дней или 2+ недели — повод). Считается только в приложении */
export function rateHabitStreak(streak: () => { n: number; unit: 'day' | 'week' }) {
  if (nativeApp() && habitMoment(streak())) void ask(() => true);
}
