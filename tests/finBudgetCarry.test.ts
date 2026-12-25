// Перенос остатка бюджета: один лимит месяца для «Обзора», «Сегодня», виджета, предупреждений и шкалы траты
import { test } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/srcHooks.ts';

const { emptyFinance, limitOf, budgetMonth, budgetAlerts, carryPatch, normalizeFinance } = await import('../src/finance/model.ts');
const { todayMoney } = await import('../src/finance/todayMoney.ts');
const { financeWidget } = await import('../src/native/widgetCore.ts');
const { gaugeOf } = await import('../src/finance/ui/txMath.ts');
const { monthSummaryText } = await import('../src/finance/ai.ts');
const { computeProgress } = await import('../src/progress/model.ts');
const { mergeValues } = await import('../src/store/merge.ts');

type D = ReturnType<typeof emptyFinance>;
const TODAY = '2026-12-10';
let n = 0;
const tx = (date: string, amount: number, over: Record<string, unknown> = {}) =>
  ({ id: `t${++n}`, type: 'expense', amount, accountId: 'a1', categoryId: 'c-cafe', date, tags: [], createdAt: n, updatedAt: n, ...over }) as never;
const mk = (over: Partial<D['prefs']> = {}): D => {
  const d = emptyFinance();
  d.accounts = [{ id: 'a1', name: 'Карта', emoji: '💳', color: '#000', currency: 'KZT', initial: 0, order: 0, updatedAt: 1 }] as never;
  d.prefs = { ...d.prefs, mainCurrency: 'KZT', ...over };
  d.budgets = [
    { id: 'all', limit: 100000, createdAt: Date.parse('2026-08-05'), updatedAt: 1 },
    { id: 'cafe', categoryId: 'c-cafe', limit: 50000, createdAt: Date.parse('2026-08-05'), updatedAt: 1 },
  ];
  return d;
};
const cafe = (d: D) => d.budgets[1];

test('перенос выключен — обычный лимит, прошлые месяцы не влияют', () => {
  const d = mk();
  d.transactions = [tx('2026-11-05', 1000)];
  assert.deepEqual(budgetMonth(d, cafe(d), '2026-12', TODAY), { base: 50000, carry: 0, limit: 50000 });
});

test('не потратили — прибавляется, перерасход — вычитается, копится по месяцам', () => {
  const d = mk({ budgetCarry: { cafe: { from: '2026-10' } } });
  d.transactions = [tx('2026-10-31', 42000), tx('2026-11-01', 53000), tx('2026-09-30', 1)];
  assert.equal(limitOf(d, cafe(d), '2026-10', TODAY), 50000, 'в первый месяц переносить нечего');
  assert.deepEqual(budgetMonth(d, cafe(d), '2026-11', TODAY), { base: 50000, carry: 8000, limit: 58000 });
  assert.deepEqual(budgetMonth(d, cafe(d), '2026-12', TODAY), { base: 50000, carry: 5000, limit: 55000 });
  // дата вместо месяца — то же
  assert.equal(limitOf(d, cafe(d), '2026-12-31', TODAY), 55000);
  // общий бюджет без переноса не тронут
  assert.equal(limitOf(d, d.budgets[0], '2026-12', TODAY), 100000);
});

test('правка старой операции пересчитывает перенос', () => {
  const d = mk({ budgetCarry: { cafe: { from: '2026-11' } } });
  d.transactions = [tx('2026-11-05', 42000)];
  assert.equal(limitOf(d, cafe(d), '2026-12', TODAY), 58000);
  (d.transactions[0] as { amount: number }).amount = 52000;
  assert.equal(limitOf(d, cafe(d), '2026-12', TODAY), 48000);
});

test('граница года, пустой месяц и будущее', () => {
  const d = mk({ budgetCarry: { cafe: { from: '2026-11' }, all: { from: '2026-11' } } });
  d.transactions = [tx('2026-11-30', 40000), tx('2027-01-02', 10000, { categoryId: 'c-food' })];
  // в декабре не записали ничего — это перерыв в записях: декабрь ничего не добавляет
  assert.equal(limitOf(d, cafe(d), '2027-01', '2027-01-15'), 60000);
  // в январе были траты, но не на кафе — весь январский лимит переходит
  assert.equal(limitOf(d, cafe(d), '2027-02', '2027-02-01'), 110000);
  // будущий месяц: нынешний ещё не закончен, обещать его остаток рано
  assert.equal(limitOf(d, cafe(d), '2027-02', '2027-01-15'), 50000);
});

test('большой перерасход: лимит не меньше нуля', () => {
  const d = mk({ budgetCarry: { cafe: { from: '2026-11' } } });
  d.transactions = [tx('2026-11-05', 170000)];
  assert.deepEqual(budgetMonth(d, cafe(d), '2026-12', TODAY), { base: 50000, carry: -120000, limit: 0 });
  const g = gaugeOf(d, { type: 'expense', categoryId: 'c-cafe', date: TODAY, amountMain: 700 });
  assert.deepEqual([g?.limit, g?.left, g?.p1, g?.p2], [0, -700, 1, 0]);
});

