/** Разделы внутри списка: показ, порядок, хранилище, слияние двух устройств, старая версия, перенос в другой список */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/appHooks.ts';
import type { TaskItem, TaskList, TaskSection } from '../src/tasks/model.ts';

const kv = await import('../src/store/kv.ts');
const store = await import('../src/tasks/store.ts');
const bulk = await import('../src/tasks/bulk.ts');
const { bySection, moveSection, nextOrder, sectionOf, sectionsOf } = await import('../src/tasks/sections.ts');
const { mergeValues } = await import('../src/store/merge.ts');
const { stampChanged } = await import('../src/store/blobSync.ts');

const S = (id: string, order: number): TaskSection => ({ id, name: id.toUpperCase(), order });
const task = (id: string, p: Partial<TaskItem> = {}): TaskItem => ({ id, title: id, listId: 'l', done: false, createdAt: 1, updatedAt: 1, priority: 0, tags: [], reminders: [], checklist: [], order: 0, ...p });
const list = (sections?: TaskSection[]): TaskList => ({ id: 'l', name: 'Ремонт', color: '#000', order: 0, sections });

describe('показ по разделам', () => {
  test('«Без раздела» — первым, пустые разделы видны, порядок — по order', () => {
    const l = list([S('b', 2), S('a', 1)]);
    const g = bySection([task('1', { sectionId: 'b' }), task('2'), task('3', { sectionId: 'b' })], l);
    assert.deepEqual(g.map((x) => [x.section?.id, x.tasks.map((t) => t.id)]), [[undefined, ['2']], ['a', []], ['b', ['1', '3']]]);
  });
  test('раздел удалён (в том числе на другом устройстве) — задача в «Без раздела», а не пропала', () => {
    const g = bySection([task('1', { sectionId: 'нет такого' })], list([S('a', 1)]));
    assert.deepEqual(g.map((x) => x.tasks.length), [1, 0]);
    assert.equal(sectionOf(task('1', { sectionId: 'нет такого' }), list([S('a', 1)])), undefined);
  });
  test('список без разделов', () => {
    assert.deepEqual(sectionsOf(list()), []);
    assert.equal(bySection([task('1')], list()).length, 1);
    assert.equal(nextOrder(undefined), 0);
  });
  test('перенос раздела меняет только его', () => {
    const all = [S('a', 0), S('b', 1), S('c', 2)];
    const ids = (s: TaskSection[]) => sectionsOf({ sections: s }).map((x) => x.id).join('');
    const up = moveSection(all, 'c', 'a', 'before');
    assert.equal(ids(up), 'cab');
    assert.equal(up[0], all[0]);
    assert.equal(ids(moveSection(all, 'a', 'b', 'after')), 'bac');
    // одинаковый порядок (добавили на двух устройствах) — всё равно переносится
    assert.equal(ids(moveSection([S('a', 0), S('b', 0), S('c', 0)], 'c', 'b', 'before')), 'acb');
  });
});

