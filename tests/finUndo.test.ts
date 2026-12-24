// «Вернуть» после удаления счёта, категории и платежа: всё, что задело удаление, возвращается как было
import { test } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/srcHooks.ts';

const { emptyFinance, detachTransfers, balances } = await import('../src/finance/model.ts');
const { revert } = await import('../src/finance/undo.ts');
const { mergeValues } = await import('../src/store/merge.ts');
type D = ReturnType<typeof emptyFinance>;

const acc = (id: string, initial = 0) => ({ id, name: id, emoji: '💳', color: '#000', currency: 'KZT', initial, order: 0, updatedAt: 1 });
const base = (): D => {
  const d = emptyFinance();
  d.accounts = [acc('a1', 1000), acc('a2', 500)] as never;
  d.transactions = [
    { id: 't1', type: 'expense', amount: 100, accountId: 'a1', categoryId: 'c-cafe', date: '2026-12-01', tags: [], createdAt: 1, updatedAt: 1 },
    { id: 't2', type: 'transfer', amount: 200, accountId: 'a1', toAccountId: 'a2', date: '2026-12-02', tags: [], createdAt: 2, updatedAt: 1 },
    { id: 't3', type: 'expense', amount: 50, accountId: 'a2', date: '2026-12-03', tags: [], createdAt: 3, updatedAt: 1 },
  ] as never;
  d.subscriptions = [{ id: 's1', name: 'Netflix', amount: 10, accountId: 'a1', period: 'month', every: 1, nextDate: '2026-12-30', active: true, remindDays: 1, updatedAt: 1 }] as never;
  return d;
};
const dropAccount = (src: D, id: string, now: number): D => {
  const d = structuredClone(src);
  d.accounts = d.accounts.filter((a) => a.id !== id);
  d.transactions = detachTransfers(d.transactions, id, new Set(d.accounts.map((a) => a.id)), now).filter((t) => t.accountId !== id);
  d.subscriptions = d.subscriptions.filter((s) => s.accountId !== id);
  d.gone = { [id]: now, t1: now, s1: now };
  return d;
};
const byId = <T extends { id: string }>(l: T[]) => [...l].sort((a, b) => (a.id < b.id ? -1 : 1)).map((x) => ({ ...x, updatedAt: 0 }));

test('удалили счёт и вернули: операции, перевод, платёж и остатки прежние', () => {
  const before = base();
  const after = dropAccount(before, 'a1', 100);
  assert.equal(after.transactions.find((t) => t.id === 't2')!.type, 'income');
  const d = structuredClone(after);
  revert(d, before, after, 200);
  assert.deepEqual(byId(d.transactions), byId(before.transactions));
  assert.deepEqual(byId(d.accounts), byId(before.accounts));
  assert.deepEqual(byId(d.subscriptions), byId(before.subscriptions));
  assert.deepEqual([...balances(d)].sort(), [...balances(before)].sort());
  assert.deepEqual(d.gone, {});
  assert.equal(d.transactions.find((t) => t.id === 't3')!.updatedAt, 1, 'нетронутое остаётся со своим временем');
});

test('вернули после синхронизации: удаление с другого устройства не побеждает', () => {
  const before = base();
  const after = dropAccount(before, 'a1', 100);
  const d = structuredClone(after);
  revert(d, before, after, 200);
  // на сервере лежит версия с удалением
  const merged = mergeValues('finance', d, after) as D;
  assert.deepEqual(merged.accounts.map((a) => a.id).sort(), ['a1', 'a2']);
  assert.deepEqual(merged.transactions.map((t) => t.id).sort(), ['t1', 't2', 't3']);
});

test('правки после удаления отмена не затирает', () => {
  const before = base();
  const after = dropAccount(before, 'a1', 100);
  const d = structuredClone(after);
  const t2 = d.transactions.find((t) => t.id === 't2')!;
  t2.amount = 999;
  t2.updatedAt = 150;
  d.transactions.push({ id: 't4', type: 'expense', amount: 5, accountId: 'a2', date: '2026-12-04', tags: [], createdAt: 9, updatedAt: 160 } as never);
  revert(d, before, after, 200);
  assert.equal(d.transactions.find((t) => t.id === 't2')!.amount, 999);
  assert.ok(d.transactions.some((t) => t.id === 't4'), 'новая трата на месте');
});

test('действие, которое добавило запись: отмена её убирает', () => {
  const before = base();
  const after = structuredClone(before);
  after.transactions.push({ id: 'new', type: 'income', amount: 70, accountId: 'a1', date: '2026-12-05', tags: [], createdAt: 100, updatedAt: 100 } as never);
  const d = structuredClone(after);
  revert(d, before, after, 200);
  assert.ok(!d.transactions.some((t) => t.id === 'new'));
  assert.equal(d.gone?.new, 200);
});

test('запись на диск обновила отметки времени (blobSync) — отмена всё равно возвращает всё', () => {
  const before = base();
  const after = dropAccount(before, 'a1', 100);
  const d = structuredClone(after);
  d.transactions.find((t) => t.id === 't2')!.updatedAt = 350;
  revert(d, before, after, 400);
  assert.deepEqual(byId(d.transactions), byId(before.transactions));
});
