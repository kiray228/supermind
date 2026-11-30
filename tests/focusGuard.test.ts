// Строгий фокус: возможности по платформе и разбор ответа нативной части
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { capsFor, parseAway } from '../src/native/focusGuardCore.ts';

test('возможности: закрепление только на Android, уход — на телефонах, без плагина — ничего', () => {
  assert.deepEqual(capsFor('android', true), { pin: true, leave: true });
  assert.deepEqual(capsFor('ios', true), { pin: false, leave: true });
  assert.deepEqual(capsFor('web', true), { pin: false, leave: false });
  assert.deepEqual(capsFor('android', false), { pin: false, leave: false });
});

test('отсутствие: обычное, лишние поля не мешают', () => {
  assert.deepEqual(parseAway({ from: 1000, to: 5000, excused: false, endAt: 9000 }), { from: 1000, to: 5000, excused: false });
  assert.deepEqual(parseAway({ from: 1000, to: 5000, excused: true }), { from: 1000, to: 5000, excused: true });
});

test('отсутствие: пусто и мусор — null, неясное — не уход, to не раньше from', () => {
  for (const x of [null, undefined, 1, 'x', {}, { from: 1 }, { from: '1', to: 2 }, { from: NaN, to: 2 }, { from: 0, to: 2 }]) assert.equal(parseAway(x), null);
  assert.deepEqual(parseAway({ from: 10, to: 5 }), { from: 10, to: 10, excused: true });
});
