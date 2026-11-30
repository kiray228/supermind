import { normDesc } from './csv';
import type { Category, CatKind } from './model';

/** Короткая заметка («к», «ав») не даёт подсказку: слишком много случайных совпадений */
export const SUGGEST_MIN = 3;

/**
 * Категория из прошлых операций для заметки (hist — historyIndex).
 * Только того же типа и только существующая: удалённая или чужого типа не предлагается.
 * Своих правил не хранит — индекс сам учится на сохранённых операциях.
 */
export function suggestCategory(hist: Map<string, string>, cats: Category[], note: string, kind: CatKind): string | undefined {
  const n = normDesc(note);
  if (n.length < SUGGEST_MIN) return undefined;
  const id = hist.get(`${kind}|${n}`);
  return id && cats.some((c) => c.id === id && c.kind === kind) ? id : undefined;
}
