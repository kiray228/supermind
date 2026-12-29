/**
 * Слияние версий одного ключа (с этого устройства и с сервера/другой вкладки).
 * Наборы сущностей сливаются по id (свежее по updatedAt), удалённое не возвращается,
 * карты и заметки целиком — побеждает более свежая.
 */
import { mergePrefs } from './sharedPrefs';
import { mergePlanet } from '../planet/data';

export type Obj = Record<string, unknown>;
export const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);

export function mergeValues(key: string, local: unknown, remote: unknown): unknown {
  if (key.startsWith('doc:') && isObj(local) && isObj(remote) && 'locked' in local !== 'locked' in remote) {
    // одна версия с паролем, другая без: пароль снимается только явно (unlockedAt не раньше шифрования),
    // иначе правка без пароля, сделанная на другом устройстве, молча открыла бы карту (она сохранится копией)
    const locked = 'locked' in local ? local : remote;
    const plain = 'locked' in local ? remote : local;
    return (Number(plain.unlockedAt) || 0) >= (Number(locked.updatedAt) || 0) ? plain : locked;
  }
  if (key.startsWith('doc:') || key.startsWith('note:')) {
    // документ целиком: побеждает более свежий
    const lu = isObj(local) ? Number(local.updatedAt) || 0 : 0;
    const ru = isObj(remote) ? Number(remote.updatedAt) || 0 : 0;
    return ru > lu ? remote : local;
  }
  if (key === 'docs:index' && Array.isArray(local) && Array.isArray(remote)) return mergeIndex(local, remote);
  if (key === 'planner' && isObj(local) && isObj(remote)) {
    const days: Obj = { ...(remote.days as Obj) };
    for (const [d, v] of Object.entries((local.days as Obj) ?? {})) {
      const r = days[d];
      if (!isObj(r) || !isObj(v)) days[d] = v;
      // день с отметкой времени: побеждает свежая версия целиком (снятые отметки не возвращаются)
      else if (r.updatedAt || v.updatedAt) days[d] = (Number(r.updatedAt) || 0) > (Number(v.updatedAt) || 0) ? keepDayNotes(r, v) : keepDayNotes(v, r);
      else days[d] = { ...r, ...v, habits: [...new Set([...((r.habits as string[]) ?? []), ...((v.habits as string[]) ?? [])])] };
    }
    return { ...remote, ...local, days, habits: mergeArray((local.habits as Obj[]) ?? [], (remote.habits as Obj[]) ?? [], {}, 'habit') };
  }
  // общие настройки: каждая — от устройства, где её изменили позже
  if (key === 'ui-prefs') return mergePrefs(local, remote);
  if (key === 'planet') return mergePlanet(local, remote);
  if (isObj(local) && isObj(remote)) return mergeBlob(local, remote);
  return local;
}

/**
 * День целиком — от более свежей версии, но то, о чём она не знает, берём из старой: записи к привычкам, сон и метки
 * настроения. Стёртое хранится пустым ('' и []), поэтому не возвращается. Нечего добавить — тот же объект.
 */
function keepDayNotes(newer: Obj, older: Obj): Obj {
  const a = isObj(newer.habitNotes) ? newer.habitNotes : {};
  const b = isObj(older.habitNotes) ? older.habitNotes : {};
  const lost = Object.keys(b).some((id) => !(id in a));
  const factors = !Array.isArray(newer.factors) && Array.isArray(older.factors);
  // сон: отбой записали на одном устройстве, подъём — на другом
  const sa = isObj(newer.sleep) ? newer.sleep : {};
  const sb = isObj(older.sleep) ? older.sleep : {};
  const sleep = Object.keys(sb).some((k) => !(k in sa));
  if (!lost && !factors && !sleep) return newer;
  return { ...newer, ...(lost ? { habitNotes: { ...b, ...a } } : {}), ...(factors ? { factors: older.factors } : {}), ...(sleep ? { sleep: { ...sb, ...sa } } : {}) };
}

/** Звёздочка и папка карты: их ставят в списке, саму карту не меняя */
const LIST_FIELDS = ['starred', 'folder'] as const;

/**
 * Список карт: запись — от более свежей версии, но звёздочка и папка — оттуда, где их меняли позже.
 * Иначе правка карты на телефоне возвращала бы её в старую папку, хотя на компьютере её уже переложили.
 */
