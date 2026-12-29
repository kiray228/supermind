/**
 * Финансы: типы данных, значения по умолчанию и расчёты (балансы, бюджеты, подписки, долги).
 * Все суммы — числа в основных единицах (тенге, рубли…) с точностью до копеек.
 */
import { addDaysYmd, fromYmd, todayYmd, toYmd } from '../utils/mapTasks';
import { DEC, intlDates, isEn, isEs, isRtl, LOCALE, more, sysLangs, t, tn } from '../i18n/index';
import { fmtDate, monthYear } from '../i18n/dates';

export type TxType = 'expense' | 'income' | 'transfer';
export type CatKind = 'expense' | 'income';

export interface Account {
  id: string;
  name: string;
  emoji: string;
  color: string;
  currency: string;
  /** начальный остаток */
  initial: number;
  archived?: boolean;
  order: number;
  updatedAt: number;
}

export interface Transaction {
  id: string;
  type: TxType;
  /** положительная сумма в валюте счёта accountId */
  amount: number;
  accountId: string;
  /** перевод: счёт зачисления и сумма в его валюте */
  toAccountId?: string;
  toAmount?: number;
  categoryId?: string;
  date: string;
  time?: string;
  note?: string;
  tags: string[];
  subscriptionId?: string;
  /** часть разделённой покупки: у всех частей один splitId (id исходной операции) */
  splitId?: string;
  /** введено в другой валюте (например, ₸ со счёта в юанях): сумма как ввели; amount — пересчёт по курсу в валюту счёта */
  orig?: { amount: number; currency: string };
  /** расход записан и в семейный бюджет: id общего доступа (together) */
  family?: string;
  createdAt: number;
  updatedAt: number;
}

export interface Category {
  id: string;
  name: string;
  emoji: string;
  color: string;
  kind: CatKind;
  order: number;
  updatedAt: number;
}

/** Месячный лимит в основной валюте. Без categoryId — общий бюджет */
export interface Budget {
  id: string;
  categoryId?: string;
  limit: number;
  /** когда лимит задан впервые (правка лимита не меняет); у старых записей нет */
  createdAt?: number;
  updatedAt: number;
}

/**
 * Перенос остатка бюджета. Лежит в настройках, а не в самом бюджете: версии до 1.64 при правке лимита
 * собирают бюджет заново и потеряли бы поле, а настройки сохраняют целиком.
 */
export interface BudgetCarry {
  /** с какого месяца копится остаток: «2026-12» */
  from: string;
  /** прежние лимиты: месяц → лимит, действовавший по этот месяц включительно */
  was?: Record<string, number>;
}

export type SubPeriod = 'week' | 'month' | 'year';

export interface Subscription {
  id: string;
  name: string;
  /** регулярный доход (зарплата, аренда от жильцов); нет — расход */
  income?: boolean;
  amount: number;
  accountId: string;
  categoryId?: string;
  period: SubPeriod;
  /** каждые N недель/месяцев/лет */
  every: number;
  nextDate: string;
  /** день месяца, от которого считаются ежемесячные платежи (31 → 28/30/31) */
  anchorDay?: number;
  active: boolean;
  /** напомнить за N дней (меньше 0 — не напоминать) */
  remindDays: number;
  note?: string;
  updatedAt: number;
}

export interface DebtPayment {
  id: string;
  date: string;
  amount: number;
}

export interface Debt {
  id: string;
  /** owe — «Я должен», lent — «Мне должны» */
  kind: 'owe' | 'lent';
  person: string;
  amount: number;
  currency: string;
  date: string;
  dueDate?: string;
  note?: string;
  payments: DebtPayment[];
  closed: boolean;
  /** напомнить в 09:00 в день «вернуть до» */
  remind?: boolean;
  updatedAt: number;
}

export interface FinancePrefs {
  mainCurrency: string;
  /** курс: 1 единица валюты = rates[код] единиц основной валюты */
  rates: Record<string, number>;
  /** курсы автоматически (finance/rates.ts); не задано — включены, пока нет курсов, введённых вручную */
  autoRates?: boolean;
  /** когда курсы последний раз обновлены автоматически */
  ratesAt?: number;
  lastAccountId?: string;
  /** о каких бюджетах уже предупредили в этом месяце: id бюджета → месяц «2026-12» (время настроек не трогает) */
  budgetWarned?: Record<string, string>;
  /** остаток переходит на следующий месяц: id бюджета → с какого месяца (limitOf) */
  budgetCarry?: Record<string, BudgetCarry>;
  /** «Не подписка»: ключи повторяющихся платежей, которые не предлагать как подписку (subsDetect.ts) */
  subsDismissed?: string[];
  /** слова категорий: id категории → «Magnum», «пекарня» — такие операции попадают в неё сами (words.ts) */
  catWords?: Record<string, string[]>;
  /** с какого числа начинается месяц в финансах (день зарплаты): 2–31, 31 — последний день; нет — с 1-го (monthDayOf) */
  monthDay?: number;
  updatedAt: number;
}

export interface FinanceData {
  version: 1;
  accounts: Account[];
  transactions: Transaction[];
  categories: Category[];
  budgets: Budget[];
  subscriptions: Subscription[];
  debts: Debt[];
  prefs: FinancePrefs;
  /** удалённые сущности: id → когда удалены (чтобы синхронизация их не вернула) */
  gone?: Record<string, number>;
}

export type EntityKey = 'accounts' | 'transactions' | 'categories' | 'budgets' | 'subscriptions' | 'debts';
export const ENTITY_KEYS: EntityKey[] = ['accounts', 'transactions', 'categories', 'budgets', 'subscriptions', 'debts'];

// ---------- Валюты и деньги ----------

