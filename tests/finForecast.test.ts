// «Хватит ли до зарплаты»: остаток по дням до следующего поступления
import { test } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/srcHooks.ts';

const { emptyFinance } = await import('../src/finance/model.ts');
const { forecast, approx, usualPerDay } = await import('../src/finance/forecast.ts');
const { addDaysYmd } = await import('../src/utils/mapTasks.ts');

type D = ReturnType<typeof emptyFinance>;
type F = Extract<ReturnType<typeof forecast>, { ok: true }>;
const TODAY = '2026-12-10';
let n = 0;
const acc = (id: string, currency = 'KZT', initial = 0, over: Record<string, unknown> = {}) => ({ id, name: id, emoji: '💳', color: '#000', currency, initial, order: 0, updatedAt: 1, ...over });
const tx = (type: string, ago: number, amount: number, over: Record<string, unknown> = {}) =>
  ({ id: `t${++n}`, type, amount, accountId: 'a1', date: addDaysYmd(TODAY, -ago), tags: [], createdAt: n, updatedAt: n, ...over }) as never;
const sub = (id: string, amount: number, nextDate: string, over: Record<string, unknown> = {}) =>
  ({ id, name: id, amount, accountId: 'a1', period: 'month', every: 1, nextDate, active: true, remindDays: 1, updatedAt: 1, ...over }) as never;
/** счёт со 100 000 и тратами 1 000 в день последние 28 дней (28 000 уже вычтены) */
const mk = (daily = 1000, days = 28): D => {
  const d = emptyFinance();
  d.prefs.mainCurrency = 'KZT';
  d.accounts = [acc('a1', 'KZT', 100000 + daily * days)] as never;
  for (let i = 1; i <= days; i++) d.transactions.push(tx('expense', i, daily));
  return d;
};
const good = (d: D, skip?: Set<string>): F => {
  const f = forecast(d, TODAY, skip);
  assert.ok(f.ok, JSON.stringify(f));
  return f as F;
};

test('нет операций и меньше двух недель записей — прогноза нет, есть сколько ждать', () => {
  const d = emptyFinance();
  d.accounts = [acc('a1', 'KZT', 5000)] as never;
  assert.deepEqual(forecast(d, TODAY), { ok: false, need: 'days', days: 14 });
  assert.deepEqual(forecast(mk(1000, 10), TODAY), { ok: false, need: 'days', days: 4 });
  assert.equal(forecast(mk(1000, 14), TODAY).ok, true);
  // одни доходы: траты не выдумываем
  const inc = emptyFinance();
  inc.accounts = [acc('a1')] as never;
  inc.transactions = [tx('income', 30, 100000)];
  assert.equal((forecast(inc, TODAY) as { need: string }).need, 'days');
});

test('до зарплаты: остаток минус платежи и обычные траты, день зарплаты не входит', () => {
  const d = mk();
  d.subscriptions = [sub('Оклад', 300000, '2026-12-20', { income: true, categoryId: 'i-salary' }), sub('Аренда', 50000, '2026-12-15'), sub('После', 9999, '2026-12-20')];
  const f = good(d);
  assert.equal(f.start, 100000);
  assert.equal(f.perDay, 1000);
  assert.deepEqual(f.income, { id: 'Оклад', title: 'Оклад', date: '2026-12-20', salary: true });
  assert.equal(f.to, '2026-12-19');
  // 10 дней по 1000 (сегодня ещё не тратили) и аренда
  assert.equal(f.points.length, 10);
  assert.equal(f.left, 100000 - 10 * 1000 - 50000);
  assert.deepEqual(f.events.map((e) => [e.title, e.date, e.amount]), [['Аренда', '2026-12-15', -50000]]);
  assert.equal(f.gap, undefined);
});

