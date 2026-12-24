/** Сколько слов в тексте. Китайский и японский — по знакам (так считают там), тайский без пробелов — по словам системы */
export function countWords(text: string): number {
  const s = text.trim();
  if (!s) return 0;
  let n = 0;
  const rest = s.replace(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]/gu, () => {
    n++;
    return ' ';
  });
  if (/\p{Script=Thai}/u.test(rest) && typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    for (const x of new Intl.Segmenter('th', { granularity: 'word' }).segment(rest)) if (x.isWordLike) n++;
    return n;
  }
  // между иероглифами остаются знаки препинания — они не слова
  return n + rest.split(/\s+/).filter((w) => (n ? /[\p{L}\p{N}]/u.test(w) : w)).length;
}
