// Месяц в финансах со дня зарплаты: границы, бюджеты, перенос, виджет, прогноз — везде один и тот же месяц
import { test } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/srcHooks.ts';

const M = await import('../src/finance/model.ts');
const { todayMoney } = await import('../src/finance/todayMoney.ts');
const { financeWidget } = await import('../src/native/widgetCore.ts');
const { gaugeOf } = await import('../src/finance/ui/txMath.ts');
const { monthSummaryText } = await import('../src/finance/ai.ts');
const { computeProgress } = await import('../src/progress/model.ts');
const { mergeValues } = await import('../src/store/merge.ts');
const { addDaysYmd } = await import('../src/utils/mapTasks.ts');

type D = ReturnType<typeof M.emptyFinance>;
let n = 0;
const tx = (date: string, amount: number, over: Record<string, unknown> = {}) =>
  ({ id: `t${++n}`, type: 'expense', amount, accountId: 'a1', categoryId: 'c-cafe', date, tags: [], createdAt: n, updatedAt: n, ...over }) as never;
const mk = (monthDay: number | undefined, over: Partial<D['prefs']> = {}): D => {
  const d = M.emptyFinance();
  d.accounts = [{ id: 'a1', name: 'Карта', emoji: '💳', color: '#000', currency: 'KZT', initial: 500000, order: 0, updatedAt: 1 }] as never;
  d.prefs = { ...d.prefs, mainCurrency: 'KZT', ...(monthDay ? { monthDay } : {}), ...over };
  d.budgets = [{ id: 'all', limit: 100000, createdAt: Date.parse('2026-08-05'), updatedAt: 1 }];
  return d;
};
const range = (ymd: string, day: number) => [M.monthStart(ymd, day), M.monthEnd(ymd, day)];

test('с 1-го числа — обычный месяц, как раньше', () => {
  assert.deepEqual(range('2026-12-10', 1), ['2026-12-01', '2026-12-31']);
  assert.deepEqual([M.monthStart('2028-02-29'), M.monthEnd('2028-02-29')], ['2028-02-01', '2028-02-29']);
  assert.equal(M.monthKey('2026-12-10'), '2026-12');
  for (const bad of [undefined, 0, 1, -3, 32, NaN, 'x']) assert.equal(M.monthDayOf({ prefs: { monthDay: bad } } as never), 1);
});

test('с 25-го: границы, соседние месяцы, смена года', () => {
  assert.deepEqual(range('2026-12-24', 25), ['2026-11-25', '2026-12-24']);
  assert.deepEqual(range('2026-12-25', 25), ['2026-12-25', '2027-01-24']);
  assert.deepEqual(range('2027-01-01', 25), ['2026-12-25', '2027-01-24']);
  assert.equal(M.monthKey('2027-01-24', 25), '2026-12');
  assert.equal(M.monthKey('2026-12', 25), '2026-12', 'готовый ключ не сдвигается');
  assert.equal(M.shiftMonth('2027-01-10', 1, 25), '2027-01-25');
  assert.equal(M.shiftMonth('2027-01-10', -1, 25), '2026-11-25');
});

test('29–31: в коротком месяце начало — последний день', () => {
  assert.deepEqual(range('2027-02-27', 31), ['2027-01-31', '2027-02-27']);
  assert.deepEqual(range('2027-02-28', 31), ['2027-02-28', '2027-03-30']);
  assert.deepEqual(range('2028-02-29', 30), ['2028-02-29', '2028-03-29']);
  assert.equal(M.shiftMonth('2027-02-28', 1, 31), '2027-03-31');
});

test('любой день попадает ровно в один месяц: без дыр и нахлёстов за два года при любом начале', () => {
  for (let day = 1; day <= 31; day++) {
    let from = M.monthStart('2027-01-01', day);
    for (let i = 0; i < 26; i++) {
      const end = M.monthEnd(from, day);
      const next = addDaysYmd(end, 1);
      assert.equal(M.monthStart(from, day), from);
      assert.equal(M.monthStart(end, day), from, `${day}: конец ${end}`);
      assert.equal(M.monthStart(next, day), next, `${day}: начало ${next}`);
      assert.equal(M.shiftMonth(from, 1, day), next);
      assert.equal(M.shiftMonth(next, -1, day), from);
      assert.notEqual(M.monthKey(next, day), M.monthKey(from, day));
      from = next;
    }
  }
});

