import { create } from 'zustand';
import { get } from '../store/kv';
import { blobSync } from '../store/blobSync';
import { revert } from './undo';
import { withWords } from './words';
import { uid } from '../utils/tree';
import { todayYmd } from '../utils/mapTasks';
import { toast } from '../store/appStore';
import { t } from '../i18n/index';
import type { SubCandidate } from './subsDetect';
import { crossRates, fetchUsdRates, ratesStale, usedCurrencies } from './rates';
import {
  accountMap,
  advanceSub,
  budgetAlerts,
  carryPatch,
  monthDayOf,
  detachTransfers,
  monthKey,
  normalizeFinance,
  r2,
  type Account,
  type Budget,
  type Category,
  type CatKind,
  type Debt,
  type DebtPayment,
  type EntityKey,
  type FinanceData,
  type FinancePrefs,
  type Subscription,
  type Transaction,
} from './model';

const KEY = 'finance';

interface FinanceState {
  data: FinanceData | null;
}

export const useFinance = create<FinanceState>(() => ({ data: null }));

let loading: Promise<FinanceData> | null = null;

/** Загрузить финансы (один раз). При первом запуске — категории и счета по умолчанию */
export function ensureFinance(): Promise<FinanceData> {
  const cur = useFinance.getState().data;
  if (cur) return Promise.resolve(cur);
  if (!loading) {
    loading = (async () => {
      const d = normalizeFinance(await get<FinanceData>(KEY));
      // данные могли появиться, пока шло чтение (reloadFinance)
      const now = useFinance.getState().data;
      if (now) return now;
      useFinance.setState({ data: d });
      store.loaded();
      return d;
    })().catch((e) => {
      loading = null;
      throw e;
    });
  }
  return loading;
}

/** Перечитать из базы без отметки «изменено» (после получения данных с сервера или восстановления копии) */
export async function reloadFinance(): Promise<void> {
  if (!useFinance.getState().data) {
    // ещё не загружали — загрузится свежее при открытии
    loading = null;
    return;
  }
  await store.reload();
  loading = Promise.resolve(useFinance.getState().data!);
}

// ---------- Сохранение ----------

/** Запись со слиянием: копия в памяти не перетирает пришедшее с другого устройства */
const store = blobSync<FinanceData>({
  key: KEY,
  read: () => useFinance.getState().data,
  write: (data) => useFinance.setState({ data }),
  normalize: (raw) => normalizeFinance(raw),
  onError: () => {
    saveFailed = true;
    toast(t('Не удалось сохранить финансы'));
  },
});
/** последняя запись не удалась: изменения есть только в памяти */
let saveFailed = false;

/** Сохранить сейчас; false — не удалось (траты из виджета тогда остаются в его журнале) */
export async function saveFinanceNow(): Promise<boolean> {
  if (saveFailed) store.schedule();
  saveFailed = false;
  await store.flush();
  return !saveFailed;
}

/** Сохранить отложенные изменения (только если они есть) */
export function flushFinance(): Promise<void> {
  return store.flush();
}

/** Есть ли сегодня хоть одна трата (от этого зависит вечернее «Записать траты?») */
const spentToday = (d: FinanceData, day = todayYmd()) => d.transactions.some((x) => x.type === 'expense' && x.date === day);
/** первая трата за день (или удалили последнюю) — пересчитать уведомления: вечернее «Записать траты?» уходит или возвращается */
function spendDayChanged(prev: FinanceData, next: FinanceData) {
  if (prev.transactions !== next.transactions && spentToday(prev) !== spentToday(next)) void import('../tasks/sync').then((m) => m.syncSoon(1500)).catch(() => undefined);
}

/** Заменить одну операцию / добавить операцию без копирования всего блока (остальные — те же объекты) */
function patchFinance(fn: (d: FinanceData) => FinanceData | void) {
  const cur = useFinance.getState().data;
  if (!cur) return;
  const d = fn(cur);
  if (!d) return;
  useFinance.setState({ data: d });
  store.schedule();
  spendDayChanged(cur, d);
}

/** Заменить данные целиком; вернули те же — записи нет */
export function patchFinanceData(fn: (d: FinanceData) => FinanceData) {
  patchFinance((d) => {
    const next = fn(d);
    return next === d ? undefined : next;
  });
}

