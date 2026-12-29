/** Семейный бюджет: уходит только отмеченное, суммы в разных валютах, лимиты, снятие отметки */
import './fixtures/srcHooks.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Remote, Space } from '../src/together/core.ts';
import type { FinanceData, Transaction } from '../src/finance/model.ts';

const { META, settle } = await import('../src/together/core.ts');
const { catKey, diffBudget, familyDefault, familyMonth, LIM, LIM_TOTAL, pullBudget, unlinkBudget } = await import('../src/together/budget.ts');
const { emptyFinance } = await import('../src/finance/model.ts');

const SID = '22222222-2222-4222-8222-222222222222';
const space = (): Space => ({ id: SID, kind: 'budget', owner: true, seq: 1, people: [], items: { [META]: { seq: 1, v: { name: 'Семья', currency: 'KZT' }, at: 1 } } });
const fin = (cur = 'KZT', rates: Record<string, number> = {}): FinanceData => {
  const d = emptyFinance();
  return { ...d, accounts: d.accounts.map((a) => ({ ...a, currency: cur })), prefs: { ...d.prefs, mainCurrency: cur, rates } };
};
let n = 0;
const tx = (p: Partial<Transaction>): Transaction => ({ id: `t${++n}`, type: 'expense', amount: 1000, accountId: 'a-card', categoryId: 'c-food', date: '2026-12-10', tags: [], createdAt: n, updatedAt: n, ...p });

test('отправляются только отмеченные расходы, без счёта и тегов', () => {
  const d = fin();
  d.transactions = [tx({ id: 'a', family: SID, note: 'Рынок', tags: ['тайна'] }), tx({ id: 'b' }), tx({ id: 'c', type: 'income', family: SID }), tx({ id: 'd', family: 'другой' })];
  const push = diffBudget(d, space(), 'me', 5);
  assert.deepEqual(push.map((p) => p.id), ['tx:a']);
  const v = push[0].value!;
  assert.deepEqual([v.sum, v.note, (v.cat as { id: string }).id], [1000, 'Рынок', 'c-food']);
  assert.ok(!JSON.stringify(v).includes('a-card') && !JSON.stringify(v).includes('тайна'));
});

test('сняли отметку или удалили операцию — убирается у всех; просто нет в данных — нет', () => {
  const d = fin();
  d.transactions = [tx({ id: 'a', family: SID }), tx({ id: 'b', family: SID }), tx({ id: 'c', family: SID })];
  let s = space();
  const push = diffBudget(d, s, 'me', 5);
  s = settle(s, push, push.map((p, i) => ({ id: p.id, ok: true, seq: 2 + i })), 'me');
  assert.deepEqual(diffBudget(d, s, 'me', 6), []);
  d.transactions = [{ ...d.transactions[0], family: undefined }];
  d.gone = { b: 9 };
  assert.deepEqual(diffBudget(d, s, 'me', 7).map((p) => [p.id, p.deleted, p.baseSeq]), [['tx:a', true, 2], ['tx:b', true, 3]]);
  // чужая трата, которой нет у меня, — не моя забота
  s.items['tx:z'] = { seq: 9, v: { amount: 1 }, at: 1, author: 'она' };
  d.gone = { ...d.gone, z: 9 };
  assert.ok(!diffBudget(d, s, 'me', 7).some((p) => p.id === 'tx:z'));
});

test('другая валюта: сумма считается по курсу один раз и не прыгает вместе с ним', () => {
  const d = fin('USD', { KZT: 0.002 });
  d.transactions = [tx({ id: 'u', amount: 10, family: SID, updatedAt: 3 })];
  let s = space();
  const push = diffBudget(d, s, 'me', 5);
  assert.deepEqual([push[0].value!.sum, push[0].value!.currency], [5000, 'USD']);
  s = settle(s, push, [{ id: 'tx:u', ok: true, seq: 2 }], 'me');
  d.prefs = { ...d.prefs, rates: { KZT: 0.0025 } };
  assert.deepEqual(diffBudget(d, s, 'me', 6), []);
  d.transactions = [{ ...d.transactions[0], amount: 20, updatedAt: 9 }];
  assert.equal(diffBudget(d, s, 'me', 6)[0].value!.sum, 8000);
});

