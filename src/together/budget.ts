/**
 * Семейный бюджет: чистые правила (тесты гоняют их без сети).
 *
 * В общее уходят только расходы, которые человек сам отметил «В семейный бюджет»: сумма, день, категория и «за что».
 * Счета, остатки, доходы и остальные траты не передаются. Чужие расходы в личные «Финансы» не попадают — они видны
 * только на вкладке «Семейный». Лимиты и название — общие, менять их может любой участник.
 */
import { categoryMap, convertAmount, r2, txCurrency, type FinanceData, type Transaction } from '../finance/model';
import { canon, META, type Push, type Remote, type Shadow, type Space, type Val } from './core';

export const TX = 'tx:';
export const LIM = 'lim:';
/** лимит на всё */
export const LIM_TOTAL = LIM + 'total';

/** Действующее значение записи: своя неотправленная правка главнее полученного */
export function valueOf(s: Space, id: string): Val | null {
  const e = s.edits?.[id];
  return e ? e.v : (s.items[id]?.v ?? null);
}
export const budgetCur = (s: Space) => String(valueOf(s, META)?.currency ?? '');
export const budgetName = (s: Space) => String(valueOf(s, META)?.name ?? '');

/** Одинаковые категории у разных людей: встроенные — по id, свои — по названию */
export const catKey = (c: { id?: unknown; name?: unknown } | null | undefined): string =>
  !c ? 'none' : typeof c.id === 'string' && /^c-[a-z]+$/.test(c.id) ? c.id : `n:${String(c.name ?? '').trim().toLowerCase()}`;

/** Расход → запись семейного бюджета. sum — в валюте бюджета; нет курса — её нет, посчитает тот, кто смотрит */
export function txVal(d: FinanceData, x: Transaction, cur: string, prev: Val | null | undefined): Val {
  const c = x.categoryId ? categoryMap(d).get(x.categoryId) : undefined;
  const currency = txCurrency(d, x);
  // курс меняется каждый день: однажды посчитанная сумма остаётся, пока не поменяли саму трату
  const kept = prev && prev.amount === x.amount && prev.currency === currency && prev.date === x.date && prev.in === cur && typeof prev.sum === 'number' ? prev.sum : null;
  const conv = kept ?? convertAmount(x.amount, currency, cur, d.prefs);
  return {
    amount: x.amount,
    currency,
    ...(conv === null ? {} : { sum: r2(conv), in: cur }),
    date: x.date,
    ...(x.time ? { time: x.time } : {}),
    ...(x.note ? { note: x.note } : {}),
    ...(c ? { cat: { id: c.id, name: c.name, emoji: c.emoji, color: c.color } } : {}),
    at: x.createdAt,
  };
}

/** Что отправить: свои отмеченные расходы, снятые отметки и правки лимитов */
export function diffBudget(d: FinanceData, s: Space, me: string, now: number): Push[] {
  const out: Push[] = [];
  const cur = budgetCur(s);
  const push = (p: Push) => {
    const sig = canon(p.value);
    if (s.stuck?.[p.id] !== sig) out.push(p);
  };
  for (const [id, e] of Object.entries(s.edits ?? {})) {
    const sh = s.items[id];
    if (canon(sh?.v ?? null) === canon(e.v)) continue;
    push({ id, value: e.v, ...(e.v ? {} : { deleted: true as const }), updatedAt: e.at, baseSeq: sh?.seq ?? 0 });
  }
  const mine = new Set<string>();
  const local = new Map<string, Transaction>();
  if (cur)
    for (const x of d.transactions) {
      const id = TX + x.id;
      local.set(id, x);
      if (x.family !== s.id || x.type !== 'expense') continue;
      mine.add(id);
      const sh = s.items[id];
      // другое моё устройство уже отправило правку новее — моя старая версия её не затирает
      if (sh && sh.at > x.updatedAt) continue;
      const v = txVal(d, x, cur, sh?.v);
      if (sh?.v && canon(sh.v) === canon(v)) continue;
      push({ id, value: v, updatedAt: x.updatedAt, baseSeq: sh?.seq ?? 0 });
    }
  const gone = d.gone ?? {};
  for (const [id, sh] of Object.entries(s.items)) {
    if (!id.startsWith(TX) || !sh.v || sh.author !== me || mine.has(id)) continue;
    // сняли отметку или удалили операцию. Просто нет в данных (старая копия) — не повод
    if (local.has(id) || gone[id.slice(TX.length)]) push({ id, value: null, deleted: true, updatedAt: now, baseSeq: sh.seq });
  }
  return out;
}

export function pullBudget(s: Space, remote: Remote[]): Space {
  const items = { ...s.items };
  const edits = { ...(s.edits ?? {}) };
  for (const r of remote) {
    if (r.seq <= (items[r.id]?.seq ?? 0)) continue;
    const shadow: Shadow = { seq: r.seq, v: r.deleted ? null : r.value, at: r.updatedAt, ...(r.author ? { author: r.author } : {}), ...(r.editor ? { editor: r.editor } : {}) };
    items[r.id] = shadow;
    if (edits[r.id] && r.updatedAt > edits[r.id].at) delete edits[r.id];
  }
  return { ...s, items, edits };
}

