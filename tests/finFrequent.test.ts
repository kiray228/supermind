// Привычные операции: что предложить одной кнопкой в окне «+ трата»
import { test } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/srcHooks.ts';

const { emptyFinance } = await import('../src/finance/model.ts');
const { frequentTx } = await import('../src/finance/frequent.ts');
const { addDaysYmd } = await import('../src/utils/mapTasks.ts');

type D = ReturnType<typeof emptyFinance>;
const TODAY = '2026-12-10';
let n = 0;
const tx = (ago: number, amount: number, note = '', over: Record<string, unknown> = {}) =>
  ({ id: `t${++n}`, type: 'expense', amount, accountId: 'a-card', categoryId: 'c-cafe', date: addDaysYmd(TODAY, -ago), note, tags: [], createdAt: -ago * 1000 + n, updatedAt: n, ...over }) as never;
const mk = (list: unknown[] = []): D => {
  const d = emptyFinance();
  d.prefs.mainCurrency = 'KZT';
  d.accounts.forEach((a) => (a.currency = 'KZT'));
  d.transactions = list as never;
  return d;
};
const titles = (d: D, kind: 'expense' | 'income' = 'expense', k?: number) => frequentTx(d, kind, TODAY, k).map((x) => x.title);

test('пусто и единичные траты — нечего предлагать', () => {
  assert.deepEqual(titles(mk()), []);
  assert.deepEqual(titles(mk([tx(1, 100, 'Кофе')])), []);
  assert.deepEqual(titles(mk([tx(1, 100, 'Кофе'), tx(1, 100, 'Кофе')])), [], 'дважды за один день — ещё не привычка');
});

test('частая и недавняя — первой; одно и то же с разным регистром и цифрами — одна кнопка', () => {
  const d = mk([tx(1, 1900, 'Такси', { categoryId: 'c-transport' }), tx(2, 1500, 'кофе 2'), tx(5, 1500, 'Кофе'), tx(9, 1400, 'КОФЕ'), tx(30, 2100, 'такси', { categoryId: 'c-transport' })]);
  const f = frequentTx(d, 'expense', TODAY);
  assert.deepEqual(f.map((x) => [x.title, x.amount, x.categoryId, x.emoji]), [['кофе 2', 1500, 'c-cafe', '🍽️'], ['Такси', 1900, 'c-transport', '🚕']]);
});

test('сумма — самая частая, без повторов — последняя', () => {
  const f = frequentTx(mk([tx(1, 1700, 'Обед'), tx(3, 1500, 'Обед'), tx(4, 1500, 'Обед')]), 'expense', TODAY);
  assert.equal(f[0].amount, 1500);
  assert.equal(frequentTx(mk([tx(1, 1700, 'Обед'), tx(3, 1500, 'Обед')]), 'expense', TODAY)[0].amount, 1700);
});

test('без «За что» — по категории; категория удалена — без неё', () => {
  assert.deepEqual(titles(mk([tx(1, 500), tx(2, 700)])), ['Кафе и рестораны']);
  const d = mk([tx(1, 500, 'Обед', { categoryId: 'нет' }), tx(2, 500, 'Обед', { categoryId: 'нет' }), tx(1, 5, '', { categoryId: 'нет' }), tx(2, 5, '', { categoryId: 'нет' })]);
  assert.deepEqual(frequentTx(d, 'expense', TODAY).map((x) => [x.title, x.categoryId]), [['Обед', undefined]]);
});

test('регулярные платежи, части покупок, переводы, архивные счета, старое и будущее не предлагаются', () => {
  const pair = (note: string, over: Record<string, unknown>, a = 1, b = 5) => [tx(a, 100, note, over), tx(b, 100, note, over)];
  const d = mk([
    ...pair('Netflix', { subscriptionId: 's' }),
    ...pair('Часть', { splitId: 'x' }),
    ...pair('Перевод', { type: 'transfer', toAccountId: 'a-cash', categoryId: undefined }),
    ...pair('Старое', {}, 70, 80),
    ...pair('Будущее', {}, -1, -2),
    ...pair('Архив', { accountId: 'old' }),
    ...pair('Зарплата', { type: 'income', categoryId: 'i-salary' }),
  ]);
  d.accounts.push({ ...d.accounts[0], id: 'old', archived: true });
  assert.deepEqual(titles(d), []);
  assert.deepEqual(titles(d, 'income'), ['Зарплата']);
});

test('другая валюта — как вводили; не больше n', () => {
  const d = mk([tx(1, 14, 'Чай', { orig: { amount: 1000, currency: 'KZT' }, accountId: 'cny' }), tx(2, 14, 'Чай', { orig: { amount: 1000, currency: 'KZT' }, accountId: 'cny' })]);
  d.accounts.push({ ...d.accounts[0], id: 'cny', currency: 'CNY' });
  const f = frequentTx(d, 'expense', TODAY)[0];
  assert.deepEqual([f.amount, f.currency, f.accountId], [1000, 'KZT', 'cny']);
  const many = mk(Array.from({ length: 8 }, (_, i) => [tx(1, 10, `Место ${'абвгдежз'[i]}`), tx(2, 10, `Место ${'абвгдежз'[i]}`)]).flat());
  assert.equal(titles(many).length, 5);
  assert.equal(titles(many, 'expense', 3).length, 3);
});
