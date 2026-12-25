import { addDaysYmd, fromYmd } from '../utils/mapTasks';
import { accountMap, addMonthsYmd, advanceSub, txCurrency, type FinanceData, type SubPeriod, type Transaction } from './model';
import { t } from '../i18n/index';

// ================= «Похоже на подписку» =================
// Ищем в расходах повторы: то же описание, близкая сумма, шаг около месяца или года.

/** Что нашли: готовые поля для подписки и операции, по которым это видно */
export interface SubCandidate {
  /** нормализованное описание: по нему «Не подписка» и сверка с уже добавленными */
  key: string;
  name: string;
  amount: number;
  currency: string;
  period: SubPeriod;
  /** дата следующего платежа: последний + период (если уже в прошлом — ближайшая будущая) */
  nextDate: string;
  accountId: string;
  categoryId?: string;
  /** операции цепочки, от старой к новой */
  txIds: string[];
  count: number;
  last: string;
}

const AMOUNT_TOL = 0.1; // сумма в пределах ±10% от первой в группе
const AMOUNT_TOL_PAIR = 0.03; // две оплаты — слишком мало для случайности, поэтому суммы должны почти совпасть
const MONTH_GAP: [number, number] = [26, 35];
const YEAR_GAP: [number, number] = [350, 380];
const MONTH_STALE = 45; // последняя месячная оплата старше — скорее всего, отменили
const YEAR_STALE = 400;
const PAIR_RECENT = 70; // для двух оплат: обе за последние 70 дней
const LOOKBACK = 800; // дней истории (годовым нужно две оплаты за ~2 года)

/** Слова, которые банк добавляет к названию магазина и которые не отличают один платёж от другого */
const NOISE = new Set(['оплата', 'покупка', 'платеж', 'платёж', 'перевод', 'списание', 'pos', 'purchase', 'payment', 'card', 'карта', 'kaspi', 'каспи', 'www', 'com', 'net', 'org', 'kz', 'ru', 'inc', 'llc', 'тоо', 'ип', 'ao', 'ооо']);

/**
 * Название без банковского шума: «KASPI*NETFLIX.COM 12345» → «netflix», «Оплата: YANDEX PLUS» → «yandex plus».
 * Меньше трёх букв — пусто (такое не сравнивают)
 */
