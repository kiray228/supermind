/**
 * Слова категорий: «Magnum, пекарня» → «Продукты». Операция с таким словом в описании попадает в категорию сама —
 * при записи, импорте выписки и голосом. Хранятся в настройках финансов (prefs.catWords), а не в самой категории:
 * старая версия приложения при правке категории записывает её заново и стёрла бы незнакомое поле.
 * Чистые функции, tests/finWords.test.ts
 */
import type { Category, CatKind, FinanceData, Transaction } from './model';

/** id категории → её слова, как их написал человек */
export type CatWords = Record<string, string[]>;

const MAX_WORDS = 60;
const MAX_LEN = 60;

/** Для сравнения: строчные буквы, без знаков, «ё» = «е». «MAGNUM CASH&CARRY» → «magnum cash carry» */
export const normWord = (s: string) =>
  s
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim();

/** Письмо без пробелов между словами: там слово ищем в любом месте, а не с начала слова */
const SPACELESS = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;

/** Есть ли слово в описании: с начала слова («магнум» есть в «Магнума», но «кар» нет в «Оскар»). Оба — после normWord */
const hasWord = (desc: string, word: string) => (SPACELESS.test(word) ? desc.includes(word) : ` ${desc}`.includes(` ${word}`));

/** «Magnum, small; пекарня» → слова без повторов; одну букву не берём — совпала бы почти со всем */
export function parseWords(text: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const part of text.split(/[,;\n،、，；]/)) {
    const w = part.replace(/\s+/g, ' ').trim().slice(0, MAX_LEN).trim();
    const n = normWord(w);
    if (!n || (n.length < 2 && !SPACELESS.test(n)) || seen.has(n)) continue;
    seen.add(n);
    out.push(w);
    if (out.length === MAX_WORDS) break;
  }
  return out;
}

/** Слова категории; испорченная запись — как будто слов нет */
export const wordsOf = (words: CatWords | undefined, catId: string): string[] => {
  const w = words?.[catId];
  return Array.isArray(w) ? w.filter((x) => typeof x === 'string') : [];
};

/** Категория по словам человека. Подошло несколько — та, чьё слово длиннее («яндекс еда» точнее, чем «яндекс») */
export function wordsCategory(words: CatWords | undefined, cats: readonly Category[], desc: string, kind: CatKind): string | undefined {
  if (!words) return undefined;
  const d = normWord(desc);
  if (!d) return undefined;
  let best: string | undefined;
  let len = 0;
  for (const c of cats) {
    if (c.kind !== kind) continue;
    for (const w of wordsOf(words, c.id)) {
      const n = normWord(w);
      if (n.length > len && hasWord(d, n)) [best, len] = [c.id, n.length];
    }
  }
  return best;
}

/** Слова, которые сейчас у другой категории того же вида: после записи они перейдут сюда */
export function takenWords(words: CatWords | undefined, cats: readonly Category[], kind: CatKind, catId: string, list: readonly string[]): { word: string; from: Category }[] {
  const out: { word: string; from: Category }[] = [];
  for (const word of list) {
    const n = normWord(word);
    const from = cats.find((c) => c.id !== catId && c.kind === kind && wordsOf(words, c.id).some((w) => normWord(w) === n));
    if (from) out.push({ word, from });
  }
  return out;
}

/** Записать слова категории: у других категорий того же вида такие же слова убираются. Новый объект */
export function withWords(words: CatWords | undefined, cats: readonly Category[], kind: CatKind, catId: string, list: readonly string[]): CatWords {
  const out: CatWords = { ...(words ?? {}) };
  const mine = new Set(list.map(normWord));
  for (const c of cats) {
    if (c.id === catId || c.kind !== kind || !out[c.id]) continue;
    const left = wordsOf(out, c.id).filter((w) => !mine.has(normWord(w)));
    if (left.length) out[c.id] = left;
    else delete out[c.id];
  }
  if (list.length) out[catId] = [...list];
  else delete out[catId];
  return out;
}

