/**
 * Данные для виджетов «Финансы» и «Фокус» (iPhone и Android) — без зависимостей от хранилищ, проверяется тестами.
 * Суммы приходят уже отформатированными (валюта, разряды — как в приложении); день и месяц — чтобы виджет
 * после полуночи не показывал вчерашние траты как сегодняшние.
 */
import { budgetLevel, fmtMoney, limitOf, monthDayOf, monthEnd, monthStart, r2, sortedAccounts, sortedCategories, summarize, totalBudget, type FinanceData } from '../finance/model';
import { isActive, type TaskItem, type TaskTemplate } from '../tasks/model';
import { t } from '../i18n/index';

export interface FinanceWidget {
  /** день и месяц, за которые посчитано: «2026-11-19», «2026-11» */
  d: string;
  m: string;
  /** месяц начинается не с 1-го: его первый и последний день */
  ms?: string;
  me?: string;
  /** основная валюта */
  cur: string;
  /** потрачено сегодня и за месяц (числа и строки «12 500 ₸») */
  td: number;
  mo: number;
  tds: string;
  mos: string;
  /** «0 ₸» — после полуночи (или в новом месяце), пока приложение не прислало новые данные */
  zs: string;
  /** месячный бюджет: лимит, доля 0..1+, остаток (или перерасход — over: 1), уровень */
  lim?: number;
  lims?: string;
  p?: number;
  lfs?: string;
  over?: 1;
  lv?: 'ok' | 'warn' | 'over';
  /** запись траты прямо в виджете; нет подходящего счёта или категорий — нет и поля */
  add?: FinanceAdd;
}

/** Счёт, его название, знаков после запятой и категории расхода (c — цвет) */
export interface FinanceAdd {
  acc: string;
  an: string;
  dec: 0 | 2;
  cats: { id: string; e: string; n: string; c?: string }[];
}

/** JSON для виджетов. Обрезка названия может разделить эмодзи пополам, а JSON с половиной iPhone не читает целиком */
export const widgetJson = (data: unknown): string => JSON.stringify(data, (_, v) => (typeof v === 'string' ? v.replace(/\p{Cs}/gu, '') : v));

const cut = (s: string, max: number) => {
  const x = s.replace(/\s+/g, ' ').trim();
  return x.length > max ? x.slice(0, max - 1).trimEnd() + '…' : x;
};

const FREQ_DAYS = 90;
const MAX_CATS = 8;

/** Валюты, где дробной частью не пользуются */
const WHOLE = new Set(['KZT', 'UZS', 'AMD', 'JPY', 'KRW', 'VND']);
export const curDec = (cur: string): 0 | 2 => (WHOLE.has(cur) ? 0 : 2);

/** Для записи траты в виджете: последний счёт расхода в основной валюте и частые категории */
export function financeAdd(d: FinanceData, now = Date.now()): FinanceAdd | null {
  const cur = d.prefs.mainCurrency || 'KZT';
  const accounts = new Map(sortedAccounts(d).filter((a) => a.currency === cur).map((a) => [a.id, a]));
  const all = sortedCategories(d, 'expense');
  if (!accounts.size || !all.length) return null;
  let last: FinanceData['transactions'][number] | undefined;
  const used = new Map<string, number>();
  for (const x of d.transactions) {
    if (x.type !== 'expense') continue;
    if (accounts.has(x.accountId) && x.createdAt >= (last?.createdAt ?? 0)) last = x;
    // по дате траты: импорт старой выписки не делает категории частыми
    if (x.categoryId && Date.parse(x.date) > now - FREQ_DAYS * 86400000) used.set(x.categoryId, (used.get(x.categoryId) ?? 0) + 1);
  }
  const account = (last && accounts.get(last.accountId)) ?? [...accounts.values()][0];
  const cats = all
    .map((c) => ({ c, n: used.get(c.id) ?? 0 }))
    .sort((a, b) => b.n - a.n)
    .slice(0, MAX_CATS)
    .map(({ c }) => ({ id: c.id, e: c.emoji || '', n: cut(c.name, 20) || t('Категория'), ...(c.color ? { c: c.color } : {}) }));
  return { acc: account.id, an: cut(account.name, 24), dec: curDec(cur), cats };
}