export const CURRENCIES: { code: string; symbol: string; name: string }[] = [
  { code: 'KZT', symbol: '₸', name: t('Тенге') },
  { code: 'RUB', symbol: '₽', name: t('Рубль') },
  { code: 'USD', symbol: '$', name: t('Доллар США') },
  { code: 'EUR', symbol: '€', name: t('Евро') },
  { code: 'UZS', symbol: 'сўм', name: t('Узбекский сум') },
  { code: 'KGS', symbol: 'сом', name: t('Киргизский сом') },
  { code: 'UAH', symbol: '₴', name: t('Гривна') },
  { code: 'BYN', symbol: 'Br', name: t('Белорусский рубль') },
  { code: 'GEL', symbol: '₾', name: t('Лари') },
  { code: 'AMD', symbol: '֏', name: t('Драм') },
  { code: 'AZN', symbol: '₼', name: t('Манат') },
  { code: 'TRY', symbol: '₺', name: t('Турецкая лира') },
  { code: 'CNY', symbol: '¥', name: t('Юань') },
  { code: 'GBP', symbol: '£', name: t('Фунт стерлингов') },
  { code: 'AED', symbol: 'AED', name: t('Дирхам ОАЭ') },
  { code: 'THB', symbol: '฿', name: t('Бат') },
  // Латинская Америка (испанский интерфейс)
  { code: 'MXN', symbol: 'MX$', name: t('Мексиканское песо') },
  { code: 'ARS', symbol: 'AR$', name: t('Аргентинское песо') },
  { code: 'COP', symbol: 'COL$', name: t('Колумбийское песо') },
  { code: 'CLP', symbol: 'CLP$', name: t('Чилийское песо') },
  { code: 'PEN', symbol: 'S/', name: t('Перуанский соль') },
  { code: 'UYU', symbol: '$U', name: t('Уругвайское песо') },
  { code: 'BOB', symbol: 'Bs', name: t('Боливиано') },
  { code: 'PYG', symbol: '₲', name: t('Гуарани') },
  { code: 'GTQ', symbol: 'Q', name: t('Кетсаль') },
  { code: 'CRC', symbol: '₡', name: t('Костариканский колон') },
  { code: 'DOP', symbol: 'RD$', name: t('Доминиканское песо') },
  // Азия, Европа, Ближний Восток, Северная Америка (остальные языки интерфейса)
  { code: 'JPY', symbol: 'JP¥', name: t('Иена') },
  { code: 'KRW', symbol: '₩', name: t('Южнокорейская вона') },
  { code: 'INR', symbol: '₹', name: t('Индийская рупия') },
  { code: 'IDR', symbol: 'Rp', name: t('Индонезийская рупия') },
  { code: 'VND', symbol: '₫', name: t('Донг') },
  { code: 'TWD', symbol: 'NT$', name: t('Новый тайваньский доллар') },
  { code: 'HKD', symbol: 'HK$', name: t('Гонконгский доллар') },
  { code: 'BRL', symbol: 'R$', name: t('Бразильский реал') },
  { code: 'PLN', symbol: 'zł', name: t('Злотый') },
  { code: 'CHF', symbol: 'CHF', name: t('Швейцарский франк') },
  { code: 'SAR', symbol: 'SAR', name: t('Саудовский риял') },
  { code: 'EGP', symbol: 'E£', name: t('Египетский фунт') },
  { code: 'CAD', symbol: 'CA$', name: t('Канадский доллар') },
  { code: 'AUD', symbol: 'A$', name: t('Австралийский доллар') },
];
if (more) {
  // в новых языках названия валют даёт система, а своя валюта — без уточнения страны: «¥», а не «JP¥»
  const names = new Intl.DisplayNames(LOCALE, { type: 'currency' });
  for (const c of CURRENCIES) c.name = names.of(c.code) ?? c.name;
}

/** Валюта страны из языка системы для испанского интерфейса: es-MX → MXN, es-ES → EUR; без страны (es-419) — доллар */
const ES_REGION_CUR: Record<string, string> = {
  MX: 'MXN', AR: 'ARS', CO: 'COP', CL: 'CLP', PE: 'PEN', UY: 'UYU', BO: 'BOB', PY: 'PYG', GT: 'GTQ', CR: 'CRC', DO: 'DOP',
  ES: 'EUR', US: 'USD', EC: 'USD', SV: 'USD', PA: 'USD', PR: 'USD',
};
export function esCurrency(locale: string): string {
  const region = /^es[-_]([A-Za-z]{2})(?![A-Za-z])/.exec(locale)?.[1]?.toUpperCase();
  return (region && ES_REGION_CUR[region]) || 'USD';
}
/** Валюта страны из языка системы: de-CH → CHF, pt-PT → EUR, en-IN → INR */
const REGION_CUR: Record<string, string> = {
  US: 'USD', GB: 'GBP', IE: 'EUR', IN: 'INR', CA: 'CAD', AU: 'AUD', DE: 'EUR', AT: 'EUR', CH: 'CHF', LI: 'CHF', FR: 'EUR', BE: 'EUR', LU: 'EUR',
  NL: 'EUR', IT: 'EUR', PT: 'EUR', BR: 'BRL', JP: 'JPY', KR: 'KRW', CN: 'CNY', TW: 'TWD', HK: 'HKD', TR: 'TRY', SA: 'SAR', AE: 'AED', EG: 'EGP',
  ID: 'IDR', VN: 'VND', TH: 'THB', PL: 'PLN', UA: 'UAH',
};
export function regionCurrency(list: readonly string[], match: RegExp, other: string): string {
  const region = /[-_]([A-Za-z]{2})(?![A-Za-z])/.exec(list.find((l) => match.test(l)) ?? '')?.[1]?.toUpperCase();
  return (region && REGION_CUR[region]) || other;
}
/** Телефон с английским интерфейсом в Казахстане: язык системы — en-US, а валюта — тенге. Видно по часовому поясу */
const KZ_ZONES = /^Asia\/(Almaty|Qyzylorda|Qostanay|Aqtobe|Aqtau|Atyrau|Oral)$/;
const inKz = () => KZ_ZONES.test(new Intl.DateTimeFormat().resolvedOptions().timeZone ?? '');
/** Основная валюта новых данных: по-русски и по-казахски — тенге, на остальных языках — валюта страны */
export const DEFAULT_CUR = more ? regionCurrency(sysLangs(), more.match, more.cur) : isEs ? esCurrency(LOCALE) : isEn && !inKz() ? regionCurrency(sysLangs(), /^en\b/i, 'USD') : 'KZT';

/** Арабские сокращения валют: в арабском интерфейсе вместо латинских букв */
const AR_SYMBOL: Record<string, string> = { SAR: 'ر.س', AED: 'د.إ', EGP: 'ج.م' };

export function curSymbol(code: string): string {
  if (code === 'JPY' && LOCALE === 'ja-JP') return '¥';
  if (isRtl && AR_SYMBOL[code]) return AR_SYMBOL[code];
  return CURRENCIES.find((c) => c.code === code)?.symbol ?? code;
}

export const r2 = (x: number) => Math.round((x + Number.EPSILON) * 100) / 100;

const nfCache = new Map<string, Intl.NumberFormat>();
function nf(frac: boolean): Intl.NumberFormat {
  const k = frac ? 'f' : 'i';
  let f = nfCache.get(k);
  if (!f) {
    f = new Intl.NumberFormat(LOCALE, { minimumFractionDigits: frac ? 2 : 0, maximumFractionDigits: frac ? 2 : 0 });
    nfCache.set(k, f);
  }
  return f;
}

