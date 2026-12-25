/** Части кольца трат/доходов: чистая логика без интерфейса (проверяется тестами) */

export interface RingSlice {
  id: string;
  name: string;
  emoji: string;
  color: string;
  value: number;
  /** id категорий (у «Остального» — несколько) */
  ids: string[];
}

export interface RingCat {
  name: string;
  emoji: string;
  color: string;
}

export const REST_ID = '__rest';

/** Суммы по категориям → части кольца: крупные по убыванию, мелкие сливаются в «Остальное» (если их больше одной) */
export function ringSlices(byCat: Map<string, number>, cats: Map<string, RingCat>, labels: { none: string; rest: string }, top = 6, restColor = '#8e8e93'): RingSlice[] {
  const all = [...byCat.entries()]
    .filter(([, v]) => v > 0 && Number.isFinite(v))
    .map(([id, v]): RingSlice => {
      const c = cats.get(id);
      return { id, name: c?.name ?? labels.none, emoji: c?.emoji ?? '•', color: c?.color ?? restColor, value: v, ids: [id] };
    })
    .sort((a, b) => b.value - a.value);
  if (all.length <= top + 1) return all;
  const rest = all.slice(top);
  return [...all.slice(0, top), { id: REST_ID, name: labels.rest, emoji: '⋯', color: restColor, value: rest.reduce((a, s) => a + s.value, 0), ids: rest.map((s) => s.id) }];
}

/** Размер шрифта суммы в центре кольца по длине текста (сотни миллионов не вылезают за кольцо) */
export function centerFont(text: string): number {
  const n = text.length;
  return n <= 8 ? 20 : n <= 10 ? 17 : n <= 12 ? 14.5 : 12.5;
}

/** Подпись части для экранного диктора и подсказки */
export function sliceLabel(s: { name: string }, amount: string, pct: number | string): string {
  return `${s.name}: ${amount}, ${pct}%`;
}