export interface FamilyTx {
  id: string;
  who: string;
  date: string;
  time?: string;
  note?: string;
  key: string;
  /** сумма в валюте бюджета; null — нет курса */
  sum: number | null;
  amount: number;
  currency: string;
  at: number;
}
export interface FamilyCat {
  key: string;
  name: string;
  emoji: string;
  color: string;
  sum: number;
  limit?: number;
}
export interface FamilyMonth {
  total: number;
  limit?: number;
  cats: FamilyCat[];
  /** кто сколько потратил, по убыванию */
  people: { id: string; sum: number }[];
  /** от новых к старым */
  txs: FamilyTx[];
  /** валюты без курса: их траты в сумму не вошли */
  noRate: string[];
}

/** Месяц семейного бюджета: «2026-12» */
export function familyMonth(s: Space, d: FinanceData, month: string): FamilyMonth {
  const cur = budgetCur(s);
  const own = categoryMap(d);
  const cats = new Map<string, FamilyCat>();
  const cat = (raw: Val | null | undefined): FamilyCat => {
    const key = catKey(raw);
    let c = cats.get(key);
    if (!c) {
      // встроенная категория — на языке и с названием того, кто смотрит
      const mine = typeof raw?.id === 'string' && key === raw.id ? own.get(key) : undefined;
      c = { key, name: mine?.name ?? String(raw?.name ?? ''), emoji: mine?.emoji ?? String(raw?.emoji ?? '📦'), color: mine?.color ?? String(raw?.color ?? '#64748b'), sum: 0 };
      cats.set(key, c);
    }
    return c;
  };
  const people = new Map<string, number>();
  const txs: FamilyTx[] = [];
  const noRate = new Set<string>();
  let total = 0;
  for (const [id, sh] of Object.entries(s.items)) {
    const v = sh.v;
    if (!id.startsWith(TX) || !v || String(v.date).slice(0, 7) !== month) continue;
    const amount = Number(v.amount) || 0;
    const currency = String(v.currency ?? cur);
    const sum = v.in === cur && typeof v.sum === 'number' ? v.sum : convertAmount(amount, currency, cur, d.prefs);
    const c = cat(v.cat as Val | undefined);
    const who = sh.author ?? '';
    if (sum === null) noRate.add(currency);
    else {
      total += sum;
      c.sum += sum;
      people.set(who, (people.get(who) ?? 0) + sum);
    }
    txs.push({ id, who, date: String(v.date), ...(v.time ? { time: String(v.time) } : {}), ...(v.note ? { note: String(v.note) } : {}), key: c.key, sum: sum === null ? null : r2(sum), amount, currency, at: Number(v.at) || 0 });
  }
  const ids = new Set([...Object.keys(s.items), ...Object.keys(s.edits ?? {})]);
  let limit: number | undefined;
  for (const id of ids) {
    if (!id.startsWith(LIM)) continue;
    const v = valueOf(s, id);
    const n = Number(v?.limit);
    if (!(n > 0)) continue;
    if (id === LIM_TOTAL) limit = n;
    else cat(v!.cat as Val).limit = n;
  }
  for (const c of cats.values()) c.sum = r2(c.sum);
  const part = (c: FamilyCat) => (c.limit ? c.sum / c.limit : -1);
  return {
    total: r2(total),
    ...(limit ? { limit } : {}),
    // с лимитом — первыми и по заполнению, остальные — по сумме
    cats: [...cats.values()].sort((a, b) => part(b) - part(a) || b.sum - a.sum),
    people: [...people].map(([id, sum]) => ({ id, sum: r2(sum) })).sort((a, b) => b.sum - a.sum),
    txs: txs.sort((a, b) => b.date.localeCompare(a.date) || (b.time ?? '').localeCompare(a.time ?? '') || b.at - a.at),
    noRate: [...noRate],
  };
}

/** Новая трата: в семейный или нет — как последняя трата той же категории (первый раз — нет) */
export function familyDefault(d: FinanceData, spaces: string[], categoryId: string | undefined): string | undefined {
  if (!spaces.length) return undefined;
  let last: Transaction | undefined;
  for (const x of d.transactions) if (x.type === 'expense' && (x.categoryId ?? '') === (categoryId ?? '') && (!last || x.createdAt > last.createdAt)) last = x;
  return last?.family && spaces.includes(last.family) ? last.family : undefined;
}

/** Доступ закончился: операции остаются своими, без отметки */
export function unlinkBudget(d: FinanceData, spaceId: string, now: number): FinanceData {
  if (!d.transactions.some((x) => x.family === spaceId)) return d;
  return {
    ...d,
    transactions: d.transactions.map((x) => {
      if (x.family !== spaceId) return x;
      const { family: _f, ...rest } = x;
      return { ...rest, updatedAt: now };
    }),
  };
}