const nf1 = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 1 });
/** Знак между разрядами по правилам языка: «,» в английском и японском, «.» в немецком, пробел в русском */
const GROUP = nf(false).formatToParts(1234567).find((p) => p.type === 'group')?.value ?? '';
/** Новые языки: валюта впереди — «¥3,894», «₹1,200», «R$ 58» */
const CUR_FIRST = !more ? null : /^(zh|ja|ko|hi|th|tr)/.test(more.tag) ? '' : /^(pt|id|nl)/.test(more.tag) ? '\u00a0' : null;
/** Счёт не тысячами: 万 и 億, 만 и 억, लाख и करोड़ — коротко умеет только система */
const BIG = more && /^(zh|ja|ko)/.test(more.tag) ? [1e4, 1e8, 1e12] : more?.tag === 'hi-IN' ? [1e3, 1e5, 1e7] : undefined;
const big = (BIG ? [0, 1] : []).map((d) => new Intl.NumberFormat(LOCALE, { notation: 'compact', maximumFractionDigits: d, useGrouping: true }));
/** «5.8万», но «1,449만»: дробь — только у чисел короче трёх знаков */
const compactBig = (a: number, units: number[]) => big[a / (units.filter((u) => u <= a).pop() ?? 1) >= 99.95 ? 0 : 1].format(a);
/**
 * Разряды — пробелами («12 500.50», «12 500,50») в русском, английском, казахском и испанском. На языках more.ts —
 * как принято там («57,966», «57.966»). Десятичный разделитель — как в локали (в испанском зависит от страны)
 */
const spaced = (s: string) => (more ? s : DEC === '.' ? s.replace(/,/g, '\u00a0') : s.replace(/\./g, '\u00a0'));

/** Число без валюты: «12 500» / «12 500,50» */
export function fmtNum(x: number): string {
  const v = r2(x);
  return spaced(nf(!Number.isInteger(v)).format(Math.abs(v) < 0.005 ? 0 : v));
}

/** Валюты без копеек: «¥12,831», а не «¥12,831.25» */
const NO_CENTS = new Set(['JPY', 'KRW', 'VND', 'IDR', 'CLP', 'PYG']);

/** Сумма с валютой. sign — показывать «+» у положительных */
export function fmtMoney(x: number, cur: string, opts: { sign?: boolean; compact?: boolean } = {}): string {
  const v = r2(x);
  let body: string;
  if (opts.compact && Math.abs(v) >= 10000) {
    const a = Math.abs(v);
    body = BIG ? compactBig(a, BIG) : a >= 1e9 ? t('{n} млрд', { n: nf1.format(a / 1e9) }) : a >= 1e6 ? t('{n} млн', { n: nf1.format(a / 1e6) }) : t('{n} тыс.', { n: spaced(nf(false).format(Math.round(a / 1000))) });
  } else body = fmtNum(NO_CENTS.has(cur) ? Math.round(Math.abs(v)) : Math.abs(v));
  const sign = v < 0 ? '−' : opts.sign && v > 0 ? '+' : '';
  const s = CUR_FIRST === null ? `${sign}${body} ${curSymbol(cur)}` : `${sign}${curSymbol(cur)}${CUR_FIRST}${body}`;
  // в арабской строке сумма — отдельный кусок справа налево (RLI…PDI), а знак держится слева от цифр (LRM), как в самой арабской локали
  return isRtl ? `\u2067${sign && '\u200e'}${s}\u2069` : s;
}

/** Доля в процентах: у мелкой — «<1%», а не «0%»; 100% — только когда это всё */
export function pctText(v: number, total: number): string {
  if (!(total > 0) || !(v > 0)) return '0%';
  const p = (v / total) * 100;
  return p < 1 ? '<1%' : `${v < total ? Math.min(99, Math.round(p)) : 100}%`;
}

/**
 * Поле суммы: разряды пробелами по мере ввода («10000» → «10 000», «1234567,5» → «1 234 567,5»).
 * Выражения («1200+350», «4,5к») и всё необычное — как ввели.
 */
export function groupDigits(s: string): string {
  const m = s.match(/^\s*(-?)([\d\s  ]*)([.,]\d*)?\s*$/);
  if (!m) return s;
  const int = m[2].replace(/\D/g, '');
  if (!int && !m[3]) return s.trim() === '-' ? '-' : s.replace(/\s+/g, '');
  return m[1] + int.replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + (m[3] ?? '');
}

/** Число для поля ввода (правка): 12500.5 → «12 500,5» (десятичный знак — свой, иначе «1,234» прочтётся как тысяча) */
export const fmtInputNum = (x: number | undefined) => (x === undefined || !Number.isFinite(x) ? '' : groupDigits(String(x).replace('.', DEC)));

/** Слова тысяч и миллионов на всех языках: их же пишет fmtMoney в коротком виде */
const MONEY_UNITS: readonly [RegExp, number][] = [
  [/^(?:к|k|тыс\.?|тис\.?|мың|mil|mila|tsd\.?|bin|rb|ribu|tys\.?|nghìn|ngàn|ألف|हज़ार|हजार|พัน|千|천)$/, 1e3],
  [/^(?:万|萬|만|หมื่น)$/, 1e4],
  [/^(?:लाख|แสน)$/, 1e5],
  [/^(?:млн\.?|mln\.?|m|м|mio\.?|mi|mn|jt|juta|tr|triệu|مليون|ล้าน|百万|백만)$/, 1e6],
  [/^करोड़$/, 1e7],
  [/^(?:亿|億|억)$/, 1e8],
];

/** Разбор суммы из поля ввода: «1 200,5» → 1200.5 */
export function parseMoneyInput(s: string): number {
  // «4,5к», «12k», «1,2 млн» — тысячи и миллионы (знак валюты в конце не мешает)
  const k = s.trim().toLowerCase().replace(/[\s  ]*(?:[\p{Sc}]|zł|kč|元|円|원)$/u, '').match(/^(.*\d)[\s  ]*(\D+)$/);
  const unit = k && MONEY_UNITS.find(([re]) => re.test(k[2]));
  if (k && unit) {
    const base = parseMoneyInput(k[1]);
    return Number.isFinite(base) ? r2(base * unit[1]) : NaN;
  }
  const t = s.replace(/[\s ]/g, '').replace(/[−–]/g, '-').replace(/[^\d.,+-]/g, '');
  // простая арифметика «1200+350», «1.200,50+300» — каждое слагаемое разбирается отдельно; ошибка в любом — ошибка
  if (/^[\d.,]+([+-][\d.,]+)+$/.test(t)) {
    const parts = t.match(/[+-]?[\d.,]+/g) ?? [];
    let sum = 0;
    for (const p of parts) {
      const v = moneyTerm(p.replace(/^[+-]/, ''));
      if (!Number.isFinite(v)) return NaN;
      sum += p.startsWith('-') ? -v : v;
    }
    return r2(sum);
  }
  const neg = t.startsWith('-');
  const v = moneyTerm(t.replace(/^[+-]/, ''));
  return Number.isFinite(v) ? r2(neg ? -v : v) : NaN;
}