test('месяц: итог, по категориям и людям; свои категории с одним названием складываются; без курса — отдельно', () => {
  const s = space();
  const put = (id: string, author: string, v: object) => (s.items[id] = { seq: 5, v: { currency: 'KZT', in: 'KZT', date: '2026-12-05', at: 1, ...v } as never, at: 1, author });
  put('tx:1', 'anna', { amount: 100, sum: 100, cat: { id: 'c-food', name: 'Groceries', emoji: 'x' } });
  put('tx:2', 'boris', { amount: 300, sum: 300, cat: { id: 'k1', name: 'Кот', emoji: '🐈', color: '#111' }, date: '2026-12-09' });
  put('tx:3', 'anna', { amount: 50, sum: 50, cat: { id: 'q9', name: 'кот ' } });
  put('tx:4', 'anna', { amount: 7, sum: undefined, in: undefined, currency: 'JPY' });
  put('tx:5', 'anna', { amount: 999, sum: 999, date: '2026-11-30' });
  s.items[LIM_TOTAL] = { seq: 6, v: { limit: 1000 }, at: 1 };
  s.edits = { [LIM + 'c-food']: { v: { limit: 90, cat: { id: 'c-food' } }, at: 2 } };
  const m = familyMonth(s, fin(), '2026-12');
  assert.deepEqual([m.total, m.limit, m.noRate], [450, 1000, ['JPY']]);
  assert.deepEqual(m.people, [{ id: 'boris', sum: 300 }, { id: 'anna', sum: 150 }]);
  assert.deepEqual(m.cats.slice(0, 2).map((c) => [c.key, c.sum, c.limit]), [['c-food', 100, 90], ['n:кот', 350, undefined]]);
  assert.equal(m.cats[0].name, emptyFinance().categories.find((c) => c.id === 'c-food')!.name, 'название — своё, а не чужое на другом языке');
  assert.deepEqual(m.txs.map((x) => x.id), ['tx:2', 'tx:1', 'tx:3', 'tx:4']);
});

test('лимит: правка видна сразу, уходит на сервер, чужая более поздняя побеждает', () => {
  let s = space();
  s = { ...s, edits: { [LIM_TOTAL]: { v: { limit: 500 }, at: 10 } } };
  assert.equal(familyMonth(s, fin(), '2026-12').limit, 500);
  const push = diffBudget(fin(), s, 'me', 11);
  assert.deepEqual(push.map((p) => [p.id, p.value]), [[LIM_TOTAL, { limit: 500 }]]);
  const later: Remote = { id: LIM_TOTAL, value: { limit: 700 }, updatedAt: 12, seq: 4, author: 'x', editor: 'x' };
  assert.equal(familyMonth(pullBudget(s, [later]), fin(), '2026-12').limit, 700);
  const earlier = pullBudget(s, [{ ...later, updatedAt: 9 }]);
  assert.equal(familyMonth(earlier, fin(), '2026-12').limit, 500);
  assert.equal(diffBudget(fin(), earlier, 'me', 13)[0].baseSeq, 4, 'своя более поздняя уходит поверх');
  const done = settle(earlier, diffBudget(fin(), earlier, 'me', 13), [{ id: LIM_TOTAL, ok: true, seq: 5 }], 'me');
  assert.deepEqual([done.edits, diffBudget(fin(), done, 'me', 14)], [{}, []]);
  // убрать лимит
  const off = { ...done, edits: { [LIM_TOTAL]: { v: null, at: 20 } } };
  assert.equal(familyMonth(off, fin(), '2026-12').limit, undefined);
  assert.equal(diffBudget(fin(), off, 'me', 21)[0].deleted, true);
});

test('новая трата помнит выбор по категории; после выхода отметок не остаётся', () => {
  const d = fin();
  d.transactions = [tx({ categoryId: 'c-food', family: SID }), tx({ categoryId: 'c-cafe', family: SID }), tx({ categoryId: 'c-cafe' })];
  assert.equal(familyDefault(d, [SID], 'c-food'), SID);
  assert.equal(familyDefault(d, [SID], 'c-cafe'), undefined);
  assert.equal(familyDefault(d, [], 'c-food'), undefined);
  assert.equal(familyDefault(d, [SID], undefined), undefined);
  assert.ok(unlinkBudget(d, SID, 9).transactions.every((x) => !('family' in x)));
  assert.equal(unlinkBudget(d, 'нет', 9), d);
});

test('ключ категории', () => {
  assert.deepEqual([catKey({ id: 'c-food', name: 'X' }), catKey({ id: 'abc', name: ' Кот ' }), catKey(null)], ['c-food', 'n:кот', 'none']);
});
