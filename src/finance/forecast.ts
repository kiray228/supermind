/**
 * «Хватит ли до зарплаты»: остаток по дням до следующего поступления. Чистый расчёт, без хранилищ (tests/finForecast.test.ts).
 *
 * Остаток сегодня → регулярные платежи и поступления, операции на будущие даты, долги со сроком → обычные траты в день.
 * Обычные траты — медиана по неделям: одна крупная покупка не делает прогноз мрачным. Мало данных — прогноза нет, есть причина.
 */
import { addDaysYmd } from '../utils/mapTasks';
import { subKey } from './subsDetect';
import {
  accountMap,
  daysBetweenYmd,
  debtLeft,
  monthEnd,
  monthDayOf,
  shiftMonth,
  r2,
  toMain,
  upcomingPayments,
  type Account,
  type FinanceData,
  type Subscription,
  type Transaction,
} from './model';
import { t as tr } from '../i18n/index';

/** Прогноз — только после двух недель записей */
export const FORECAST_MIN_DAYS = 14;
/** Сколько последних недель смотреть: 8 недель — «последние 60 дней» целыми неделями */
const WEEKS = 8;
/** Следующее поступление дальше — это не зарплата (годовая премия, проценты): считаем до конца месяца */
const FAR_INCOME = 62;
/** До конца месяца осталось меньше — смотрим до конца следующего */
const SHORT_MONTH = 5;
/** Просроченный платёж старше — скорее всего, его просто не отмечают */
const OLD_OVERDUE = 31;

export interface ForecastEvent {
  id: string;
  date: string;
  title: string;
  /** в основной валюте, со знаком: платёж — минус, поступление — плюс */
  amount: number;
  kind: 'sub' | 'debt' | 'tx';
}

export interface Forecast {
  ok: true;
  /** остаток сейчас: счета без архива и копилок, без операций на будущие даты */
  start: number;
  /** последний день прогноза (канун поступления или конец месяца) */
  to: string;
  /** до какого поступления считаем; нет — регулярного дохода нет, прогноз до конца месяца */
  income?: { id: string; title: string; date: string; salary: boolean };
  /** обычные траты в день (без регулярных платежей) */
  perDay: number;
  events: ForecastEvent[];
  /** остаток на конец каждого дня, с сегодняшнего */
  points: { date: string; v: number }[];
  /** остаток на конец прогноза */
  left: number;
  /** не хватит: сколько и с какого дня остаток ниже нуля */
  gap?: { amount: number; date: string };
  /** поступления, срок которых прошёл, а «Получено» не нажато, — в расчёт не вошли */
  late: ForecastEvent[];
}

/** Чего не хватает для прогноза: дней записей, остатка на счетах или курса валют */
export type NoForecast = { ok: false; need: 'days'; days: number } | { ok: false; need: 'balance' } | { ok: false; need: 'rates'; cur: string[] };

const norm = (s?: string) => (s ?? '').trim().toLowerCase();

/** Операция — регулярный платёж: записана кнопкой «Оплачено» или руками с тем же названием */
function regularTest(subs: Subscription[]): (t: Transaction) => boolean {
  const names = new Set(subs.filter((s) => !s.income).map((s) => norm(s.name)).filter(Boolean));
  const keys = new Set(subs.filter((s) => !s.income).map((s) => subKey(s.name)).filter(Boolean));
  return (t) => !!t.subscriptionId || (!!t.note && (names.has(norm(t.note)) || (keys.size > 0 && keys.has(subKey(t.note)))));
}

const median = (list: number[]) => {
  const a = [...list].sort((x, y) => x - y);
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
};

/** Округление для «≈»: три значащие цифры, без копеек: 84 321 → 84 300 */
export function approx(x: number): number {
  const a = Math.abs(x);
  if (a < 1000) return Math.round(x);
  const step = 10 ** (Math.floor(Math.log10(a)) - 2);
  return Math.round(x / step) * step;
}

/**
 * Обычные траты в день: недели назад от вчерашнего дня, медиана их сумм / 7.
 * Неделя, в которую вообще ничего не записывали, не считается: это перерыв в записях, а не жизнь без трат.
 * null — записей меньше двух недель (days — через сколько дней наберётся)
 */
