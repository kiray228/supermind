/** Фильтры задач: «кроме», период, длительность, удалённые списки и теги, старая версия */
import './fixtures/srcHooks.ts';
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { TaskFilter, TaskItem } from '../src/tasks/model.ts';

const { applyFilter, dropFromFilter, filterPreset, nextPick, oldWhen, pickOf } = await import('../src/tasks/filter.ts');
const { matchesWhen } = await import('../src/tasks/model.ts');

const today = '2026-12-25';
const task = (p: Partial<TaskItem>): TaskItem => ({ id: 'a', title: 'A', listId: 'inbox', done: false, createdAt: 1, updatedAt: 1, priority: 0, tags: [], reminders: [], checklist: [], order: 0, ...p });
const f = (p: Partial<TaskFilter>): TaskFilter => ({ id: 'f', name: 'F', color: '#000', ...p });
const ok = (x: Partial<TaskItem>, p: Partial<TaskFilter>) => applyFilter(task(x), f(p), today);

describe('фильтр: «кроме»', () => {
  test('списки, теги и приоритеты', () => {
    assert.equal(ok({ listId: 'work' }, { notLists: ['work'] }), false);
    assert.equal(ok({ listId: 'home' }, { notLists: ['work'] }), true);
    assert.equal(ok({ tags: ['a', 'b'] }, { tags: ['a'], notTags: ['b'] }), false);
    assert.equal(ok({ tags: ['a'] }, { tags: ['a'], notTags: ['b'] }), true);
    assert.equal(ok({ priority: 0 }, { notPriorities: [0] }), false);
    assert.equal(ok({ priority: 1 }, { notPriorities: [0] }), true);
  });
  test('касания по кругу: выбран → «кроме» → нет; пустых полей не остаётся', () => {
    const a = nextPick<string>(undefined, undefined, 'x');
    assert.deepEqual([a, pickOf(a.yes, a.no, 'x')], [{ yes: ['x'], no: undefined }, 'yes']);
    const b = nextPick(a.yes, a.no, 'x');
    assert.deepEqual([b, pickOf(b.yes, b.no, 'x')], [{ yes: undefined, no: ['x'] }, 'no']);
    const c = nextPick(b.yes, b.no, 'x');
    assert.deepEqual([c, pickOf(c.yes, c.no, 'x')], [{ yes: undefined, no: undefined }, undefined]);
    assert.deepEqual(nextPick(['y', 'x'], ['z'], 'x'), { yes: ['y'], no: ['z', 'x'] });
  });
});

describe('фильтр: период и длительность', () => {
  test('ближайшие n дней — вместе с просроченными, как «Ближайшие 7 дней»', () => {
    const days = { dir: 'next' as const, n: 14 };
    assert.equal(ok({ date: '2027-01-07' }, { days }), true);
    assert.equal(ok({ date: '2027-01-08' }, { days }), false);
    assert.equal(ok({ date: '2026-12-01' }, { days }), true);
    assert.equal(ok({}, { days }), false);
    for (const date of ['2026-12-20', today, '2026-12-31', '2027-01-01'])
      assert.equal(ok({ date }, { days: { dir: 'next', n: 7 } }), matchesWhen(task({ date }), 'week', today));
  });
  test('за последние n дней — сегодня и дни до него', () => {
    const days = { dir: 'past' as const, n: 3 };
    assert.deepEqual(['2026-12-22', '2026-12-23', today, '2026-12-26'].map((date) => ok({ date }, { days })), [false, true, true, false]);
  });
  test('период важнее when, который лежит для старой версии', () => {
    assert.equal(ok({ date: '2027-01-03' }, { when: 'week', days: { dir: 'next', n: 30 } }), true);
    assert.equal(oldWhen({ dir: 'next', n: 1 }), 'today');
    assert.equal(oldWhen({ dir: 'next', n: 5 }), 'week');
    assert.equal(oldWhen({ dir: 'next', n: 30 }), 'hasdate');
    assert.equal(oldWhen({ dir: 'past', n: 30 }), 'hasdate');
  });
  test('«до 15 минут» — только задачи с известной длительностью', () => {
    assert.equal(ok({ duration: 15 }, { maxMinutes: 15 }), true);
    assert.equal(ok({ duration: 20 }, { maxMinutes: 15 }), false);
    assert.equal(ok({}, { maxMinutes: 15 }), false);
  });
  test('старый фильтр без новых полей работает как раньше', () => {
    const old = { lists: ['work'], tags: ['a'], priorities: [1], when: 'today' as const, query: 'отч' };
    assert.equal(ok({ listId: 'work', tags: ['a'], priority: 1, date: today, title: 'Отчёт' }, old), true);
    assert.equal(ok({ listId: 'work', tags: ['a'], priority: 1, date: today, title: 'Письмо' }, old), false);
    assert.equal(ok({}, {}), true);
  });
});

describe('фильтр: новая задача и удалённые списки', () => {
  test('новая задача в фильтре получает то, что фильтр задаёт однозначно', () => {
    assert.deepEqual(filterPreset(f({ lists: ['work'], tags: ['a'], priorities: [1], when: 'tomorrow' }), today), { listId: 'work', tags: ['a'], priority: 1, date: '2026-12-26' });
    assert.deepEqual(filterPreset(f({ lists: ['work', 'home'], notTags: ['x'], priorities: [0] }), today), {});
    const p = filterPreset(f({ days: { dir: 'next', n: 10 }, tags: ['a'] }), today);
    assert.equal(applyFilter(task(p), f({ days: { dir: 'next', n: 10 }, tags: ['a'] }), today), true);
  });
  test('список удалили, тег переименовали — фильтр остаётся живым', () => {
    assert.deepEqual(dropFromFilter(f({ lists: ['a', 'b'], notLists: ['a'] }), 'list', 'a'), f({ lists: ['b'], notLists: [] }));
    assert.deepEqual(dropFromFilter(f({ tags: ['a'], notTags: ['b'] }), 'tag', 'b', 'c'), f({ tags: ['a'], notTags: ['c'] }));
    assert.deepEqual(dropFromFilter(f({}), 'tag', 'b'), f({}));
  });
});
