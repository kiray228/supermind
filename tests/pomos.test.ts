/** План в помидорах и «Что успели?»: счёт, повторы, прерванные и старые сессии, длительность для плана дня, хранилище */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/appHooks.ts';
import type { CompletionLog, FocusSession, TaskItem } from '../src/tasks/model.ts';

const kv = await import('../src/store/kv.ts');
const store = await import('../src/tasks/store.ts');
const { focusNotes, fullPomo, pomosDone } = await import('../src/tasks/pomos.ts');
const { knownMinutes, taskMinutes } = await import('../src/tasks/model.ts');
const { applyFilter } = await import('../src/tasks/filter.ts');
const { mergeValues } = await import('../src/store/merge.ts');

const s = (start: number, p: Partial<FocusSession> = {}): FocusSession => ({ id: `focus:pomo:${start}`, start, minutes: 25, planned: 25, taskId: 'a', kind: 'pomo', ...p });
const log = (at: number): CompletionLog => ({ taskId: 'a', title: 'A', listId: 'inbox', at });
const task = (p: Partial<TaskItem> = {}): TaskItem => ({ id: 'a', title: 'A', listId: 'inbox', done: false, createdAt: 1, updatedAt: 1, priority: 0, tags: [], reminders: [], checklist: [], order: 0, ...p });

describe('сколько помидоров сделано', () => {
  test('считаются завершённые помидоры этой задачи', () => {
    assert.equal(pomosDone(task(), [s(1), s(2), s(3, { taskId: 'b' }), s(4, { taskId: undefined }), s(5, { kind: 'stopwatch' })], []), 2);
  });
  test('прерванные не считаются: рассыпалась планета, остановили раньше', () => {
    assert.equal(fullPomo(s(1, { broken: true })), false);
    assert.equal(fullPomo(s(1, { minutes: 10 })), false);
    assert.equal(fullPomo(s(1, { minutes: 24 })), true, 'минута — округление');
    assert.equal(fullPomo(s(1, { minutes: 50, planned: 50 })), true, 'своя длина помидора');
    assert.equal(fullPomo(s(1, { minutes: 12, planned: undefined })), true, 'старая сессия без плана — как раньше');
  });
  test('повторяющаяся: после выполнения счёт с нуля', () => {
    const daily = task({ repeat: { type: 'day', every: 1 } as unknown as TaskItem['repeat'] });
    assert.equal(pomosDone(daily, [s(10), s(20), s(40)], [log(30), log(5)]), 1);
    assert.equal(pomosDone(task(), [s(10), s(20), s(40)], [log(30)]), 3, 'обычная — все');
  });
});

describe('длительность из плана', () => {
  test('своя длительность важнее; без неё — помидоры по 25 минут; без всего — полчаса', () => {
    assert.equal(taskMinutes({ duration: 40, pomos: 4 }), 40);
    assert.equal(taskMinutes({ pomos: 4 }), 100);
    assert.equal(taskMinutes({}), 30);
    assert.equal(knownMinutes({}), undefined);
  });
  test('фильтр «не дольше» понимает помидоры', () => {
    const f = { id: 'f', name: 'F', color: '#000', maxMinutes: 60 };
    assert.equal(applyFilter(task({ pomos: 2 }), f, '2026-12-25'), true);
    assert.equal(applyFilter(task({ pomos: 3 }), f, '2026-12-25'), false);
    assert.equal(applyFilter(task(), f, '2026-12-25'), false);
  });
});

describe('«Что успели?»', () => {
  test('записать, поправить, убрать; остальные сессии не тронуты', async () => {
    const other = s(900, { taskId: 'b' });
    await kv.set('tasks', { version: 1, tasks: [], lists: [], log: [], focus: [s(100), other], prefs: { notify: true } });
    await store.ensureTasks();
    const now = () => store.tasksData()!.focus;
    store.setFocusNote('focus:pomo:100', '  Черновик главы  ');
    assert.equal(now()[0].note, 'Черновик главы');
    assert.deepEqual(now()[1], other);
    assert.deepEqual(focusNotes('a', now()).map((x) => x.note), ['Черновик главы']);
    store.setFocusNote('focus:pomo:100', '');
    assert.equal('note' in now()[0], false);
    store.setFocusNote('нет такой', 'x');
    assert.equal(now().length, 2);
  });
  test('две записи одной сессии с двух устройств — одна сессия с более свежей строкой', () => {
    const base = { version: 1, tasks: [], lists: [], gone: {} };
    const a = { ...base, focus: [{ ...s(100), note: 'раньше', updatedAt: 1000 }] };
    const b = { ...base, focus: [{ ...s(100), note: 'позже', updatedAt: 2000 }] };
    for (const m of [mergeValues('tasks', a, b), mergeValues('tasks', b, a)] as { focus: FocusSession[] }[]) assert.deepEqual(m.focus.map((x) => x.note), ['позже']);
  });
});