test('подписи: название месяца или даты, столбик — по большей части месяца', () => {
  assert.equal(M.monthLabel('2026-12-10'), M.monthTitle('2026-12-10'));
  assert.match(M.monthLabel('2026-12-26', 25), /^25 дек.* — 24 янв/);
  assert.equal(M.monthShort('2026-12-26', 25), 'янв');
  assert.equal(M.monthShort('2026-12-06', 5), 'дек');
  assert.match(M.rangeLabel('month', M.periodRange('month', '2026-12-26', 25)), /^25 дек.* — 24 янв/);
  assert.equal(M.rangeLabel('month', M.periodRange('month', '2026-12-26')), M.monthTitle('2026-12-26'));
  assert.equal(M.shiftAnchor('month', '2026-12-26', -1, 25), '2026-11-25');
});

test('траты до зарплаты — прошлый месяц: «Сегодня», виджет, шкала траты и разбор ИИ согласны', () => {
  const d = mk(25);
  d.transactions = [tx('2026-12-24', 90000), tx('2026-12-25', 3000), tx('2026-12-28', 2000)];
  const today = '2026-12-28';
  const m = todayMoney(d, today);
  assert.equal(m.expense, 5000);
  assert.equal(m.budget!.left, 95000);
  assert.equal(M.daysLeft(today, 25), 28, '28 декабря … 24 января');
  assert.equal(m.budget!.perDay, Math.round((95000 / 28) * 100) / 100);
  const w = financeWidget(d, today)!;
  assert.deepEqual([w.mo, w.ms, w.me, w.m], [5000, '2026-12-25', '2027-01-24', '2026-12']);
  const g = gaugeOf(d, { type: 'expense', date: today, amountMain: 1000 })!;
  assert.deepEqual([g.spent, g.left], [5000, 94000]);
  assert.equal(gaugeOf(d, { type: 'expense', date: '2026-12-20', amountMain: 0 })!.spent, 90000);
  assert.match(monthSummaryText(d, today), /с 2026-12-25.*по 2027-01-24/);
  const plain = financeWidget({ ...d, prefs: { ...d.prefs, monthDay: undefined } }, today)!;
  assert.deepEqual([plain.mo, 'ms' in plain, 'me' in plain], [95000, false, false]);
});

test('предупреждение о бюджете — один раз за месяц от зарплаты', () => {
  const d = mk(25);
  d.transactions = [tx('2026-12-24', 85000)];
  const a = M.budgetAlerts(d, tx('2026-12-25', 1000), '2026-12-25');
  assert.equal(a.text, null, 'в новом месяце потрачено только 1000');
  const b = M.budgetAlerts(d, tx('2026-12-24', 1000), '2026-12-24');
  assert.match(b.text!, /86%.*на 1 день/);
  assert.deepEqual(b.warned, { all: '2026-11' });
  d.prefs.budgetWarned = b.warned;
  assert.equal(M.budgetAlerts(d, tx('2026-12-24', 1000), '2026-12-24').text, null);
});

test('перенос остатка считается по месяцам от зарплаты', () => {
  const d = mk(25, { budgetCarry: { all: { from: '2026-10' } } });
  d.transactions = [tx('2026-11-24', 40000), tx('2026-11-25', 70000), tx('2026-12-24', 10000), tx('2026-12-26', 500)];
  // 25 окт – 24 ноя: осталось 60 000; 25 ноя – 24 дек: осталось 20 000
  assert.equal(M.limitOf(d, d.budgets[0], '2026-12-24', '2026-12-28'), 160000);
  assert.deepEqual(M.budgetMonth(d, d.budgets[0], '2026-12-28', '2026-12-28'), { base: 100000, carry: 80000, limit: 180000 });
  assert.equal(M.limitOf(d, d.budgets[0], '2027-01-25', '2026-12-28'), 100000, 'будущий месяц — без переноса');
});

test('«Прогресс»: соблюдённый бюджет — только за закончившийся месяц', () => {
  const f = mk(25);
  f.transactions = [tx('2026-12-20', 50000), tx('2026-12-26', 1000)];
  const src = (today: string) => computeProgress({ finance: f } as never, today);
  const xp = (r: unknown) => JSON.stringify(r).match(/"budgetMonths":(\d+)/)?.[1];
  assert.equal(xp(src('2026-12-24')), '0');
  assert.equal(xp(src('2026-12-28')), '1');
});

test('число сохраняется при чтении и слиянии с другим устройством', () => {
  assert.equal(M.normalizeFinance(mk(25)).prefs.monthDay, 25);
  // на втором устройстве позже поменяли другую настройку — выбранное число остаётся
  const mine = { ...mk(25), gone: { 'set:prefs.monthDay': 20 } };
  mine.prefs.updatedAt = 20;
  const other = { ...mk(undefined), gone: { 'set:prefs.lastAccountId': 30 } };
  other.prefs = { ...other.prefs, lastAccountId: 'a1', updatedAt: 30 };
  for (const r of [mergeValues('finance', mine, other), mergeValues('finance', other, mine)] as D[]) assert.deepEqual([r.prefs.monthDay, r.prefs.lastAccountId], [25, 'a1']);
});