export function usualPerDay(list: { date: string; type: Transaction['type']; spend: number }[], today: string): { perDay: number } | { days: number } {
  let first = today;
  for (const t of list) if (t.date < first) first = t.date;
  const age = daysBetweenYmd(first, today);
  if (!list.some((t) => t.type === 'expense' && t.date < today) || age < FORECAST_MIN_DAYS) return { days: Math.max(1, FORECAST_MIN_DAYS - age) };
  const n = Math.min(WEEKS, Math.floor(age / 7));
  const sum = Array<number>(n).fill(0);
  const used = Array<boolean>(n).fill(false);
  const from = addDaysYmd(today, -7 * n);
  for (const t of list) {
    if (t.date < from || t.date >= today) continue;
    const w = Math.floor((daysBetweenYmd(t.date, today) - 1) / 7);
    used[w] = true;
    sum[w] += t.spend;
  }
  const weeks = sum.filter((_, i) => used[i]);
  // записывали меньше двух недель из последних восьми — среднему верить рано
  if (weeks.length < 2) return { days: 7 * (2 - weeks.length) };
  return { perDay: r2(median(weeks) / 7) };
}

/**
 * Регулярный платёж уже записан обычной операцией (без кнопки «Оплачено»), не раньше чем за 5 дней до срока:
 * то же название либо, если операция без названия, та же категория и сумма. Одна операция закрывает один срок (taken)
 */
function recorded(d: FinanceData, s: Subscription, date: string, today: string, taken: Set<string>): boolean {
  const from = addDaysYmd(date, -5);
  const type = s.income ? 'income' : 'expense';
  const near = (t: Transaction, tol: number) => Math.abs(t.amount - s.amount) <= s.amount * tol;
  const hit = d.transactions.find(
    (t) =>
      t.type === type &&
      !t.subscriptionId &&
      t.date >= from &&
      t.date <= today &&
      !taken.has(t.id) &&
      (t.note ? norm(t.note) === norm(s.name) && near(t, 0.5) : !!s.categoryId && t.categoryId === s.categoryId && near(t, 0.02)),
  );
  if (hit) taken.add(hit.id);
  return !!hit;
}