describe('хранилище', () => {
  test('добавить, переименовать, удалить и вернуть; задачи остаются', async () => {
    await kv.set('tasks', { version: 1, tasks: [], lists: [], log: [], focus: [], prefs: { notify: true } });
    await store.ensureTasks();
    const l = store.addList('Ремонт')!;
    const other = store.addList('Дача')!;
    const now = () => store.tasksData()!.lists.find((x) => x.id === l.id)!;
    const a = store.addSection(l.id, 'Кухня')!;
    const b = store.addSection(l.id, 'Ванная')!;
    assert.deepEqual(sectionsOf(now()).map((s) => s.name), ['Кухня', 'Ванная']);
    store.renameSection(l.id, a.id, 'Кухня и коридор');
    store.placeSection(l.id, b.id, a.id, 'before');
    assert.deepEqual(sectionsOf(now()).map((s) => s.name), ['Ванная', 'Кухня и коридор']);

    const x = store.addTask({ title: 'Плитка', listId: l.id, sectionId: a.id })!;
    assert.equal(x.sectionId, a.id);
    const sec = sectionsOf(now())[1];
    store.deleteSection(l.id, a.id);
    assert.equal(sectionOf(store.getTask(x.id)!, now()), undefined);
    assert.equal(store.getTask(x.id)!.deleted, undefined);
    store.restoreSection(l.id, sec);
    assert.equal(sectionOf(store.getTask(x.id)!, now())?.name, 'Кухня и коридор');
    assert.deepEqual(sectionsOf(now()).map((s) => s.name), ['Ванная', 'Кухня и коридор'], 'на своё место');

    // подзадача со своей датой остаётся в разделе
    store.updateTask(x.id, { checklist: [{ id: 'c', text: 'Клей', done: false }] });
    assert.equal(store.promoteChecklistItem(x.id, 'c')!.sectionId, a.id);

    // другой список — раздел снимается; вернули разом (массовое действие, «Отменить») — раздел прежний
    bulk.bulkUpdate([x.id], { listId: other.id }, 'В список');
    assert.equal('sectionId' in store.getTask(x.id)!, false);
    store.updateTask(x.id, { listId: l.id, sectionId: b.id });
    assert.equal(store.getTask(x.id)!.sectionId, b.id);
    store.updateTask(x.id, { sectionId: undefined });
    assert.equal('sectionId' in store.getTask(x.id)!, false);
    // чужой раздел при добавлении не остаётся
    assert.equal('sectionId' in store.addTask({ title: 'Грядка', listId: other.id, sectionId: a.id })!, false);
  });

  test('список показывали не по разделам — новый раздел сразу виден', () => {
    const l = store.addList('Работа')!;
    const now = () => store.tasksData()!.lists.find((x) => x.id === l.id)!;
    store.addSection(l.id, 'Сделать');
    assert.equal(now().view, undefined);
    store.setListView(l.id, { groupBy: 'date' });
    store.addSection(l.id, 'В работе');
    assert.equal(now().view?.groupBy, 'section');
  });
});

describe('два устройства', () => {
  type O = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  const edit = (base: O, fn: (d: O) => void, at: number): O => {
    const next = structuredClone(base);
    fn(next);
    const real = Date.now;
    Date.now = () => at;
    try {
      return stampChanged(next, base).value;
    } finally {
      Date.now = real;
    }
  };
  const base = (): O => ({ version: 1, tasks: [task('1', { sectionId: 'a' })], lists: [{ ...list([S('a', 0)]), updatedAt: 1 }], gone: {} });
  const names = (d: O) => sectionsOf(d.lists[0]).map((s) => s.name);
  const both = (a: O, b: O) => {
    const m = names(mergeValues('tasks', a, b) as O);
    assert.deepEqual(names(mergeValues('tasks', b, a) as O).sort(), [...m].sort(), 'порядок слияния не важен');
    return m;
  };

  test('новые разделы с двух устройств — оба', () => {
    const a = edit(base(), (d) => d.lists[0].sections.push(S('b', 1)), 1000);
    const b = edit(base(), (d) => d.lists[0].sections.push(S('c', 1)), 2000);
    assert.deepEqual(both(a, b).sort(), ['A', 'B', 'C']);
  });
  test('последний раздел удалили здесь, список переименовали там — раздел не возвращается', () => {
    const a = edit(base(), (d) => (d.lists[0].sections = []), 1000);
    const b = edit(base(), (d) => (d.lists[0].name = 'Ремонт дома'), 2000);
    assert.deepEqual(both(a, b), []);
  });
  test('удалили и вернули, а другое устройство уже получило удаление — раздел есть', () => {
    const gone = edit(base(), (d) => (d.lists[0].sections = []), 1000);
    const back = edit(gone, (d) => ((d.lists[0].sections = [{ ...S('a', 0), updatedAt: 1500 }]), delete d.gone['item:a']), 1500);
    assert.deepEqual(both(back, gone), ['A']);
  });
  test('старая версия переименовала список и отметила задачу — разделы и раздел задачи на месте', () => {
    // старая версия копирует запись целиком и не знает новых полей
    const old = edit(base(), (d) => ((d.lists[0] = { ...d.lists[0], name: 'Дом' }), (d.tasks[0] = { ...d.tasks[0], done: true })), 3000);
    const m = mergeValues('tasks', old, base()) as O;
    assert.deepEqual(names(m), ['A']);
    assert.equal(m.tasks[0].sectionId, 'a');
    assert.equal(m.tasks[0].done, true);
  });
});