test('не хватит: сколько и с какого дня', () => {
  const d = mk();
  d.subscriptions = [sub('Зарплата', 300000, '2026-12-25', { income: true }), sub('Кредит', 95000, '2026-12-14')];
  const f = good(d);
  assert.equal(f.income?.salary, true, 'по названию');
  // 14-го: 100 000 − 5 000 − 95 000 = 0; 15-го — минус
  assert.equal(f.points.find((p) => p.date === '2026-12-14')?.v, 0);
  assert.deepEqual(f.gap, { amount: 10000, date: '2026-12-15' });
  assert.equal(f.left, -10000);
});

test('нет регулярного дохода — до конца месяца, а в последние дни — до конца следующего', () => {
  const d = mk();
  assert.equal(good(d).to, '2026-12-31');
  assert.equal(good(d).income, undefined);
  const late = forecast(d, '2026-12-29') as F;
  assert.equal(late.ok, true);
  assert.equal(late.to, '2027-01-31');
  // годовая премия — не зарплата
  d.subscriptions = [sub('Премия', 300000, '2027-11-01', { income: true, period: 'year' })];
  assert.equal(good(d).to, '2026-12-31');
});

test('мелкое поступление не заменяет зарплату, но в расчёт входит', () => {
  const d = mk();
  d.subscriptions = [sub('Проценты', 2000, '2026-12-12', { income: true }), sub('Оклад', 300000, '2026-12-20', { income: true })];
  const f = good(d);
  assert.equal(f.income?.date, '2026-12-20');
  assert.equal(f.left, 100000 - 10000 + 2000);
});

test('доход сегодня: считаем его пришедшим и ждём следующий', () => {
  const d = mk();
  d.subscriptions = [sub('Зарплата', 300000, TODAY, { income: true })];
  const f = good(d);
  assert.equal(f.income?.date, '2027-01-10');
  assert.equal(f.points[0].v, 100000 + 300000 - 1000);
  // уже записан обычной операцией — второй раз не прибавляем
  d.transactions.push(tx('income', 0, 310000, { note: 'зарплата' }));
  const g = good(d);
  assert.equal(g.start, 410000);
  assert.equal(g.points[0].v, 409000);
  assert.equal(g.late.length, 0);
});

test('просроченное: платёж ждёт оплаты сегодня (один срок), поступление не считаем, но говорим о нём', () => {
  const d = mk();
  d.subscriptions = [sub('Интернет', 5000, '2026-11-12'), sub('Аванс', 100000, '2026-12-05', { income: true })];
  // Интернет: сроки 12.11 и 12.12; первый просрочен 28 дней
  const f = good(d);
  assert.deepEqual(f.events.map((e) => [e.title, e.date]), [['Интернет', TODAY], ['Интернет', '2026-12-12']]);
  assert.deepEqual(f.late.map((e) => [e.title, e.date]), [['Аванс', '2026-12-05']]);
  assert.equal(f.points[0].v, 100000 - 5000 - 1000);
  // забытая подписка: полгода не отмечали — не вешаем шесть платежей на сегодня
  d.subscriptions = [sub('Старая', 5000, '2026-06-09')];
  assert.equal(good(d).events.filter((e) => e.date === TODAY).length, 1);
  // записали руками три дня назад — платить второй раз не нужно
  d.subscriptions = [sub('Интернет', 5000, '2026-12-08')];
  d.transactions.push(tx('expense', 3, 5000, { note: 'Интернет' }));
  assert.equal(good(d).events.length, 0);
});

test('обычные траты: без регулярных платежей, крупная покупка не меняет медиану, перерыв в записях не считается', () => {
  const d = mk();
  d.accounts[0].initial += 500000;
  d.subscriptions = [sub('Аренда', 90000, '2026-12-28')];
  d.transactions.push(tx('expense', 20, 90000, { note: 'аренда' }), tx('expense', 9, 90000, { subscriptionId: 's' }), tx('expense', 5, 60000, { note: 'телевизор' }));
  assert.equal(good(d).perDay, 1000);
  // 4 недели записей, 4 недели тишины, ещё неделя записей: тишина не занижает траты
  const g = mk();
  for (let i = 57; i <= 63; i++) g.transactions.push(tx('expense', i, 1000));
  assert.equal(good(g).perDay, 1000);
  // записи были давно, потом тишина — верить нечему
  const list = [{ date: '2026-07-01', type: 'expense' as const, spend: 500 }];
  assert.deepEqual(usualPerDay(list, TODAY), { days: 14 });
});