/** «1,200» по-английски и по-японски, «1.200» по-немецки — тысячи, если это знак разрядов языка и после него ровно три цифры */
const THOUSANDS = GROUP === ',' ? /^[1-9]\d{0,2}(,\d{3})+$/ : GROUP === '.' ? /^[1-9]\d{0,2}(\.\d{3})+$/ : undefined;

/** Одно число: «1.200,50» / «1,200.50» — дробный разделитель тот, что правее; «1200,5» — запятая дробная */
function moneyTerm(t: string): number {
  if (!t || !/\d/.test(t)) return NaN;
  if (THOUSANDS?.test(t)) return Number(t.replace(/[.,]/g, ''));
  if (t.includes(',') && t.includes('.')) t = t.lastIndexOf(',') > t.lastIndexOf('.') ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
  else if (t.includes(',')) t = (t.match(/,/g) ?? []).length > 1 ? t.replace(/,/g, '') : t.replace(',', '.');
  else if ((t.match(/\./g) ?? []).length > 1) t = t.replace(/\./g, '');
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
}

/** Курс валюты: как сумма, но без округления до копеек — «0,0061» за иену */
export function parseRate(s: string): number {
  const t = s.replace(/[\s\u00a0\u202f]/g, '');
  return /^[\d.,]+$/.test(t) ? moneyTerm(t) : parseMoneyInput(s);
}

// ---------- Категории по умолчанию ----------

export const COLORS = ['#22c55e', '#f97316', '#3b82f6', '#8b5cf6', '#06b6d4', '#ef4444', '#ec4899', '#a855f7', '#6366f1', '#0ea5e9', '#f43f5e', '#14b8a6', '#d946ef', '#f59e0b', '#84cc16', '#64748b'];

export const EMOJIS = [
  '🛒', '🍽️', '☕', '🚕', '🚌', '⛽', '🏠', '💡', '📱', '🌐', '💊', '🏥', '👕', '👟', '🎮', '🎬', '🔁', '📚', '🎁', '✈️', '🏖️', '💅', '🧸', '🐾', '📦',
  '💼', '🛠️', '💳', '🏦', '🏷️', '💰', '💵', '💸', '🪙', '📈', '🚗', '🏋️', '🎵', '🍔', '🍺', '🧾', '🔧', '🎓', '👶', '❤️', '⭐',
];

/** Постоянные id: на всех устройствах одинаковые, синхронизация не создаёт дубликатов */
const DEFAULT_CATS: [string, string, string, string, CatKind][] = [
  ['c-food', t('Продукты'), '🛒', '#22c55e', 'expense'],
  ['c-cafe', t('Кафе и рестораны'), '🍽️', '#f97316', 'expense'],
  ['c-transport', t('Транспорт'), '🚕', '#3b82f6', 'expense'],
  ['c-home', t('Дом и ЖКХ'), '🏠', '#8b5cf6', 'expense'],
  ['c-mobile', t('Связь и интернет'), '📱', '#06b6d4', 'expense'],
  ['c-health', t('Здоровье'), '💊', '#ef4444', 'expense'],
  ['c-clothes', t('Одежда'), '👕', '#ec4899', 'expense'],
  ['c-fun', t('Развлечения'), '🎮', '#a855f7', 'expense'],
  ['c-subs', t('Подписки'), '🔁', '#6366f1', 'expense'],
  ['c-edu', t('Образование'), '📚', '#0ea5e9', 'expense'],
  ['c-gifts', t('Подарки'), '🎁', '#f43f5e', 'expense'],
  ['c-travel', t('Путешествия'), '✈️', '#14b8a6', 'expense'],
  ['c-beauty', t('Красота'), '💅', '#d946ef', 'expense'],
  ['c-kids', t('Дети'), '🧸', '#f59e0b', 'expense'],
  ['c-pets', t('Животные'), '🐾', '#84cc16', 'expense'],
  ['c-other', t('Другое'), '📦', '#64748b', 'expense'],
  ['i-salary', t('Зарплата'), '💼', '#16a34a', 'income'],
  ['i-side', t('Подработка'), '🛠️', '#0ea5e9', 'income'],
  ['i-gifts', t('Подарки'), '🎁', '#f43f5e', 'income'],
  ['i-cashback', t('Кэшбэк'), '💳', '#f59e0b', 'income'],
  ['i-interest', t('Проценты'), '🏦', '#6366f1', 'income'],
  ['i-sale', t('Продажа'), '🏷️', '#14b8a6', 'income'],
  ['i-other', t('Другое'), '💰', '#64748b', 'income'],
];

// updatedAt = 1: любая правка пользователя на другом устройстве новее значений по умолчанию
export function defaultCategories(): Category[] {
  return DEFAULT_CATS.map(([id, name, emoji, color, kind], i) => ({ id, name, emoji, color, kind, order: i, updatedAt: 1 }));
}

export function defaultAccounts(cur = DEFAULT_CUR): Account[] {
  return [
    { id: 'a-cash', name: t('Наличные'), emoji: '💵', color: '#22c55e', currency: cur, initial: 0, order: 0, updatedAt: 1 },
    { id: 'a-card', name: t('Карта@@bank'), emoji: '💳', color: '#3b82f6', currency: cur, initial: 0, order: 1, updatedAt: 1 },
  ];
}

export const DEFAULT_PREFS: FinancePrefs = { mainCurrency: DEFAULT_CUR, rates: {}, updatedAt: 1 };

export function emptyFinance(): FinanceData {
  return {
    version: 1,
    accounts: defaultAccounts(),
    transactions: [],
    categories: defaultCategories(),
    budgets: [],
    subscriptions: [],
    debts: [],
    prefs: { ...DEFAULT_PREFS, rates: {} },
    gone: {},
  };
}

/** Привести сохранённые данные к текущему формату */
export function normalizeFinance(raw: Partial<FinanceData> | undefined | null): FinanceData {
  if (!raw || typeof raw !== 'object') return emptyFinance();
  const gone: Record<string, number> = { ...(raw.gone ?? {}) };
  const alive = <T extends { id: string; updatedAt: number }>(arr: T[] | undefined): T[] =>
    (Array.isArray(arr) ? arr : []).filter((x) => x && x.id && !(gone[x.id] && gone[x.id] >= (x.updatedAt ?? 0)));
  return {
    version: 1,
    accounts: alive(raw.accounts).map((a) => ({ ...a, initial: Number(a.initial) || 0, order: a.order ?? 0, currency: a.currency || 'KZT' })),
    transactions: alive(raw.transactions).map((t) => ({ ...t, tags: t.tags ?? [], amount: Number(t.amount) || 0 })),
    categories: alive(raw.categories),
    budgets: alive(raw.budgets),
    subscriptions: alive(raw.subscriptions).map((s) => ({ ...s, every: Math.max(1, s.every || 1), remindDays: s.remindDays ?? 1 })),
    debts: alive(raw.debts).map((d) => ({ ...d, payments: d.payments ?? [] })),
    prefs: { ...DEFAULT_PREFS, ...(raw.prefs ?? {}), rates: { ...(raw.prefs?.rates ?? {}) } },
    gone,
  };
}

