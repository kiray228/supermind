/**
 * Копия состояния таймера в IndexedDB. В приложении на телефоне localStorage попадает на диск не сразу:
 * если приложение закрыли через несколько секунд после старта, сессия пропадала или возвращалось старое состояние.
 * База отдельная: выход из аккаунта и синхронизация её не касаются (как и записи sm-focus в localStorage).
 */
import { createStore, get, set } from 'idb-keyval';

/** Номер записи растёт с каждым сохранением — по нему видно, что новее (часы телефона можно перевести) */
export interface Stamped {
  rev: number;
  data: object;
}

/** Дольше копию не ждём: таймер важнее */
const WAIT_MS = 1500;

let db: ReturnType<typeof createStore> | undefined;
const store = () => (db ??= createStore('sm-focus-copy', 'kv'));

export const isStamped = (v: unknown): v is Stamped => {
  const x = v as Stamped | null | undefined;
  return !!x && typeof x === 'object' && Number.isSafeInteger(x.rev) && x.rev > 0 && !!x.data && typeof x.data === 'object' && !Array.isArray(x.data);
};

/** Записать копию; ошибки хранилища таймеру не мешают */
export async function saveCopy(c: Stamped): Promise<void> {
  try {
    await set('state', c, store());
  } catch {
    /* хранилище недоступно — остаётся localStorage */
  }
}

/** Прочитать копию; нет, повреждена или хранилище зависло — null */
export async function readCopy(): Promise<Stamped | null> {
  try {
    const v = await Promise.race([get<unknown>('state', store()), new Promise<null>((r) => setTimeout(() => r(null), WAIT_MS))]);
    return isStamped(v) ? v : null;
  } catch {
    return null;
  }
}
