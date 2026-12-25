/** Список карт без отрисовки: папки, отбор, порядок и поиск по всем темам. */
import type { DocMeta, ID, LockedDoc, MindDoc, Topic } from '../types';
import { norm } from '../search/match';
import { sheetRoots, walk } from '../utils/tree';
import { LOCALE } from '../i18n/index';

export type Tab = 'recent' | 'starred' | 'trash';
export type Sort = 'updated' | 'created' | 'title';

/** Имя папки карты ('' — без папки) */
export const folderOf = (d: DocMeta): string => (typeof d.folder === 'string' ? d.folder.replace(/\s+/g, ' ').trim() : '');

/** Папки списка: имена с числом карт, по алфавиту. Папка живёт, пока в ней есть карты */
export function foldersOf(docs: readonly DocMeta[]): { name: string; n: number }[] {
  const by = new Map<string, number>();
  for (const d of docs) {
    const f = d.trashed ? '' : folderOf(d);
    if (f) by.set(f, (by.get(f) ?? 0) + 1);
  }
  return [...by].map(([name, n]) => ({ name, n })).sort((a, b) => a.name.localeCompare(b.name, LOCALE));
}

/** Папка с таким именем уже есть (без учёта регистра) — взять её, а не заводить вторую */
export function sameFolder(docs: readonly DocMeta[], name: string): string {
  const clean = name.replace(/\s+/g, ' ').trim().slice(0, 60);
  return foldersOf(docs).find((f) => f.name.toLocaleLowerCase(LOCALE) === clean.toLocaleLowerCase(LOCALE))?.name ?? clean;
}

const wordsOf = (q: string) => norm(q).split(/\s+/).filter(Boolean);
const hasAll = (text: string, words: readonly string[]) => words.every((w) => text.includes(w));

/** Название карты подходит под запрос (все слова, в любом порядке) */
export const titleMatches = (d: DocMeta, q: string) => hasAll(norm(d.title || ''), wordsOf(q));

export interface TopicHit {
  id: ID;
  text: string;
  /** сколько ещё тем карты подошло */
  more: number;
}

export interface Query {
  tab: Tab;
  folder?: string;
  q?: string;
  sort: Sort;
  /** карты, где совпали темы (searchTopics) */
  hits?: ReadonlyMap<ID, TopicHit>;
}

/** Какие карты показать и в каком порядке. При поиске папка не ограничивает: ищут там, где лежит */
export function pickMaps(docs: readonly DocMeta[], { tab, folder = '', q = '', sort, hits }: Query): DocMeta[] {
  const words = wordsOf(q);
  const cmp =
    sort === 'title'
      ? (a: DocMeta, b: DocMeta) => (a.title || '').localeCompare(b.title || '', LOCALE, { numeric: true })
      : sort === 'created'
        ? (a: DocMeta, b: DocMeta) => (b.createdAt || 0) - (a.createdAt || 0)
        : (a: DocMeta, b: DocMeta) => b.updatedAt - a.updatedAt;
  const inTitle = (d: DocMeta) => hasAll(norm(d.title || ''), words);
  const found = (d: DocMeta) => inTitle(d) || !!hits?.has(d.id) || !!d.preview?.k.some((k) => hasAll(norm(k.t), words));
  const list = docs
    .filter((d) => (tab === 'trash' ? d.trashed : !d.trashed) && (tab !== 'starred' || d.starred))
    .filter((d) => (words.length ? found(d) : tab !== 'recent' || !folder || folderOf(d) === folder))
    .sort(cmp);
  // сначала — где совпало название
  return words.length ? [...list.filter(inTitle), ...list.filter((d) => !inTitle(d))] : list;
}

// ---------- поиск по темам ----------

interface Row {
  id: ID;
  text: string;
  /** то же для сравнения, вместе с заметкой и метками */
  n: string;
}
/** Темы прочитанных карт: пока карту не изменили, второй раз с диска её не читаем */
const cache = new Map<ID, { at: number; rows: Row[] }>();

const plain = (s: string) => (s.includes('<') ? s.replace(/<[^>]+>/g, ' ') : s).replace(/\s+/g, ' ').trim();

function rowsOf(doc: MindDoc): Row[] {
  const rows: Row[] = [];
  const add = (t: Topic) => {
    const text = plain(t.text ?? '');
    const n = norm([text, t.note ? plain(t.note) : '', ...(t.labels ?? [])].join('\n'));
    if (n.trim()) rows.push({ id: t.id, text, n });
  };
  for (const s of doc.sheets) for (const r of sheetRoots(s)) walk(r, add);
  return rows;
}

type Load = (id: ID) => Promise<MindDoc | LockedDoc | undefined>;

/**
 * Найти темы по всем картам: подтемы, заметки и метки, на всех листах. Карты с паролем пропускаются.
 * stop — запрос сменился, дальше читать незачем (вернёт null).
 */
export async function searchTopics(docs: readonly DocMeta[], q: string, load: Load, stop: () => boolean = () => false): Promise<Map<ID, TopicHit> | null> {
  const words = wordsOf(q);
  const out = new Map<ID, TopicHit>();
  if (!words.length) return out;
  for (const m of docs) {
    if (m.locked) continue;
    let c = cache.get(m.id);
    if (c?.at !== m.updatedAt) {
      const d = await load(m.id).catch(() => undefined);
      if (stop()) return null;
      if (!d || 'locked' in d) continue;
      cache.set(m.id, (c = { at: m.updatedAt, rows: rowsOf(d) }));
    }
    const hits = c.rows.filter((r) => hasAll(r.n, words));
    if (!hits.length) continue;
    // совпадение в самой теме показательнее совпадения в её заметке
    const best = hits.find((r) => hasAll(norm(r.text), words)) ?? hits[0];
    out.set(m.id, { id: best.id, text: best.text, more: hits.length - 1 });
  }
  return out;
}
