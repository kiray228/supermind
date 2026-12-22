/** Правка события в Google / Apple Календаре → правка задачи */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/appHooks.ts';

const { deletedByHand, pullPatch, writtenBody } = await import('../src/tasks/calendarPull.ts');

const H = 3600_000;
const ten = new Date(2027, 2, 10, 10, 0).getTime();
const last = { title: 'Врач', start: ten, end: ten + H / 2, allDay: false };
const remote = (o = {}) => ({ id: '1', title: 'Врач', begin: ten, end: ten + H / 2, allDay: false, ...o });

test('ничего не меняли — ничего и не меняем', () => {
  assert.equal(pullPatch(last, last, remote()), null);
  assert.equal(pullPatch(last, last, remote({ title: ' Врач ' })), null, 'пробелы, которые добавил сервер');
  assert.equal(pullPatch(last, last, remote({ title: '' })), null, 'пустое название не переносим');
});

test('только перенесли — длительность не трогаем; только растянули — не трогаем день', () => {
  assert.deepEqual(pullPatch(last, last, remote({ begin: ten + 2 * H, end: ten + 2.5 * H })), { date: '2027-03-10', time: '12:00' });
  assert.deepEqual(pullPatch(last, last, remote({ end: ten + 2 * H })), { duration: 120 });
});

test('весь день ↔ со временем', () => {
  const utc = Date.UTC(2027, 2, 12);
  assert.deepEqual(pullPatch(last, last, remote({ allDay: true, begin: utc, end: utc + 24 * H })), { date: '2027-03-12', time: undefined, duration: undefined });
  const whole = { title: 'Врач', start: utc, end: utc + 24 * H, allDay: true };
  assert.deepEqual(pullPatch(whole, whole, remote({ end: ten + H })), { date: '2027-03-10', time: '10:00', duration: 60 });
});

test('правки с двух сторон: каждое поле отдельно, спор — за SuperMind', () => {
  const now = { ...last, title: 'Терапевт' };
  assert.deepEqual(pullPatch(last, now, remote({ title: 'ЛОР', begin: ten + H, end: ten + 1.5 * H })), { date: '2027-03-10', time: '11:00' });
});

test('повторяющаяся: время — да, другой день — нет', () => {
  const series = { ...last, rrule: 'FREQ=DAILY' };
  assert.deepEqual(pullPatch(series, series, remote({ repeats: true, begin: ten + H, end: ten + 1.5 * H })), { time: '11:00' });
  assert.equal(pullPatch(series, series, remote({ repeats: true, begin: ten + 24 * H, end: ten + 24.5 * H })), null);
});

test('удалено руками, а не пропал календарь', () => {
  const m = (n: number, at: string | undefined = 'a') => Array.from({ length: n }, (_, i) => ({ taskId: `t${i}`, at }));
  assert.deepEqual(deletedByHand(m(1), 1, new Set(['a'])), ['t0']);
  assert.deepEqual(deletedByHand(m(1), 5, new Set(['b'])), []);
  assert.deepEqual(deletedByHand([{ taskId: 't0' }], 5, new Set(['a'])), [], 'неизвестно, где лежало');
  assert.deepEqual(deletedByHand(m(5), 6, new Set(['a'])), [], 'почти все сразу');
  assert.equal(deletedByHand(m(5), 20, new Set(['a'])).length, 5);
});

test('подпись старых версий и испорченная — без ошибок', () => {
  assert.equal(writtenBody(''), null);
  assert.equal(writtenBody('{'), null);
  assert.equal(writtenBody('[{"title":"x"}]'), null);
});
