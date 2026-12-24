/**
 * Прошлые версии заметки: что хранить и как вернуть. Только расчёты — тесты гоняют модуль в Node; база — history.ts.
 * Фото и записи лежат один раз на все версии (media), в самих версиях — только ссылка: двадцать версий заметки
 * с фотографией занимают место одной фотографии.
 */
import type { Block, NoteBody } from './model';

export type VersionBlock = Omit<Block, 'src'> & { media?: string };
export interface NoteVersion {
  at: number;
  title: string;
  blocks: VersionBlock[];
}
export interface NoteHistory {
  /** свежие — первыми */
  versions: NoteVersion[];
  /** ключ → data URL */
  media: Record<string, string>;
}

const HOUR = 3600_000;
export const MAX_VERSIONS = 50;
/** не больше ~4 МБ на заметку, вместе с фото и записями */
export const MAX_BYTES = 4_000_000;

export const emptyHistory = (): NoteHistory => ({ versions: [], media: {} });

/** Какие версии оставить: последние 2 часа — все, до двух суток — последняя в каждом часе, дальше — в каждом дне */
export function thinTimes<T extends { at: number }>(list: T[], now: number): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const v of list.slice().sort((a, b) => b.at - a.at)) {
    const age = now - v.at;
    const d = new Date(v.at);
    const bucket = age < 2 * HOUR ? `v${v.at}` : age < 48 * HOUR ? `h${Math.floor(v.at / HOUR)}` : `d${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
    if (seen.has(bucket)) continue;
    seen.add(bucket);
    out.push(v);
  }
  return out;
}

const mediaKey = (b: Block) => `${b.id}:${b.src!.length}`;

function toVersion(body: Pick<NoteBody, 'title' | 'blocks'>, at: number): { version: NoteVersion; media: Record<string, string> } {
  const media: Record<string, string> = {};
  const blocks = body.blocks.map((b) => {
    const { src, ...rest } = b;
    if (!src) return rest as VersionBlock;
    const key = mediaKey(b);
    media[key] = src;
    return { ...rest, media: key } as VersionBlock;
  });
  return { version: { at, title: body.title, blocks }, media };
}

/** Отметки, текст и порядок совпадают (необязательные поля «нет» и «пусто» — одно и то же) */
const print = (v: Pick<NoteVersion, 'title' | 'blocks'>) =>
  JSON.stringify([v.title, v.blocks.map((b) => [b.id, b.type, b.text ?? '', !!b.checked, b.level ?? 0, b.media ?? '', b.caption ?? '', b.transcript ?? ''])]);
export const sameAsBody = (v: NoteVersion, body: Pick<NoteBody, 'title' | 'blocks'>) => print(v) === print(toVersion(body, 0).version);

/** Уложить историю в предел: сначала реже, затем — без самых старых; фото, на которые никто не ссылается, уходят */
export function trimHistory(h: NoteHistory, now: number, maxBytes = MAX_BYTES): NoteHistory {
  const media: Record<string, string> = {};
  const versions: NoteVersion[] = [];
  let bytes = 0;
  for (const v of thinTimes(h.versions, now).slice(0, MAX_VERSIONS)) {
    const text = JSON.stringify(v).length;
    if (versions.length && bytes + text > maxBytes) break;
    const add = [...new Set(v.blocks.map((b) => b.media).filter((k): k is string => !!k && !(k in media) && k in h.media))];
    const heavy = add.reduce((n, k) => n + h.media[k].length, 0);
    // старая версия с фото, которого больше нигде нет, не помещается — дальше только ещё более старые
    if (versions.length && bytes + text + heavy > maxBytes) break;
    bytes += text;
    versions.push(v);
    // у самой свежей хранится всё, что помещается: текст — всегда
    for (const k of add) {
      if (bytes + h.media[k].length > maxBytes) continue;
      media[k] = h.media[k];
      bytes += h.media[k].length;
    }
  }
  return { versions, media };
}

/** Добавить версию. null — она совпадает с последней сохранённой */
export function addVersion(h: NoteHistory, body: Pick<NoteBody, 'title' | 'blocks'>, at: number, maxBytes = MAX_BYTES): NoteHistory | null {
  const { version, media } = toVersion(body, at);
  const face = print(version);
  // та же, что последняя, — или та же самая, сохранённая раньше (часы другого устройства могут отставать)
  if (h.versions.some((v, i) => (i === 0 || v.at === at) && print(v) === face)) return null;
  return trimHistory({ versions: [version, ...h.versions], media: { ...h.media, ...media } }, at, maxBytes);
}

/**
 * Заметка такой, какой была в версии. Фото берутся из истории, а если там их нет — из нынешнего текста; не нашлись нигде —
 * lost. done — отметки пунктов, ставших задачами: возврат старого текста не снимает и не выполняет задачи.
 * kept — фото, которые остались в истории после снимка нынешнего текста: чего там нет, то переносится в конец заметки,
 * иначе оно пропало бы совсем.
 */
export function bodyOfVersion(
  v: NoteVersion,
  media: Record<string, string>,
  current: Pick<NoteBody, 'blocks'>,
  { done = new Map<string, boolean>(), kept = media }: { done?: Map<string, boolean>; kept?: Record<string, string> } = {},
): { title: string; blocks: Block[]; lost: number } {
  const now = new Map(current.blocks.map((b) => [b.id, b]));
  let lost = 0;
  const blocks: Block[] = [];
  for (const { media: key, ...b } of v.blocks) {
    if (!key) {
      blocks.push(b.type === 'todo' && done.has(b.id) ? { ...b, checked: done.get(b.id) } : b);
      continue;
    }
    const src = media[key] ?? now.get(b.id)?.src;
    if (src) blocks.push({ ...b, src });
    else lost++;
  }
  const has = new Set(blocks.map((b) => b.id));
  for (const b of current.blocks) if (b.src && !has.has(b.id) && !(mediaKey(b) in kept)) blocks.push(b);
  return { title: v.title, blocks, lost };
}

export interface NoteDiff {
  /** вернётся */
  back: number;
  /** пропадёт */
  gone: number;
  changed: number;
}

const filled = (b: { text?: string; src?: string; media?: string; type: string }) => !!b.text?.trim() || !!b.src || !!b.media || b.type === 'divider';

/** Чем версия отличается от нынешнего текста, в строках */
export function diffNote(v: NoteVersion, body: Pick<NoteBody, 'blocks'>): NoteDiff {
  const face = (b: Pick<Block, 'type' | 'text' | 'checked' | 'caption' | 'level'>) => JSON.stringify([b.type, b.text ?? '', !!b.checked, b.caption ?? '', b.level ?? 0]);
  const was = new Map(v.blocks.filter(filled).map((b) => [b.id, face(b)]));
  const now = new Map(body.blocks.filter(filled).map((b) => [b.id, face(b)]));
  const out: NoteDiff = { back: 0, gone: 0, changed: 0 };
  for (const [id, f] of was) {
    if (!now.has(id)) out.back++;
    else if (now.get(id) !== f) out.changed++;
  }
  for (const id of now.keys()) if (!was.has(id)) out.gone++;
  return out;
}
