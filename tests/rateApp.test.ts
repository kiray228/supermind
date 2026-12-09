/**
 * Просьба оценить приложение: когда можно (5 дней знакомства, раз в 120 дней, не больше 3 раз), какие моменты —
 * успех (серия привычки 7/14… дней, каждая 10-я задача), системное окно подключено на iPhone и Android,
 * а на сайте (не в приложении) ничего не считается и не спрашивается.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import './fixtures/appHooks.ts';

const core = await import('../src/native/rateAppCore.ts');
const { canAsk, firstUse, habitMoment, markAsked, readRateState, taskMoment, withTask, MAX_ASKS } = core;

const DAY = 86_400_000;
const T0 = Date.UTC(2026, 11, 1, 9);
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

describe('правила просьбы', () => {
  test('не раньше чем через 5 дней знакомства', () => {
    const s = readRateState(null, T0);
    assert.deepEqual(s, { first: T0, asks: [], tasks: 0 });
    assert.equal(canAsk(s, T0), false);
    assert.equal(canAsk(s, T0 + 5 * DAY - 1), false);
    assert.equal(canAsk(s, T0 + 5 * DAY), true);
  });

  test('не чаще раза в 120 дней и не больше 3 раз всего', () => {
    let now = T0 + 10 * DAY;
    let s = markAsked(readRateState(null, T0), now);
    assert.equal(canAsk(s, now + 119 * DAY), false);
    now += 120 * DAY;
    assert.equal(canAsk(s, now), true);
    s = markAsked(s, now);
    now += 120 * DAY;
    s = markAsked(s, now);
    assert.equal(s.asks.length, MAX_ASKS);
    assert.equal(canAsk(s, now + 1000 * DAY), false, 'после третьего раза — никогда');
  });

  test('часы перевели назад: знакомство не в будущем, просьбу из «будущего» ждём', () => {
    const s = readRateState(JSON.stringify({ first: T0 + 30 * DAY, asks: [], tasks: 3 }), T0);
    assert.equal(s.first, T0);
    const asked = { first: T0 - 400 * DAY, asks: [T0 + DAY], tasks: 0 };
    assert.equal(canAsk(asked, T0), false);
  });

  test('начало знакомства — конец знакомства с приложением (sm-onboarded), иначе сейчас', () => {
    assert.equal(firstUse(String(T0 - 40 * DAY), T0), T0 - 40 * DAY);
    assert.equal(firstUse('existing', T0), T0);
    assert.equal(firstUse(null, T0), T0);
    assert.equal(firstUse(String(T0 + DAY), T0), T0, 'метка из будущего не считается');
    // давний пользователь может получить просьбу сразу после успеха
    assert.equal(canAsk(readRateState(null, T0, firstUse(String(T0 - 40 * DAY), T0)), T0), true);
  });

  test('испорченная запись — новая, мусор в полях отбрасывается', () => {
    assert.deepEqual(readRateState('{oops', T0), { first: T0, asks: [], tasks: 0 });
    assert.deepEqual(readRateState('null', T0), { first: T0, asks: [], tasks: 0 });
    const s = readRateState(JSON.stringify({ first: 'x', asks: [1, 'a', -5, null, T0], tasks: 2.5 }), T0 + DAY, T0 - DAY);
    assert.deepEqual(s, { first: T0 - DAY, asks: [1, T0], tasks: 0 });
  });
});

describe('хорошие моменты', () => {
  test('каждая 10-я выполненная задача', () => {
    let s = readRateState(null, T0);
    const hits: number[] = [];
    for (let i = 0; i < 35; i++) {
      s = withTask(s);
      if (taskMoment(s.tasks)) hits.push(s.tasks);
    }
    assert.deepEqual(hits, [10, 20, 30]);
  });

  test('серия привычки: 7, 14, 21… дней; «N раз в неделю» — от 2 недель', () => {
    const days = Array.from({ length: 30 }, (_, i) => i + 1).filter((n) => habitMoment({ n, unit: 'day' }));
    assert.deepEqual(days, [7, 14, 21, 28]);
    assert.equal(habitMoment({ n: 1, unit: 'week' }), false);
    assert.equal(habitMoment({ n: 2, unit: 'week' }), true);
    assert.equal(habitMoment({ n: 0, unit: 'day' }), false);
  });
});

describe('системное окно магазина', () => {
  test('iPhone: плагин StoreReview на StoreKit, зарегистрирован в MainViewController', () => {
    const swift = read('ios/App/App/StoreReviewPlugin.swift');
    assert.match(swift, /jsName = "StoreReview"/);
    assert.match(swift, /AppStore\.requestReview\(in:/);
    assert.match(read('ios/App/App/MainViewController.swift'), /registerPluginInstance\(StoreReviewPlugin\(\)\)/);
  });

  test('Android: плагин StoreReview на Play In-App Review, зарегистрирован в MainActivity', () => {
    const java = read('android/app/src/main/java/app/twomind/mindmap/StoreReviewPlugin.java');
    assert.match(java, /@CapacitorPlugin\(name = "StoreReview"\)/);
    assert.match(java, /launchReviewFlow/);
    assert.match(read('android/app/src/main/java/app/twomind/mindmap/MainActivity.java'), /registerPlugin\(StoreReviewPlugin\.class\)/);
    assert.match(read('android/app/build.gradle'), /com\.google\.android\.play:review:/);
  });

  test('самопроверка ждёт плагин на обеих платформах', () => {
    const run = read('src/selftest/run.ts');
    assert.equal(run.match(/'StoreReview'/g)?.length, 2);
  });
});

describe('на сайте (не в приложении)', () => {
  test('выполненные задачи, цель и серия привычки ничего не записывают и не спрашивают', async () => {
    const tasks = await import('../src/tasks/store.ts');
    const { rateGoalDone, rateHabitStreak } = await import('../src/native/rateApp.ts');
    await tasks.ensureTasks();
    for (let i = 0; i < 10; i++) {
      const t = tasks.addTask({ title: `Оценка ${i}` })!;
      tasks.toggleDone(t.id);
      assert.ok(tasks.getTask(t.id)!.done);
    }
    let streakAsked = false;
    rateHabitStreak(() => {
      streakAsked = true;
      return { n: 7, unit: 'day' };
    });
    rateGoalDone(() => true);
    assert.equal(streakAsked, false, 'серию даже не считаем');
    assert.equal(localStorage.getItem('sm-rate'), null);
  });
});