/** Траты за сегодня и месяц и общий бюджет месяца; null — финансами ещё не пользовались */
export function financeWidget(d: FinanceData | null | undefined, today: string): FinanceWidget | null {
  if (!d) return null;
  const cur = d.prefs?.mainCurrency || 'KZT';
  const td = r2(summarize(d, { from: today, to: today }).expense);
  const day = monthDayOf(d);
  const [ms, me] = [monthStart(today, day), monthEnd(today, day)];
  const mo = r2(summarize(d, { from: ms, to: me }).expense);
  const out: FinanceWidget = { d: today, m: today.slice(0, 7), cur, td, mo, tds: fmtMoney(td, cur), mos: fmtMoney(mo, cur), zs: fmtMoney(0, cur) };
  if (day > 1) Object.assign(out, { ms, me });
  const b = totalBudget(d);
  if (b && b.limit > 0) {
    // с переносом остатка — то же число, что в «Финансах» и на «Сегодня»
    const lim = limitOf(d, b, today, today);
    const left = r2(lim - mo);
    out.lim = lim;
    out.lims = fmtMoney(lim, cur);
    out.p = lim > 0 ? Math.round((mo / lim) * 1000) / 1000 : mo > 0 ? 1 : 0;
    out.lfs = fmtMoney(Math.abs(left), cur);
    if (left < 0) out.over = 1;
    out.lv = budgetLevel(mo, lim);
  }
  const add = financeAdd(d);
  if (add) out.add = add;
  return out;
}

// ---------- «Сегодня» ----------

const MAX_QUICK = 8;
const QUICK_LEN = 40;
const titleKey = (s: string) => s.toLowerCase().replace(/ё/g, 'е');

/**
 * Частые задачи для кнопок виджета: шаблоны и названия, созданные не меньше 2 раз за 90 дней.
 * Название добавляется буквально, поэтому длинные не обрезаются, а пропускаются.
 */
export function quickTasks(d: { tasks: TaskItem[]; templates?: TaskTemplate[] }, today: string, now = Date.now()): string[] {
  const skip = new Set(d.tasks.filter((x) => isActive(x) && (x.repeat || x.date === today)).map((x) => titleKey(one(x.title))));
  const out: string[] = [];
  const add = (title: string) => {
    const s = one(title);
    const k = titleKey(s);
    if (!s || s.length > QUICK_LEN || skip.has(k) || out.length >= MAX_QUICK) return;
    skip.add(k);
    out.push(s);
  };
  for (const x of [...(d.templates ?? [])].sort((a, b) => b.createdAt - a.createdAt)) add(x.title || x.name);
  const freq = new Map<string, { title: string; n: number; at: number }>();
  for (const x of d.tasks) {
    if (x.deleted || x.repeat || x.createdAt < now - FREQ_DAYS * 86400000) continue;
    const title = one(x.title);
    const f = freq.get(titleKey(title)) ?? { title, n: 0, at: 0 };
    f.n++;
    if (x.createdAt > f.at) Object.assign(f, { title, at: x.createdAt });
    freq.set(titleKey(title), f);
  }
  for (const f of [...freq.values()].filter((x) => x.n > 1).sort((a, b) => b.n - a.n || b.at - a.at)) add(f.title);
  if (out.length < 4) for (const s of [t('Позвонить'), t('Купить продукты'), t('Ответить на письма'), t('Оплатить счета')]) add(s);
  return out;
}

const one = (s: string) => s.replace(/\s+/g, ' ').trim();

/**
 * Задач больше лимита: все сегодняшние остаются, просроченные и будущие урезаются поровну (ближайшие к сегодня остаются).
 * list — по возрастанию даты. tn — настоящие количества [просрочено, сегодня], если список урезан.
 */
export function trimTasks<T extends { date?: string }>(list: T[], today: string, max: number): { list: T[]; tn?: [number, number] } {
  if (list.length <= max) return { list };
  const over = list.filter((x) => x.date! < today);
  const now = list.filter((x) => x.date === today);
  const next = list.filter((x) => x.date! > today);
  const room = Math.max(0, max - now.length);
  const half = Math.floor(room / 2);
  const nOver = Math.min(over.length, Math.max(room - next.length, room - half));
  const nNext = Math.min(next.length, room - nOver);
  return { list: [...over.slice(over.length - nOver), ...now, ...next.slice(0, nNext)], tn: [over.length, now.length] };
}

/** Таймер фокуса не запущен: что показать на виджете («Фокус 25 мин» или «Секундомер») */
export interface FocusIdle {
  /** 1 — секундомер */
  sw?: 1;
  /** длительность помодоро, минуты */
  min: number;
}

export function focusIdle(mode: 'pomo' | 'stopwatch', workMin: number | undefined): FocusIdle {
  const min = Math.max(1, Math.round(workMin || 25));
  return mode === 'stopwatch' ? { sw: 1, min } : { min };
}
