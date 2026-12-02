/** Выбор вместо <select>: когда строки на месте, когда лист и поиск; поиск без учёта регистра и «ё» */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import './tsResolve.ts';

const { choiceMode, filterOptions, CHOICE_INLINE_MAX, CHOICE_SEARCH_MIN } = await import('../src/ui/kit/choiceCore.ts');

test('до 7 вариантов — на месте (если просили), больше — лист, больше 15 — с поиском', () => {
  assert.equal(CHOICE_INLINE_MAX, 7);
  assert.equal(choiceMode(4, true), 'inline');
  assert.equal(choiceMode(7, true), 'inline');
  assert.equal(choiceMode(8, true), 'sheet');
  assert.equal(choiceMode(4), 'sheet');
  assert.equal(choiceMode(15), 'sheet');
  assert.equal(choiceMode(CHOICE_SEARCH_MIN), 'search');
  assert.equal(choiceMode(40, true), 'search');
});

test('поиск: по названию и подсказке, без регистра, ё = е', () => {
  const o = [
    { value: 'a', label: 'Ёлка' },
    { value: 'b', label: 'Kaspi Gold', hint: 'карта' },
    { value: 'c', label: 'Наличные' },
  ];
  assert.deepEqual(filterOptions(o, 'елк').map((x) => x.value), ['a']);
  assert.deepEqual(filterOptions(o, 'KASPI').map((x) => x.value), ['b']);
  assert.deepEqual(filterOptions(o, 'карт').map((x) => x.value), ['b']);
  assert.equal(filterOptions(o, '  ').length, 3);
  assert.equal(filterOptions(o, 'нет такого').length, 0);
});
