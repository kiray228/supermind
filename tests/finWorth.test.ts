// «Всего на счетах» по месяцам
import { test } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/srcHooks.ts';

const { emptyFinance, balances, totalsByCurrency, convertedTotal } = await import('../src/finance/model.ts');
const { worthByMonth } = await import('../src/finance/worth.ts');

type D = ReturnType<typeof emptyFinance>;
const TODAY = '2026-12-10';
let n = 0;
const acc = (id: string, currency = 'KZT', initial = 0, over: Record<string, unknown> = {}) => ({ id, name: id, emoji: '💳', color: '#000', currency, initial, order: 0, updatedAt: 1, ...over }) as never;
const tx = (type: string, date: string, amount: number, over: Record<string, unknown> = {}) => ({ id: `t${++n}`, type, amount, accountId: 'a1', date, tags: [], createdAt: n, updatedAt: n, ...over }) as never;
const mk = (): D => {
  const d = emptyFinance();
  d.prefs.mainCurrency = 'KZT';
  d.accounts = [acc('a1', 'KZT', 1000)];
  return d;
};
const vals = (d: D, k = 12, end?: string) => worthByMonth(d, TODAY, k, end).points.map((p) => [p.month, p.v]);

test('нет операций — графика нет', () => {
  assert.deepEqual(worthByMonth(mk(), TODAY, 12), { points: [], missing: [] });
});

test('остаток на конец месяца; граница месяца и года; месяц без операций повторяет прошлый', () => {
  const d = mk();
  d.transactions = [tx('income', '2026-09-30', 500), tx('expense', '2026-10-01', 200), tx('income', TODAY, 700)];
  assert.deepEqual(vals(d), [['2026-09', 1500], ['2026-10', 1300], ['2026-11', 1300], ['2026-12', 2000]]);
  d.transactions.push(tx('expense', '2025-12-31', 100));
  assert.deepEqual(vals(d).slice(0, 2), [['2026-01', 900], ['2026-02', 900]], 'не больше 12 месяцев');
  assert.deepEqual(vals(d, 2), [['2026-11', 1200], ['2026-12', 1900]]);
  // аналитика смотрит на прошлый период — до него и график; будущий период — до сегодня
  assert.deepEqual(vals(d, 2, '2026-10-31'), [['2026-09', 1400], ['2026-10', 1200]]);
  assert.equal(vals(d, 2, '2027-05-31').at(-1)![0], '2026-12');
});

test('последняя точка — ровно «Всего на счетах», и с будущими операциями', () => {
  const d = mk();
  d.accounts.push(acc('usd', 'USD', 10));
  d.prefs.rates = { USD: 500 };
  d.transactions = [tx('expense', '2026-10-05', 300), tx('expense', '2027-01-05', 50), tx('transfer', '2026-11-05', 500, { toAccountId: 'usd', toAmount: 1 })];
  const total = convertedTotal(totalsByCurrency(d, balances(d)), d.prefs).total;
  const v = vals(d);
  assert.deepEqual(v.at(-1), ['2026-12', total]);
  assert.equal(total, 150 + 11 * 500);
});

test('нет курса — графика нет, а не неверная сумма', () => {
  const d = mk();
  d.accounts.push(acc('eur', 'EUR', 10));
  d.transactions = [tx('expense', '2026-10-05', 300)];
  assert.deepEqual(worthByMonth(d, TODAY, 12), { points: [], missing: ['EUR'] });
});

test('архивный счёт с нулём остаётся в прошлом: перенос денег с него не выглядит доходом', () => {
  const d = mk();
  d.accounts.push(acc('old', 'KZT', 5000, { archived: true }));
  d.transactions = [tx('expense', '2026-10-05', 0.5), tx('transfer', '2026-11-05', 5000, { accountId: 'old', toAccountId: 'a1' })];
  assert.deepEqual(vals(d), [['2026-10', 5999.5], ['2026-11', 5999.5], ['2026-12', 5999.5]]);
  // архивный с деньгами в «Всего на счетах» не входит — и сюда тоже
  (d.accounts[1] as { initial: number }).initial = 9000;
  assert.equal(vals(d).at(-1)![1], 5999.5);
});
