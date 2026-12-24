/** Сколько денег было на счетах в конце каждого месяца (график в «Аналитике»). Чистый расчёт, tests/finWorth.test.ts */
import { addMonthsYmd, balances, monthKey, r2, toMain, type Account, type FinanceData } from './model';

export interface WorthPoint {
  /** «2026-12» */
  month: string;
  v: number;
}

/**
 * Остаток на конец месяцев, не больше n, до месяца end включительно (позже текущего не бывает).
 * Считаем назад от нынешнего «Всего на счетах», поэтому последняя точка текущего месяца — ровно это число.
 * Начинаем с месяца первой операции: раньше приложение о деньгах ничего не знало.
 * Валюты — по нынешним курсам. Архивный счёт с нулём входит: деньги с него давно на других счетах, без него
 * прошлое было бы занижено. missing — нет курса, графика нет
 */
export function worthByMonth(d: FinanceData, today: string, n: number, end = today): { points: WorthPoint[]; missing: string[] } {
  const bal = balances(d);
  const mine = new Map<string, Account>(d.accounts.filter((a) => !a.archived || Math.abs(bal.get(a.id) ?? 0) < 0.005).map((a) => [a.id, a]));
  const missing = new Set<string>();
  const conv = (v: number, cur: string) => {
    if (!v) return 0;
    const m = toMain(v, cur, d.prefs);
    if (m === null) missing.add(cur);
    return m ?? 0;
  };
  let total = 0;
  for (const a of mine.values()) if (!a.archived) total += conv(bal.get(a.id) ?? 0, a.currency);
  const byMonth = new Map<string, number>();
  let first = '9999-99';
  for (const t of d.transactions) {
    const a = mine.get(t.accountId);
    const to = t.type === 'transfer' && t.toAccountId ? mine.get(t.toAccountId) : undefined;
    if (!a && !to) continue;
    const m = monthKey(t.date);
    if (m < first) first = m;
    const v = (a ? conv(t.type === 'income' ? t.amount : -t.amount, a.currency) : 0) + (to ? conv(t.toAmount ?? t.amount, to.currency) : 0);
    byMonth.set(m, (byMonth.get(m) ?? 0) + v);
  }
  if (missing.size) return { points: [], missing: [...missing].sort() };
  const now = monthKey(today);
  const last = monthKey(end) < now ? monthKey(end) : now;
  if (first > last) return { points: [], missing: [] };
  // конец месяца m — нынешний итог минус всё, что изменилось после m
  const points: WorthPoint[] = [];
  let v = total;
  for (let m = now; m >= first && points.length < n; m = monthKey(addMonthsYmd(`${m}-01`, -1))) {
    if (m <= last) points.unshift({ month: m, v: r2(v) });
    v -= byMonth.get(m) ?? 0;
  }
  return { points, missing: [] };
}
