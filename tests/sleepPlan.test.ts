import { test } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/appHooks.ts';
import type { TaskItem } from '../src/tasks/model.ts';

const { ALL_DAYS, atNight, nightDay, nights, planned, planOf, SLEEP_DEFAULT, sleepEvents, slept } = await import('../src/sleep/model.ts');
const { mergeValues } = await import('../src/store/merge.ts');
const { alarmNow, setTime, whenCtx } = await import('../src/tasks/when.ts');

const words = { bed: 'Отбой', up: 'Подъём', note: '' };
// 2026-12-29 — вторник
const TUE = '2026-12-29';

test('каждый день: отбой сегодня вечером, подъём — завтра утром', () => {
  const e = sleepEvents(SLEEP_DEFAULT, TUE, 12 * 60, words);
  assert.deepEqual([e.bed.date, e.bed.time, e.bed.reminders, e.bed.alarm], [TUE, '23:00', [-15], undefined]);
  assert.deepEqual([e.up.date, e.up.time, e.up.reminders, e.up.alarm], ['2026-12-30', '07:00', [0], true]);
});

test('подъём по будням: вечерний отбой — накануне, с воскресенья по четверг', () => {
  const e = sleepEvents({ ...SLEEP_DEFAULT, days: [1, 2, 3, 4, 5] }, TUE, 12 * 60, words);
  assert.deepEqual(e.up.repeat?.weekdays, [1, 2, 3, 4, 5]);
  assert.deepEqual(e.bed.repeat?.weekdays, [0, 1, 2, 3, 4]);
  // ложатся после полуночи — те же дни, что и подъём
  assert.deepEqual(sleepEvents({ ...SLEEP_DEFAULT, bed: '00:30', days: [1, 2] }, TUE, 0, words).bed.repeat?.weekdays, [1, 2]);
});

test('план читается обратно из событий', () => {
  const p = { ...SLEEP_DEFAULT, before: 30, days: [1, 3], alarm: false };
  const e = sleepEvents(p, TUE, 0, words);
  assert.deepEqual(planOf(e.bed as TaskItem, e.up as TaskItem), p);
  assert.deepEqual(planOf(undefined, e.up as TaskItem), null);
  assert.equal(planned({ bed: '23:00', up: '07:00' }), 480);
  assert.equal(planned({ bed: '00:30', up: '07:00' }), 390);
});

test('ночь относится ко дню подъёма', () => {
  assert.equal(nightDay(new Date(2026, 11, 29, 23, 10)), '2026-12-30');
  assert.equal(nightDay(new Date(2026, 11, 30, 1, 0)), '2026-12-30');
  const s = { bed: atNight('2026-12-30', '23:10', 'bed'), up: atNight('2026-12-30', '07:00', 'up') };
  assert.equal(slept(s), 470);
  assert.equal(slept({ bed: atNight('2026-12-30', '00:40', 'bed'), up: s.up }), 380);
  // снятая отметка и забытый подъём — ночи нет
  assert.equal(slept({ bed: 0, up: s.up }), undefined);
  assert.equal(slept({ bed: s.bed, up: s.bed + 30 * 3_600_000 }), undefined);
  const day = { journal: '', tasks: [], sleep: s };
  assert.deepEqual([nights({ '2026-12-30': day }, '2026-12-30').avg, nights({}, '2026-12-30').avg], [470, undefined]);
  assert.equal(ALL_DAYS.length, 7);
});

test('отбой записан на телефоне, подъём — на планшете: слияние сохраняет оба', () => {
  const a = { days: { '2026-12-30': { journal: '', tasks: [], sleep: { bed: 1 }, updatedAt: 5 } }, habits: [] };
  const b = { days: { '2026-12-30': { journal: 'x', tasks: [], sleep: { up: 2 }, updatedAt: 9 } }, habits: [] };
  for (const [l, r] of [[a, b], [b, a]]) {
    const d = (mergeValues('planner', l, r) as typeof b).days['2026-12-30'];
    assert.deepEqual([d.journal, d.sleep], ['x', { bed: 1, up: 2 }]);
  }
});

test('«Будильник» одним касанием: без даты встаёт ближайшее время, звенит вовремя', () => {
  const prefs = { timedReminders: [-10], allDayReminders: [540] };
  const ctx = whenCtx(prefs, new Date(2026, 11, 29, 14, 10));
  const d = alarmNow({ reminders: [] }, ctx);
  assert.deepEqual([d.date, d.time, d.reminders, d.alarm], [TUE, '14:30', [0], true]);
  // время уже стоит, напоминание выбрано руками — остаётся
  const own = alarmNow({ ...setTime({ reminders: [] }, '18:00', ctx), reminders: [-30] }, ctx);
  assert.deepEqual([own.time, own.reminders, own.alarm], ['18:00', [-30], true]);
});