// ---------- Даты и периоды ----------

export const MONTHS = [t('Январь'), t('Февраль'), t('Март'), t('Апрель'), t('Май'), t('Июнь'), t('Июль'), t('Август'), t('Сентябрь'), t('Октябрь'), t('Ноябрь'), t('Декабрь')];
export const MONTHS_GEN = [t('января'), t('февраля'), t('марта'), t('апреля'), t('мая'), t('июня'), t('июля'), t('августа'), t('сентября'), t('октября'), t('ноября'), t('декабря')];
export const MONTHS_SHORT = [t('янв'), t('фев'), t('мар'), t('апр'), t('май@@short'), t('июн'), t('июл'), t('авг'), t('сен'), t('окт'), t('ноя'), t('дек')];
export const WD_SHORT = [t('вс'), t('пн'), t('вт'), t('ср'), t('чт'), t('пт'), t('сб')];

export function daysInMonth(ymd: string): number {
  const d = fromYmd(ymd);
  return new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
}

/**
 * Месяц в финансах может начинаться со дня зарплаты: с 25-го — это 25 декабря … 24 января. Ключ месяца «2026-12» — по дню,
 * которым он начался; по ключам хранятся перенос остатка и предупреждения. day = 1 — обычный календарный месяц.
 * В коротком месяце начало — последний день: с 31-го февраль начинается 28-го.
 */
export const monthDayOf = (d: Pick<FinanceData, 'prefs'>): number => {
  const n = Math.round(Number(d.prefs.monthDay));
  return n >= 2 && n <= 31 ? n : 1;
};
const monthFrom = (key: string, day: number): string => `${key}-${String(day > 28 ? Math.min(day, daysInMonth(`${key}-01`)) : Math.max(1, day)).padStart(2, '0')}`;
const shiftKey = (key: string, n: number): string => addMonthsYmd(`${key}-01`, n).slice(0, 7);

/** Ключ месяца, в который попадает день; готовый ключ «2026-12» возвращается как есть */
export function monthKey(ymd: string, day = 1): string {
  const key = ymd.slice(0, 7);
  return day <= 1 || ymd.length < 10 || ymd >= monthFrom(key, day) ? key : shiftKey(key, -1);
}
export const monthStart = (ymd: string, day = 1): string => monthFrom(monthKey(ymd, day), day);
export const monthEnd = (ymd: string, day = 1): string =>
  day <= 1 ? ymd.slice(0, 7) + '-' + String(daysInMonth(ymd)).padStart(2, '0') : addDaysYmd(monthFrom(shiftKey(monthKey(ymd, day), 1), day), -1);
/** Начало месяца через n месяцев от того, в котором день */
export const shiftMonth = (ymd: string, n: number, day = 1): string => monthFrom(shiftKey(monthKey(ymd, day), n), day);
/** «Декабрь» или «25 дек — 24 янв» */
export const monthLabel = (ymd: string, day = 1): string => (day <= 1 ? monthTitle(ymd) : `${dateShort(monthStart(ymd, day))} — ${dateShort(monthEnd(ymd, day))}`);
/** Подпись столбика: месяц, на который пришлась большая часть */
export const monthShort = (ymd: string, day = 1): string => MONTHS_SHORT[fromYmd(day <= 1 ? ymd : addDaysYmd(monthStart(ymd, day), 14)).getMonth()];

/** Сдвиг на n месяцев; day — желаемый день месяца (по умолчанию текущий), с поправкой на длину месяца */
export function addMonthsYmd(ymd: string, n: number, day?: number): string {
  const d = fromYmd(ymd);
  const want = day ?? d.getDate();
  const t = new Date(d.getFullYear(), d.getMonth() + n, 1);
  const dim = new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate();
  t.setDate(Math.min(want, dim));
  return toYmd(t);
}

export function monthTitle(ymd: string): string {
  const d = fromYmd(ymd);
  const name = MONTHS[d.getMonth()];
  return d.getFullYear() !== new Date().getFullYear() ? monthYear(d, name) : name;
}

/** Год в дате: у чужого года, кроме ближайшего полугодия вперёд — в декабре «8 января» понятно и без «2027» */
function needYear(d: Date): boolean {
  const now = new Date();
  const ahead = d.getTime() - now.getTime();
  return d.getFullYear() !== now.getFullYear() && !(ahead > 0 && ahead < 183 * 86400000);
}

/** «5 октября» / «5 октября 2025» / «2025 ж. 5 қазан» */
export function dateLong(ymd: string): string {
  const d = fromYmd(ymd);
  const y = needYear(d) ? ` ${d.getFullYear()}` : '';
  if (intlDates) return fmtDate(d, { day: 'numeric', month: 'long', ...(y ? { year: 'numeric' } : {}) });
  if (isEn) return `${MONTHS_GEN[d.getMonth()]} ${d.getDate()}${y && ',' + y}`;
  return `${d.getDate()} ${MONTHS_GEN[d.getMonth()]}${y}`;
}
export function dateShort(ymd: string): string {
  const d = fromYmd(ymd);
  const y = needYear(d) ? ` ${String(d.getFullYear()).slice(2)}` : '';
  if (intlDates) return fmtDate(d, { day: 'numeric', month: 'short', ...(y ? { year: 'numeric' } : {}) });
  if (isEn) return `${MONTHS_SHORT[d.getMonth()]} ${d.getDate()}${y && ` '${y.trim()}`}`;
  return `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}${y}`;
}

export type PeriodKind = 'week' | 'month' | 'year' | 'custom';
export interface Range {
  from: string;
  to: string;
}

/** day — с какого числа месяц (monthDayOf) */
export function periodRange(kind: Exclude<PeriodKind, 'custom'>, anchor: string, day = 1): Range {
  if (kind === 'month') return { from: monthStart(anchor, day), to: monthEnd(anchor, day) };
  if (kind === 'year') return { from: anchor.slice(0, 4) + '-01-01', to: anchor.slice(0, 4) + '-12-31' };
  const wd = (fromYmd(anchor).getDay() + 6) % 7; // понедельник — 0
  const from = addDaysYmd(anchor, -wd);
  return { from, to: addDaysYmd(from, 6) };
}

export function shiftAnchor(kind: Exclude<PeriodKind, 'custom'>, anchor: string, dir: number, day = 1): string {
  if (kind === 'week') return addDaysYmd(anchor, 7 * dir);
  if (kind === 'month') return shiftMonth(anchor, dir, day);
  return addMonthsYmd(anchor.slice(0, 4) + '-01-01', 12 * dir);
}

