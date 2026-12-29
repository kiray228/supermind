import { commonCategory, normDesc } from './csv';
import { wordsCategory } from './words';
import type { CatKind, FinanceData } from './model';

/** Короткая заметка («к», «ав») не даёт подсказку: слишком много случайных совпадений */
export const SUGGEST_MIN = 3;

export interface Suggested {
  id: string;
  /** past — так было в прошлых операциях; word — подсказало слово: своё (words.ts) или из общего словаря */
  by: 'past' | 'word';
}

/**
 * Категория для «За что» (hist — historyIndex): слова, которые задал человек, потом прошлые операции, потом общий словарь.
 * Только того же типа и только существующая: удалённая или чужого типа не предлагается.
 */
export function suggest(d: Pick<FinanceData, 'categories' | 'prefs'>, hist: Map<string, string>, note: string, kind: CatKind): Suggested | undefined {
  const n = normDesc(note);
  if (n.length < SUGGEST_MIN) return undefined;
  const cats = d.categories.filter((c) => c.kind === kind);
  const own = wordsCategory(d.prefs.catWords, cats, note, kind);
  if (own) return { id: own, by: 'word' };
  const past = hist.get(`${kind}|${n}`);
  if (past && cats.some((c) => c.id === past)) return { id: past, by: 'past' };
  const id = commonCategory(cats, note);
  return id ? { id, by: 'word' } : undefined;
}
