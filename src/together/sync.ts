/**
 * Общие списки и семейный бюджет: обмен с сервером.
 *
 * Идёт следом за обычной синхронизацией (личные данные к этому времени свежие), после правок в общем — через пару
 * секунд, а пока общий список или семейный бюджет открыт — каждые 10 секунд. Последнее полученное хранится только
 * на этом устройстве (cache:together): по нему видно, что изменили здесь. Правила слияния — в core.ts и budget.ts.
 */
import { useEffect } from 'react';
import { create } from 'zustand';
import { get, set } from '../store/kv';
import { api, onAfterSync, useCloud } from '../store/cloud';
import { toast } from '../store/appStore';
import { quoted, t } from '../i18n/index';
import { DEFAULT_CUR } from '../finance/model';
import { INBOX, setMe } from '../tasks/model';
import { deleteList, ensureTasks, flushTasks, patchTasks, tasksData, updateList, useTasks } from '../tasks/store';
import { ensureFinance, financeData, flushFinance, patchFinanceData, useFinance } from '../finance/store';
import { diffList, healList, listOf, listVal, META, pullList, settle, unlinkList, type Ctx, type Person, type Push, type Remote, type Space, type Val } from './core';
import { diffBudget, LIM, LIM_TOTAL, pullBudget, unlinkBudget, valueOf } from './budget';

const KEY = 'cache:together';

/** Выход, который ещё не дошёл до сервера (не было связи) */
interface Leaving {
  id: string;
  /** закрыть для всех (открывал я), а не просто выйти */
  close: boolean;
}
interface Saved {
  me: string;
  spaces: Record<string, Space>;
  leaving: Leaving[];
  /** когда последний раз спрашивали сервер: при запуске без общего не спрашиваем зря */
  checked?: number;
}

interface State {
  me: string;
  ready: boolean;
  spaces: Record<string, Space>;
}
export const useTogether = create<State>(() => ({ me: '', ready: false, spaces: {} }));

let leaving: Leaving[] = [];
/** Растёт при входе в общее и выходе из него: ответ на запрос, посланный раньше, уже не о том */
let epoch = 0;
/** когда последний раз спрашивали сервер */
let checked = 0;
/** Ничего общего нет: списки приходят с личными данными сами, а бюджет, открытый на другом устройстве, найдём за сутки */
const CHECK_NONE = 24 * 3600_000;
/** Общее есть, но не открыто на экране: чужие правки — не чаще, чем раз в столько (база сервера успевает уснуть) */
const CHECK_CLOSED = 5 * 60_000;

const spaces = () => useTogether.getState().spaces;
const putSpaces = (next: Record<string, Space>) => useTogether.setState({ spaces: next });
const save = () => set(KEY, { me: useTogether.getState().me, spaces: spaces(), leaving, checked } satisfies Saved);
const status = (e: unknown) => (e as { status?: number })?.status ?? 0;

export const spacesOf = (kind: Space['kind'], all = spaces()) => Object.values(all).filter((s) => s.kind === kind);

/** Имя человека в общем: себя — «Вы» */
export function personName(s: Space | undefined, id: string | undefined): string {
  if (!id) return '';
  if (id === useTogether.getState().me) return t('Вы');
  return s?.people.find((p) => p.id === id)?.name ?? t('Участник');
}

// ================= Запуск =================

let loadedFor: string | null = null;
/** после запуска уже обменивались: дальше по расписанию */
let launched = false;
async function load(me: string) {
  if (loadedFor === me) return;
  const saved = await get<Saved>(KEY);
  const own = saved?.me === me ? saved : null;
  if (useCloud.getState().account?.user.id !== me) return;
  leaving = own?.leaving ?? [];
  checked = own?.checked ?? 0;
  launched = false;
  loadedFor = me;
  setMe(me);
  useTogether.setState({ me, ready: true, spaces: own?.spaces ?? {} });
}

let started = false;
export function initTogether() {
  if (started) return;
  started = true;
  const account = () => {
    const me = useCloud.getState().account?.user.id ?? '';
    if (me) return void load(me).then(() => syncTogether('after'));
    // вышли из аккаунта: задачи остаются на устройстве, «кто делает» до входа ничего не скрывает
    loadedFor = null;
    epoch++;
    setMe('');
    useTogether.setState({ me: '', ready: false, spaces: {} });
  };
  account();
  useCloud.subscribe((s, p) => s.account?.user.id !== p.account?.user.id && account());
  onAfterSync(() => void syncTogether('after'));
  useTasks.subscribe((s, p) => s.data !== p.data && s.data?.lists.some((l) => l.share) && syncTogetherSoon(2500));
  useFinance.subscribe((s, p) => s.data !== p.data && spacesOf('budget').length > 0 && syncTogetherSoon(2500));
  setInterval(() => watching > 0 && document.visibilityState === 'visible' && void syncTogether('watch'), 10_000);
}

