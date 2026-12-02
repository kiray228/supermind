/** Чистая логика выбора из списка (Choice.tsx) */

/** Поиск без учёта регистра и «ё» — по названию и подсказке */
export function filterOptions<O extends { label: string; hint?: string }>(options: O[], q: string): O[] {
  const norm = (s: string) => s.toLocaleLowerCase().replace(/ё/g, 'е').trim();
  const n = norm(q);
  if (!n) return options;
  return options.filter((o) => norm(o.label).includes(n) || (o.hint ? norm(o.hint).includes(n) : false));
}

/** Сколько вариантов показываем строками на месте */
export const CHOICE_INLINE_MAX = 7;
/** С какого числа вариантов в листе есть поиск */
export const CHOICE_SEARCH_MIN = 16;

/** Как показать выбор: строки на месте, лист или лист с поиском */
export function choiceMode(count: number, inline?: boolean): 'inline' | 'sheet' | 'search' {
  if (count >= CHOICE_SEARCH_MIN) return 'search';
  return inline && count <= CHOICE_INLINE_MAX ? 'inline' : 'sheet';
}
