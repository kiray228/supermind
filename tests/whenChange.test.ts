/** Окно «Когда» для нескольких задач: в правку идёт только то, что человек поменял сам (WhenSheet → BulkBar) */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/appHooks.ts';

const w = await import('../src/tasks/when.ts');
const { touched, bulkChange } = await import('../src/tasks/ui/when/whenChange.ts');
const { planBulkWhen } = await import('../src/tasks/bulkWhen.ts');
type Task = import('../src/tasks/model.ts').TaskItem;
type Draft = import('../src/tasks/when.ts').WhenDraft;

const TODAY = '2026-11-25';
const ctx = { today: TODAY, now: 545, timed: [0], allDay: [540] };
const empty: Draft = { reminders: [] };
let seq = 0;
const mk = (p: Partial<Task> = {}): Task => ({
  id: 't' + ++seq, title: 'Дело', listId: 'inbox', done: false, createdAt: 1, updatedAt: 1, priority: 0, tags: [],
  checklist: [], order: 0, reminders: [], ...p,
});
const sorted = (a: string[]) => [...a].sort();

test('выбрали день: только дата — напоминания по умолчанию правкой не считаются', () => {
  const d = w.setDate(empty, '2026-11-27', ctx);
  assert.deepEqual(d.reminders, [540]);
  assert.deepEqual(touched(empty, d), ['date']);
});

test('поставили время без даты: время, а день, который дало время, — нет', () => {
  const d = w.setTime(empty, '18:00', ctx);
  assert.equal(d.date, TODAY);
  assert.deepEqual(touched(empty, d), ['time']);
});

test('«Весь день»: время и длительность; напоминания сменились сами', () => {
  const a = w.setDuration(w.setTime(w.setDate(empty, TODAY, ctx), '18:00', ctx), 60);
  const b = w.clearTime(a, ctx);
  assert.deepEqual(sorted(touched(a, b)), ['duration', 'time']);
});

test('напоминания меняли сами — они и будильник', () => {
  const a = w.setDate(empty, TODAY, ctx);
  assert.deepEqual(touched(a, w.toggleReminder(a, -1440)), ['reminders']);
  assert.deepEqual(sorted(touched(a, w.setAlarm(a, true, ctx))), ['alarm']);
});

test('«Без даты» — правка всех полей; снятый новый повтор уносит только свой день', () => {
  const a = w.setDate(empty, TODAY, ctx);
  assert.deepEqual(sorted(touched(a, w.clearDate(a))), sorted([...w.WHEN_KEYS]));
  const r = w.setRepeat(empty, { freq: 'daily', interval: 1 }, ctx);
  assert.ok(r.date);
  assert.deepEqual(touched(empty, r), ['repeat']);
  assert.deepEqual(touched(r, w.setRepeat(r, undefined, ctx)), ['repeat']);
});

test('ничего не меняли — пусто', () => {
  const a = w.setDate(empty, TODAY, ctx);
  assert.deepEqual(touched(a, { ...a }), []);
});

test('bulkChange: только перечисленное, пустое — null; напоминания по виду задачи', () => {
  const next = w.draftWhen(w.setTime(w.setDate(empty, '2026-11-27', ctx), '18:00', ctx));
  assert.deepEqual(bulkChange(next, ['date']), { date: '2026-11-27' });
  assert.deepEqual(bulkChange(next, ['time', 'duration']), { time: '18:00', duration: null });
  assert.deepEqual(bulkChange(next, ['reminders']), { reminders: { timed: [0] } });
  assert.deepEqual(bulkChange(w.draftWhen(empty), ['date', 'repeat', 'alarm']), { date: null, repeat: null, alarm: false });
});

test('массовая правка дня не трогает время и напоминания каждой задачи', () => {
  const a = mk({ date: '2026-11-20', time: '09:30', reminders: [-15] });
  const b = mk({ date: '2026-11-21', reminders: [540] });
  const d = w.setDate(w.draftOf({}), '2026-11-28', ctx);
  const { tasks } = planBulkWhen([a, b], [a.id, b.id], bulkChange(w.draftWhen(d), touched(w.draftOf({}), d)), { ...ctx, today: TODAY });
  const [x, y] = tasks;
  assert.equal(x.date, '2026-11-28');
  assert.equal(x.time, '09:30');
  assert.deepEqual(x.reminders, [-15]);
  assert.equal(y.date, '2026-11-28');
  assert.deepEqual(y.reminders, [540]);
});
