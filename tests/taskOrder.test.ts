/** Ручной порядок задач: перенос перед/после, шаги «Выше»/«Ниже», первое включение, новая задача в конец */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import './tsResolve.ts';

const { reorderTasks, stepTarget, seedOrder, endOrder } = await import('../src/tasks/order.ts');

type O = { id: string; order: number };
const mk = (...orders: number[]): O[] => orders.map((order, i) => ({ id: String.fromCharCode(97 + i), order }));
/** применить результат и вернуть id в порядке показа */
const apply = (ts: O[], res: Record<string, number>) =>
  ts
    .map((t) => ({ ...t, order: res[t.id] ?? t.order }))
    .sort((a, b) => a.order - b.order)
    .map((t) => t.id)
    .join('');

describe('reorderTasks', () => {
  test('перед строкой: меняется только перенесённая задача', () => {
    const ts = mk(0, 1, 2, 3);
    const res = reorderTasks(ts, 'd', 'b', 'before');
    assert.deepEqual(Object.keys(res), ['d']);
    assert.equal(apply(ts, res), 'adbc');
  });

  test('после строки и в самый конец / самое начало', () => {
    const ts = mk(0, 1, 2, 3);
    assert.equal(apply(ts, reorderTasks(ts, 'a', 'b', 'after')), 'bacd');
    assert.equal(apply(ts, reorderTasks(ts, 'a', 'd', 'after')), 'bcda');
    assert.equal(apply(ts, reorderTasks(ts, 'd', 'a', 'before')), 'dabc');
  });

  test('на себя и на несуществующую — ничего', () => {
    const ts = mk(0, 1);
    assert.deepEqual(reorderTasks(ts, 'a', 'a', 'before'), {});
    assert.deepEqual(reorderTasks(ts, 'a', 'zz', 'after'), {});
    assert.deepEqual(reorderTasks(ts, 'zz', 'a', 'after'), {});
  });

  test('много переносов подряд в одно место не теряют порядок', () => {
    let ts = mk(0, 1, 2);
    for (let i = 0; i < 40; i++) {
      const res = reorderTasks(ts, i % 2 ? 'a' : 'c', 'b', i % 2 ? 'after' : 'before');
      ts = ts.map((t) => ({ ...t, order: res[t.id] ?? t.order }));
    }
    assert.equal(new Set(ts.map((t) => t.order)).size, 3);
  });

  test('одинаковые order — перенумерация всех, порядок верный', () => {
    const ts = mk(5, 5, 5, 5);
    const res = reorderTasks(ts, 'd', 'a', 'before');
    assert.equal(apply(ts, res), 'dabc');
    assert.equal(new Set(Object.values(res).concat(5)).size >= 2, true);
  });

  test('отрицательные order по умолчанию (-время создания) тоже работают', () => {
    const ts = mk(-3000, -2000, -1000);
    assert.equal(apply(ts, reorderTasks(ts, 'c', 'a', 'before')), 'cab');
  });
});

describe('stepTarget', () => {
  const list = [{ id: 'a' }, { id: 'b' }, { id: 'c', pinned: true }];
  test('выше / ниже — сосед в группе', () => {
    assert.deepEqual(stepTarget(list, 'b', 'up'), { targetId: 'a', place: 'before' });
    assert.deepEqual(stepTarget(list, 'a', 'down'), { targetId: 'b', place: 'after' });
  });
  test('у края и через границу закреплённых — нет', () => {
    assert.equal(stepTarget(list, 'a', 'up'), null);
    assert.equal(stepTarget(list, 'b', 'down'), null);
    assert.equal(stepTarget(list, 'zz', 'up'), null);
  });
});

describe('первое включение и новые задачи', () => {
  test('порядок «по дате» запоминается', () => {
    const all = mk(-5, -9, -1);
    const seen = [all[1], all[0], all[2]];
    const res = seedOrder(all, seen);
    assert.deepEqual(res, { b: 0, a: 1, c: 2 });
  });
  test('ручной порядок уже есть — не трогаем', () => {
    assert.deepEqual(seedOrder(mk(0, 1, -7), mk(0, 1, -7)), {});
  });
  test('новая задача — в конец', () => {
    assert.equal(endOrder(mk(0, 1, 2)), 3);
    assert.equal(endOrder(mk(-5, -9)), 0);
    assert.equal(endOrder([]), 0);
  });
});
