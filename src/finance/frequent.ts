/** Привычные операции для записи одним касанием («Кофе 1 500 ₸», «Такси 1 900 ₸»). Чистый расчёт, tests/finFrequent.test.ts */
import { addDaysYmd } from '../utils/mapTasks';
import { normDesc } from './csv';
import { daysBetweenYmd, type CatKind, type FinanceData, type Transaction } from './model';

export interface Frequent {
  key: string;
  /** название: «За что» или категория */
  title: string;
  emoji: string;
  note?: string;
  categoryId?: string;
  accountId: string;
  amount: number;
  /** валюта суммы (как вводили в прошлый раз) */
  currency: string;
}

const DAYS = 60;

/**
 * До n привычных операций за 60 дней: повторились хотя бы дважды в разные дни; чаще и недавнее — раньше.
 * Одинаковые — по «За что» (без цифр и регистра), а без него — по категории. Сумма — самая частая, иначе последняя.
 * Регулярные платежи (их отмечают кнопкой «Оплачено») и части разделённых покупок не предлагаются.
 */
export function frequentTx(d: FinanceData, kind: CatKind, today: string, n = 5): Frequent[] {
  const from = addDaysYmd(today, -DAYS);
  const accs = new Map(d.accounts.filter((a) => !a.archived).map((a) => [a.id, a]));
  const cats = new Map(d.categories.filter((c) => c.kind === kind).map((c) => [c.id, c]));
  const groups = new Map<string, Transaction[]>();
  for (const t of d.transactions) {
    if (t.type !== kind || t.date < from || t.date > today || t.subscriptionId || t.splitId || !(t.amount > 0) || !accs.has(t.accountId)) continue;
    const cat = t.categoryId && cats.has(t.categoryId) ? t.categoryId : '';
    const name = normDesc(t.note ?? '');
    if (!name && !cat) continue;
    const key = name ? `n|${name}` : `c|${cat}`;
    const g = groups.get(key);
    if (g) g.push(t);
    else groups.set(key, [t]);
  }
  const out: { f: Frequent; score: number }[] = [];
  for (const [key, list] of groups) {
    if (new Set(list.map((t) => t.date)).size < 2) continue;
    // свежие — первыми
    list.sort((a, b) => (a.date !== b.date ? (a.date < b.date ? 1 : -1) : b.createdAt - a.createdAt));
    const last = list[0];
    const cat = list.find((t) => t.categoryId && cats.has(t.categoryId))?.categoryId;
    const sum = (t: Transaction) => t.orig ?? { amount: t.amount, currency: accs.get(t.accountId)!.currency };
    const count = new Map<string, number>();
    for (const t of list) {
      const s = sum(t);
      count.set(`${s.amount}|${s.currency}`, (count.get(`${s.amount}|${s.currency}`) ?? 0) + 1);
    }
    let pick = last;
    let best = 1;
    for (const t of list) {
      const s = sum(t);
      const c = count.get(`${s.amount}|${s.currency}`)!;
      if (c > best) [pick, best] = [t, c];
    }
    out.push({
      f: {
        key,
        title: last.note?.trim() || (cat ? cats.get(cat)!.name : ''),
        emoji: (cat && cats.get(cat)!.emoji) || (kind === 'income' ? '💰' : '📦'),
        note: last.note?.trim() || undefined,
        categoryId: cat,
        accountId: pick.accountId,
        ...sum(pick),
      },
      // каждая операция весит тем меньше, чем она старше: вдвое за 20 дней
      score: list.reduce((a, t) => a + 0.5 ** (daysBetweenYmd(t.date, today) / 20), 0),
    });
  }
  return out.sort((a, b) => b.score - a.score || a.f.title.localeCompare(b.f.title)).slice(0, n).map((x) => x.f);
}
