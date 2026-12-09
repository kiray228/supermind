// Волна 1, финансы: предупреждение «потрачено 80% бюджета» и поиск подписок в расходах
import { test } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/srcHooks.ts';

const { emptyFinance, budgetAlerts, budgetWarnText } = await import('../src/finance/model.ts');
const { detectSubscriptions, subKey } = await import('../src/finance/subsDetect.ts');

type D = ReturnType<typeof emptyFinance>;
let n = 0;
const tx = (date: string, amount: number, note: string, over: Record<string, unknown> = {}) =>
  ({ id: `t${++n}`, type: 'expense', amount, accountId: 'acc', date, note, tags: [], createdAt: n, updatedAt: n, ...over }) as never;
const mk = (): D => {
  const d = emptyFinance();
  d.accounts = [{ id: 'acc', name: 'Карта', emoji: '💳', color: '#000', currency: d.prefs.mainCurrency, initial: 0, order: 0, updatedAt: 1 }] as never;
  return d;
};
const cafe = (d: D) => d.categories.find((c) => c.kind === 'expense')!.id;

// ---------- 80% бюджета ----------

test('текст предупреждения: процент, остаток и «в день»', () => {
  // 10 дек, до конца месяца 22 дня (включая сегодня): осталось 18 000 → 818 в день
  const s = budgetWarnText('Кафе', 82000, 100000, '2026-12-10', '2026-12', 'KZT');
  assert.match(s, /Кафе: потрачено 82% бюджета/);
  assert.match(s, /осталось/);
  assert.match(s, /22 дня|22 дней/);
  assert.match(s, /818/);
  // прошлый месяц — без «в день»
  const past = budgetWarnText(null, 82000, 100000, '2026-12-10', '2026-11', 'KZT');
  assert.doesNotMatch(past, /в день/);
});

test('80%: один раз за месяц, затем превышение', () => {
  const d = mk();
  const c = cafe(d);
  d.budgets = [{ id: 'b1', categoryId: c, limit: 10000, updatedAt: 1 }] as never;
  d.transactions.push(tx('2026-12-02', 5000, 'a', { categoryId: c }));
  const today = '2026-12-10';
  // 5000 → 8200: переход через 80%
  const t1 = tx('2026-12-10', 3200, 'b', { categoryId: c });
  const a1 = budgetAlerts(d, t1, today);
  assert.match(a1.text ?? '', /потрачено 82%/);
  assert.equal(a1.warned?.b1, '2026-12');
  // запомнили → следующая трата внутри «warn» молчит
  d.prefs.budgetWarned = a1.warned;
  d.transactions.push(t1);
  const a2 = budgetAlerts(d, tx('2026-12-11', 500, 'c', { categoryId: c }), today);
  assert.equal(a2.text, null);
  // превышение предупреждается всё равно
  const a3 = budgetAlerts(d, tx('2026-12-11', 3000, 'd', { categoryId: c }), today);
  assert.match(a3.text ?? '', /превышен/);
  // следующий месяц — снова один раз
  d.transactions.length = 0;
  d.transactions.push(tx('2027-01-02', 5000, 'e', { categoryId: c }));
  const a4 = budgetAlerts(d, tx('2027-01-03', 3500, 'f', { categoryId: c }), '2027-01-03');
  assert.match(a4.text ?? '', /потрачено 85%/);
});

test('80%: общий бюджет и прыжок сразу за лимит', () => {
  const d = mk();
  d.budgets = [{ id: 'bt', limit: 10000, updatedAt: 1 }] as never;
  const a = budgetAlerts(d, tx('2026-12-10', 8500, 'x'), '2026-12-10');
  assert.match(a.text ?? '', /потрачено 85%/);
  const j = budgetAlerts(d, tx('2026-12-10', 12000, 'x'), '2026-12-10');
  assert.match(j.text ?? '', /превышен/);
  assert.doesNotMatch(j.text ?? '', /потрачено/);
  // до 80% тихо
  assert.equal(budgetAlerts(d, tx('2026-12-10', 7000, 'x'), '2026-12-10').text, null);
});

// ---------- подписки ----------

const today = '2026-12-10';

test('нормализация описаний из банка', () => {
  assert.equal(subKey('KASPI*NETFLIX.COM 12345'), 'netflix');
  assert.equal(subKey('Оплата: YANDEX PLUS'), 'yandex plus');
  assert.equal(subKey('к'), '');
  assert.equal(subKey('12345'), '');
});

test('месячная подписка с плавающей датой и грязными описаниями', () => {
  const d = mk();
  d.transactions.push(tx('2026-09-28', 4990, 'KASPI*NETFLIX.COM 1111'), tx('2026-10-29', 4990, 'Оплата: Netflix.com 2222'), tx('2026-11-27', 4990, 'NETFLIX'), tx('2026-11-20', 15000, 'Магнум'));
  const r = detectSubscriptions(d, today);
  assert.equal(r.length, 1);
  assert.equal(r[0].name, 'Netflix');
  assert.equal(r[0].period, 'month');
  assert.equal(r[0].count, 3);
  assert.equal(r[0].amount, 4990);
  assert.equal(r[0].nextDate, '2026-12-27');
});

