// Трата (design-final §7): выражение калькулятора ↔ число, табло, остаток на счёте и шкала бюджета
import { test } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/srcHooks.ts';

const { emptyFinance } = await import('../src/finance/model.ts');
const { exprOf, exprShown, hasOp, effectOn, balanceAfter, gaugeOf } = await import('../src/finance/ui/txMath.ts');
const { moneyKey } = await import('../src/ui/kit/time/keypadCore.ts');

const NB = ' ';

test('число → выражение: запятая, без хвостовых нулей; пусто и ноль — пустая строка', () => {
  assert.equal(exprOf(undefined), '');
  assert.equal(exprOf(0), '');
  assert.equal(exprOf(-5), '');
  assert.equal(exprOf(12500), '12500');
  assert.equal(exprOf(12500.5), '12500,5');
  assert.equal(exprOf(0.1 + 0.2), '0,3');
});

test('табло: разряды узким пробелом, знаки действий — с пробелами', () => {
  assert.equal(exprShown('4850'), `4${NB}850`);
  assert.equal(exprShown('4850+12000,5'), `4${NB}850${NB}+${NB}12${NB}000,5`);
  assert.equal(exprShown('1000000'), `1${NB}000${NB}000`);
  assert.equal(exprShown('300×3'), `300${NB}×${NB}3`);
  assert.equal(exprShown(''), '');
});

test('«= итог» только когда в выражении есть действие с правой частью', () => {
  assert.equal(hasOp('4850'), false);
  assert.equal(hasOp('4850+'), false);
  assert.equal(hasOp('4850+150'), true);
  assert.equal(hasOp('20−5'), true);
});

test('калькулятор money: «12» и «000» — 12 000, «+ 500» — 12 500', () => {
  let s = { expr: '', value: 0 };
  for (const k of ['1', '2', '000']) s = moneyKey(s.expr, k as never);
  assert.equal(s.value, 12000);
  for (const k of ['+', '5', '0', '0']) s = moneyKey(s.expr, k as never);
  assert.equal(s.value, 12500);
  assert.equal(exprOf(s.value), '12500');
});

test('остаток счёта: расход — минус, доход — плюс, перевод — минус «откуда» и плюс «куда»', () => {
  const exp = { type: 'expense' as const, amount: 500, accountId: 'a' };
  const inc = { type: 'income' as const, amount: 700, accountId: 'a' };
  const tr = { type: 'transfer' as const, amount: 100, accountId: 'a', toAccountId: 'b', toAmount: 50 };
  assert.equal(effectOn('a', exp), -500);
  assert.equal(effectOn('a', inc), 700);
  assert.equal(effectOn('a', tr), -100);
  assert.equal(effectOn('b', tr), 50, 'зачислено в другой валюте');
  assert.equal(effectOn('c', tr), 0);
  assert.equal(balanceAfter(1000, 'a', exp), 500);
  // правка: прежние 500 возвращаются на счёт, новые 800 списываются
  assert.equal(balanceAfter(500, 'a', { ...exp, amount: 800 }, exp), 200);
  // правка перенесла расход на другой счёт: на старом счёте деньги вернулись
  assert.equal(balanceAfter(500, 'a', { ...exp, accountId: 'z' }, exp), 1000);
});

test('шкала бюджета: лимит категории, иначе общий; правка не считает себя дважды', () => {
  const d = emptyFinance();
  const cat = d.categories.find((c) => c.kind === 'expense')!;
  const other = d.categories.filter((c) => c.kind === 'expense')[1];
  const acc = d.accounts[0].id;
  const tx = (id: string, categoryId: string, amount: number, date = '2026-11-10') =>
    ({ id, type: 'expense', amount, accountId: acc, categoryId, date, tags: [], createdAt: 1, updatedAt: 1 }) as never;
  d.transactions.push(tx('1', cat.id, 3000), tx('2', other.id, 1000), tx('3', cat.id, 9999, '2026-10-31'));

  assert.equal(gaugeOf(d, { type: 'expense', categoryId: cat.id, date: '2026-11-25', amountMain: 500 }), null, 'бюджета нет');
  assert.equal(gaugeOf(d, { type: 'income', categoryId: cat.id, date: '2026-11-25', amountMain: 500 }), null, 'доход — без шкалы');

  d.budgets.push({ id: 'b0', limit: 10000, updatedAt: 1 });
  const all = gaugeOf(d, { type: 'expense', categoryId: cat.id, date: '2026-11-25', amountMain: 500 })!;
  assert.equal(all.categoryId, '', 'лимита категории нет — общий бюджет');
  assert.equal(all.spent, 4000, 'весь месяц, прошлый месяц не входит');
  assert.equal(all.left, 5500);

  d.budgets.push({ id: 'b1', categoryId: cat.id, limit: 4000, updatedAt: 1 });
  const own = gaugeOf(d, { type: 'expense', categoryId: cat.id, date: '2026-11-25', amountMain: 1500 })!;
  assert.equal(own.categoryId, cat.id);
  assert.equal(own.spent, 3000);
  assert.equal(own.left, -500, 'сверх плана');
  assert.equal(own.p1, 0.75);
  assert.equal(own.p2, 0.25, 'эта трата не вылезает за край шкалы');

  const edit = gaugeOf(d, { type: 'expense', categoryId: cat.id, date: '2026-11-25', amountMain: 1000, editId: '1' })!;
  assert.equal(edit.spent, 0, 'правим операцию 1 — её прежние 3000 не входят');
  assert.equal(edit.left, 3000);
});