function mergeIndex(local: Obj[], remote: Obj[]): Obj[] {
  const theirs = new Map(remote.map((x) => [x.id, x]));
  const mine = new Map(local.map((x) => [x.id, x]));
  return mergeArray(local, remote, {}, 'doc').map((x) => {
    const a = mine.get(x.id);
    const b = theirs.get(x.id);
    const at = (v: Obj | undefined) => Number(v?.metaAt) || 0;
    if (!a || !b || at(a) === at(b)) return x;
    const src = at(a) > at(b) ? a : b;
    if (LIST_FIELDS.every((f) => x[f] === src[f]) && x.metaAt === src.metaAt) return x;
    const out = { ...x, metaAt: src.metaAt };
    for (const f of LIST_FIELDS) pick(out, f, src);
    return out;
  });
}

/** Отметки об удалении живут год: устройство, не выходившее в сеть дольше, может вернуть удалённое */
export const GONE_TTL = 365 * 86400000;

/** Время последнего изменения сущности (метаданные — звёздочка, корзина — тоже изменения) */
const stamp = (x: Obj) => Math.max(Number(x.updatedAt) || 0, Number(x.metaAt) || 0);

/**
 * Префикс отметок изменения полей без id в gone: 'set:prefs.currency', 'set:tagColors.работа', 'set:version'
 * (ставит запись, blobSync.stampChanged). Хранятся в gone, потому что его сохраняют все разделы и все версии.
 */
export const SET = 'set:';
type Stamps = Record<string, number>;
const fieldAt = (g: Stamps, field: string, key?: string) => Math.max(g[SET + field] ?? 0, key === undefined ? 0 : (g[`${SET}${field}.${key}`] ?? 0));

/** Поле-словарь (настройки, цвета тегов…): по ключам — от устройства, где ключ меняли позже */
function mergeDict(field: string, l: Obj, r: Obj, lg: Stamps, rg: Stamps): Obj {
  // без отметок: настройки — целиком более свежие по updatedAt, остальное — этого устройства (как до 1.59)
  const whole = field === 'prefs' ? ((Number(r.updatedAt) || 0) > (Number(l.updatedAt) || 0) ? r : l) : null;
  const out: Obj = {};
  for (const k of new Set([...Object.keys(r), ...Object.keys(l)])) {
    if (k === 'updatedAt' && field === 'prefs') {
      out[k] = Math.max(Number(l[k]) || 0, Number(r[k]) || 0);
      continue;
    }
    const la = fieldAt(lg, field, k);
    const ra = fieldAt(rg, field, k);
    const src = la !== ra ? (la > ra ? l : r) : (whole ?? (k in l ? l : r));
    if (k in src) out[k] = src[k];
  }
  return out;
}

/**
 * Набор сущностей: массивы объектов с id сливаются по id (свежее по updatedAt), удалённое не возвращается.
 * Остальные поля — от устройства, где их меняли позже (отметки 'set:'); без отметок — этого устройства.
 */
function mergeBlob(local: Obj, remote: Obj): Obj {
  const lg = (isObj(local.gone) ? local.gone : {}) as Stamps;
  const rg = (isObj(remote.gone) ? remote.gone : {}) as Stamps;
  const gone: Record<string, number> = { ...rg };
  for (const [k, t] of Object.entries(lg)) gone[k] = Math.max(gone[k] ?? 0, t);
  const out: Obj = { ...remote, ...local };
  for (const field of new Set([...Object.keys(local), ...Object.keys(remote)])) {
    if (field === 'gone') continue;
    const l = local[field];
    const r = remote[field];
    const la = fieldAt(lg, field);
    const ra = fieldAt(rg, field);
    if (Array.isArray(l) || Array.isArray(r)) {
      const ll = (Array.isArray(l) ? l : []) as unknown[];
      const rl = (Array.isArray(r) ? r : []) as unknown[];
      const withId = [...ll, ...rl].every((x) => isObj(x) && typeof x.id === 'string');
      if (withId) out[field] = mergeArray(ll as Obj[], rl as Obj[], gone, field.replace(/s$/, ''));
      // журнал выполнений: объединение, кроме записей, снятых «Отменить»/снятием галочки (gone['log:…'])
      else if (field === 'log') out[field] = unionBy(ll as Obj[], rl as Obj[], logId).filter((x) => !gone[`log:${logId(x)}`]);
      else if (la !== ra) pick(out, field, la > ra ? local : remote);
      else out[field] = ll.length ? ll : rl;
    } else if (isObj(l) && isObj(r)) out[field] = mergeDict(field, l, r, lg, rg);
    // одиночное значение (или поле есть только у одной версии): более свежее
    else if (la !== ra) pick(out, field, la > ra ? local : remote);
  }
  const old = Date.now() - GONE_TTL;
  for (const [k, t] of Object.entries(gone)) if (t < old) delete gone[k];
  out.gone = gone;
  return out;
}

