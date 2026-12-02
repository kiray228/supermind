// «Дата…» из «Просрочено»: в массовую правку уходит только то, что человек менял в окне «Когда»
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bulkOf } from '../src/views/today/whenBulk.ts';
import type { WhenFields } from '../src/tasks/when.ts';

const next: WhenFields = { date: '2026-11-27', time: '18:00', duration: 30, reminders: [-10], repeat: undefined, alarm: undefined };

test('только день — время и напоминания задач не трогаются', () => {
  assert.deepEqual(bulkOf(next, ['date']), { date: '2026-11-27' });
});

test('снятое значение — null (убрать), а не «не менять»', () => {
  assert.deepEqual(bulkOf({ ...next, date: undefined, time: undefined }, ['date', 'time', 'repeat']), { date: null, time: null, repeat: null });
});

test('напоминания — к своему виду задач: со временем или на весь день', () => {
  assert.deepEqual(bulkOf(next, ['reminders']), { reminders: { timed: [-10] } });
  assert.deepEqual(bulkOf({ ...next, time: undefined, reminders: [540] }, ['reminders']), { reminders: { allDay: [540] } });
});
