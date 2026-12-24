/**
 * Сбой связи с базой, а не с данными: на iPhone Safari бросает «UnknownError: Attempt to get a record from database without
 * an in-progress transaction» (отчёты 22 и 38) или «connection is closing», когда приложение вернулось из фона.
 * Второй раз, на новом соединении, та же операция проходит. Нехватка места и прочее — не наш случай: ошибка идёт дальше.
 */
const LOST = new Set(['UnknownError', 'InvalidStateError', 'TransactionInactiveError']);

export async function steady<T>(run: () => Promise<T>, reconnect: () => void, wait = 60): Promise<T> {
  try {
    return await run();
  } catch (e) {
    if (!LOST.has((e as { name?: string } | null)?.name ?? '')) throw e;
    reconnect();
    await new Promise((r) => setTimeout(r, wait));
    return run();
  }
}
