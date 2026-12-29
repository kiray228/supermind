import { test } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/srcHooks.ts';

const { weekOf, monthGrid, shiftDay, dayDots, dayProgress, splitDay } = await import('../src/views/today/model.ts');

test('неделя начинается с понедельника', () => {
  const w = weekOf('2026-11-27'); // пятница
  assert.equal(w.length, 7);
  assert.equal(w[0], '2026-11-23');
  assert.equal(w[6], '2026-11-29');
});

test('сетка месяца: 42 дня, начинается с понедельника недели 1-го числа', () => {
  const g = monthGrid('2026-11-15');
  assert.equal(g.length, 42);
  assert.equal(g[0], '2026-10-26'); // 1 ноября 2026 — воскресенье
  assert.ok(g.includes('2026-11-30'));
});

test('шаг: неделя и месяц (с обрезкой числа)', () => {
  // другая неделя — с понедельника (№31), своя — с сегодняшнего дня
  assert.equal(shiftDay('2026-11-27', 1, false, '2026-11-27'), '2026-11-30');
  assert.equal(shiftDay('2026-11-29', 1, false, '2026-11-29'), '2026-11-30');
  assert.equal(shiftDay('2026-11-27', -1, false, '2026-11-27'), '2026-11-16');
  assert.equal(shiftDay('2026-11-30', -1, false, '2026-11-27'), '2026-11-27');
  assert.equal(shiftDay('2026-01-31', 1, true), '2026-02-28');
});

test('точки: только невыполненные, не больше трёх', () => {
  const l = [
    { color: 'a', done: true },
    { color: 'b', done: false },
    { color: 'c', done: false },
    { color: 'd', done: false },
    { color: 'e', done: false },
  ];
  assert.deepEqual(dayDots(l), ['b', 'c', 'd']);
  assert.deepEqual(dayDots(undefined), []);
});

test('«сделано из всего»: встречи телефона и сроки целей не считаются', () => {
  const l = [
    { kind: 'task', done: true },
    { kind: 'map', done: false },
    { kind: 'phone', done: false },
    { kind: 'goal', done: false },
  ];
  assert.deepEqual(dayProgress(l), { total: 2, done: 1 });
  assert.deepEqual(dayProgress(undefined), { total: 0, done: 0 });
});

test('план дня: со временем и без; отметка «сейчас»', () => {
  const l = [{ start: 600 }, { start: undefined }, { start: 480 }, { start: 900 }];
  const s = splitDay(l, 700);
  assert.deepEqual(s.timed.map((x) => x.start), [480, 600, 900]);
  assert.equal(s.untimed.length, 1);
  assert.equal(s.nowAt, 2);
  assert.equal(splitDay(l, 1000).nowAt, 3);
  assert.equal(splitDay(l, 100).nowAt, 0);
  assert.equal(splitDay(l, null).nowAt, -1);
  assert.equal(splitDay([{ start: undefined }], 700).nowAt, -1);
});

test('без даты: только активные, новые сверху', async () => {
  const { datelessActive } = await import('../src/views/today/model.ts');
  const list = [
    { id: 'a', createdAt: 1, order: 1 },
    { id: 'b', createdAt: 3, order: 2 },
    { id: 'c', createdAt: 2, order: 3, date: '2026-12-07' },
    { id: 'd', createdAt: 4, order: 4, done: true },
    { id: 'e', createdAt: 5, order: 5, deleted: true },
    { id: 'f', createdAt: 3, order: 9 },
  ];
  assert.deepEqual(datelessActive(list).map((x) => x.id), ['f', 'b', 'a']);
});