export function rangeLabel(kind: PeriodKind, r: Range): string {
  if (kind === 'month' && r.from.endsWith('-01')) return monthTitle(r.from);
  if (kind === 'year') return r.from.slice(0, 4);
  return `${dateShort(r.from)} — ${dateShort(r.to)}`;
}

export function daysBetweenYmd(a: string, b: string): number {
  return Math.round((fromYmd(b).getTime() - fromYmd(a).getTime()) / 86400000);
}

// ---------- Балансы и курсы ----------

export function balances(d: FinanceData): Map<string, number> {
  const m = new Map<string, number>();
  for (const a of d.accounts) m.set(a.id, a.initial);
  const add = (id: string | undefined, v: number) => {
    if (id && m.has(id)) m.set(id, m.get(id)! + v);
  };
  for (const t of d.transactions) {
    if (t.type === 'expense') add(t.accountId, -t.amount);
    else if (t.type === 'income') add(t.accountId, t.amount);
    else {
      add(t.accountId, -t.amount);
      add(t.toAccountId, t.toAmount ?? t.amount);
    }
  }
  for (const [k, v] of m) m.set(k, r2(v));
  return m;
}

/** Итоги по валютам (без архивных счетов) */
export function totalsByCurrency(d: FinanceData, bal = balances(d)): Record<string, number> {
  const out: Record<string, number> = {};
  for (const a of d.accounts) {
    if (a.archived) continue;
    out[a.currency] = r2((out[a.currency] ?? 0) + (bal.get(a.id) ?? 0));
  }
  return out;
}

/** Пересчёт в основную валюту. null — курс не задан */
export function toMain(amount: number, cur: string, prefs: FinancePrefs): number | null {
  if (cur === prefs.mainCurrency) return amount;
  const r = prefs.rates[cur];
  return r && r > 0 ? amount * r : null;
}

/** Валюты операций за период, для которых не задан курс: их суммы в бюджетах и аналитике идут «как есть» */
export function missingRates(d: FinanceData, r?: { from: string; to: string }): string[] {
  const accs = accountMap(d);
  const out = new Set<string>();
  for (const t of d.transactions) {
    if (r && (t.date < r.from || t.date > r.to)) continue;
    const cur = txCurrency(d, t, accs);
    if (toMain(1, cur, d.prefs) === null) out.add(cur);
  }
  return [...out].sort();
}

/**
 * Пересчёт между любыми валютами через основную (курсы «1 X = N основной»). null — нет курса.
 * 1000 ₸ на счёт в юанях: convertAmount(1000, 'KZT', 'CNY', prefs) ≈ 14 ¥
 */
export function convertAmount(amount: number, from: string, to: string, prefs: FinancePrefs): number | null {
  if (from === to) return amount;
  const m = toMain(amount, from, prefs);
  if (m === null) return null;
  if (to === prefs.mainCurrency) return m;
  const r = prefs.rates[to];
  return r && r > 0 ? m / r : null;
}

/** Курс словами — от более «дорогой» валюты: «1 ¥ = 70,15 ₸» (а не «1 ₸ = 0,01 ¥»). '' — курса нет */
export function rateText(a: string, b: string, prefs: FinancePrefs): string {
  const r = convertAmount(1, a, b, prefs);
  if (r === null || !(r > 0)) return '';
  return r >= 1 ? `1 ${curSymbol(a)} = ${fmtNum(r)} ${curSymbol(b)}` : `1 ${curSymbol(b)} = ${fmtNum(1 / r)} ${curSymbol(a)}`;
}

/** То же, но без курса сумма берётся как есть (для бюджетов и аналитики) */
export const toMainLoose = (amount: number, cur: string, prefs: FinancePrefs) => toMain(amount, cur, prefs) ?? amount;

export function convertedTotal(totals: Record<string, number>, prefs: FinancePrefs): { total: number; missing: string[] } {
  let total = 0;
  const missing: string[] = [];
  for (const [cur, v] of Object.entries(totals)) {
    const m = toMain(v, cur, prefs);
    if (m === null) missing.push(cur);
    else total += m;
  }
  return { total: r2(total), missing };
}

/**
 * Удаляется счёт `id`: переводы между ним и оставшимся счётом становятся на оставшемся счёте
 * расходом (ушло на удалённый) или доходом (пришло с него) — остаток оставшегося счёта не меняется.
 * Остальные операции удалённого счёта не трогает (их удаляет вызывающий)
 */
export function detachTransfers(list: Transaction[], id: string, alive: Set<string>, now = Date.now()): Transaction[] {
  return list.map((t) => {
    if (t.type !== 'transfer' || !t.toAccountId || t.accountId === t.toAccountId) return t;
    let x: Transaction;
    if (t.toAccountId === id && alive.has(t.accountId)) x = { ...t, type: 'expense', updatedAt: now };
    else if (t.accountId === id && alive.has(t.toAccountId)) x = { ...t, type: 'income', accountId: t.toAccountId, amount: t.toAmount ?? t.amount, updatedAt: now };
    else return t;
    delete x.toAccountId;
    delete x.toAmount;
    delete x.categoryId;
    return x;
  });
}

export function accountMap(d: FinanceData): Map<string, Account> {
  return new Map(d.accounts.map((a) => [a.id, a]));
}
export function categoryMap(d: FinanceData): Map<string, Category> {
  return new Map(d.categories.map((c) => [c.id, c]));
}
export function sortedCategories(d: FinanceData, kind: CatKind): Category[] {
  return d.categories.filter((c) => c.kind === kind).sort((a, b) => a.order - b.order);
}
export function sortedAccounts(d: FinanceData, withArchived = false): Account[] {
  return d.accounts.filter((a) => withArchived || !a.archived).sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, LOCALE));
}

export function txCurrency(d: FinanceData, t: Transaction, accs = accountMap(d)): string {
  return accs.get(t.accountId)?.currency ?? d.prefs.mainCurrency;
}

/** Сумма операции в основной валюте */
export function txMain(d: FinanceData, t: Transaction, accs = accountMap(d)): number {
  // ввели прямо в основной валюте (7 000 ₸ со счёта в юанях) — берём, как ввели:
  // обратный пересчёт через курс дал бы «7 000,20 ₸»
  if (t.orig && t.orig.currency === d.prefs.mainCurrency) return t.orig.amount;
  return toMainLoose(t.amount, txCurrency(d, t, accs), d.prefs);
}

export function sortTx(a: Transaction, b: Transaction): number {
  if (a.date !== b.date) return a.date < b.date ? 1 : -1;
  const ta = a.time ?? '', tb = b.time ?? '';
  if (ta !== tb) return ta < tb ? 1 : -1;
  return b.createdAt - a.createdAt;
}

