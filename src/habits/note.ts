/** Описание привычки («Тренировка: 3 подхода по 15 приседаний…»): чистка и короткая подпись */

/** Предел длины описания, символов */
export const NOTE_MAX = 2000;

/** Единые переводы строк, пробелы по краям и в конце строк убраны, не больше одной пустой строки подряд; пусто → undefined */
export function cleanNote(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const s = raw
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.replace(/\s+$/, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, NOTE_MAX)
    .trim();
  return s || undefined;
}

/** Первая непустая строка описания — для подписи в списке */
export function noteFirstLine(note: string | undefined): string {
  return (note ?? '').split(/\r?\n/).find((l) => l.trim())?.trim() ?? '';
}