/** Изменить данные: fn получает копию, сохранение — автоматически через 250 мс */
export function mutateFinance(fn: (d: FinanceData) => void) {
  const cur = useFinance.getState().data;
  if (!cur) return;
  const d = structuredClone(cur);
  fn(d);
  useFinance.setState({ data: d });
  store.schedule();
  spendDayChanged(cur, d);
}

export const financeData = () => useFinance.getState().data;

/** Выполнить действие и получить его отмену: всё, что оно убрало, поправило или добавило, вернётся как было */
export function undoable(run: () => void): () => void {
  const before = financeData();
  run();
  const after = financeData();
  return () => {
    if (before && after && before !== after) mutateFinance((d) => revert(d, before, after));
  };
}

// ---------- Общие операции с сущностями ----------

type Entity<K extends EntityKey> = FinanceData[K][number];

function upsertIn<K extends EntityKey>(d: FinanceData, key: K, item: Entity<K>) {
  const arr = d[key] as Entity<K>[];
  const x = { ...item, updatedAt: Date.now() } as Entity<K>;
  const i = arr.findIndex((y) => y.id === item.id);
  if (i >= 0) arr[i] = x;
  else arr.push(x);
  if (d.gone?.[item.id]) delete d.gone[item.id];
}

function removeIn(d: FinanceData, key: EntityKey, id: string) {
  const arr = d[key] as { id: string }[];
  const i = arr.findIndex((y) => y.id === id);
  if (i >= 0) arr.splice(i, 1);
  d.gone = { ...(d.gone ?? {}), [id]: Date.now() };
}

/** Удалить все подходящие сущности одним проходом */
function removeWhere<K extends EntityKey>(d: FinanceData, key: K, pred: (x: Entity<K>) => boolean) {
  const now = Date.now();
  const gone = (d.gone = { ...(d.gone ?? {}) });
  const keep: Entity<K>[] = [];
  for (const x of d[key] as Entity<K>[]) {
    if (pred(x)) gone[x.id] = now;
    else keep.push(x);
  }
  (d as unknown as Record<EntityKey, Entity<K>[]>)[key] = keep;
}

function clean<T extends object>(x: T): T {
  for (const k of Object.keys(x) as (keyof T)[]) if (x[k] === undefined) delete x[k];
  return x;
}

// ---------- Операции ----------

export type TxDraft = Omit<Transaction, 'id' | 'createdAt' | 'updatedAt' | 'tags'> & { tags?: string[] };

function normalizeTx(t: Transaction): Transaction {
  t.amount = r2(Math.abs(t.amount));
  // сумма в другой валюте: только у расхода и дохода, с валютой и суммой
  if (t.orig && (t.type === 'transfer' || !(Number(t.orig.amount) > 0) || !t.orig.currency)) delete t.orig;
  else if (t.orig) t.orig = { amount: r2(Math.abs(Number(t.orig.amount))), currency: t.orig.currency };
  if (t.type === 'transfer') {
    delete t.categoryId;
    if (t.toAmount !== undefined) t.toAmount = r2(Math.abs(t.toAmount));
  } else {
    delete t.toAccountId;
    delete t.toAmount;
  }
  if (t.type !== 'expense') delete t.family;
  if (!t.time) delete t.time;
  if (!t.note?.trim()) delete t.note;
  else t.note = t.note.trim();
  return clean(t);
}

export function addTransaction(p: TxDraft, opts: { silent?: boolean; id?: string } = {}): Transaction | null {
  const d = useFinance.getState().data;
  if (!d) return null;
  const now = Date.now();
  const t = normalizeTx({ ...p, tags: p.tags ?? [], id: opts.id ?? uid(), createdAt: now, updatedAt: now });
  const alert = !opts.silent && t.type === 'expense' ? budgetAlerts(d, t, todayYmd()) : null;
  patchFinance((x) => ({
    ...x,
    transactions: [...x.transactions, t],
    // последний счёт — удобство этого устройства: время изменения настроек не трогаем,
    // иначе при слиянии он перетёр бы курсы и валюту, изменённые на другом устройстве
    // перевод счёт не меняет: переложили доллары на карту — кофе после этого всё равно платят картой
    prefs: (t.type !== 'transfer' && x.prefs.lastAccountId !== t.accountId) || alert?.warned ? { ...x.prefs, ...(t.type !== 'transfer' ? { lastAccountId: t.accountId } : {}), ...(alert?.warned ? { budgetWarned: alert.warned } : {}) } : x.prefs,
  }));
  if (alert?.text) toast(alert.text);
  return t;
}

