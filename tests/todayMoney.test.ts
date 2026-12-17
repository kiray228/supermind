// «Сегодня»: доступные деньги и сводка месяца
import { test } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/srcHooks.ts';

const { emptyFinance } = await import('../src/finance/model.ts');
const { todayMoney } = await import('../src/finance/todayMoney.ts');

type D = ReturnType<typeof emptyFinance>;
let n = 0;
const tx = (type: string, date: string, amount: number, over: Record<string, unknown> = {}) =>
  ({ id: `t${++n}`, type, amount, accountId: 'a1', date, note: '', tags: [], createdAt: n, updatedAt: n, ...over }) as never;
const mk = (): D => {
  const d = emptyFinance();
  d.accounts = [{ id: 'a1', name: 'Карта', emoji: '💳', color: '#000', currency: 'KZT', initial: 1000, order: 0, updatedAt: 1 }] as never;
  d.prefs.mainCurrency = 'KZT';
  return d;
};
const TODAY = '2026-12-10';

test('без операций — used=false, доступно = начальный остаток', () => {
  const m = todayMoney(mk(), TODAY);
  assert.equal(m.used, false);
  assert.deepEqual(m.available, { total: 1000, cur: 'KZT' });
});

test('сводка месяца: доходы, расходы, итог, сегодня; прошлый месяц не считается', () => {
  const d = mk();
  const cat = d.categories.find((c) => c.kind === 'expense')!;
  d.transactions = [
    tx('income', '2026-12-01', 5000),
    tx('expense', '2026-12-05', 700, { categoryId: cat.id }),
    tx('expense', TODAY, 300, { categoryId: cat.id }),
    tx('expense', '2026-11-30', 9999),
  ];
  const m = todayMoney(d, TODAY);
  assert.equal(m.used, true);
  assert.equal(m.income, 5000);
  assert.equal(m.expense, 1000);
  assert.equal(m.net, 4000);
  assert.equal(m.spentToday, 300);
  assert.equal(m.topCategory?.name, cat.name);
  assert.equal(m.topCategory?.amount, 1000);
  assert.equal((m.available as { total: number }).total, 1000 + 5000 - 700 - 300 - 9999);
  assert.equal(m.budget, null);
});

test('общий бюджет: остаток и «в день» (22 дня до конца месяца)', () => {
  const d = mk();
  d.budgets = [{ id: 'b', limit: 40000, updatedAt: 1 }] as never;
  d.transactions = [tx('expense', '2026-12-02', 18000)];
  const m = todayMoney(d, TODAY);
  assert.equal(m.budget?.left, 22000);
  assert.equal(m.budget?.perDay, 1000);
});

test('несколько валют без курса — списком, а не неверной суммой', () => {
  const d = mk();
  d.accounts.push({ id: 'a2', name: 'USD', emoji: '💵', color: '#000', currency: 'USD', initial: 50, order: 1, updatedAt: 1 } as never);
  const m = todayMoney(d, TODAY);
  assert.ok('totals' in m.available);
  assert.deepEqual((m.available as { totals: Record<string, number> }).totals, { KZT: 1000, USD: 50 });
});

test('несколько валют с курсом — одно число в основной', () => {
  const d = mk();
  d.accounts.push({ id: 'a2', name: 'USD', emoji: '💵', color: '#000', currency: 'USD', initial: 2, order: 1, updatedAt: 1 } as never);
  d.prefs.rates = { USD: 500 } as never;
  const m = todayMoney(d, TODAY);
  assert.deepEqual(m.available, { total: 2000, cur: 'KZT' });
});