/** Операции без категории, которым подходят слова: их предлагаем отнести в категорию */
export function looseFor(list: readonly Transaction[], kind: CatKind, words: readonly string[]): string[] {
  const ns = words.map(normWord).filter(Boolean);
  if (!ns.length) return [];
  return list.filter((x) => x.type === kind && !x.categoryId && x.note && ns.some((n) => hasWord(normWord(x.note!), n))).map((x) => x.id);
}

/** Не названия: с них начинаются описания в выписках */
const NOISE = new Set('ип тоо ооо оао зао ао пао жшс жк llp llc ltd inc gmbh pos www http https оплата покупка перевод платеж пополнение списание карта картой payment purchase card transfer to from the для за на от по и в с'.split(' '));
/** Одно имя на много разных услуг: одного слова мало, нужно «yandex go», «kaspi магазин» */
const BROAD = new Set('yandex яндекс kaspi каспи google apple amazon сбер sber тинькофф vk halyk халык'.split(' '));

/**
 * Слово, по которому узнаётся описание: «ИП MAGNUM CASH&CARRY 0123 ALMATY» → «magnum», «YANDEX EDA MOSCOW» → «yandex eda».
 * longer — взять на столько слов больше. undefined — описание без названия («12345», «ИП»)
 */
export function keyWord(desc: string, longer = 0): string | undefined {
  const parts = normWord(desc).split(' ');
  const letters = (w: string | undefined): w is string => !!w && !/\p{N}/u.test(w);
  const i = parts.findIndex((w) => letters(w) && !NOISE.has(w) && (w.length >= 3 || SPACELESS.test(w)));
  if (i < 0) return undefined;
  let n = (BROAD.has(parts[i]) ? 2 : 1) + longer;
  const out: string[] = [];
  for (let j = i; j < parts.length && n > 0 && letters(parts[j]); j++, n--) out.push(parts[j]);
  return n > 0 && longer > 0 ? undefined : out.join(' ').slice(0, MAX_LEN).trim();
}

/**
 * Какое слово запомнить, чтобы такие операции шли в catId. Если то же слово уже встречается у операций другой категории,
 * берём на слово длиннее («yandex go» и «yandex eda» не смешиваются). undefined — отличить нечем
 */
export function wordToRemember(d: Pick<FinanceData, 'transactions' | 'categories' | 'prefs'>, desc: string, kind: CatKind, catId: string, exceptId?: string): string | undefined {
  for (let k = 0; k < 4; k++) {
    const w = keyWord(desc, k);
    if (!w) return undefined;
    const clash = d.transactions.some((x) => x.type === kind && x.id !== exceptId && x.categoryId && x.categoryId !== catId && !x.splitId && x.note && hasWord(normWord(x.note), w));
    if (clash) continue;
    // у другой категории есть слово длиннее, оно всё равно победит — тогда и мы берём длиннее
    const next = withWords(d.prefs.catWords, d.categories, kind, catId, [...wordsOf(d.prefs.catWords, catId), w]);
    if (wordsCategory(next, d.categories, desc, kind) === catId) return w;
  }
  return undefined;
}

export interface LooseGroup {
  key: string;
  word: string;
  kind: CatKind;
  n: number;
  /** описание, как в выписке, — для примера */
  sample: string;
}

/** Что не распределилось при импорте: операции без категории, собранные по названию; частые — первыми */
export function looseGroups(items: readonly { type: string; categoryId?: string; note?: string }[], max = 8): LooseGroup[] {
  const m = new Map<string, LooseGroup>();
  for (const x of items) {
    if (x.categoryId || !x.note || x.type === 'transfer') continue;
    const word = keyWord(x.note);
    if (!word) continue;
    const key = `${x.type}|${word}`;
    const g = m.get(key);
    if (g) g.n++;
    else m.set(key, { key, word, kind: x.type as CatKind, n: 1, sample: x.note });
  }
  return [...m.values()].sort((a, b) => b.n - a.n || (a.word < b.word ? -1 : 1)).slice(0, max);
}