let watching = 0;
/** Общее открыто на экране: чужие правки приходят каждые 10 секунд */
export function useWatch(id: string | undefined) {
  useEffect(() => {
    if (!id) return;
    watching++;
    void syncTogether('watch');
    return () => void watching--;
  }, [id]);
}

let timer: ReturnType<typeof setTimeout> | null = null;
export function syncTogetherSoon(delay: number) {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    void syncTogether('edit');
  }, delay);
}

// ================= Обмен =================

type Why = 'after' | 'edit' | 'watch' | 'now';
interface Answer {
  me: string;
  spaces: { id: string; kind: Space['kind']; owner: boolean; seq: number; people: Person[]; items: Remote[] }[];
  results: Record<string, { id: string; ok: boolean; seq?: number; big?: boolean; full?: boolean }[]>;
  gone: Record<string, 'closed' | 'removed'>;
  more: boolean;
}

let running: Promise<boolean> | null = null;
let again = false;

/** Обменяться правками. false — не получилось (нет связи): правки остались здесь и уйдут в следующий раз */
export function syncTogether(why: Why = 'now'): Promise<boolean> {
  if (running) {
    again = true;
    return why === 'now' ? running.then(() => syncTogether('now')) : running;
  }
  running = run(why)
    .catch((e: unknown) => {
      if (status(e) !== 0 && status(e) !== 401) console.warn('together', e);
      return false;
    })
    .finally(() => {
      running = null;
      if (again) {
        again = false;
        syncTogetherSoon(1200);
      }
    });
  return running;
}

/** Общее, о котором известно из личных данных: список пришёл с другого устройства раньше, чем обмен */
function linkedIds(): string[] {
  const ids = new Set(Object.keys(spaces()));
  for (const l of tasksData()?.lists ?? []) if (l.share) ids.add(l.share.id);
  for (const x of financeData()?.transactions ?? []) if (x.family) ids.add(x.family);
  for (const l of leaving) ids.delete(l.id);
  return [...ids];
}

/** Список удалили (на старой версии или на другом устройстве) — это выход из общего, а не удаление задач у всех */
function noticeDeleted() {
  const d = tasksData();
  if (!d) return;
  for (const s of spacesOf('list')) {
    const at = s.listId ? d.gone?.[s.listId] : undefined;
    if (at && at > (s.linkedAt ?? 0) && !listOf(d, s.id)) drop(s.id, s.owner);
  }
}

function drop(id: string, close: boolean) {
  epoch++;
  leaving = [...leaving.filter((l) => l.id !== id), { id, close }];
  const { [id]: _gone, ...rest } = spaces();
  putSpaces(rest);
}

async function sayGoodbye() {
  for (const l of [...leaving]) {
    try {
      await api(l.close ? `/spaces/${l.id}` : `/spaces/${l.id}/members/me`, { method: 'DELETE' });
    } catch (e) {
      // уже закрыто или вышли — этого и хотели; нет связи — попробуем в следующий раз
      if (![400, 403, 404].includes(status(e))) throw e;
    }
    leaving = leaving.filter((x) => x !== l);
    await save();
  }
}

const ctx = (): Ctx => {
  const p = tasksData()!.prefs;
  return { me: useTogether.getState().me, now: Date.now(), rem: { timed: p.timedReminders, allDay: p.allDayReminders } };
};

function pending(s: Space): Push[] {
  const { me } = useTogether.getState();
  const d = s.kind === 'list' ? tasksData() : null;
  if (s.kind === 'list') return d && Object.keys(s.items).length ? diffList(d, s, me, Date.now()) : [];
  const f = financeData();
  return f ? diffBudget(f, s, me, Date.now()) : [];
}

/** Столько записей и байт за один запрос: больше сервер не примет */
const BATCH = 250;
const BATCH_BYTES = 2 * 1024 * 1024;

async function run(why: Why): Promise<boolean> {
  const me = useCloud.getState().account?.user.id;
  if (!me) return false;
  await load(me);
  await ensureTasks();
  if (spacesOf('budget').length || why === 'now') await ensureFinance();
  noticeDeleted();
  const known = linkedIds();
  const age = Date.now() - checked;
  if (!known.length && !leaving.length && why !== 'now' && age >= 0 && age < CHECK_NONE) return true;
  // после своей правки и по расписанию — только если есть что отправить
  const quiet = why === 'edit' || (why === 'after' && launched && !watching && age >= 0 && age < CHECK_CLOSED);
  if (quiet && !leaving.length && known.every((id) => spaces()[id]) && !Object.values(spaces()).some((s) => pending(s).length)) return true;
  await sayGoodbye();
  for (let round = 0; round < 8; round++) if (!(await exchange())) break;
  checked = Date.now();
  launched = true;
  await save();
  return true;
}

