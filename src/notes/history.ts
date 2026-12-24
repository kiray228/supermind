/**
 * Прошлые версии заметок в базе устройства (ключи `hist:note:<id>`): не синхронизируются и не попадают в копии, поэтому
 * не раздувают ни сервер, ни сами заметки. Версия — когда заметку открывают и закрывают и не чаще раза в 10 минут правок,
 * а ещё перед тем, как текст заменят целиком: ИИ, синхронизация, возврат прошлой версии.
 */
import type { ID } from '../types';
import { del, get, keys, set } from '../store/kv';
import { isBodyEmpty, type NoteBody } from './model';
import { addVersion, emptyHistory, type NoteHistory } from './historyCore';

const PREFIX = 'hist:note:';
const EVERY = 10 * 60_000;
/** когда снимали последний раз — чтобы не читать базу при каждом сохранении */
const lastAt = new Map<ID, number>();
let chain: Promise<unknown> = Promise.resolve();
/** Записи по очереди: два снимка подряд не затрут друг друга */
const queued = <T>(fn: () => Promise<T>): Promise<T> => {
  const p = chain.then(fn, fn);
  chain = p.catch(() => {});
  return p;
};

export async function noteHistory(id: ID): Promise<NoteHistory> {
  const h = await get<NoteHistory>(PREFIX + id);
  return Array.isArray(h?.versions) ? { versions: h.versions, media: h.media ?? {} } : emptyHistory();
}

/** Сохранить версию, если она отличается от последней. Не удалось (нет места) — заметка от этого не страдает */
export function keepVersion(id: ID, body: NoteBody, at = Date.now()): Promise<void> {
  if (isBodyEmpty(body)) return Promise.resolve();
  lastAt.set(id, at);
  return queued(async () => {
    const next = addVersion(await noteHistory(id), body, at);
    if (next) await set(PREFIX + id, next);
  }).catch(() => undefined);
}

/** Во время правок — не чаще раза в 10 минут */
export function keepVersionSometimes(id: ID, body: NoteBody) {
  if (Date.now() - (lastAt.get(id) ?? 0) >= EVERY) void keepVersion(id, body);
}

export function dropHistory(id: ID): Promise<void> {
  lastAt.delete(id);
  return queued(() => del(PREFIX + id)).catch(() => undefined);
}

/** Заметки, удалённые навсегда на другом устройстве, — их версии здесь тоже не нужны */
export async function sweepHistory(gone: Record<string, number>): Promise<void> {
  for (const k of await keys().catch(() => [])) if (typeof k === 'string' && k.startsWith(PREFIX) && gone[k.slice(PREFIX.length)]) await dropHistory(k.slice(PREFIX.length));
}