test('новый лимит действует с этого месяца: прошлый перенос не пересчитывается по нему', () => {
  const d = mk({ budgetCarry: { cafe: { from: '2026-10' } } });
  d.transactions = [tx('2026-10-05', 40000), tx('2026-11-05', 40000)];
  assert.equal(limitOf(d, cafe(d), '2026-12', TODAY), 70000);
  d.prefs.budgetCarry = carryPatch(d.prefs.budgetCarry, cafe(d), true, 80000, '2026-12');
  cafe(d).limit = 80000;
  assert.deepEqual(budgetMonth(d, cafe(d), '2026-12', TODAY), { base: 80000, carry: 20000, limit: 100000 });
  // второй раз за месяц — тоже
  d.prefs.budgetCarry = carryPatch(d.prefs.budgetCarry, cafe(d), true, 60000, '2026-12');
  cafe(d).limit = 60000;
  assert.equal(limitOf(d, cafe(d), '2026-12', TODAY), 80000);
  assert.equal(budgetMonth(d, cafe(d), '2026-11', TODAY).base, 50000, 'в ноябре действовал прежний');
});

test('включить и выключить: считается с месяца включения, чужие бюджеты не трогаются', () => {
  const d = mk();
  let c = carryPatch(undefined, cafe(d), true, 50000, '2026-12');
  assert.deepEqual(c, { cafe: { from: '2026-12' } });
  // повторное сохранение без правки начало не сдвигает
  assert.equal(carryPatch(c, cafe(d), true, 50000, '2027-02'), c);
  c = carryPatch({ ...c, all: { from: '2026-10' } }, cafe(d), false, 50000, '2027-02');
  assert.deepEqual(c, { all: { from: '2026-10' } });
  assert.equal(carryPatch(undefined, cafe(d), false, 1, '2027-02'), undefined);
});

test('одно число везде: «Сегодня», виджет, шкала траты, предупреждение, разбор ИИ', () => {
  const d = mk({ budgetCarry: { cafe: { from: '2026-11' }, all: { from: '2026-11' } } });
  d.transactions = [tx('2026-11-05', 40000), tx('2026-12-03', 30000)];
  // общий: 100 000 + 60 000; кафе: 50 000 + 10 000
  const m = todayMoney(d, TODAY);
  assert.equal(m.budget?.limit, 160000);
  assert.equal(m.budget?.left, 130000);
  const w = financeWidget(d, TODAY)!;
  assert.equal(w.lim, 160000);
  assert.equal(w.p, 0.188);
  assert.equal(gaugeOf(d, { type: 'expense', categoryId: 'c-cafe', date: TODAY, amountMain: 0 })?.limit, 60000);
  assert.equal(gaugeOf(d, { type: 'expense', date: TODAY, amountMain: 0 })?.limit, 160000);
  assert.match(monthSummaryText(d, TODAY).replace(/\s/g, ' '), /Общий: 160 000 ₸ → 30 000 ₸/);
  // 80% — от лимита с переносом: 45 000 из 50 000 было бы 90%, из 60 000 — 75%, тихо
  assert.equal(budgetAlerts(d, tx(TODAY, 15000), TODAY).text, null);
  assert.match(budgetAlerts(d, tx(TODAY, 19000), TODAY).text ?? '', /потрачено 81% бюджета/);
  assert.equal(budgetAlerts(d, tx(TODAY, 25000), TODAY).text, 'Кафе и рестораны: потрачено 91% бюджета — осталось 5 000 ₸ на 22 дня (≈227 ₸ в день)'.replace(/(\d) (\d{3})/g, '$1\u00a0$2').replace(/ ₸/g, ' ₸'));
});

test('«бюджет соблюдён» в «Прогрессе» считает тот же лимит', () => {
  const d = mk({ budgetCarry: { cafe: { from: '2026-09' } } });
  d.budgets = [cafe(d)];
  d.transactions = [tx('2026-09-05', 30000), tx('2026-10-05', 65000), tx('2026-11-05', 52000)];
  // октябрь: 50+20=70 → 65 уложились; ноябрь: 50+5=55 → 52 уложились
  const src = { tasks: null, goals: null, finance: d, notes: null, docs: null, planner: null };
  assert.equal(computeProgress(src as never, TODAY).counters.budgetMonths, 3);
  d.prefs.budgetCarry = {};
  assert.equal(computeProgress(src as never, TODAY).counters.budgetMonths, 1);
});

test('старая версия приложения: перенос переживает чтение, правку лимита и слияние', () => {
  const d = mk({ budgetCarry: { cafe: { from: '2026-11', was: { '2026-11': 40000 } } } });
  assert.deepEqual(normalizeFinance(JSON.parse(JSON.stringify(d))).prefs.budgetCarry, d.prefs.budgetCarry);
  // 1.63 при правке лимита собирает бюджет заново — поле в самом бюджете пропало бы, в настройках остаётся
  const old = JSON.parse(JSON.stringify(d)) as D;
  old.budgets[1] = { id: 'cafe', categoryId: 'c-cafe', limit: 70000, createdAt: 1, updatedAt: Date.now() };
  const m = mergeValues('finance', d, old) as D;
  assert.equal(m.budgets.find((b) => b.id === 'cafe')?.limit, 70000);
  assert.deepEqual(m.prefs.budgetCarry, d.prefs.budgetCarry);
});
