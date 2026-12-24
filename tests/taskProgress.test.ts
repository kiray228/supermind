/**
 * Проценты по подзадачам (пожелание №19): пункты чек-листа и отдельные задачи из них (parentId) — в одном счёте.
 */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/appHooks.ts';

const model = await import('../src/tasks/model.ts');
const tasks = await import('../src/tasks/store.ts');

before(async () => {
  await tasks.ensureTasks();
});

const ck = (...done: boolean[]) => done.map((d, i) => ({ id: `c${i}`, text: `п${i}`, done: d }));

test('нет подзадач — нет и процентов', () => {
  assert.equal(model.subtaskProgress([]), null);
  assert.equal(model.subtaskProgress([], { done: 0, total: 0 }), null);
});

test('чек-лист: 2 из 5 — 40%, всё — 100%', () => {
  assert.deepEqual(model.subtaskProgress(ck(true, true, false, false, false)), { done: 2, total: 5, pct: 40 });
  assert.deepEqual(model.subtaskProgress(ck(true, true)), { done: 2, total: 2, pct: 100 });
  assert.deepEqual(model.subtaskProgress(ck(false)), { done: 0, total: 1, pct: 0 });
});

test('проценты вниз: 100% только когда готово всё', () => {
  assert.equal(model.subtaskProgress(ck(true, true, false))!.pct, 66);
  const many = ck(...Array.from({ length: 200 }, (_, i) => i < 199));
  assert.equal(model.subtaskProgress(many)!.pct, 99);
});

test('отдельные задачи из пунктов идут в общий счёт; «Не буду делать» и корзина — нет', () => {
  const kids = model.kidCounts([{ done: true }, { done: false }, { done: false, wontDo: true }, { done: true, deleted: 5 }]);
  assert.deepEqual(kids, { done: 1, total: 2 });
  assert.deepEqual(model.subtaskProgress(ck(true, false), kids), { done: 2, total: 4, pct: 50 });
  // только отдельные задачи, без чек-листа
  assert.deepEqual(model.subtaskProgress([], { done: 1, total: 1 }), { done: 1, total: 1, pct: 100 });
});

test('хранилище: пункт стал отдельной задачей — счёт тот же, выполнили её — процент растёт', () => {
  const p = tasks.addTask({ title: 'Переезд', checklist: ck(false, false, false, false) })!;
  const prog = () => {
    const d = tasks.tasksData()!;
    const x = tasks.getTask(p.id)!;
    return model.subtaskProgress(x.checklist, tasks.kidsProgress(d.tasks, p.id));
  };
  assert.deepEqual(prog(), { done: 0, total: 4, pct: 0 });
  const child = tasks.promoteChecklistItem(p.id, 'c0')!;
  assert.deepEqual(prog(), { done: 0, total: 4, pct: 0 });
  tasks.toggleDone(child.id, true);
  assert.deepEqual(prog(), { done: 1, total: 4, pct: 25 });
  tasks.updateChecklist(p.id, (c) => c.map((x) => ({ ...x, done: true })));
  assert.deepEqual(prog(), { done: 4, total: 4, pct: 100 });
  // отдельную задачу удалили — она больше не в счёте
  tasks.trashTask(child.id);
  assert.deepEqual(prog(), { done: 3, total: 3, pct: 100 });
});

test('счёт отдельных задач считается один раз на состояние задач', () => {
  const d = tasks.tasksData()!;
  const a = tasks.kidsProgress(d.tasks, 'нет такой');
  assert.equal(a, undefined);
  const p = tasks.addTask({ title: 'Родитель', checklist: ck(false) })!;
  tasks.promoteChecklistItem(p.id, 'c0');
  const d2 = tasks.tasksData()!;
  assert.strictEqual(tasks.kidsProgress(d2.tasks, p.id), tasks.kidsProgress(d2.tasks, p.id));
});
