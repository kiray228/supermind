/** 1.60: перегрузка дня — хватит ли времени до конца дня и что перенести */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/srcHooks.ts';
import type { LoadItem } from '../src/ritual/load.ts';

const { dayEndMin, dayLoad, isOverloaded, suggestUnload } = await import('../src/ritual/load.ts');

let n = 0;
const task = (o: Partial<LoadItem> & { duration?: number; priority?: 0 | 1 | 2 | 3; repeat?: boolean } = {}): LoadItem => {
  const id = `t${++n}`;
  return {
    kind: 'task',
    dur: o.dur ?? o.duration ?? 30,
    start: o.start,
    done: o.done ?? false,
    task: { id, title: id, duration: o.duration, priority: o.priority ?? 0, order: n, repeat: o.repeat ? ({ freq: 'daily' } as never) : undefined },
  };
};

describe('загрузка дня', () => {
  test('без длительности — 30 минут; выполненное не в счёт', () => {
    const l = dayLoad([task(), task({ duration: 90 }), task({ done: true, duration: 600 })], null);
    assert.equal(l.planned, 120);
    assert.equal(l.count, 2);
    // будущий день: с 8:00 до 22:00
    assert.equal(l.free, 14 * 60);
    assert.equal(l.over, 0);
  });

  test('сегодня: окно от «сейчас», прошедшая часть встречи не считается', () => {
    const items = [task({ start: 9 * 60, duration: 120 }), task({ start: 7 * 60, duration: 30 })];
    const l = dayLoad(items, 10 * 60, '22:00');
    // 9:00–11:00 → впереди только 10:00–11:00; 7:00 уже прошла
    assert.equal(l.planned, 60);
    assert.equal(l.free, 12 * 60);
  });

  test('встреча телефона на весь день время не занимает, со временем — занимает', () => {
    const l = dayLoad(
      [
        { kind: 'phone', dur: 0, done: false },
        { kind: 'phone', start: 14 * 60, dur: 60, done: false },
        { kind: 'goal', dur: 0, done: false },
      ],
      null,
    );
    assert.equal(l.planned, 60);
  });

  test('перегрузка: не помещается больше получаса', () => {
    const many = Array.from({ length: 10 }, () => task({ duration: 60 }));
    const l = dayLoad(many, 18 * 60, '22:00');
    assert.equal(l.free, 240);
    assert.equal(l.over, 360);
    assert.ok(isOverloaded(l));
    assert.ok(!isOverloaded(dayLoad([task({ duration: 250 })], 18 * 60, '22:00')));
  });

  test('после конца дня окно пустое', () => {
    const l = dayLoad([task()], 23 * 60, '22:00');
    assert.equal(l.free, 0);
    assert.equal(l.over, 30);
  });

  test('конец дня: мусор и слишком ранний — по умолчанию/не раньше полудня', () => {
    assert.equal(dayEndMin(undefined), 22 * 60);
    assert.equal(dayEndMin('abc'), 22 * 60);
    assert.equal(dayEndMin('09:00'), 12 * 60);
    assert.equal(dayEndMin('23:30'), 23 * 60 + 30);
  });
});

describe('что перенести', () => {
  test('сначала неважные без времени, пока не освободим нужное', () => {
    const hi = task({ duration: 60, priority: 3 });
    const low1 = task({ duration: 30, priority: 0 });
    const low2 = task({ duration: 45, priority: 1 });
    const timed = task({ start: 20 * 60, duration: 60 });
    const picks = suggestUnload([hi, low1, low2, timed], 60, 12 * 60);
    assert.deepEqual(
      picks.map((p) => p.id),
      [low1.task!.id, low2.task!.id],
    );
  });

  test('повторяющиеся и важные — в последнюю очередь; ничего не нужно — пусто', () => {
    const rep = task({ duration: 30, repeat: true });
    const plain = task({ duration: 30, priority: 1 });
    assert.equal(suggestUnload([rep, plain], 30, null)[0].id, plain.task!.id);
    assert.deepEqual(suggestUnload([rep, plain], 0, null), []);
  });

  test('прошедшие задачи со временем и дела из карт не предлагаются', () => {
    const past = task({ start: 9 * 60, duration: 60 });
    const map: LoadItem = { kind: 'map', dur: 0, done: false };
    assert.deepEqual(suggestUnload([past, map], 60, 12 * 60), []);
  });
});
