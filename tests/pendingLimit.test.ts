/** iPhone хранит 64 уведомления на приложение: ближайшие напоминания не должны уступать место дальним */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { IOS_PENDING_MAX, IOS_SPARE, nearestThatFit } from '../src/tasks/pendingLimit.ts';

const day = 86_400_000;
/** n напоминаний в день на 21 день вперёд */
const load = (perDay: number) => Array.from({ length: 21 * perDay }, (_, i) => ({ id: i, at: Math.floor(i / perDay) * day + (i % perDay) * 3_600_000 }));

describe('сколько напоминаний ставить на iPhone', () => {
  test('помещаются все — ничего не отрезаем', () => {
    assert.equal(nearestThatFit(load(2), 0).length, 42);
  });
  test('не помещаются — остаются ближайшие, и вместе с чужими их не больше 64', () => {
    const want = load(8);
    for (const others of [0, 1, 7]) {
      const got = nearestThatFit(want, others);
      assert.equal(got.length + others + IOS_SPARE, IOS_PENDING_MAX);
      assert.deepEqual(got.map((x) => x.id), want.slice(0, got.length).map((x) => x.id));
    }
  });
  test('порядок на входе не важен, исходный список не меняется', () => {
    const want = load(8).reverse();
    const first = want[0];
    assert.equal(nearestThatFit(want, 0)[0].at, 0);
    assert.equal(want[0], first);
  });
  test('чужих больше, чем места, — ноль, а не ошибка', () => {
    assert.deepEqual(nearestThatFit(load(1), 100), []);
  });
});
