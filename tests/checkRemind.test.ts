// Напоминания о пунктах чек-листа: день задачи, повторы, задача без даты, отметки, общий список
import { test } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/srcHooks.ts';

const { checkFires, checkRemindLabel, suggestRemind, checkAt } = await import('../src/tasks/checkRemind.ts');
const { applyVal, taskVal } = await import('../src/together/core.ts');

const task = (over: object) => ({ id: 't', title: 'Поездка', listId: 'inbox', done: false, createdAt: 1, updatedAt: 1, priority: 0, tags: [], reminders: [], checklist: [], order: 0, ...over }) as never;
const ck = (id: string, over: object = {}) => ({ id, text: id, done: false, ...over });
const ms = (s: string) => new Date(s).getTime();
const fires = (tasks: never[], from: string, to: string) => checkFires(tasks, ms(from), ms(to)).map((f) => `${f.item.id} ${f.date} ${new Date(f.at).getHours()}:${String(new Date(f.at).getMinutes()).padStart(2, '0')}`);

test('пункт напоминает в день задачи, по времени; отмеченный, пустой и без времени — молчат', () => {
  const x = task({ date: '2026-12-30', time: '20:00', checklist: [ck('билеты', { remind: { time: '18:30' } }), ck('паспорт', { remind: { time: '09:05' } }), ck('готово', { done: true, remind: { time: '10:00' } }), ck('просто'), ck('плохое', { remind: { time: '25:00' } }), { id: 'пусто', text: ' ', done: false, remind: { time: '11:00' } }] });
  assert.deepEqual(fires([x], '2026-12-29T00:00', '2027-01-20T00:00'), ['паспорт 2026-12-30 9:05', 'билеты 2026-12-30 18:30']);
  assert.deepEqual(fires([x], '2026-12-30T12:00', '2027-01-20T00:00'), ['билеты 2026-12-30 18:30'], 'прошедшее не приходит');
});

test('у повторяющейся задачи — каждый её день; отмеченный сегодня вернётся в следующий раз', () => {
  const x = task({ date: '2026-12-29', repeat: { freq: 'daily', interval: 1 }, checklist: [ck('a', { remind: { time: '08:00' } }), ck('b', { done: true, remind: { time: '09:00' } })] });
  assert.deepEqual(fires([x], '2026-12-29T00:00', '2026-12-31T00:00'), ['a 2026-12-29 8:00', 'a 2026-12-30 8:00', 'b 2026-12-30 9:00']);
});

test('задача без даты: у пункта свой день; без дня — молчит', () => {
  const x = task({ checklist: [ck('a', { remind: { time: '08:00', on: '2026-12-31' } }), ck('b', { remind: { time: '08:00' } })] });
  assert.deepEqual(fires([x], '2026-12-29T00:00', '2027-01-20T00:00'), ['a 2026-12-31 8:00']);
});

test('выполненная, удалённая и чужая задача не напоминают', () => {
  const c = [ck('a', { remind: { time: '08:00' } })];
  for (const over of [{ done: true }, { deleted: 5 }, { wontDo: true }]) assert.deepEqual(fires([task({ date: '2026-12-30', checklist: c, ...over })], '2026-12-29T00:00', '2027-01-20T00:00'), []);
});

test('с чего начать выбор и подпись', () => {
  const now = new Date(2026, 11, 29, 14, 10);
  assert.deepEqual(suggestRemind({ date: '2026-12-29' }, now), { time: '15:30' });
  assert.deepEqual(suggestRemind({ date: '2027-01-05', time: '12:00' }, now), { time: '12:00' });
  assert.deepEqual(suggestRemind({ date: '2027-01-05' }, now), { time: '09:00' });
  assert.deepEqual(suggestRemind({}, now), { time: '15:30', on: '2026-12-29' });
  assert.deepEqual(suggestRemind({}, new Date(2026, 11, 29, 23, 40)), { time: '09:00', on: '2026-12-30' });
  assert.equal(checkRemindLabel({ date: '2026-12-30' }, { remind: { time: '18:30' } }, '2026-12-29'), '18:30');
  assert.equal(checkRemindLabel({}, { remind: { time: '18:30', on: '2026-12-30' } }, '2026-12-29'), 'завтра, 18:30');
  assert.equal(checkRemindLabel({}, { remind: { time: '18:30', on: '2027-01-01' } }, '2026-12-29'), '1 янв, 18:30');
  assert.equal(checkAt({}, { remind: { time: '18:30' } }), null);
});

test('общий список: напоминание о пункте личное — не уходит другим и не пропадает от чужой правки', () => {
  const mine = task({ date: '2026-12-30', checklist: [ck('a', { remind: { time: '08:00' } }), ck('b')] });
  const v = taskVal(mine, 'me');
  assert.equal(JSON.stringify(v).includes('remind"'), false);
  const back = applyVal(mine, { ...v, checklist: [{ id: 'a', text: 'новое имя', done: false }, { id: 'c', text: 'c', done: false }] } as never, { me: 'me', now: 5, rem: { timed: [0], allDay: [540] } } as never);
  assert.deepEqual(back.checklist, [{ id: 'a', text: 'новое имя', done: false, remind: { time: '08:00' } }, { id: 'c', text: 'c', done: false }]);
});
