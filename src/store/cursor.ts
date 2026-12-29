/**
 * Номер, до которого всё уже известно, после отправки своих правок.
 *
 * Сервер нумерует изменения пользователя подряд. Если номера отправленного идут сразу за известным без пропусков,
 * между ними никто ничего не писал — своё же обратно не загружаем. Есть пропуск — номер прежний: загрузим всё после него.
 */
export function cursorAfterPush(cursor: number, seqs: readonly (number | undefined)[]): number {
  const own = seqs.filter((s): s is number => !!s).sort((a, b) => a - b);
  if (!cursor || own.length !== seqs.length) return cursor;
  return own.every((s, i) => s === cursor + i + 1) ? cursor + own.length : cursor;
}
