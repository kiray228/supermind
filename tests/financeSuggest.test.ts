// Подсказка категории по заметке из прошлых операций
import { test } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/srcHooks.ts';

const { emptyFinance } = await import('../src/finance/model.ts');
const { historyIndex } = await import('../src/finance/csv.ts');
const { suggest } = await import('../src/finance/suggest.ts');

const mk = () => {
  const d = emptyFinance();
  const exp = d.categories.filter((c) => c.kind === 'expense');
  const inc = d.categories.filter((c) => c.kind === 'income');
  const tx = (id: string, type: 'expense' | 'income', note: string, categoryId: string, updatedAt: number) =>
    ({ id, type, amount: 1, accountId: 'a', date: '2026-01-01', note, categoryId, tags: [], createdAt: updatedAt, updatedAt }) as never;
  d.transactions.push(tx('1', 'expense', 'Магнум 1200', exp[0].id, 1), tx('2', 'expense', 'Магнум 900', exp[1].id, 2), tx('3', 'income', 'Магнум', inc[0].id, 3));
  return { d, exp, inc };
};

test('берётся последняя категория, цифры не мешают', () => {
  const { d, exp } = mk();
  assert.equal(suggest(d, historyIndex(d), 'магнум 5', 'expense')?.id, exp[1].id);
});

test('тип учитывается', () => {
  const { d, inc } = mk();
  assert.equal(suggest(d, historyIndex(d), 'Магнум', 'income')?.id, inc[0].id);
});

test('короткая заметка и незнакомая — нет', () => {
  const { d } = mk();
  const h = historyIndex(d);
  assert.equal(suggest(d, h, 'ма', 'expense')?.id, undefined);
  assert.equal(suggest(d, h, 'неизвестно', 'expense')?.id, undefined);
});

test('разделённая покупка: подсказывается основная категория, а не категория отделённой части', () => {
  const { d, exp } = mk();
  const main = d.transactions.find((x) => x.id === '2')!;
  main.splitId = '2';
  main.updatedAt = 9;
  d.transactions.push({ ...main, id: '2a', categoryId: exp[2].id });
  assert.equal(suggest(d, historyIndex(d), 'Магнум', 'expense')?.id, exp[1].id);
});

test('удалённая категория не предлагается', () => {
  const { d, exp } = mk();
  d.transactions.push({ ...d.transactions[0], id: '4', note: 'Квакша', categoryId: exp[1].id });
  assert.equal(suggest(d, historyIndex(d), 'квакша', 'expense')?.id, exp[1].id);
  const left = d.categories.filter((c) => c.id !== exp[1].id);
  assert.equal(suggest({ ...d, categories: left }, historyIndex(d), 'квакша', 'expense')?.id, undefined);
});