export function subKey(note?: string): string {
  const words = (note ?? '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^a-zа-яәіңғүұқөһ]+/gi, ' ')
    .split(' ')
    .filter((w) => w.length > 1 && !NOISE.has(w));
  const k = words.join(' ');
  return k.length >= 3 ? k : '';
}

const title = (k: string) => k.replace(/(^|\s)\S/g, (m) => m.toUpperCase());

const daysBetween = (a: string, b: string) => Math.round((fromYmd(b).getTime() - fromYmd(a).getTime()) / 86400000);
const near = (a: number, b: number, tol: number) => Math.abs(a - b) <= Math.max(a, b) * tol;

/** Уже есть такая подписка: то же название (одно содержит другое) или та же сумма с тем же периодом */
function isKnown(d: FinanceData, key: string, amount: number, period: SubPeriod, cur: string, accs: ReturnType<typeof accountMap>): boolean {
  return d.subscriptions.some((s) => {
    if (s.income) return false;
    const sk = subKey(s.name);
    if (sk && (sk === key || sk.includes(key) || key.includes(sk))) return true;
    const sc = accs.get(s.accountId)?.currency ?? d.prefs.mainCurrency;
    return sc === cur && s.every === 1 && s.period === period && near(s.amount, amount, 0.02);
  });
}

/** Группы операций с похожей суммой внутри одного описания: ряд сортируется по сумме, новая группа — когда сумма ушла за допуск */
function amountClusters(list: Transaction[]): Transaction[][] {
  const sorted = [...list].sort((a, b) => a.amount - b.amount);
  const out: Transaction[][] = [];
  for (const x of sorted) {
    const g = out[out.length - 1];
    if (g && near(g[0].amount, x.amount, AMOUNT_TOL)) g.push(x);
    else out.push([x]);
  }
  return out;
}

/** Цепочка с конца: подряд идущие оплаты, у которых промежуток в пределах gap */
function tailChain(sorted: Transaction[], gap: [number, number]): Transaction[] {
  let i = sorted.length - 1;
  while (i > 0 && daysBetween(sorted[i - 1].date, sorted[i].date) >= gap[0] && daysBetween(sorted[i - 1].date, sorted[i].date) <= gap[1]) i--;
  return sorted.slice(i);
}

/**
 * Найти расходы, похожие на подписки. Не предлагает то, что уже есть в подписках, и то, от чего отказались
 * (prefs.subsDismissed). Операции самих подписок (subscriptionId) не учитываются.
 *
 * Правила:
 * - месячная: 3 оплаты подряд с шагом 26–35 дней, последняя не старше 45 дней; или 2 оплаты, обе за последние
 *   70 дней и с суммой в пределах 3%;
 * - годовая: 2 оплаты с шагом 350–380 дней, последняя не старше 400 дней;
 * - суммы в цепочке — в пределах ±10%; если в тот же период у этого описания много других трат (магазин),
 *   это покупки, а не подписка.
 */
export function detectSubscriptions(d: FinanceData, today: string, max = 20): SubCandidate[] {
  const accs = accountMap(d);
  const dismissed = new Set(d.prefs.subsDismissed ?? []);
  const from = addDaysYmd(today, -LOOKBACK);
  const groups = new Map<string, Transaction[]>();
  for (const x of d.transactions) {
    if (x.type !== 'expense' || x.subscriptionId || !(x.amount > 0) || x.date < from || x.date > today) continue;
    const key = subKey(x.note);
    if (!key || dismissed.has(key)) continue;
    const gk = `${key}|${txCurrency(d, x, accs)}`;
    const g = groups.get(gk);
    if (g) g.push(x);
    else groups.set(gk, [x]);
  }

  const out: SubCandidate[] = [];
  for (const [gk, all] of groups) {
    if (all.length < 2) continue;
    const key = gk.slice(0, gk.lastIndexOf('|'));
    const currency = gk.slice(gk.lastIndexOf('|') + 1);
    for (const cluster of amountClusters(all)) {
      // одна оплата в день: если было несколько, берём первую
      const byDay = [...cluster].sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt).filter((x, i, a) => i === 0 || a[i - 1].date !== x.date);
      if (byDay.length < 2) continue;
      let period: SubPeriod | null = null;
      let chain = tailChain(byDay, MONTH_GAP);
      const lastDate = byDay[byDay.length - 1].date;
      if (chain.length >= 3 && daysBetween(lastDate, today) <= MONTH_STALE) period = 'month';
      else if (chain.length === 2 && daysBetween(chain[0].date, today) <= PAIR_RECENT && near(chain[0].amount, chain[1].amount, AMOUNT_TOL_PAIR)) period = 'month';
      else {
        chain = tailChain(byDay, YEAR_GAP);
        if (chain.length >= 2 && daysBetween(lastDate, today) <= YEAR_STALE) period = 'year';
      }
      if (!period) continue;
      // магазин: между первой и последней оплатой цепочки полно других трат с этим описанием
      const span = all.filter((x) => x.date >= chain[0].date && x.date <= lastDate && !chain.some((c) => c.id === x.id));
      if (span.length > chain.length / 2) continue;
      const last = chain[chain.length - 1];
      if (isKnown(d, key, last.amount, period, currency, accs)) continue;
      let next = advanceSub({ period, every: 1, anchorDay: fromYmd(last.date).getDate() }, last.date);
      while (next < today) next = period === 'year' ? addMonthsYmd(next, 12, fromYmd(last.date).getDate()) : addMonthsYmd(next, 1, fromYmd(last.date).getDate());
      // самая частая категория цепочки
      const votes = new Map<string, number>();
      for (const c of chain) if (c.categoryId) votes.set(c.categoryId, (votes.get(c.categoryId) ?? 0) + 1);
      const categoryId = [...votes.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
      out.push({
        key,
        name: title(key),
        amount: last.amount,
        currency,
        period,
        nextDate: next,
        accountId: last.accountId,
        ...(categoryId ? { categoryId } : {}),
        txIds: chain.map((c) => c.id),
        count: chain.length,
        last: lastDate,
      });
    }
  }
  // одно описание — одна подсказка (самая свежая цепочка), потом по годовой стоимости
  const best = new Map<string, SubCandidate>();
  for (const c of out) {
    const b = best.get(c.key);
    if (!b || c.last > b.last) best.set(c.key, c);
  }
  const yearly = (c: SubCandidate) => (c.period === 'year' ? c.amount : c.amount * 12);
  return [...best.values()].sort((a, b) => yearly(b) - yearly(a)).slice(0, max);
}

/** Последняя записанная зарплата — заготовка регулярного дохода: сумма, счёт и следующая дата (через месяц, не в прошлом) */
export function lastSalary(d: FinanceData, today: string): { name: string; amount: number; accountId: string; nextDate: string } | { name: string; amount?: undefined; accountId?: undefined; nextDate?: undefined } {
  const name = d.categories.find((c) => c.id === 'i-salary')?.name ?? t('Зарплата');
  let last: Transaction | undefined;
  for (const x of d.transactions) if (x.type === 'income' && x.categoryId === 'i-salary' && x.date <= today && (!last || x.date > last.date || (x.date === last.date && x.amount > last.amount))) last = x;
  if (!last || !accountMap(d).has(last.accountId)) return { name };
  const day = Number(last.date.slice(8));
  let nextDate = addMonthsYmd(last.date, 1, day);
  for (let i = 2; nextDate <= today && i < 600; i++) nextDate = addMonthsYmd(last.date, i, day);
  return { name: last.note?.trim() || name, amount: last.amount, accountId: last.accountId, nextDate };
}
