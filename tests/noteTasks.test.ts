/** Заметки ↔ задачи: одна отметка на пункт и задачу, напоминание живёт вместе с заметкой */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import './tsResolve.ts';

const { settle, outOfStep, reminderOps, reminderOf, reminderPast, tasksByBlock, reminderTitle } = await import('../src/notes/taskLinkCore.ts');
type T = import('../src/tasks/model.ts').TaskItem;
const task = (p: Partial<T>): T => ({ id: 't', title: 'x', listId: 'inbox', done: false, createdAt: 1, updatedAt: 1, priority: 0, tags: [], reminders: [], checklist: [], order: 0, ...p });
const note = (id: string, p = {}) => ({ id, title: 'Заметка ' + id, preview: '', ...p });

describe('отметка пункта и задачи', () => {
  const ref = (p = {}) => ({ id: 'n', block: 'b', at: 100, ...p });

  test('совпали — ничего не делать', () => {
    assert.equal(settle(task({ done: true, noteRef: ref() }), true, 200), 'ok');
    assert.equal(settle(task({ noteRef: ref() }), false, 200), 'ok');
  });
  test('задачу выполнили в старой версии — пункт отмечается, даже если текст заметки новее', () => {
    assert.equal(settle(task({ done: true, noteRef: ref() }), false, 50), 'tick');
    assert.equal(settle(task({ done: true, noteRef: ref() }), false, 500), 'tick');
  });
  test('пункт отметили в старой версии после согласования — задача выполняется', () => {
    assert.equal(settle(task({ noteRef: ref() }), true, 200), 'complete');
  });
  test('задачу вернули в работу — пункт снимается, а не выполняет её снова', () => {
    assert.equal(settle(task({ noteRef: ref({ done: true }) }), true, 200), 'untick');
  });
  test('текст заметки старее согласования (ещё не дошёл) — задачу не трогать', () => {
    assert.equal(settle(task({ noteRef: ref() }), true, 90), 'untick');
  });
  test('«Не буду делать» отметка пункта не перебивает', () => {
    assert.equal(settle(task({ wontDo: true, noteRef: ref() }), true, 200), 'ok');
  });
  test('разошлась только что отмеченная задача; удалённая и напоминание — нет', () => {
    assert.equal(outOfStep(task({ done: true, noteRef: ref() })), true);
    assert.equal(outOfStep(task({ done: true, noteRef: ref({ done: true }) })), false);
    assert.equal(outOfStep(task({ done: true, deleted: 5, noteRef: ref() })), false);
    assert.equal(outOfStep(task({ noteRef: { id: 'n' } })), false);
  });
  test('задачи по пунктам: только этой заметки, без удалённых и без напоминаний', () => {
    const m = tasksByBlock([task({ id: '1', noteRef: ref() }), task({ id: '2', noteRef: ref({ block: 'c' }), deleted: 1 }), task({ id: '3', noteRef: { id: 'n' } }), task({ id: '4', noteRef: { id: 'm', block: 'd' } })], 'n');
    assert.deepEqual([...m].map(([b, x]) => [b, x.id]), [['b', '1']]);
  });
});

describe('напоминание о заметке', () => {
  const ev = (p: Partial<T> = {}) => task({ id: 'e', kind: 'event', title: 'Заметка n', date: '2026-12-26', time: '09:00', noteRef: { id: 'n' }, ...p });
  const ops = (tasks: T[], notes: ReturnType<typeof note>[], gone = {}) => reminderOps(tasks, new Map(notes.map((n) => [n.id, n])), gone, 'Заметка');

  test('всё на месте — менять нечего; задачи из пунктов не участвуют', () => {
    assert.deepEqual(ops([ev(), task({ noteRef: { id: 'n', block: 'b' } })], [note('n')]), []);
  });
  test('заметка в корзине — напоминание тоже; вернули — вернулось', () => {
    assert.deepEqual(ops([ev()], [note('n', { trashed: 5 })]), [{ id: 'e', op: 'trash' }]);
    assert.deepEqual(ops([ev({ deleted: 6, noteRef: { id: 'n', hid: true } })], [note('n')]), [{ id: 'e', op: 'restore' }]);
  });
  test('напоминание убрал сам человек — вместе с заметкой не возвращается', () => {
    assert.deepEqual(ops([ev({ deleted: 6 })], [note('n')]), []);
  });
  test('заметка удалена навсегда — напоминание в корзину; ещё не дошла — не трогать', () => {
    assert.deepEqual(ops([ev()], [], { n: 9 }), [{ id: 'e', op: 'trash' }]);
    assert.deepEqual(ops([ev()], []), []);
  });
  test('заметку переименовали — напоминание тоже; без названия — начало текста, у запертой его не показывать', () => {
    assert.deepEqual(ops([ev()], [note('n', { title: 'Новое' })]), [{ id: 'e', op: 'rename', title: 'Новое' }]);
    assert.equal(reminderTitle(note('n', { title: ' ', preview: 'молоко и хлеб' }), 'Заметка'), 'молоко и хлеб');
    assert.equal(reminderTitle(note('n', { title: '', preview: 'тайна', locked: true }), 'Заметка'), 'Заметка');
  });
  test('ближайшее из двух, поставленных на разных устройствах', () => {
    assert.equal(reminderOf([ev({ id: 'a', date: '2026-12-30' }), ev({ id: 'b' }), ev({ id: 'c', date: '2026-12-01', deleted: 1 })], 'n')?.id, 'b');
  });
  test('прошедшее не показывается, повторяющееся и сегодняшнее на весь день — показываются', () => {
    assert.equal(reminderPast(ev(), '2026-12-26', '09:01'), true);
    assert.equal(reminderPast(ev(), '2026-12-26', '08:59'), false);
    assert.equal(reminderPast(ev({ time: undefined }), '2026-12-26', '23:00'), false);
    assert.equal(reminderPast(ev({ repeat: { freq: 'weekly', interval: 1 } }), '2027-01-01', '10:00'), false);
  });
});
