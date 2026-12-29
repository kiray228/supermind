/**
 * Трата (design-final §7) без DOM: выражение калькулятора ↔ число, что показать на табло,
 * шкала бюджета и остаток на счёте после записи. Проверяется тестами (tests/finTx.test.ts).
 */
import { categoryBudget, limitOf, monthDayOf, periodRange, r2, totalBudget, txMain, type FinanceData, type Transaction, type TxType } from '../model';

/** Число → выражение калькулятора: 12500.5 → «12500,5»; пусто и ноль — пустая строка */
export function exprOf(n: number | undefined): string {
  if (n === undefined || !Number.isFinite(n) || n <= 0) return '';
  return String(r2(n)).replace('.', ',');
}

/** Неразрывный узкий пробел: разряды и знаки действий на табло */
const NB = ' ';
const OP = /([+−×÷])/;

/** Выражение для табло: разряды пробелами, знаки — с узкими пробелами: «4850+12000,5» → «4 850 + 12 000,5» */
export function exprShown(expr: string): string {
  return expr
    .split(OP)
    .map((p) => {
      if (OP.test(p)) return `${NB}${p}${NB}`;
      const [int, frac] = p.split(',');
      const g = int.replace(/\B(?=(\d{3})+(?!\d))/g, NB);
      return frac === undefined ? g : `${g},${frac}`;
    })
    .join('');
}

/** В выражении есть действие (показать «= итог») */
export const hasOp = (expr: string) => /[+−×÷]/.test(expr.replace(/[+−×÷]$/, ''));

/** Как операция меняет остаток счёта: расход и перевод «откуда» — минус, доход и перевод «куда» — плюс */
export function effectOn(accountId: string, tx: Pick<Transaction, 'type' | 'amount' | 'accountId' | 'toAccountId' | 'toAmount'>): number {
  let v = 0;
  if (tx.accountId === accountId) v += tx.type === 'income' ? tx.amount : -tx.amount;
  if (tx.type === 'transfer' && tx.toAccountId === accountId) v += tx.toAmount ?? tx.amount;
  return v;
}

/**
 * Остаток счёта после записи: из нынешнего остатка убрать прежнюю версию операции (правка) и добавить новую.
 * amount — в валюте счёта; для перевода «куда» — сколько зачислено.
 */
export function balanceAfter(
  balance: number,
  accountId: string,
  next: Pick<Transaction, 'type' | 'amount' | 'accountId' | 'toAccountId' | 'toAmount'>,
  prev?: Pick<Transaction, 'type' | 'amount' | 'accountId' | 'toAccountId' | 'toAmount'>,
): number {
  return r2(balance - (prev ? effectOn(accountId, prev) : 0) + effectOn(accountId, next));
}

export interface Gauge {
  /** id категории; '' — общий бюджет месяца */
  categoryId: string;
  /** потрачено в месяце без этой операции */
  spent: number;
  /** лимит месяца */
  limit: number;
  /** сколько съест эта операция */
  add: number;
  /** останется после неё (меньше нуля — сверх плана) */
  left: number;
  /** доли шкалы 0…1: потрачено и эта операция */
  p1: number;
  p2: number;
}

/**
 * Шкала бюджета для расхода: лимит категории, а если его нет — общий бюджет месяца; нет бюджета — null.
 * amountMain — сумма этой операции в основной валюте; editId — правим её: прежняя версия в «потрачено» не входит.
 */
export function gaugeOf(d: FinanceData, p: { type: TxType; categoryId?: string; date: string; amountMain: number; editId?: string }): Gauge | null {
  if (p.type !== 'expense') return null;
  const own = p.categoryId ? categoryBudget(d, p.categoryId) : undefined;
  const b = own ?? totalBudget(d);
  if (!b || !(b.limit > 0)) return null;
  const { from, to } = periodRange('month', p.date, monthDayOf(d));
  let spent = 0;
  for (const x of d.transactions) {
    if (x.type !== 'expense' || x.id === p.editId || x.date < from || x.date > to) continue;
    if (own && x.categoryId !== p.categoryId) continue;
    spent += txMain(d, x);
  }
  spent = r2(spent);
  const add = r2(Math.max(0, p.amountMain));
  // с переносом остатка; весь лимит съел прошлый перерасход — шкала полна
  const limit = limitOf(d, b, p.date);
  const p1 = limit > 0 ? Math.min(1, spent / limit) : 1;
  return { categoryId: own ? (p.categoryId ?? '') : '', spent, limit, add, left: r2(limit - spent - add), p1, p2: Math.min(1 - p1, limit > 0 ? add / limit : 0) };
}