/** Один обмен. true — осталось что отправить или пришёл отказ из-за чужой правки: нужен ещё круг */
async function exchange(): Promise<boolean> {
  const from = epoch;
  const d = tasksData();
  if (d) for (const s of spacesOf('list')) patchTasks((x) => healList(x, s, ctx()));
  const push: (Push & { space: string })[] = [];
  const sent = new Map<string, Push[]>();
  let bytes = 0;
  let rest = false;
  for (const s of Object.values(spaces()))
    for (const p of pending(s)) {
      const n = JSON.stringify(p.value).length * 2;
      if (push.length >= BATCH || (push.length > 0 && bytes + n > BATCH_BYTES)) {
        rest = true;
        break;
      }
      bytes += n;
      push.push({ ...p, space: s.id });
      sent.set(s.id, [...(sent.get(s.id) ?? []), p]);
    }
  const seqs = Object.fromEntries(linkedIds().map((id) => [id, spaces()[id]?.seq ?? 0]));
  let r = await api<Answer>('/spaces/sync', { method: 'POST', body: JSON.stringify({ known: seqs, push }) });
  // принятое — в «тени» сразу, даже если остальное придёт не полностью
  if (from === epoch) {
    const next = { ...spaces() };
    for (const [id, results] of Object.entries(r.results)) if (next[id]) next[id] = settle(next[id], sent.get(id) ?? [], results, r.me);
    putSpaces(next);
  }
  const refused = Object.values(r.results).some((l) => l.some((x) => !x.ok && !x.big && !x.full));
  const items = new Map<string, Remote[]>();
  const add = () => {
    for (const s of r.spaces) {
      items.set(s.id, [...(items.get(s.id) ?? []), ...s.items]);
      seqs[s.id] = s.seq;
    }
  };
  add();
  while (r.more) {
    r = await api<Answer>('/spaces/sync', { method: 'POST', body: JSON.stringify({ known: seqs }) });
    add();
  }
  if (from !== epoch || useCloud.getState().account?.user.id !== r.me) return true;
  await apply(r, items);
  return rest || refused;
}

async function apply(r: Answer, items: Map<string, Remote[]>) {
  if (r.spaces.some((s) => s.kind === 'budget')) await ensureFinance();
  const next = { ...spaces() };
  for (const s of r.spaces) {
    if (leaving.some((l) => l.id === s.id)) continue;
    let sp: Space = { ...(next[s.id] ?? { id: s.id, kind: s.kind, items: {} }), owner: s.owner, people: s.people, seq: s.seq } as Space;
    const news = items.get(s.id) ?? [];
    if (s.kind === 'budget') sp = pullBudget(sp, news);
    else
      patchTasks((d) => {
        const got = pullList(d, sp, news, ctx());
        // описание ещё не дошло — начать этот список с начала
        sp = Object.keys(got.space.items).length ? got.space : { ...got.space, seq: 0 };
        return got.data;
      });
    next[s.id] = sp;
  }
  for (const [id, why] of Object.entries(r.gone)) {
    if (r.spaces.some((s) => s.id === id)) continue;
    farewell(id, why, next[id]);
    delete next[id];
  }
  putSpaces(next);
  // сначала данные, потом «тени»: если приложение закроют между ними, получим то же ещё раз, а не потеряем
  await flushTasks();
  if (financeData()) await flushFinance();
  await save();
}

/** Доступ закончился не по моей воле: список и операции остаются, просто теперь они только мои */
function farewell(id: string, why: 'closed' | 'removed', s: Space | undefined) {
  const list = tasksData() && listOf(tasksData()!, id);
  if (list) {
    patchTasks((d) => unlinkList(d, id, Date.now()));
    if (!s?.owner) toast(why === 'closed' ? t('Общий доступ к списку {name} закрыли. У вас осталась личная копия', { name: quoted(list.name) }) : t('Вы больше не в списке {name}. У вас осталась личная копия', { name: quoted(list.name) }));
  }
  if (financeData()) patchFinanceData((d) => unlinkBudget(d, id, Date.now()));
  if (s?.kind === 'budget' && !s.owner) toast(why === 'closed' ? t('Семейный бюджет закрыли. Ваши операции остались у вас') : t('Вы больше не в семейном бюджете. Ваши операции остались у вас'));
}