/** Массовое добавление (импорт). Возвращает id добавленных */
export function addTransactions(list: TxDraft[]): string[] {
  const now = Date.now();
  const items = list.map((p, i) => normalizeTx({ ...p, tags: p.tags ?? [], id: uid(), createdAt: now + i, updatedAt: now }));
  if (items.length) mutateFinance((x) => void x.transactions.push(...items));
  return items.map((t) => t.id);
}

/** Удалить несколько операций (отмена импорта) */
export function removeTransactions(ids: string[]) {
  const set = new Set(ids);
  mutateFinance((d) => removeWhere(d, 'transactions', (t) => set.has(t.id)));
}

export function updateTransaction(id: string, patch: Partial<Transaction>) {
  patchFinance((d) => {
    const i = d.transactions.findIndex((t) => t.id === id);
    if (i < 0) return;
    const transactions = d.transactions.slice();
    transactions[i] = normalizeTx({ ...structuredClone(d.transactions[i]), ...patch, id, updatedAt: Date.now() });
    return { ...d, transactions };
  });
}

export function deleteTransaction(id: string, undo = true) {
  const tx = useFinance.getState().data?.transactions.find((x) => x.id === id);
  if (!tx) return;
  patchFinance((d) => ({ ...d, transactions: d.transactions.filter((x) => x.id !== id), gone: { ...(d.gone ?? {}), [id]: Date.now() } }));
  if (undo) toast(t('Операция удалена'), { label: t('Отменить'), run: () => mutateFinance((d) => upsertIn(d, 'transactions', tx)) });
}

// ---------- Разделённые покупки ----------

export interface SplitPart {
  categoryId?: string;
  amount: number;
}

/** Все части покупки (вместе с исходной операцией) */
export const splitParts = (d: FinanceData, splitId: string) => d.transactions.filter((t) => t.splitId === splitId);

/**
 * Разделить операцию по категориям: каждая часть — отдельная операция той же покупки (тот же счёт, дата,
 * комментарий; общий splitId), у исходной остаётся остаток. Так бюджеты, аналитика и баланс считаются как обычно.
 * null — если частей нет или их сумма не меньше всей операции.
 */
export function splitTransaction(id: string, parts: SplitPart[]): Transaction[] | null {
  const t = useFinance.getState().data?.transactions.find((x) => x.id === id);
  if (!t || t.type === 'transfer') return null;
  const valid = parts.filter((p) => p.amount > 0).map((p) => ({ ...p, amount: r2(p.amount) }));
  const sum = r2(valid.reduce((a, p) => a + p.amount, 0));
  if (!valid.length || sum >= t.amount - 0.005) return null;
  const group = t.splitId ?? t.id;
  const now = Date.now();
  const made = valid.map((p, i) => {
    const x: Transaction = { ...t, id: uid(), amount: p.amount, categoryId: p.categoryId, splitId: group, createdAt: now + i + 1, updatedAt: now };
    delete x.subscriptionId;
    // сумма «как ввели в другой валюте» относится ко всей покупке — у частей её нет
    delete x.orig;
    return normalizeTx(x);
  });
  mutateFinance((d) => {
    const m = d.transactions.find((x) => x.id === id);
    if (!m) return;
    m.amount = r2(m.amount - sum);
    m.splitId = group;
    delete m.orig;
    m.updatedAt = now;
    d.transactions.push(...made);
  });
  return made;
}