test('цена чуть менялась (±10%) — всё ещё подписка', () => {
  const d = mk();
  d.transactions.push(tx('2026-09-05', 2000, 'Spotify'), tx('2026-10-05', 2100, 'Spotify'), tx('2026-11-05', 2150, 'Spotify'));
  assert.equal(detectSubscriptions(d, today).length, 1);
  const d2 = mk();
  d2.transactions.push(tx('2026-09-05', 2000, 'Spotify'), tx('2026-10-05', 3000, 'Spotify'), tx('2026-11-05', 4500, 'Spotify'));
  assert.equal(detectSubscriptions(d2, today).length, 0);
});

test('годовая подписка', () => {
  const d = mk();
  d.transactions.push(tx('2025-03-14', 36000, 'Domain Registrar'), tx('2026-03-15', 36000, 'Domain Registrar'));
  const r = detectSubscriptions(d, today);
  assert.equal(r.length, 1);
  assert.equal(r[0].period, 'year');
  assert.equal(r[0].nextDate, '2027-03-15');
});

test('две оплаты: только свежие и с почти равной суммой', () => {
  const d = mk();
  d.transactions.push(tx('2026-10-12', 1990, 'iCloud'), tx('2026-11-12', 1990, 'iCloud'));
  assert.equal(detectSubscriptions(d, today).length, 1);
  const old = mk();
  old.transactions.push(tx('2026-06-12', 1990, 'iCloud'), tx('2026-07-12', 1990, 'iCloud'));
  assert.equal(detectSubscriptions(old, today).length, 0);
  const diff = mk();
  diff.transactions.push(tx('2026-10-12', 1990, 'iCloud'), tx('2026-11-12', 2100, 'iCloud'));
  assert.equal(detectSubscriptions(diff, today).length, 0);
});

test('отменённая (давно не платили) не предлагается', () => {
  const d = mk();
  d.transactions.push(tx('2026-05-05', 990, 'Okko'), tx('2026-06-05', 990, 'Okko'), tx('2026-07-05', 990, 'Okko'));
  assert.equal(detectSubscriptions(d, today).length, 0);
});

test('частые покупки в одном магазине не подписка', () => {
  const d = mk();
  const days = ['2026-09-03', '2026-09-10', '2026-09-17', '2026-10-01', '2026-10-02', '2026-10-15', '2026-11-04', '2026-11-11', '2026-11-30', '2026-12-05'];
  days.forEach((x, i) => d.transactions.push(tx(x, 1500 + i * 700, 'Магнум')));
  assert.equal(detectSubscriptions(d, today).length, 0);
  // даже если сумма совпала
  const e = mk();
  ['2026-10-01', '2026-10-04', '2026-10-09', '2026-10-31', '2026-11-03', '2026-11-08', '2026-11-30'].forEach((x) => e.transactions.push(tx(x, 3000, 'Магнум')));
  assert.equal(detectSubscriptions(e, today).length, 0);
});

test('уже добавленная и отклонённая не предлагаются', () => {
  const d = mk();
  d.transactions.push(tx('2026-09-28', 4990, 'NETFLIX'), tx('2026-10-28', 4990, 'NETFLIX'), tx('2026-11-27', 4990, 'NETFLIX'));
  assert.equal(detectSubscriptions(d, today).length, 1);
  d.subscriptions = [{ id: 's', name: 'Netflix Premium', amount: 4990, accountId: 'acc', period: 'month', every: 1, nextDate: '2026-12-27', active: true, remindDays: 1, updatedAt: 1 }] as never;
  assert.equal(detectSubscriptions(d, today).length, 0);
  d.subscriptions = [];
  d.prefs.subsDismissed = ['netflix'];
  assert.equal(detectSubscriptions(d, today).length, 0);
});

test('операции самих подписок и переводы не считаются', () => {
  const d = mk();
  d.transactions.push(tx('2026-09-28', 4990, 'NETFLIX', { subscriptionId: 's' }), tx('2026-10-28', 4990, 'NETFLIX', { subscriptionId: 's' }), tx('2026-11-27', 4990, 'NETFLIX', { type: 'income' }));
  assert.equal(detectSubscriptions(d, today).length, 0);
});

test('категория берётся из операций, сортировка по годовой стоимости', () => {
  const d = mk();
  const c = cafe(d);
  d.transactions.push(tx('2026-09-01', 500, 'Dropbox', { categoryId: c }), tx('2026-10-01', 500, 'Dropbox', { categoryId: c }), tx('2026-11-01', 500, 'Dropbox', { categoryId: c }));
  d.transactions.push(tx('2026-09-02', 9000, 'Gym Club'), tx('2026-10-02', 9000, 'Gym Club'), tx('2026-11-02', 9000, 'Gym Club'));
  const r = detectSubscriptions(d, today);
  assert.deepEqual(r.map((x) => x.name), ['Gym Club', 'Dropbox']);
  assert.equal(r[1].categoryId, c);
});