/** Личные данные вернули из копии: общее забираем с сервера заново */
export async function trustServer() {
  const me = useCloud.getState().account?.user.id;
  if (!me) return;
  await load(me);
  epoch++;
  putSpaces(Object.fromEntries(Object.entries(spaces()).map(([id, s]) => [id, { ...s, seq: 0, items: {}, ...(s.kind === 'list' ? { trust: true as const } : {}) }])));
  await save();
  syncTogetherSoon(1500);
}

// ================= Действия =================

const uuid = () => {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 15) | 64;
  b[8] = (b[8] & 63) | 128;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
};

async function open(kind: Space['kind'], meta: Val, extra: Partial<Space> = {}): Promise<string> {
  const user = useCloud.getState().account?.user;
  if (!user) throw new Error(t('Войдите в аккаунт'));
  await load(user.id);
  const id = uuid();
  await api('/spaces', { method: 'POST', body: JSON.stringify({ id, kind, meta }) });
  epoch++;
  const now = Date.now();
  putSpaces({
    ...spaces(),
    [id]: { id, kind, owner: true, seq: 1, people: [{ id: user.id, name: user.name || user.email.split('@')[0], owner: true }], items: { [META]: { seq: 1, v: meta, at: now, author: user.id, editor: user.id } }, linkedAt: now, ...extra },
  });
  await save();
  return id;
}

/** Открыть общий доступ к списку задач. Возвращает id доступа */
export async function shareList(listId: string): Promise<string> {
  const list = tasksData()?.lists.find((l) => l.id === listId);
  // «Входящие» не делятся: туда попадает всё, что записано на ходу
  if (!list || list.id === INBOX) throw new Error(t('Список не найден'));
  if (list.share) return list.share.id;
  const id = await open('list', listVal(list), { listId });
  updateList(listId, { share: { id } });
  await syncTogether('now');
  return id;
}

export async function createBudget(name: string): Promise<string> {
  const d = await ensureFinance();
  return open('budget', { name, currency: d.prefs.mainCurrency || DEFAULT_CUR });
}

export const inviteToken = async (id: string) => (await api<{ token: string }>(`/spaces/${id}/invite`, { method: 'POST', body: '{}' })).token;
export const revokeInvite = (id: string) => api(`/spaces/${id}/invite`, { method: 'DELETE' });

/** Присоединиться по приглашению; возвращает, где теперь это общее */
export async function join(token: string): Promise<{ id: string; kind: Space['kind']; listId?: string }> {
  const r = await api<{ id: string; kind: Space['kind'] }>(`/invites/${token}/join`, { method: 'POST', body: '{}' });
  epoch++;
  // раньше выходили отсюда, и выход ещё не отправлен — теперь он не нужен
  leaving = leaving.filter((l) => l.id !== r.id);
  await syncTogether('now');
  const d = tasksData();
  return { id: r.id, kind: r.kind, listId: d ? listOf(d, r.id)?.id : undefined };
}

export async function removePerson(id: string, person: string) {
  await api(`/spaces/${id}/members/${person}`, { method: 'DELETE' });
  await syncTogether('now');
}

/** Выйти или закрыть для всех. keep — список остаётся у меня личной копией, иначе уходит в корзину */
export async function endSpace(id: string, keep: boolean) {
  const s = spaces()[id];
  const list = tasksData() && listOf(tasksData()!, id);
  drop(id, !!s?.owner);
  patchTasks((d) => unlinkList(d, id, Date.now()));
  if (list && !keep) deleteList(list.id);
  if (financeData()) patchFinanceData((d) => unlinkBudget(d, id, Date.now()));
  await save();
  await sayGoodbye().catch(() => {});
}

function edit(id: string, item: string, v: Val | null) {
  const s = spaces()[id];
  if (!s) return;
  putSpaces({ ...spaces(), [id]: { ...s, edits: { ...(s.edits ?? {}), [item]: { v, at: Date.now() } } } });
  void save();
  syncTogetherSoon(400);
}

/** Лимит семейного бюджета: на всё или на категорию; null — убрать */
export const setFamilyLimit = (id: string, limit: number | null, cat?: { key: string } & Val) =>
  edit(id, cat ? LIM + cat.key : LIM_TOTAL, limit ? { limit, ...(cat ? { cat: { id: cat.id, name: cat.name, emoji: cat.emoji, color: cat.color } } : {}) } : null);

export const renameBudget = (id: string, name: string) => {
  const s = spaces()[id];
  if (s) edit(id, META, { ...(valueOf(s, META) ?? {}), name });
};
