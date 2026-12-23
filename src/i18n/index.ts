/**
 * Язык интерфейса: русский (исходные строки в коде), английский (словарь src/i18n/en), казахский (src/i18n/kk), испанский (src/i18n/es)
 * и ещё шестнадцать (more.ts; словари — src/i18n/lang/<код>.json, чего в них нет — по-английски).
 * Строки пишутся по-русски и оборачиваются в t('…'); словарь ищет перевод по русскому тексту.
 * Язык выбирается при запуске и не меняется до перезагрузки — поэтому t() можно звать и при загрузке модуля.
 */
import { isMoreCode, MORE, moreOf, pickForm, type MoreCode, type MoreLang } from './more.ts';

export type Lang = 'ru' | 'en' | 'kk' | 'es' | MoreCode;
export type LangPref = Lang | 'auto';

const KEY = 'sm-lang';
/** Языки, носители которых чаще читают по-русски, чем по-английски (у казахского — свой перевод) */
const RU_LIKE = /^(ru|be|uz|ky|tg|hy|az|ka|tk|mn)\b/i;
const KK = /^kk\b/i;
const ES = /^es(?![a-z])/i;
const EN = /^en\b/i;

export function langPref(): LangPref {
  try {
    const v = localStorage.getItem(KEY);
    if (v === 'ru' || v === 'en' || v === 'kk' || v === 'es' || isMoreCode(v)) return v;
  } catch {
    /* хранилище недоступно */
  }
  return 'auto';
}

/**
 * Язык по списку языков системы: первый казахский или русский/соседний — он;
 * испанский и остальные — если стоят раньше английского (украинский — на любом месте: раньше вместо него был русский); иначе английский
 */
export function langFromSystem(list: readonly string[]): Lang {
  if (!list.length) return 'ru';
  let en = false;
  for (const l of list) {
    if (KK.test(l)) return 'kk';
    if (RU_LIKE.test(l)) return 'ru';
    if (ES.test(l) && !en) return 'es';
    const more = moreOf(l);
    if (more && (!en || more === 'uk')) return more;
    if (EN.test(l)) en = true;
  }
  return 'en';
}

/** Испанская локаль для дат и чисел: вариант из системы (es-MX, es-AR, es-ES…), иначе латиноамериканский es-419 */
export function esLocale(list: readonly string[]): string {
  const sys = list.find((l) => ES.test(l));
  if (!sys || !/^es([-_][A-Za-z0-9]{2,3})?$/.test(sys)) return 'es-419';
  const tag = sys.replace('_', '-');
  return tag === 'es' ? 'es-419' : tag;
}

export const sysLangs = (): readonly string[] =>
  typeof navigator === 'undefined' ? [] : (navigator.languages?.length ? navigator.languages : [navigator.language ?? '']).filter(Boolean);

function detect(): Lang {
  // вне браузера (тесты node) — всегда русский: строки в коде русские
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return 'ru';
  const p = langPref();
  if (p !== 'auto') return p;
  return langFromSystem(sysLangs());
}

export const lang: Lang = detect();
export const isEn = lang === 'en';
export const isKk = lang === 'kk';
export const isEs = lang === 'es';
/** Один из языков more.ts: немецкий, китайский, арабский… */
export const more: MoreLang | undefined = isMoreCode(lang) ? MORE[lang] : undefined;
/** Даты в этом языке собирает Intl (или словарь казахского), а не склейка «число + месяц» */
export const intlDates = isKk || isEs || !!more;
export const isRtl = !!more?.rtl;
/** Русский интерфейс: русские названия месяцев и дней из массивов в коде; иначе — Intl с LOCALE */
export const isRu = lang === 'ru';
/** Локаль для дат, чисел и сортировки (toLocaleDateString, Intl.*) */
export const LOCALE = more ? (more.locale ?? more.tag) : isEn ? 'en-US' : isKk ? 'kk-KZ' : isEs ? esLocale(sysLangs()) : 'ru-RU';
/** Простой код языка: речь, документы Office (без уточнений про цифры и календарь) */
export const LANG_TAG = more?.tag ?? LOCALE;
/** Дата или день недели внутри фразы: в английском, немецком, турецком и индонезийском названия остаются с большой буквы */
export const lowerDate = (s: string) => (isEn || more?.caps ? s : s.toLowerCase());
/** Десятичный разделитель локали: «.» в английском и части испанских стран, иначе «,» */
export const DEC: string = (() => {
  try {
    return (1.5).toLocaleString(LOCALE).replace(/\d/g, '').charAt(0) || ',';
  } catch {
    return isEn ? '.' : ',';
  }
})();

