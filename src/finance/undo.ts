/** Отмена удаления, которое задело несколько списков (счёт с операциями, категория с лимитом). Чистая функция, tests/finUndo.test.ts */
import { ENTITY_KEYS, type FinanceData } from './model';

type Item = { id: string; updatedAt: number };

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object';
/** Одно и то же по содержанию. Время изменения не сравниваем: при записи на диск его обновляет blobSync */
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!isObj(a) || !isObj(b)) return false;
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (k !== 'updatedAt' && !same(a[k], b[k])) return false;
  return true;
}

/**
 * Вернуть в d всё, что изменилось между before и after: удалённое и правленое — прежним, добавленное — убрать.
 * То, что правили уже после (или пришло с другого устройства), не трогаем
 */
export function revert(d: FinanceData, before: FinanceData, after: FinanceData, now = Date.now()) {
  const lists = d as unknown as Record<string, Item[]>;
  const gone = { ...(d.gone ?? {}) };
  for (const key of ENTITY_KEYS) {
    const list = lists[key];
    const at = new Map(list.map((x, i) => [x.id, i]));
    const made = new Map((after[key] as Item[]).map((x) => [x.id, x]));
    for (const x of before[key] as Item[]) {
      const a = made.get(x.id);
      made.delete(x.id);
      if (a && same(a, x)) continue;
      const i = at.get(x.id);
      if (i === undefined ? a : !same(list[i], a)) continue;
      const v = { ...structuredClone(x), updatedAt: now };
      if (i === undefined) list.push(v);
      else list[i] = v;
      delete gone[x.id];
    }
    // осталось только то, чего до действия не было
    const extra = new Set<string>();
    for (const x of made.values()) {
      const i = at.get(x.id);
      if (i !== undefined && same(list[i], x)) extra.add(x.id);
    }
    if (!extra.size) continue;
    lists[key] = list.filter((x) => !extra.has(x.id));
    for (const id of extra) gone[id] = now;
  }
  d.gone = gone;
  // слова категорий (words.ts) — тем же правилом: вернуть, если с тех пор не правили
  const [was, now0] = [before.prefs.catWords, after.prefs.catWords];
  if (same(was, now0) || !same(d.prefs.catWords, now0)) return;
  const prefs = { ...d.prefs, updatedAt: now };
  if (was) prefs.catWords = structuredClone(was);
  else delete prefs.catWords;
  d.prefs = prefs;
}