// ---------- Сводки за период ----------

export interface PeriodSummary {
  income: number;
  expense: number;
  /** расходы/доходы по категориям (ключ '' — без категории) */
  byCat: Map<string, number>;
  incByCat: Map<string, number>;
  /** расходы по дням */
  byDay: Map<string, number>;
}

export function summarize(d: FinanceData, r: Range): PeriodSummary {
  const accs = accountMap(d);
  const s: PeriodSummary = { income: 0, expense: 0, byCat: new Map(), incByCat: new Map(), byDay: new Map() };
  for (const t of d.transactions) {
    if (t.date < r.from || t.date > r.to || t.type === 'transfer') continue;
    const v = txMain(d, t, accs);
    const k = t.categoryId ?? '';
    if (t.type === 'expense') {
      s.expense += v;
      s.byCat.set(k, (s.byCat.get(k) ?? 0) + v);
      s.byDay.set(t.date, (s.byDay.get(t.date) ?? 0) + v);
    } else {
      s.income += v;
      s.incByCat.set(k, (s.incByCat.get(k) ?? 0) + v);
    }
  }
  s.income = r2(s.income);
  s.expense = r2(s.expense);
  return s;
}

// ---------- Бюджеты ----------

export type BudgetLevel = 'ok' | 'warn' | 'over';
export function budgetLevel(spent: number, limit: number): BudgetLevel {
  if (limit <= 0) return spent > 0 ? 'over' : 'ok';
  const p = spent / limit;
  return p > 1 ? 'over' : p >= 0.8 ? 'warn' : 'ok';
}

export const totalBudget = (d: FinanceData) => d.budgets.find((b) => !b.categoryId);
export const categoryBudget = (d: FinanceData, catId: string) => d.budgets.find((b) => b.categoryId === catId);

/** Лимит месяца: обычный, перенос с прошлых месяцев (минус — перерасход) и вместе; меньше нуля лимит не бывает */
export interface BudgetMonth {
  base: number;
  carry: number;
  limit: number;
}

const nextMonth = (m: string) => (m.slice(5) === '12' ? `${Number(m.slice(0, 4)) + 1}-01` : `${m.slice(0, 5)}${String(Number(m.slice(5)) + 1).padStart(2, '0')}`);

/**
 * Лимиты бюджетов по месяцам — единственное место, где считается перенос остатка.
 * Лимит месяца = лимит + всё, что не потратили с месяца включения, минус перерасход. Траты по месяцам
 * собираются один раз, поэтому для многих бюджетов и месяцев берите одну функцию на набор данных.
 * Месяц, в котором не записали ни одной операции, пропускается: это перерыв в записях, а не экономия.
 * Будущие месяцы — без переноса: нынешний ещё не закончен.
 * Месяц — ключ «2026-12» или любой его день; границы — со дня зарплаты, если он выбран (monthDayOf).
 */
export function budgetLimits(d: FinanceData, today = todayYmd()): (b: Budget, month: string) => BudgetMonth {
  const cfg = d.prefs.budgetCarry ?? {};
  const day = monthDayOf(d);
  let sums: { used: Set<string>; spent: Map<string, number> } | null = null;
  const load = () => {
    if (sums) return sums;
    const accs = accountMap(d);
    const from = Object.values(cfg).reduce((a, c) => (c.from < a ? c.from : a), '9999-99');
    sums = { used: new Set(), spent: new Map() };
    for (const t of d.transactions) {
      const m = monthKey(t.date, day);
      if (m < from) continue;
      sums.used.add(m);
      if (t.type !== 'expense') continue;
      const v = txMain(d, t, accs);
      sums.spent.set(m, (sums.spent.get(m) ?? 0) + v);
      if (t.categoryId) sums.spent.set(`${m}|${t.categoryId}`, (sums.spent.get(`${m}|${t.categoryId}`) ?? 0) + v);
    }
    return sums;
  };
  return (b, ymd) => {
    const month = monthKey(ymd, day);
    const c = cfg[b.id];
    if (!c?.from) return { base: b.limit, carry: 0, limit: b.limit };
    const past = Object.keys(c.was ?? {}).sort();
    const baseAt = (m: string) => {
      const k = past.find((x) => x >= m);
      return k ? c.was![k] : b.limit;
    };
    const base = baseAt(month);
    let carry = 0;
    if (month > c.from && month <= monthKey(today, day)) {
      const { used, spent } = load();
      // 600 месяцев — предохранитель от испорченной даты начала
      for (let m = c.from, i = 0; m < month && i < 600; m = nextMonth(m), i++) if (used.has(m)) carry += baseAt(m) - (spent.get(b.categoryId ? `${m}|${b.categoryId}` : m) ?? 0);
    }
    carry = r2(carry);
    return { base, carry, limit: r2(Math.max(0, base + carry)) };
  };
}

/** Лимит бюджета в месяце с переносом остатка: это число видно везде — «Обзор», «Сегодня», виджет, предупреждения */
export const budgetMonth = (d: FinanceData, b: Budget, month: string, today?: string): BudgetMonth => budgetLimits(d, today)(b, month);
export const limitOf = (d: FinanceData, b: Budget, month: string, today?: string): number => budgetMonth(d, b, month, today).limit;

/**
 * Новое значение prefs.budgetCarry при сохранении бюджета b (в нём ещё прежний лимит): включить, выключить перенос,
 * сменить лимит. Прежний лимит остаётся у прошлых месяцев, иначе вся накопленная сумма пересчиталась бы по новому
 */
export function carryPatch(all: FinancePrefs['budgetCarry'], b: Budget, on: boolean, limit: number, month: string): FinancePrefs['budgetCarry'] {
  const cur = all?.[b.id];
  if (!on) {
    if (!cur) return all;
    const { [b.id]: _, ...rest } = all!;
    return rest;
  }
  if (!cur) return { ...all, [b.id]: { from: month } };
  const prev = addMonthsYmd(`${month}-01`, -1).slice(0, 7);
  if (limit === b.limit || prev < cur.from || cur.was?.[prev] !== undefined) return all;
  return { ...all, [b.id]: { ...cur, was: { ...cur.was, [prev]: b.limit } } };
}

/** Сколько можно тратить в день до конца месяца (включая сегодня) */
export function perDayLeft(limit: number, spent: number, today: string, month: string, day = 1): number | null {
  if (monthKey(today, day) !== monthKey(month, day)) return null;
  return r2(Math.max(0, limit - spent) / daysLeft(today, day));
}
/** Дней до конца месяца, считая сегодня */
export const daysLeft = (today: string, day = 1): number => Math.max(1, daysBetweenYmd(today, monthEnd(today, day)) + 1);