/** skip — счета-копилки целей: отложенное не тратят */
export function forecast(d: FinanceData, today: string, skip: ReadonlySet<string> = new Set()): Forecast | NoForecast {
  const accs = accountMap(d);
  const main = d.prefs.mainCurrency;
  const mine = new Map<string, Account>(d.accounts.filter((a) => !a.archived && !skip.has(a.id)).map((a) => [a.id, a]));
  const missing = new Set<string>();
  const conv = (v: number, cur: string) => {
    if (!v) return 0;
    const m = toMain(v, cur, d.prefs);
    if (m === null) missing.add(cur);
    return m ?? 0;
  };
  /** как операция меняет общий остаток своих счетов (перевод между ними — ноль, в копилку — минус) */
  const effect = (t: Transaction) => {
    let v = 0;
    const a = mine.get(t.accountId);
    if (a) v += conv(t.type === 'income' ? t.amount : -t.amount, a.currency);
    const to = t.type === 'transfer' && t.toAccountId ? mine.get(t.toAccountId) : undefined;
    if (to) v += conv(t.toAmount ?? t.amount, to.currency);
    return v;
  };

  // остаток сейчас: по счетам в их валютах, затем в основную — курс нужен, только если на счёте что-то есть
  const bal = new Map<string, number>([...mine.values()].map((a) => [a.id, a.initial]));
  const add = (id: string | undefined, v: number) => id && bal.has(id) && bal.set(id, bal.get(id)! + v);
  const future: Transaction[] = [];
  const past: { date: string; type: Transaction['type']; spend: number }[] = [];
  const regular = regularTest(d.subscriptions);
  let spentToday = 0;
  for (const t of d.transactions) {
    if (t.date > today) {
      future.push(t);
      continue;
    }
    add(t.accountId, t.type === 'income' ? t.amount : -t.amount);
    if (t.type === 'transfer') add(t.toAccountId, t.toAmount ?? t.amount);
    const spend = t.type === 'expense' && (mine.has(t.accountId) || !accs.has(t.accountId)) && !regular(t) ? -effect(t) : 0;
    if (t.date === today) spentToday += spend;
    past.push({ date: t.date, type: t.type, spend });
  }

  const usual = usualPerDay(past, today);
  if ('days' in usual) return { ok: false, need: 'days', days: usual.days };
  let start = 0;
  for (const [id, v] of bal) start += conv(r2(v), mine.get(id)!.currency);
  start = r2(start);

  // регулярные платежи и доходы, кроме уже записанных; до какого дохода считать
  const subs = new Map(d.subscriptions.map((s) => [s.id, s]));
  const taken = new Set<string>();
  const regulars = upcomingPayments(d, addDaysYmd(today, -OLD_OVERDUE), addDaysYmd(today, FAR_INCOME)).filter((p) => {
    const s = subs.get(p.subscriptionId);
    return !!s && !skip.has(s.accountId) && !accs.get(s.accountId)?.archived && !recorded(d, s, p.date, today, taken);
  });
  const incomes = regulars.filter((p) => p.income && p.date > today).map((p) => ({ p, v: conv(p.amount, p.currency) }));
  const top = Math.max(0, ...incomes.map((x) => x.v));
  // мелкое поступление (кэшбэк, проценты) не «зарплата»: оно войдёт в расчёт, но ждём главное
  const next = incomes.find((x) => x.v > 0 && x.v >= top * 0.25)?.p;
  const md = monthDayOf(d);
  const eom = monthEnd(today, md);
  const to = next ? addDaysYmd(next.date, -1) : daysBetweenYmd(today, eom) >= SHORT_MONTH ? eom : monthEnd(shiftMonth(today, 1, md), md);

  // что известно заранее
  const events: ForecastEvent[] = [];
  const due = new Map<string, ForecastEvent>();
  const lateBySub = new Map<string, ForecastEvent>();
  for (const p of regulars) {
    if (p.date > to) continue;
    const e: ForecastEvent = { id: p.id, date: p.date, title: p.title, amount: r2(conv(p.income ? p.amount : -p.amount, p.currency)), kind: 'sub' };
    if (p.date > today || (p.income && p.date === today)) events.push(e);
    // срок прошёл, а денег нет: не рассчитываем на них, но говорим об этом
    else if (p.income) lateBySub.set(p.subscriptionId, e);
    // просрочено несколько сроков подряд — платить один, последний
    else due.set(p.subscriptionId, { ...e, date: today });
  }
  events.push(...due.values());
  const late = [...lateBySub].filter(([id]) => !events.some((e) => e.id === `${id}@${today}`)).map(([, e]) => e);
  for (const t of future) if (t.date <= to) events.push({ id: t.id, date: t.date, title: t.note ?? '', amount: r2(effect(t)), kind: 'tx' });
  for (const x of d.debts) {
    if (x.closed || x.kind !== 'owe' || !x.dueDate || x.dueDate < today || x.dueDate > to) continue;
    const left = debtLeft(x);
    if (left > 0) events.push({ id: x.id, date: x.dueDate, title: x.person, amount: r2(conv(-left, x.currency)), kind: 'debt' });
  }
  if (missing.size) return { ok: false, need: 'rates', cur: [...missing].filter((c) => c !== main).sort() };
  // нет денег на счетах — обычно остаток просто не указали: «не хватит» было бы выдумкой
  if (start <= 0) return { ok: false, need: 'balance' };

  const known = events.filter((e) => e.amount).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : b.amount - a.amount));
  const byDay = new Map<string, number>();
  for (const e of known) byDay.set(e.date, (byDay.get(e.date) ?? 0) + e.amount);
  const points: { date: string; v: number }[] = [];
  let v = start;
  for (let day = today; day <= to; day = addDaysYmd(day, 1)) {
    v = r2(v + (byDay.get(day) ?? 0) - (day === today ? Math.max(0, usual.perDay - spentToday) : usual.perDay));
    points.push({ date: day, v });
  }
  const below = points.find((p) => p.v < 0);
  const cat = next ? subs.get(next.subscriptionId)?.categoryId : undefined;
  return {
    ok: true,
    start,
    to,
    ...(next ? { income: { id: next.subscriptionId, title: next.title, date: next.date, salary: cat === 'i-salary' || norm(next.title) === norm(tr('Зарплата')) } } : {}),
    perDay: usual.perDay,
    events: known,
    points,
    left: points[points.length - 1].v,
    ...(below ? { gap: { amount: r2(-Math.min(...points.map((p) => p.v))), date: below.date } } : {}),
    late,
  };
}
