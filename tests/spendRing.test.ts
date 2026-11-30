/** Кольцо финансов: части по категориям, «Остальное», размер шрифта в центре */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import './tsResolve.ts';

const { ringSlices, centerFont, REST_ID } = await import('../src/finance/ringModel.ts');

const labels = { none: 'Без категории', rest: 'Остальное' };
const cats = new Map(Array.from({ length: 14 }, (_, i) => [`c${i}`, { name: `Кат ${i}`, emoji: '🙂', color: '#111' }]));

describe('части кольца', () => {
  test('пусто и нули — нет частей', () => {
    assert.deepEqual(ringSlices(new Map(), cats, labels), []);
    assert.deepEqual(ringSlices(new Map([['c0', 0], ['c1', -5]]), cats, labels), []);
  });
  test('одна категория', () => {
    const s = ringSlices(new Map([['c0', 100]]), cats, labels);
    assert.equal(s.length, 1);
    assert.equal(s[0].name, 'Кат 0');
  });
  test('по убыванию; неизвестная категория — «Без категории»', () => {
    const s = ringSlices(new Map([['c0', 5], ['', 50], ['zz', 20]]), cats, labels);
    assert.deepEqual(s.map((x) => x.value), [50, 20, 5]);
    assert.equal(s[0].name, 'Без категории');
  });
  test('12+ категорий: 6 крупных и «Остальное» с суммой хвоста', () => {
    const m = new Map(Array.from({ length: 12 }, (_, i) => [`c${i}`, 100 - i]));
    const s = ringSlices(m, cats, labels);
    assert.equal(s.length, 7);
    assert.equal(s[6].id, REST_ID);
    assert.equal(s[6].ids.length, 6);
    assert.equal(s[6].value, (94 + 93 + 92 + 91 + 90 + 89));
    assert.equal(s.reduce((a, x) => a + x.value, 0), [...m.values()].reduce((a, x) => a + x, 0));
  });
  test('ровно 7 категорий — без «Остального» (одна не прячется)', () => {
    const m = new Map(Array.from({ length: 7 }, (_, i) => [`c${i}`, 10 + i]));
    assert.equal(ringSlices(m, cats, labels).length, 7);
  });
});

describe('шрифт в центре', () => {
  test('чем длиннее сумма, тем мельче', () => {
    assert.ok(centerFont('1 200 ₸') > centerFont('123 456 789 ₸'));
    assert.ok(centerFont('999 млн ₸') >= 12);
  });
});