/** «N в день» словами: без копеек и без завышения — «4 714 ₸», а не «4 714,29 ₸»; мелкие суммы («3,40 $») — как есть */
export const fmtPerDay = (x: number, cur: string, opts?: { compact?: boolean }): string => fmtMoney(x >= 20 ? Math.floor(x) : x, cur, opts);

/**
 * Предупреждение «потрачено 82% бюджета»: сколько осталось и сколько в день.
 * name — категория (null — общий бюджет). Остаток на день — только если месяц операции текущий
 */
export function budgetWarnText(name: string | null, spent: number, limit: number, today: string, month: string, cur: string, day = 1): string {
  const pct = limit > 0 ? Math.min(100, Math.floor((spent / limit) * 100)) : 100;
  const left = fmtMoney(Math.max(0, limit - spent), cur);
  const perDay = perDayLeft(limit, spent, today, month, day);
  const who = name ?? t('Бюджет на месяц');
  if (perDay === null) return t('{name}: потрачено {pct}% бюджета — осталось {left}', { name: who, pct, left });
  const n = daysLeft(today, day);
  return t('{name}: потрачено {pct}% бюджета — осталось {left} на {n} {days} (≈{perDay} в день)', {
    name: who,
    pct,
    left,
    n,
    days: tn(n, 'день', 'дня', 'дней'),
    perDay: fmtMoney(Math.round(perDay), cur),
  });
}

/**
 * Что сказать после новой траты: превышение бюджета (как раньше) и «потрачено 80%» — один раз на бюджет за месяц.
 * warned — новое значение prefs.budgetWarned, если оно изменилось
 */
export function budgetAlerts(d: FinanceData, tx: Transaction, today: string): { text: string | null; warned?: Record<string, string> } {
  if (!d.budgets.length) return { text: null };
  const day = monthDayOf(d);
  const r = { from: monthStart(tx.date, day), to: monthEnd(tx.date, day) };
  const before = summarize(d, r);
  const after = summarize({ ...d, transactions: [...d.transactions, tx] }, r);
  const main = d.prefs.mainCurrency;
  const month = monthKey(tx.date, day);
  const done = d.prefs.budgetWarned ?? {};
  const warned = { ...done };
  const over: string[] = [];
  const warn: string[] = [];
  const cats = categoryMap(d);
  const limits = budgetLimits(d, today);
  for (const b of d.budgets) {
    const { limit } = limits(b, month);
    const was = b.categoryId ? (before.byCat.get(b.categoryId) ?? 0) : before.expense;
    const now = b.categoryId ? (after.byCat.get(b.categoryId) ?? 0) : after.expense;
    if (now <= was) continue;
    const name = b.categoryId ? (cats.get(b.categoryId)?.name ?? t('Категория')) : null;
    const lvl = budgetLevel(now, limit);
    if (lvl === 'over') {
      const amount = fmtMoney(now - limit, main);
      over.push(name ? t('бюджет «{name}» превышен на {amount}', { name, amount }) : t('бюджет на месяц превышен на {amount}', { amount }));
      warned[b.id] = month;
    } else if (lvl === 'warn' && done[b.id] !== month) {
      warn.push(budgetWarnText(name, now, limit, today, month, main, day));
      warned[b.id] = month;
    }
  }
  const parts = [...(over.length ? [t('Внимание: {list}', { list: over.join('; ') })] : []), ...warn];
  const changed = Object.keys(warned).some((k) => warned[k] !== done[k]);
  return { text: parts.length ? parts.join(' ') : null, ...(changed ? { warned } : {}) };
}

// ---------- Подписки ----------

export function advanceSub(s: Pick<Subscription, 'period' | 'every' | 'anchorDay'>, ymd: string): string {
  const n = Math.max(1, s.every || 1);
  if (s.period === 'week') return addDaysYmd(ymd, 7 * n);
  if (s.period === 'year') return addMonthsYmd(ymd, 12 * n, s.anchorDay);
  return addMonthsYmd(ymd, n, s.anchorDay);
}

export function periodText(s: Pick<Subscription, 'period' | 'every'>): string {
  const n = Math.max(1, s.every || 1);
  if (s.period === 'week') return n === 1 ? t('каждую неделю') : t('каждые {n} нед.', { n });
  if (s.period === 'year') return n === 1 ? t('каждый год') : t('каждые {n} г.', { n });
  return n === 1 ? t('каждый месяц') : t('каждые {n} мес.', { n });
}

/** Стоимость подписки в месяц (в её валюте) */
export function subMonthly(s: Subscription): number {
  const n = Math.max(1, s.every || 1);
  if (s.period === 'week') return (s.amount * 52) / 12 / n;
  if (s.period === 'year') return s.amount / 12 / n;
  return s.amount / n;
}

export interface UpcomingPayment {
  /** уникален для каждого платежа: `${subscriptionId}@${date}` */
  id: string;
  subscriptionId: string;
  title: string;
  date: string;
  amount: number;
  currency: string;
  /** напомнить за N дней (меньше 0 — не напоминать) */
  remindDays: number;
  /** поступление (регулярный доход), а не платёж */
  income?: boolean;
}

/** Предстоящие платежи активных подписок в диапазоне дат (включительно) */
export function upcomingPayments(data: FinanceData, fromYmd: string, toYmdArg: string): UpcomingPayment[] {
  const accs = accountMap(data);
  const out: UpcomingPayment[] = [];
  for (const s of data.subscriptions) {
    if (!s.active || !s.nextDate) continue;
    const currency = accs.get(s.accountId)?.currency ?? data.prefs.mainCurrency;
    let date = s.nextDate;
    for (let i = 0; i < 500 && date <= toYmdArg; i++) {
      if (date >= fromYmd) out.push({ id: `${s.id}@${date}`, subscriptionId: s.id, title: s.name, date, amount: s.amount, currency, remindDays: s.remindDays, ...(s.income ? { income: true } : {}) });
      date = advanceSub(s, date);
    }
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.title.localeCompare(b.title, LOCALE)));
}

// ---------- Долги ----------

export const debtPaid = (x: Debt) => r2(x.payments.reduce((a, p) => a + p.amount, 0));
export const debtLeft = (x: Debt) => r2(Math.max(0, x.amount - debtPaid(x)));

/** Итоги открытых долгов по валютам */
export function debtTotals(d: FinanceData): { owe: Record<string, number>; lent: Record<string, number> } {
  const owe: Record<string, number> = {};
  const lent: Record<string, number> = {};
  for (const x of d.debts) {
    if (x.closed) continue;
    const t = x.kind === 'owe' ? owe : lent;
    t[x.currency] = r2((t[x.currency] ?? 0) + debtLeft(x));
  }
  return { owe, lent };
}

export function plural(n: number, one: string, few: string, many: string): string {
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b > 1 && b < 5) return few;
  if (b === 1) return one;
  return many;
}
