/**
 * «Новостей нет» без базы.
 *
 * Открытое приложение раз в минуту спрашивает «есть новое?», и почти всегда ответ — «нет». Каждый такой вопрос будил
 * базу минимум на 5 минут, и бесплатного лимита Neon не хватало на месяц. Поэтому рядом с базой лежат две отметки:
 *
 *   quiet/t/<хэш входа>      «пользователь, номер последнего изменения, когда читали базу» — пишет тот, кто прочитал всё;
 *   quiet/w/<пользователь>   «когда последний раз писали» — пишет тот, кто меняет данные, до записи и после неё.
 *
 * Верим первой, только если её чтение началось позже последней записи (с запасом на расхождение часов) и она не старше
 * MAX_AGE. Отметки пишут разные стороны, поэтому затереть чужое свежее устаревшим нельзя. Любая неясность — идём в базу.
 */
import type { MarkStore } from './objectStore.ts';

/** Запас на расхождение часов серверов и на запись, которая ещё идёт */
export const QUIET_MARGIN = 10_000;
/** Дольше не верим: обе записи отметки могли не удаться, а ещё так продлевается срок входа */
export const QUIET_MAX_AGE = 3 * 3600_000;
/** После ошибки хранилища столько не обращаемся к нему: ответ не должен ждать */
const REST = 30_000;

export interface Quiet {
  /** true — после номера since у этого входа точно ничего нет */
  nothingNew(hash: string, since: number): Promise<boolean>;
  /** Прочитано всё до seq; startedAt — время ДО первого запроса к базе */
  readAll(hash: string, userId: string, seq: number, startedAt: number): Promise<void>;
  /** Данные пользователя меняются (вызывать до записи и после неё) или его входы закрываются */
  changed(userId: string): Promise<void>;
  forget(hash: string): Promise<void>;
}

export function createQuiet(store: MarkStore | null, now: () => number): Quiet {
  let restUntil = 0;
  const failed = () => void (restUntil = now() + REST);
  const readKey = (hash: string) => `quiet/t/${hash}`;
  const writeKey = (userId: string) => `quiet/w/${userId}`;
  return {
    async nothingNew(hash, since) {
      if (!store || now() < restUntil) return false;
      const mark = await store.get(readKey(hash));
      if (mark === undefined) failed();
      if (!mark) return false;
      const [userId, seq, at] = mark.split(' ');
      const read = Number(at);
      const age = now() - read;
      if (!userId || !(read > 0) || age < 0 || age > QUIET_MAX_AGE || seq !== String(since)) return false;
      const wrote = await store.get(writeKey(userId));
      if (wrote === undefined) {
        failed();
        return false;
      }
      // null — с тех пор, как отметки появились, этот пользователь ничего не менял
      return wrote === null || (Number(wrote) > 0 && read > Number(wrote) + QUIET_MARGIN);
    },
    async readAll(hash, userId, seq, startedAt) {
      if (!store || now() < restUntil) return;
      if (!(await store.put(readKey(hash), `${userId} ${seq} ${startedAt}`))) failed();
    },
    async changed(userId) {
      // даже после недавней ошибки: пропущенная запись опаснее лишнего ожидания
      if (store && !(await store.put(writeKey(userId), String(now())))) await store.put(writeKey(userId), String(now()));
    },
    async forget(hash) {
      await store?.del(readKey(hash));
    },
  };
}
