// Деньги на экране «Сегодня»: сколько доступно на счетах и маленькая сводка за текущий месяц
import {
  balances,
  categoryMap,
  convertedTotal,
  limitOf,
  monthEnd,
  monthStart,
  monthDayOf,
  perDayLeft,
  summarize,
  totalBudget,
  totalsByCurrency,
  type FinanceData,
} from './model';

export interface TodayMoney {
  /** есть ли хоть одна операция — иначе показываем старую компактную карточку */
  used: boolean;
  /** одно число (в одной валюте или в основной по курсам) либо списком по валютам, если курсов не хватает */
  available: { total: number; cur: string } | { totals: Record<string, number> };
  main: string;
  income: number;
  expense: number;
  net: number;
  /** потрачено сегодня, в основной валюте */
  spentToday: number;
  /** общий бюджет месяца: остаток (может быть отрицательным) и сколько можно тратить в день */
  budget: { left: number; perDay: number | null; limit: number } | null;
  topCategory: { name: string; emoji: string; amount: number } | null;
}

export function todayMoney(d: FinanceData, today: string): TodayMoney {
  const main = d.prefs.mainCurrency;
  const totals = totalsByCurrency(d, balances(d));
  const curs = Object.keys(totals);
  let available: TodayMoney['available'];
  if (curs.length <= 1) {
    available = { total: curs.length ? totals[curs[0]] : 0, cur: curs[0] ?? main };
  } else {
    const conv = convertedTotal(totals, d.prefs);
    available = conv.missing.length === 0 ? { total: conv.total, cur: main } : { totals };
  }
  const day = monthDayOf(d);
  const month = summarize(d, { from: monthStart(today, day), to: monthEnd(today, day) });
  const spentToday = summarize(d, { from: today, to: today }).expense;
  const tb = totalBudget(d);
  // лимит с переносом остатка — тот же, что в «Финансах» и виджете
  const limit = tb ? limitOf(d, tb, today, today) : 0;
  const budget = tb ? { limit, left: limit - month.expense, perDay: perDayLeft(limit, month.expense, today, today, day) } : null;
  let topCategory: TodayMoney['topCategory'] = null;
  const cats = categoryMap(d);
  for (const [id, amount] of month.byCat) {
    const c = cats.get(id);
    if (c && amount > 0 && (!topCategory || amount > topCategory.amount)) topCategory = { name: c.name, emoji: c.emoji, amount };
  }
  return {
    used: d.transactions.length > 0,
    available,
    main,
    income: month.income,
    expense: month.expense,
    net: month.income - month.expense,
    spentToday,
    budget,
    topCategory,
  };
}
