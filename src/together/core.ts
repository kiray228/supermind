/**
 * Общие списки: чистые правила обмена (без сети и хранилищ — их гоняют тесты).
 *
 * Задачи общего списка лежат у каждого в своих «Задачах» и работают как обычные. Общим становится только то, что
 * касается всех: название, срок, подзадачи, выполнение, кто делает. Напоминания, фокус, закрепление, связь с картой
 * и календарём остаются личными.
 *
 * Для каждой записи хранится «тень» — какой её видел сервер в последний раз. По ней видно, что изменили здесь,
 * а что там: правки разных полей складываются, одного и того же — побеждает более поздняя.
 */
import type { ChecklistItem, TaskItem, TaskList, TasksData } from '../tasks/model';
import { editWhen, healWhen, remindersFor, type DefaultReminders } from '../tasks/when';

export type Val = Record<string, unknown>;

/** Запись, как её отдаёт сервер */
export interface Remote {
  id: string;
  value: Val | null;
  updatedAt: number;
  deleted?: boolean;
  seq: number;
  author?: string | null;
  editor?: string | null;
}

/** Последняя известная версия записи; v: null — удалена */
export interface Shadow {
  seq: number;
  v: Val | null;
  at: number;
  author?: string;
  editor?: string;
  /** у себя человек держит эту задачу в другом списке: остальным это не удаление */
  away?: true;
}

export interface Person {
  id: string;
  name: string;
  owner?: true;
  left?: true;
}

export interface Space {
  id: string;
  kind: 'list' | 'budget';
  owner: boolean;
  /** последний полученный номер изменения */
  seq: number;
  people: Person[];
  items: Record<string, Shadow>;
  /** список, в котором лежат общие задачи, и когда он появился на этом устройстве */
  listId?: string;
  linkedAt?: number;
  /** правки, которым негде лежать, кроме как здесь (лимиты бюджета): id → значение или null — удалить */
  edits?: Record<string, { v: Val | null; at: number }>;
  /** запись не помещается или место закончилось: id → подпись версии, которую больше не отправляем */
  stuck?: Record<string, string>;
  /** личные данные вернули из старой копии: в общем верно то, что на сервере, а не «свежая» копия */
  trust?: true;
}

export interface Push {
  id: string;
  value: Val | null;
  deleted?: true;
  updatedAt: number;
  baseSeq: number;
}

export const META = '@meta';