/** Собрать части покупки обратно в эту операцию (сумма — всех частей). Возвращает число убранных частей */
export function mergeSplit(id: string): number {
  const d0 = useFinance.getState().data;
  const t = d0?.transactions.find((x) => x.id === id);
  if (!d0 || !t?.splitId) return 0;
  const others = splitParts(d0, t.splitId).filter((x) => x.id !== id && x.accountId === t.accountId);
  const total = r2(others.reduce((a, x) => a + x.amount, t.amount));
  const ids = new Set(others.map((x) => x.id));
  const left = splitParts(d0, t.splitId).length - others.length - 1;
  mutateFinance((d) => {
    const m = d.transactions.find((x) => x.id === id);
    if (!m) return;
    m.amount = total;
    delete m.orig;
    // остались части на другом счёте (их перенесли) — группа остаётся
    if (!left) delete m.splitId;
    m.updatedAt = Date.now();
    removeWhere(d, 'transactions', (x) => ids.has(x.id));
  });
  return others.length;
}

// ---------- Счета ----------

export function saveAccount(a: Omit<Account, 'updatedAt' | 'order'> & { order?: number }) {
  mutateFinance((d) => {
    const old = d.accounts.find((x) => x.id === a.id);
    const order = a.order ?? old?.order ?? d.accounts.reduce((m, x) => Math.max(m, x.order + 1), 0);
    upsertIn(d, 'accounts', clean({ ...a, initial: r2(a.initial), order, updatedAt: 0 }));
  });
}

/**
 * Удалить счёт вместе с его операциями. Переводы с оставшимися счетами не удаляются (иначе их остаток
 * «прыгнет»): на оставшемся счёте перевод становится расходом (ушло на удалённый) или доходом (пришло с него)
 */
export function deleteAccount(id: string) {
  mutateFinance((d) => {
    removeIn(d, 'accounts', id);
    d.transactions = detachTransfers(d.transactions, id, new Set(d.accounts.map((a) => a.id)));
    removeWhere(d, 'transactions', (t) => t.accountId === id || t.toAccountId === id);
    removeWhere(d, 'subscriptions', (s) => s.accountId === id);
  });
}