/** Массив сущностей с id (шаги, этапы, платежи, пункты чек-листа…) */
const isIdList = (v: unknown): v is Obj[] => Array.isArray(v) && v.length > 0 && v.every((x) => isObj(x) && typeof x.id === 'string');

/**
 * Одна сущность изменена на двух устройствах: поля — от более свежей (newer), а вложенные списки
 * с id сливаются по пунктам — у каждого пункта своё время изменения (его ставит запись, blobSync).
 * Пункт только у старой версии остаётся, если у него есть своё время (добавлен там после 1.37)
 * и нет отметки об удалении (gone['item:id']); пункт без времени — как раньше, по свежей версии.
 */
export function deepMerge(newer: Obj, older: Obj, gone: Record<string, number>): Obj {
  const out: Obj = { ...newer };
  for (const field of new Set([...Object.keys(newer), ...Object.keys(older)])) {
    const a = newer[field];
    const b = older[field];
    if (!isIdList(a) && !isIdList(b)) continue;
    const la = (Array.isArray(a) ? a : []) as Obj[];
    const lb = (Array.isArray(b) ? b : []) as Obj[];
    if (!la.every((x) => isObj(x) && typeof x.id === 'string') || !lb.every((x) => isObj(x) && typeof x.id === 'string')) continue;
    const removed = (x: Obj) => (gone[`item:${x.id}`] ?? 0) >= stamp(x) && (gone[`item:${x.id}`] ?? 0) > 0;
    const inB = new Map(lb.map((x) => [x.id as string, x]));
    const list: Obj[] = [];
    for (const x of la) {
      const y = inB.get(x.id as string);
      inB.delete(x.id as string);
      const m = y ? (stamp(y) > stamp(x) ? deepMerge(y, x, gone) : deepMerge(x, y, gone)) : x;
      if (!removed(m)) list.push(m);
    }
    // добавленные на другом устройстве (с отметкой времени), не удалённые здесь
    for (const y of inB.values()) if (stamp(y) > 0 && !removed(y)) list.push(y);
    out[field] = list;
  }
  return out;
}

/**
 * Сущности по id: свежая версия побеждает (вложенные списки — по пунктам, см. deepMerge). Отметка об удалении скрывает сущность,
 * только если она не моложе последнего изменения (восстановленное из копии не удаляется снова).
 */
function mergeArray(local: Obj[], remote: Obj[], gone: Record<string, number>, singular: string): Obj[] {
  const goneAt = (id: string) => Math.max(gone[id] ?? 0, gone[`${singular}:${id}`] ?? 0, gone[`${singular}s:${id}`] ?? 0);
  const byId = new Map<string, Obj>();
  for (const x of local) byId.set(x.id as string, x);
  for (const x of remote) {
    const cur = byId.get(x.id as string);
    if (!cur) byId.set(x.id as string, x);
    else if (cur !== x) byId.set(x.id as string, stamp(x) > stamp(cur) ? deepMerge(x, cur, gone) : deepMerge(cur, x, gone));
  }
  // порядок: как на этом устройстве, новые — в конце
  const order = [...local.map((x) => x.id as string), ...remote.map((x) => x.id as string)];
  return [...new Set(order)]
    .filter((id) => {
      const g = goneAt(id);
      return !g || g < stamp(byId.get(id)!);
    })
    .map((id) => byId.get(id)!);
}

/** Ключ записи журнала выполнений задач (для отметки об удалении: gone['log:' + ключ]) */
export const logId = (x: Obj) => `${x.taskId}|${x.at}`;

/** Поле из версии src (нет в ней — убрать) */
function pick(out: Obj, field: string, src: Obj) {
  if (field in src) out[field] = src[field];
  else delete out[field];
}

function unionBy(a: Obj[], b: Obj[], key: (x: Obj) => string): Obj[] {
  const seen = new Set<string>();
  const out: Obj[] = [];
  for (const x of [...a, ...b]) {
    const k = key(x);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(x);
  }
  return out.sort((x, y) => (Number(x.at) || 0) - (Number(y.at) || 0));
}