/** Одинаковые значения — одинаковая строка: ключи по порядку, пустых полей нет */
export function canon(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canon).join(',')}]`;
  if (v && typeof v === 'object')
    return `{${Object.keys(v)
      .filter((k) => (v as Val)[k] !== undefined)
      .sort()
      .map((k) => JSON.stringify(k) + ':' + canon((v as Val)[k]))
      .join(',')}}`;
  return JSON.stringify(v ?? null);
}
const same = (a: unknown, b: unknown) => a === b || canon(a) === canon(b);

// ================= Что общее =================

/** Поля, которые меняются только вместе: срок с повтором, отметка с тем, кто и когда её поставил */
const TASK_GROUPS: readonly (readonly (keyof TaskItem)[])[] = [
  ['title'],
  ['kind', 'date', 'time', 'repeat', 'repeatDone'],
  ['done', 'completedAt', 'wontDo', 'doneBy'],
  ['notes'],
  ['priority'],
  ['tags'],
  ['duration'],
  ['deadline'],
  ['sectionId'],
  ['parentId'],
  ['order'],
  ['assignee'],
  ['createdAt'],
];
const TASK_KEYS = TASK_GROUPS.flat();

const cleanCheck = (c: ChecklistItem): Val => ({ id: c.id, text: c.text, done: !!c.done, ...(c.done && c.doneAt ? { doneAt: c.doneAt } : {}) });

/** Задача → её общая часть. me — кто отметил, если отметка поставлена здесь */
export function taskVal(x: TaskItem, me: string): Val {
  const v: Val = {};
  for (const k of TASK_KEYS) if (x[k] !== undefined && x[k] !== null) v[k] = x[k];
  // пустое не занимает места и не считается отличием
  for (const k of ['notes', 'repeatDone', 'priority', 'wontDo'] as const) if (!v[k]) delete v[k];
  if (!x.tags?.length) delete v.tags;
  if (x.done || x.wontDo) v.doneBy = x.doneBy ?? me;
  else delete v.doneBy;
  if (x.checklist?.length) v.checklist = x.checklist.map(cleanCheck);
  return v;
}

export interface Ctx {
  me: string;
  now: number;
  rem: DefaultReminders;
}

/** Общую часть — в свою задачу: личное (напоминания, закрепление, фокус, связи) остаётся как было */
export function applyVal(old: TaskItem, v: Val, ctx: Ctx): TaskItem {
  const next = { ...old } as TaskItem & Val;
  for (const k of TASK_KEYS) {
    if (v[k] === undefined) delete (next as Val)[k];
    else (next as Val)[k] = v[k];
  }
  next.title = String(v.title ?? '');
  next.done = v.done === true;
  next.priority = (Number(v.priority) || 0) as TaskItem['priority'];
  next.tags = Array.isArray(v.tags) ? (v.tags as unknown[]).filter((g): g is string => typeof g === 'string') : [];
  next.order = Number(v.order) || 0;
  next.createdAt = Number(v.createdAt) || old.createdAt || ctx.now;
  if (next.doneBy === ctx.me) delete next.doneBy;
  // напоминания о пунктах — личные, как и напоминания задачи: в общем списке их нет, свои остаются
  const rem = new Map(old.checklist.map((c) => [c.id, c.remind]));
  next.checklist = (Array.isArray(v.checklist) ? (v.checklist as Val[]) : [])
    .filter((c) => c && typeof c.id === 'string')
    .map((c) => ({ id: c.id as string, text: String(c.text ?? ''), done: c.done === true, ...(c.done && c.doneAt ? { doneAt: Number(c.doneAt) } : {}), ...(rem.get(c.id as string) ? { remind: rem.get(c.id as string) } : {}) }));
  // срок поменяли там: свои напоминания подстраиваются под новое время, чужих человек не получает
  if (next.date !== old.date || next.time !== old.time) {
    const had = old.reminders.length > 0;
    const w = editWhen(old, next, { date: next.date, time: next.time }, ctx.rem);
    next.reminders = had ? w.reminders : [];
    if (!w.alarm) delete next.alarm;
  }
  // задачу поручили мне — напомнить о ней, как о своей
  if (next.assignee === ctx.me && old.assignee !== ctx.me && next.date && !next.reminders.length) next.reminders = remindersFor(ctx.rem, !!next.time);
  next.updatedAt = ctx.now;
  return healWhen(next as TaskItem);
}

const blank = (id: string, listId: string): TaskItem => ({ id, title: '', listId, done: false, createdAt: 0, updatedAt: 0, priority: 0, tags: [], reminders: [], checklist: [], order: 0 });

/** Список → общее описание */
export function listVal(l: TaskList): Val {
  return {
    listId: l.id,
    name: l.name,
    ...(l.emoji ? { emoji: l.emoji } : {}),
    color: l.color,
    ...(l.sections?.length ? { sections: l.sections.map((s) => ({ id: s.id, name: s.name, order: s.order })) } : {}),
  };
}

function applyList(old: TaskList, v: Val): TaskList {
  const next: TaskList = { ...old, name: String(v.name ?? old.name), color: String(v.color ?? old.color) };
  if (typeof v.emoji === 'string' && v.emoji) next.emoji = v.emoji;
  else delete next.emoji;
  const sections = (Array.isArray(v.sections) ? (v.sections as Val[]) : []).filter((s) => s && typeof s.id === 'string');
  if (sections.length) next.sections = sections.map((s) => ({ id: s.id as string, name: String(s.name ?? ''), order: Number(s.order) || 0 }));
  else delete next.sections;
  return next;
}

// ================= Слияние =================

/** Вложенный список с id: правки пунктов складываются, удалённый пункт не возвращается, добавленный не теряется */
function mergeItems(base: Val[] | undefined, mine: Val[], theirs: Val[], groups: string[][], mineNewer: boolean): Val[] {
  const by = (l: Val[] | undefined) => new Map((l ?? []).map((x) => [x.id as string, x]));
  const b = by(base);
  const m = by(mine);
  const t = by(theirs);
  const ids = (l: Val[]) => l.map((x) => x.id as string);
  // порядок — той стороны, которая его меняла; новые пункты другой стороны — в конец
  const moved = base && same(ids(theirs), ids(base)) && !same(ids(mine), ids(base));
  const order = moved ? [...ids(mine), ...ids(theirs)] : [...ids(theirs), ...ids(mine)];
  const out: Val[] = [];
  for (const id of new Set(order)) {
    const x = m.get(id);
    const y = t.get(id);
    const z = b.get(id);
    if (x && y) out.push({ id, ...mergeGroups(z, x, y, groups, mineNewer) });
    else if (z) {
      // на одной стороне удалили: другая его не трогала — удалён, трогала — остаётся
      const left = (x ?? y)!;
      if (!same(left, z)) out.push(left);
    } else out.push((x ?? y)!);
  }
  return out;
}

function mergeGroups(base: Val | undefined, mine: Val, theirs: Val, groups: readonly (readonly string[])[], mineNewer: boolean): Val {
  const pick = (v: Val | undefined, g: readonly string[]) => Object.fromEntries(g.filter((k) => v?.[k] !== undefined).map((k) => [k, v![k]]));
  const out: Val = {};
  for (const g of groups) {
    const m = pick(mine, g);
    const t = pick(theirs, g);
    const b = base && pick(base, g);
    const takeMine = same(m, t) ? true : b && same(m, b) ? false : b && same(t, b) ? true : mineNewer;
    Object.assign(out, takeMine ? m : t);
  }
  return out;
}

const CHECK_GROUPS = [['text'], ['done', 'doneAt']];
const SECTION_GROUPS = [['name'], ['order']];

/** Три версии задачи → одна. base — последняя общая; её нет (первая встреча) — побеждает более поздняя */
export function mergeTask(base: Val | null | undefined, mine: Val, theirs: Val, mineNewer: boolean): Val {
  const out = mergeGroups(base ?? undefined, mine, theirs, TASK_GROUPS as string[][], mineNewer);
  const list = (v: Val | null | undefined) => (Array.isArray(v?.checklist) ? (v.checklist as Val[]) : []);
  const c = mergeItems(base ? list(base) : undefined, list(mine), list(theirs), CHECK_GROUPS, mineNewer);
  if (c.length) out.checklist = c;
  return out;
}

export function mergeList(base: Val | null | undefined, mine: Val, theirs: Val, mineNewer: boolean): Val {
  const out = mergeGroups(base ?? undefined, mine, theirs, [['listId'], ['name'], ['emoji'], ['color']], mineNewer);
  // id списка назначил тот, кто открыл доступ
  if (theirs.listId) out.listId = theirs.listId;
  const list = (v: Val | null | undefined) => (Array.isArray(v?.sections) ? (v.sections as Val[]) : []);
  const s = mergeItems(base ? list(base) : undefined, list(mine), list(theirs), SECTION_GROUPS, mineNewer);
  if (s.length) out.sections = s;
  return out;
}

// ================= Обмен =================

/** Давно выполненное не отправляем: другим оно ни к чему, а место занимает */
const OLD_DONE = 90 * 86400000;

export const listOf = (d: TasksData, spaceId: string) => d.lists.find((l) => l.share?.id === spaceId);

/**
 * Список общего доступа на этом устройстве. Обычно id один у всех — его назначил открывший доступ. Но если у человека
 * уже лежит личный список с таким id (вышел раньше и оставил копию), общий встаёт рядом: личное не станет общим само.
 */
function ensureList(d: TasksData, s: Space, meta: Val | null | undefined, now: number): { data: TasksData; listId: string } {
  const have = listOf(d, s.id);
  if (have) return { data: d, listId: have.id };
  const want = String(meta?.listId ?? `sp-${s.id}`);
  const local = d.lists.find((l) => l.id === want);
  if (local && s.owner && !local.share) return { data: { ...d, lists: d.lists.map((l) => (l.id === want ? { ...l, share: { id: s.id } } : l)) }, listId: want };
  const id = local ? `sp-${s.id}` : want;
  const order = d.lists.reduce((m, l) => Math.max(m, l.order + 1), 0);
  const list = applyList({ id, name: '', color: '#3b82f6', order, share: { id: s.id } }, meta ?? {});
  // свежая отметка: список с этим id раньше могли удалить — слияние убрало бы его снова
  return { data: { ...d, lists: [...d.lists, { ...list, updatedAt: now } as TaskList] }, listId: id };
}

/** Полученные записи — в задачи этого устройства и в «тени» */
export function pullList(d0: TasksData, s0: Space, remote: Remote[], ctx: Ctx): { data: TasksData; space: Space } {
  const items = { ...s0.items };
  const news = remote.filter((r) => r.seq > (items[r.id]?.seq ?? 0));
  const metaNew = news.find((r) => r.id === META && !r.deleted)?.value;
  const known = items[META]?.v;
  // описание ещё не пришло: без него не понять, что это за список
  if (!metaNew && !known) return { data: d0, space: s0 };
  const linked = ensureList(d0, s0, metaNew ?? known, ctx.now);
  let d = linked.data;
  const listId = linked.listId;
  let lists = d.lists;
  /** id → новая версия задачи (или две: общая и отложенная личная копия) */
  const fresh = new Map<string, TaskItem>();
  const copies: TaskItem[] = [];
  const byId = new Map(d.tasks.map((x) => [x.id, x]));
  const gone = d.gone ?? {};
  for (const r of news) {
    const before = items[r.id]?.v;
    const shadow: Shadow = { seq: r.seq, v: r.deleted ? null : r.value, at: r.updatedAt, ...(r.author ? { author: r.author } : {}), ...(r.editor ? { editor: r.editor } : {}) };
    items[r.id] = shadow;
    if (r.id === META) {
      if (!shadow.v) continue;
      const l = lists.find((x) => x.id === listId)!;
      const mine = listVal(l);
      const merged = mergeList(before, { ...mine, listId: shadow.v.listId }, shadow.v, ((l as { updatedAt?: number }).updatedAt ?? 0) > r.updatedAt);
      if (!same({ ...merged, listId }, mine)) lists = lists.map((x) => (x.id === listId ? applyList(x, merged) : x));
      continue;
    }
    const x = byId.get(r.id);
    if (!shadow.v) {
      // удалили там: здесь — в корзину, вернуть можно и отсюда
      if (x && x.listId === listId && !x.deleted) fresh.set(x.id, { ...x, deleted: ctx.now, updatedAt: ctx.now });
      continue;
    }
    if (!x) {
      // здесь удалили навсегда — удаление уйдёт остальным при отправке
      if (gone[r.id] && before) continue;
      fresh.set(r.id, applyVal(blank(r.id, listId), shadow.v, ctx));
      continue;
    }
    if (x.deleted) {
      // здесь удалили, а там правят: своё удаление остаётся. Но если удаляли там и вернули (или вернулся в список сам) — вернуть
      if (before) continue;
      const { deleted: _d, ...rest } = x;
      fresh.set(x.id, applyVal({ ...rest, listId } as TaskItem, shadow.v, ctx));
      continue;
    }
    if (x.listId !== listId) {
      if (before) continue; // перенесли в другой список: уйдёт остальным как удаление
      if (before === null) {
        shadow.away = true;
        continue;
      }
      // вышел, оставил себе копию и вернулся: копия остаётся личной под своим номером, рядом встаёт общая
      copies.push({ ...x, id: `${x.id}~${s0.id.slice(0, 6)}`, updatedAt: ctx.now });
      fresh.set(x.id, applyVal(blank(x.id, listId), shadow.v, ctx));
      continue;
    }
    const mine = taskVal(x, ctx.me);
    if (same(mine, shadow.v)) continue;
    const merged = s0.trust && before === undefined ? shadow.v : mergeTask(before, mine, shadow.v, x.updatedAt > r.updatedAt);
    if (!same(merged, mine)) fresh.set(x.id, applyVal(x, merged, ctx));
  }
  if (fresh.size) {
    const added = [...[...fresh.values()].filter((x) => !byId.has(x.id)), ...copies.filter((x) => !byId.has(x.id))];
    d = { ...d, tasks: [...added, ...d.tasks.map((x) => fresh.get(x.id) ?? x)] };
  }
  if (lists !== d.lists) d = { ...d, lists };
  const { trust: _t, ...rest } = s0;
  return { data: d, space: { ...rest, items, listId, linkedAt: s0.listId === listId && s0.linkedAt ? s0.linkedAt : ctx.now } };
}

/** Что изменилось здесь и ещё не отправлено */
export function diffList(d: TasksData, s: Space, me: string, now: number): Push[] {
  const list = listOf(d, s.id);
  if (!list) return [];
  const out: Push[] = [];
  const add = (id: string, value: Val, at: number) => {
    const sh = s.items[id];
    if (sh?.v && same(sh.v, value)) return;
    if (s.stuck?.[id] && s.stuck[id] === canon(value)) return;
    out.push({ id, value, updatedAt: at, baseSeq: sh?.seq ?? 0 });
  };
  const meta = s.items[META]?.v;
  add(META, { ...listVal(list), listId: meta?.listId ?? list.id }, now);
  const inList = new Set<string>();
  const byId = new Map<string, TaskItem>();
  for (const x of d.tasks) {
    byId.set(x.id, x);
    if (x.listId !== list.id || x.deleted) continue;
    inList.add(x.id);
    if ((x.done || x.wontDo) && !s.items[x.id] && (x.completedAt ?? x.updatedAt) < now - OLD_DONE) continue;
    add(x.id, taskVal(x, me), x.updatedAt);
  }
  const gone = d.gone ?? {};
  for (const [id, sh] of Object.entries(s.items)) {
    if (id === META || !sh.v || sh.away || inList.has(id)) continue;
    // удаляем у всех, только если её убрали здесь нарочно: в корзину, в другой список или навсегда.
    // Просто нет в данных (старая копия, данные ещё не пришли) — не повод
    if (byId.has(id) || gone[id]) out.push({ id, value: null, deleted: true, updatedAt: now, baseSeq: sh.seq });
  }
  return out;
}

/** Задачи, которых здесь нет без причины (восстановили старую копию данных), — вернуть из «тени» */
export function healList(d: TasksData, s: Space, ctx: Ctx): TasksData {
  const list = listOf(d, s.id);
  if (!list) return d;
  const have = new Set(d.tasks.map((x) => x.id));
  const gone = d.gone ?? {};
  const back = Object.entries(s.items)
    .filter(([id, sh]) => id !== META && sh.v && !sh.away && !have.has(id) && !gone[id])
    .map(([id, sh]) => applyVal(blank(id, list.id), sh.v!, ctx));
  return back.length ? { ...d, tasks: [...back, ...d.tasks] } : d;
}

/** Ответ на отправленное: принятое — в «тени», непринятое (место закончилось, слишком большое) больше не шлём */
export function settle(s: Space, sent: Push[], results: { id: string; ok: boolean; seq?: number; big?: boolean; full?: boolean }[], me: string): Space {
  const items = { ...s.items };
  const stuck = { ...(s.stuck ?? {}) };
  const edits = { ...(s.edits ?? {}) };
  const by = new Map(sent.map((p) => [p.id, p]));
  for (const r of results) {
    const p = by.get(r.id);
    if (!p) continue;
    if (r.ok && r.seq) {
      items[r.id] = { seq: r.seq, v: p.value, at: p.updatedAt, author: items[r.id]?.author ?? me, editor: me };
      delete stuck[r.id];
      if (edits[r.id] && same(edits[r.id].v, p.value)) delete edits[r.id];
    } else if (r.big || r.full) stuck[r.id] = canon(p.value);
  }
  return { ...s, items, stuck, edits };
}

/** Доступ закончился (закрыли, вышли, убрали): список остаётся личным, «кто делает» больше не нужно */
export function unlinkList(d: TasksData, spaceId: string, now: number): TasksData {
  const list = listOf(d, spaceId);
  if (!list) return d;
  return {
    ...d,
    lists: d.lists.map((l) => {
      if (l !== list) return l;
      const { share: _s, ...rest } = l;
      return { ...rest, updatedAt: now } as TaskList;
    }),
    tasks: d.tasks.map((x) => {
      if (x.listId !== list.id || !x.assignee) return x;
      const { assignee: _a, ...rest } = x;
      return { ...rest, updatedAt: now } as TaskItem;
    }),
  };
}

// ================= Люди =================

/** «Анна Петрова» → «АП», «мама» → «М» */
export function initials(name: string): string {
  const w = name.trim().split(/\s+/).filter(Boolean);
  const first = (s: string | undefined) => (s ? [...s][0] : '');
  return (first(w[0]) + first(w.length > 1 ? w[w.length - 1] : undefined)).toUpperCase() || '?';
}

const HUES = [210, 145, 28, 285, 340, 175, 48, 255, 5, 95];
/** Цвет человека: один и тот же на всех устройствах; у людей одного списка (people — по порядку входа) цвета разные */
export function hueOf(id: string, people: { id: string }[] = []): number {
  const start = (s: string) => {
    let h = 0;
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return h % HUES.length;
  };
  const taken = new Set<number>();
  for (const p of people) {
    let i = start(p.id);
    if (taken.size < HUES.length) while (taken.has(i)) i = (i + 1) % HUES.length;
    if (p.id === id) return HUES[i];
    taken.add(i);
  }
  return HUES[start(id)];
}