test('сегодня уже потратили — остаётся только разница до обычного дня', () => {
  const d = mk();
  d.transactions.push(tx('expense', 0, 400));
  assert.equal(good(d).points[0].v, 100000 - 400 - 600);
  d.transactions.push(tx('expense', 0, 5000));
  assert.equal(good(d).points[0].v, 100000 - 5400);
});

test('разные валюты: по курсу; курса нет — прогноза нет', () => {
  const d = mk();
  d.accounts.push(acc('usd', 'USD', 100) as never);
  assert.deepEqual(forecast(d, TODAY), { ok: false, need: 'rates', cur: ['USD'] });
  d.prefs.rates = { USD: 500 };
  d.subscriptions = [sub('VPS', 10, '2026-12-15', { accountId: 'usd' })];
  const f = good(d);
  assert.equal(f.start, 150000);
  assert.equal(f.events[0].amount, -5000);
  // пустой счёт в валюте без курса прогнозу не мешает
  const e = mk();
  e.accounts.push(acc('eur', 'EUR', 0) as never);
  assert.equal(forecast(e, TODAY).ok, true);
});

test('копилки и архив не считаются; перевод в копилку на будущую дату — минус', () => {
  const d = mk();
  d.accounts.push(acc('pig', 'KZT', 700000) as never, acc('old', 'KZT', 999, { archived: true }) as never);
  assert.equal(good(d, new Set(['pig'])).start, 100000);
  assert.equal(good(d).start, 800000);
  d.transactions.push(tx('transfer', -3, 20000, { toAccountId: 'pig' }), tx('expense', -2, 7000, { note: 'Билеты' }));
  const f = good(d, new Set(['pig']));
  assert.equal(f.start, 100000, 'будущие операции ещё не случились');
  assert.deepEqual(f.events.map((e) => e.amount), [-7000, -20000]);
});

test('долг со сроком до конца прогноза — тоже платёж; чужие и просроченные долги — нет', () => {
  const d = mk();
  const debt = (id: string, kind: string, dueDate: string) => ({ id, kind, person: id, amount: 9000, currency: 'KZT', date: '2026-11-01', dueDate, payments: [{ id: 'p', date: '2026-11-05', amount: 1000 }], closed: false, updatedAt: 1 });
  d.debts = [debt('Айгуль', 'owe', '2026-12-20'), debt('Мне', 'lent', '2026-12-20'), debt('Старый', 'owe', '2026-10-01'), debt('Потом', 'owe', '2027-02-01')] as never;
  assert.deepEqual(good(d).events.map((e) => [e.title, e.amount]), [['Айгуль', -8000]]);
});

test('на счетах ноль или минус: остаток не указан — просим его, а не пугаем', () => {
  const d = mk();
  d.accounts[0].initial = 0;
  assert.deepEqual(forecast(d, TODAY), { ok: false, need: 'balance' });
});

test('граница года: зарплата 31-го и февраль', () => {
  const d = mk();
  d.subscriptions = [sub('Зарплата', 300000, '2026-12-31', { income: true, anchorDay: 31 })];
  assert.equal(good(d).to, '2026-12-30');
  d.transactions.forEach((t) => (t.date = addDaysYmd(t.date, 60)));
  const f = forecast(d, '2027-02-08') as F;
  assert.equal(f.ok, true);
  assert.equal(f.income?.date, '2027-02-28');
});

test('≈: три значащие цифры, без копеек', () => {
  assert.equal(approx(84321), 84300);
  assert.equal(approx(1617610), 1620000);
  assert.equal(approx(-12345.6), -12300);
  assert.equal(approx(84.6), 85);
  assert.equal(approx(0), 0);
});
