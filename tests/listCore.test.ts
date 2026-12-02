/** Движение списков: полотно соседних строк и сдвиги */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { hiddenPart, ownShift, runs } from '../src/ui/motion/listCore.ts';

const row = (id: string, top: number, height: number) => ({ id, top, height });
const touch = (a: { top: number; height: number }, b: { top: number }) => b.top - (a.top + a.height) < 1;

describe('соседние строки — одно полотно', () => {
  test('подряд — общая высота, отдельно — своя', () => {
    const r = runs([row('a', 100, 40), row('b', 140, 60), row('c', 300, 50)], touch);
    assert.deepEqual(
      r.map((x) => [x.item.id, x.offset, x.total]),
      [['a', 0, 100], ['b', 40, 100], ['c', 0, 50]],
    );
  });
  test('пусто', () => assert.deepEqual(runs([], touch), []));
});

describe('сколько строки закрыто', () => {
  test('край полотна идёт снизу вверх и нигде не прыгает', () => {
    // две строки 40 + 60: сначала закрывается нижняя, потом верхняя
    const at = (p: number) => [hiddenPart(40, 0, 100, p), hiddenPart(60, 40, 100, p)];
    assert.deepEqual(at(1), [0, 0]);
    assert.deepEqual(at(0.7), [0, 30]);
    assert.deepEqual(at(0.4), [0, 60]);
    assert.deepEqual(at(0.1), [30, 60]);
    assert.deepEqual(at(0), [40, 60]);
    for (let p = 0; p <= 1; p += 0.01) {
      const open = 100 - at(p)[0] - at(p)[1];
      assert.ok(Math.abs(open - 100 * p) < 1e-6, `${p}: ${open}`);
    }
  });
  test('пружина за целью не открывает больше, чем есть', () => {
    assert.equal(hiddenPart(40, 0, 40, 1.05), 0);
    assert.equal(hiddenPart(40, 0, 40, -0.05), 40);
  });
});

test('строка в карточке, которая едет сама: вместе они приходят ровно на прежнее место', () => {
  const parent = 200 - 150;
  assert.equal(150 + 80 + parent + ownShift(300, 230, parent), 300);
  assert.equal(ownShift(300, 250, 50), 0, 'едет только карточка');
});