/** Сменить язык: запоминается на устройстве, приложение перезапускается */
export function setLangPref(p: LangPref) {
  try {
    if (p === 'auto') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, p);
  } catch {
    /* без хранилища язык останется системным */
  }
  location.reload();
}

let dict: Record<string, string> = {};
export function registerDict(d: Record<string, string>) {
  dict = { ...dict, ...d };
}

const fill = (s: string, vars?: Record<string, string | number>) => (vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : s);

/** Пометка смысла в конце ключа: «День@@daypart». Латиница, цифры, дефис */
const CTX = /@@[A-Za-z0-9-]+$/;

/** Русский текст ключа без пометки смысла */
export function stripCtx(key: string): string {
  return key.includes('@@') ? key.replace(CTX, '') : key;
}

/**
 * Что показать по ключу: перевод по полному ключу («День@@daypart»); нет — по ключу без пометки; нет — русский текст без пометки.
 * Пометка на экран не попадает никогда.
 */
export function lookup(d: Record<string, string>, key: string): string {
  if (!key.includes('@@')) return d[key] || key;
  const base = key.replace(CTX, '');
  return d[key] || d[base] || base;
}

/**
 * Перевод строки. Подстановки — в фигурных скобках: t('Добавлено: {name}', { name }).
 * Одно русское слово с разным смыслом различают пометкой после «@@»: t('День@@daypart') — «Afternoon», t('День') — «Day».
 * Пометка — латиница, цифры, дефис; в русском и без перевода показывается текст до неё.
 * Нет перевода — показывается русский текст (тест tests/i18n.test.ts ловит такие строки).
 */
export function t(ru: string, vars?: Record<string, string | number>): string {
  return fill(isRu ? stripCtx(ru) : lookup(dict, ru), vars);
}

/**
 * Форма слова для числа: ru — 1 задача / 2 задачи / 5 задач; en и es — по ключу «одна|две|пять» → «task|tasks»;
 * kk — после числа одна форма («5 тапсырма»): значение без «|»; остальные языки — по правилам Intl.PluralRules (more.ts)
 */
let rules: Intl.PluralRules | undefined;
export function tn(n: number, one: string, few: string, many: string): string {
  if (!isRu) {
    const tr = dict[`${one}|${few}|${many}`];
    if (tr) {
      if (more) return pickForm(tr.split('|'), (rules ??= new Intl.PluralRules(more.tag)).select(Math.abs(n)));
      const [s, p = s] = tr.split('|');
      return Math.abs(n) === 1 ? s : p;
    }
  }
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b > 1 && b < 5) return few;
  if (b === 1) return one;
  return many;
}

/** Число со словом: «3 задачи», «3 Aufgaben»; по-корейски и по-японски — слитно: «3개의 할 일», «3件のタスク» */
export const nw = (n: number, one: string, few: string, many: string): string => `${n}${lang === 'ko' || lang === 'ja' ? '' : ' '}${tn(n, one, few, many)}`;

/** Кавычки языка вокруг текста пользователя: «…», “…”, „…“, 「…」 */
const QUOTES: Partial<Record<Lang, string>> = { en: '“”', es: '“”', de: '„“', pl: '„”', fr: '«\u00a0|\u00a0»', ja: '「」', zh: '“”', ko: '“”', pt: '“”', tr: '“”', hi: '“”', id: '“”', vi: '“”', th: '“”', nl: '‘’' };
export const quoted = (s: string): string => {
  const q = QUOTES[lang] ?? '«»';
  const [a, b] = q.includes('|') ? q.split('|') : [q[0], q[1]];
  return a + s + b;
};