export function moveAccount(id: string, dir: -1 | 1) {
  mutateFinance((d) => {
    const list = [...d.accounts].sort((a, b) => a.order - b.order);
    const i = list.findIndex((a) => a.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    const now = Date.now();
    list.forEach((a, k) => {
      if (a.order !== k) {
        a.order = k;
        a.updatedAt = now;
      }
    });
  });
}

// ---------- Категории ----------

export function saveCategory(c: Omit<Category, 'updatedAt' | 'order'> & { order?: number }) {
  mutateFinance((d) => {
    const old = d.categories.find((x) => x.id === c.id);
    const order = c.order ?? old?.order ?? d.categories.filter((x) => x.kind === c.kind).reduce((m, x) => Math.max(m, x.order + 1), 0);
    upsertIn(d, 'categories', { ...c, order, updatedAt: 0 });
  });
}

/** Удалить категорию: операции остаются «без категории», лимит удаляется */
export function deleteCategory(id: string) {
  mutateFinance((d) => {
    removeIn(d, 'categories', id);
    const now = Date.now();
    for (const t of d.transactions)
      if (t.categoryId === id) {
        delete t.categoryId;
        t.updatedAt = now;
      }
    for (const s of d.subscriptions)
      if (s.categoryId === id) {
        delete s.categoryId;
        s.updatedAt = now;
      }
    removeWhere(d, 'budgets', (b) => b.categoryId === id);
  });
}

/** Слова категории (words.ts): операции с ними попадают в неё сами */
export function setCategoryWords(catId: string, kind: CatKind, list: string[]) {
  mutateFinance((d) => {
    const next = withWords(d.prefs.catWords, d.categories, kind, catId, list);
    d.prefs = { ...d.prefs, catWords: next, updatedAt: Date.now() };
  });
}

/** Поставить категорию нескольким операциям сразу */
export function categorize(ids: string[], catId: string) {
  const set = new Set(ids);
  if (!set.size) return;
  patchFinance((d) => {
    const now = Date.now();
    return { ...d, transactions: d.transactions.map((x) => (set.has(x.id) ? { ...x, categoryId: catId, updatedAt: now } : x)) };
  });
}

export function moveCategory(id: string, dir: -1 | 1) {
  mutateFinance((d) => {
    const c = d.categories.find((x) => x.id === id);
    if (!c) return;
    const list = d.categories.filter((x) => x.kind === c.kind).sort((a, b) => a.order - b.order);
    const i = list.findIndex((x) => x.id === id);
    const j = i + dir;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    const now = Date.now();
    list.forEach((x, k) => {
      if (x.order !== k) {
        x.order = k;
        x.updatedAt = now;
      }
    });
  });
}

// ---------- Бюджеты ----------

/** Задать месячный лимит (categoryId не указан — общий бюджет). carry — переносить остаток на следующий месяц */
export function setBudget(categoryId: string | undefined, limit: number, carry = false) {
  if (!(limit > 0)) return;
  mutateFinance((d) => {
    const old = d.budgets.find((b) => (b.categoryId ?? '') === (categoryId ?? ''));
    // createdAt сохраняется при правке: от него считаются месяцы «бюджет соблюдён» (у старых записей — updatedAt)
    const createdAt = old ? (old.createdAt ?? old.updatedAt) : Date.now();
    const b: Budget = clean({ ...old, id: old?.id ?? uid(), categoryId, limit: r2(limit), createdAt, updatedAt: 0 });
    const next = carryPatch(d.prefs.budgetCarry, old ?? b, carry, b.limit, monthKey(todayYmd(), monthDayOf(d)));
    if (next !== d.prefs.budgetCarry) d.prefs = { ...d.prefs, budgetCarry: next, updatedAt: Date.now() };
    upsertIn(d, 'budgets', b);
  });
}

/** Убрать лимит. Возвращает отмену: тот же бюджет с датой начала и накопленным переносом */
export function removeBudget(id: string): () => void {
  const b = useFinance.getState().data?.budgets.find((x) => x.id === id);
  if (b) mutateFinance((d) => removeIn(d, 'budgets', id));
  // перенос остаётся в настройках: без бюджета он ни на что не влияет, а при отмене всё возвращается как было
  return () => {
    if (b) mutateFinance((d) => upsertIn(d, 'budgets', b));
  };
}

// ---------- Подписки ----------

export function saveSubscription(s: Omit<Subscription, 'updatedAt'>) {
  mutateFinance((d) => upsertIn(d, 'subscriptions', clean({ ...s, amount: r2(s.amount), every: Math.max(1, Math.round(s.every || 1)), updatedAt: 0 })));
}

export function deleteSubscription(id: string) {
  mutateFinance((d) => removeIn(d, 'subscriptions', id));
}

/** «Похоже на подписку» → «Добавить»: подписка с найденными полями (можно отменить) */
export function addDetectedSubscription(c: SubCandidate) {
  const id = uid();
  saveSubscription({
    id,
    name: c.name,
    amount: c.amount,
    accountId: c.accountId,
    categoryId: c.categoryId,
    period: c.period,
    every: 1,
    nextDate: c.nextDate,
    anchorDay: Number(c.nextDate.slice(8)),
    active: true,
    remindDays: 1,
  });
  toast(t('Добавлено в регулярные платежи: {name}', { name: c.name }), { label: t('Отменить'), run: () => deleteSubscription(id) });
}

/** «Не подписка»: больше не предлагать это описание */
export function dismissDetectedSubscription(key: string) {
  const cur = useFinance.getState().data?.prefs.subsDismissed ?? [];
  if (!cur.includes(key)) setFinancePrefs({ subsDismissed: [...cur, key] });
}

/** «Оплачено»: записать расход и перенести дату следующего платежа */
export function paySubscription(id: string, date = todayYmd()): Transaction | null {
  const d = useFinance.getState().data;
  const s = d?.subscriptions.find((x) => x.id === id);
  if (!d || !s) return null;
  if (!accountMap(d).has(s.accountId)) {
    toast(t('Выберите счёт для этого платежа'));
    return null;
  }
  const prevNext = s.nextDate;
  // id по подписке и сроку: оплату одного срока на двух устройствах синхронизация сольёт в одну операцию
  const txId = `sub-${s.id}-${prevNext}`;
  if (d.transactions.some((x) => x.id === txId)) {
    toast(t('Этот платёж уже записан'));
    return null;
  }
  const tx = addTransaction({ type: s.income ? 'income' : 'expense', amount: s.amount, accountId: s.accountId, categoryId: s.categoryId, date, note: s.name, subscriptionId: s.id }, { id: txId });
  mutateFinance((x) => {
    const y = x.subscriptions.find((z) => z.id === id);
    if (!y) return;
    y.nextDate = advanceSub(y, y.nextDate);
    y.updatedAt = Date.now();
  });
  if (tx)
    toast(s.income ? t('Получено: {name}', { name: s.name }) : t('Оплачено: {name}', { name: s.name }), {
      label: t('Отменить'),
      run: () =>
        mutateFinance((x) => {
          removeIn(x, 'transactions', tx.id);
          const y = x.subscriptions.find((z) => z.id === id);
          if (y) {
            y.nextDate = prevNext;
            y.updatedAt = Date.now();
          }
        }),
    });
  return tx;
}

/** Пропустить платёж (перенести дату без операции) */
export function skipSubscription(id: string) {
  mutateFinance((d) => {
    const y = d.subscriptions.find((z) => z.id === id);
    if (!y) return;
    y.nextDate = advanceSub(y, y.nextDate);
    y.updatedAt = Date.now();
  });
}

// ---------- Долги ----------

export function saveDebt(x: Omit<Debt, 'updatedAt'>) {
  mutateFinance((d) => upsertIn(d, 'debts', clean({ ...x, amount: r2(x.amount), updatedAt: 0 })));
}

export function deleteDebt(id: string) {
  mutateFinance((d) => removeIn(d, 'debts', id));
}

/** Частичное погашение; при полном — долг закрывается */
export function addDebtPayment(id: string, amount: number, date = todayYmd()) {
  mutateFinance((d) => {
    const x = d.debts.find((y) => y.id === id);
    if (!x || !(amount > 0)) return;
    const p: DebtPayment = { id: uid(), date, amount: r2(amount) };
    x.payments = [...x.payments, p];
    const paid = x.payments.reduce((a, q) => a + q.amount, 0);
    if (paid >= x.amount - 0.005) x.closed = true;
    x.updatedAt = Date.now();
  });
}

export function removeDebtPayment(id: string, paymentId: string) {
  mutateFinance((d) => {
    const x = d.debts.find((y) => y.id === id);
    if (!x) return;
    x.payments = x.payments.filter((p) => p.id !== paymentId);
    // удалили возврат у погашенного долга — он снова открыт
    if (x.closed && x.payments.reduce((a, q) => a + q.amount, 0) < x.amount - 0.005) x.closed = false;
    x.updatedAt = Date.now();
  });
}

// ---------- Настройки ----------

export function setFinancePrefs(patch: Partial<Omit<FinancePrefs, 'updatedAt'>>) {
  mutateFinance((d) => void (d.prefs = clean({ ...d.prefs, ...patch, updatedAt: Date.now() })));
}

let ratesBusy: Promise<boolean> | null = null;
/**
 * Обновить курсы из сети (если автокурсы включены и пора; force — сейчас). true — курсы обновлены.
 * Без сети и при ошибке — false, прежние курсы остаются.
 */
export function refreshRates(force = false, fetcher?: typeof fetch, extra: string[] = []): Promise<boolean> {
  const d = useFinance.getState().data;
  if (!d || !(force || ratesStale(d))) return Promise.resolve(false);
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return Promise.resolve(false);
  ratesBusy ??= (async () => {
    try {
      const { rates } = await fetchUsdRates(fetcher);
      const cur = useFinance.getState().data;
      if (!cur) return false;
      // extra — валюта, которую только что выбрали для операции (её курса ещё нет)
      const fresh = crossRates(rates, cur.prefs.mainCurrency, [...new Set([...usedCurrencies(cur), ...extra])]);
      setFinancePrefs({ rates: { ...cur.prefs.rates, ...fresh }, ratesAt: Date.now(), autoRates: true });
      return Object.keys(fresh).length > 0;
    } catch {
      return false;
    } finally {
      ratesBusy = null;
    }
  })();
  return ratesBusy;
}

export { upcomingPayments } from './model';
