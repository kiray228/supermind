import { create } from 'zustand';
import type {
  Boundary, FloatingTopic, ID, LineStyle, LockedDoc, MindDoc, Relationship, Sheet, StructureType, Summary, Topic, TopicStyle,
} from '../types';
import { clone, findInSheet, findMany, isAncestor, newTopic, reId, uid, visibleOrder, pathTo, walkSheet } from '../utils/tree';
import { retitle, writeText } from './mapTitle';
import { focusSheet } from '../editor/focus';
import { saveDoc, saveLocked } from './db';
import { layoutSheet, mapSides } from '../layout/layout';
import { applyDrop, clearManual, freezeMainSides, hasManual, isNoop, joinLine, leaveLine, type DropPlan } from '../layout/drop';
import { navigateByPlace } from '../layout/nav';
import { encryptDoc } from '../utils/crypto';
import { get as kvGet, remoteRev } from './kv';
import { deleteHistory, maybeSnapshot, snapshot } from './mapHistory';
import { t } from '../i18n/index';

export function newSheet(title = t('Лист {n}', { n: 1 }), rootText = t('Центральная тема'), structure: StructureType = 'map'): Sheet {
  return {
    id: uid(),
    title,
    root: newTopic(rootText),
    floating: [],
    relationships: [],
    boundaries: [],
    summaries: [],
    structure,
    themeId: 'classic',
    rainbow: true,
  };
}

export function newDoc(title = t('Новая карта'), sheet?: Sheet): MindDoc {
  const s = sheet ?? newSheet(t('Лист {n}', { n: 1 }), title);
  const now = Date.now();
  return { id: uid(), title, sheets: [s], activeSheet: s.id, createdAt: now, updatedAt: now };
}

/** Карта, открытая по чужой ссылке: правки уходят владельцу на сервер, «только просмотр» — без правок */
export interface SharedOpen {
  token: string;
  role: 'view' | 'edit';
  owner: { name: string };
  /** версия карты на сервере, которую видел этот редактор */
  seq: number;
}

interface DocState {
  doc: MindDoc | null;
  /** открыта чужая карта по ссылке (null — своя) */
  shared: SharedOpen | null;
  openShared(doc: MindDoc, info: SharedOpen): void;
  /** пароль, если документ зашифрован */
  password: string | null;
  selection: ID[];
  editingId: ID | null;
  /** текст, с которого начинается редактирование (печать без входа в режим) */
  pendingText: string | null;
  /** выбранная связь */
  selectedRel: ID | null;
  past: MindDoc[];
  future: MindDoc[];
  clipboard: Topic[] | null;
  /** текст, отправленный в системный буфер при копировании тем */
  clipboardText: string | null;
  saving: boolean;
  /** последняя запись карты не удалась — на диске старая версия */
  saveError: string | null;
  /** счётчик для "сфокусировать камеру на теме" */
  focusReq: { id: ID; n: number } | null;
  /** фокус на ветке: на холсте только эта тема с потомками (вид, в карту не сохраняется) */
  focusId: ID | null;
  setFocus(id: ID | null): void;

  open(doc: MindDoc, password?: string | null): void;
  close(): void;
  sheet(): Sheet | null;
  /** Изменение активного листа с записью в историю */
  mutate(fn: (s: Sheet, d: MindDoc) => void, opts?: { history?: boolean }): void;
  mutateDoc(fn: (d: MindDoc) => void): void;
  undo(): void;
  redo(): void;
  setPassword(p: string | null): void;

  select(ids: ID[] | ID | null, add?: boolean): void;
  setEditing(id: ID | null): void;
  selectRel(id: ID | null): void;
  focusTopic(id: ID): void;

  setText(id: ID, text: string): void;
  /** Создать следующую тему, не прерывая ввод: нетронутую потом уберёт dropChained */
  chain(from: ID, kind: 'child' | 'sibling', text?: string): ID | null;
  /** Ввод закончен, а в теме, созданной цепочкой, так ничего и не написали — убрать её (true — убрана) */
  dropChained(id: ID): boolean;
  updateTopic(id: ID, patch: Partial<Topic>): void;
  updateTopics(ids: ID[], fn: (t: Topic) => void): void;
  updateStyle(ids: ID[], patch: Partial<TopicStyle>): void;
  addChild(id?: ID, text?: string, side?: 'left' | 'right'): ID | null;
  setSide(id: ID, side: 'left' | 'right'): void;
  addSibling(id?: ID, before?: boolean, text?: string): ID | null;
  addParent(id?: ID): ID | null;
  addFloating(x: number, y: number): ID;
  insertChildren(parentId: ID, topics: Topic[]): void;
  deleteTopics(ids?: ID[]): void;
  toggleCollapse(id: ID, value?: boolean): void;
  collapseAll(collapsed: boolean, depth?: number): void;
  /** Ветвь темы: показать depth уровней под ней (Infinity — развернуть целиком) */
  collapseBranch(id: ID, depth: number): void;
  move(id: ID, newParentId: ID, index: number, side?: 'left' | 'right'): void;
  moveFloating(id: ID, x: number, y: number): void;
  detach(id: ID, x: number, y: number): void;
  /** Ветку отпустили на пустом месте: поставить по плану (полусвободный режим) */
  place(id: ID, plan: DropPlan): void;
  /** Вернуть ветки на автоматическое место */
  resetPos(ids: ID[]): void;
  /** Выровнять карту: сбросить все места, выбранные вручную (в фокусе на ветке — внутри неё) */
  tidyMap(): void;
  reorder(id: ID, dir: -1 | 1): void;
  indent(id: ID): void;
  outdent(id: ID): void;
  copy(cut?: boolean): void;
  paste(targetId?: ID): void;
  duplicate(id?: ID): void;
  navigate(dir: 'up' | 'down' | 'left' | 'right'): void;

  addRelationship(from: ID, to: ID): void;
  updateRelationship(id: ID, patch: Partial<Relationship>): void;
  removeRelationship(id: ID): void;
  addBoundary(topicId?: ID): void;
  updateBoundary(id: ID, patch: Partial<Boundary>): void;
  removeBoundary(id: ID): void;
  addSummary(topicId?: ID): void;
  updateSummary(id: ID, patch: Partial<Summary>): void;
  removeSummary(id: ID): void;

  setSheetProps(patch: Partial<Pick<Sheet, 'structure' | 'themeId' | 'rainbow' | 'lineStyle' | 'spacing' | 'title' | 'background' | 'shapes'>>): void;
  addSheet(sheet?: Sheet): void;
  removeSheet(id: ID): void;
  duplicateSheet(id: ID): void;
  setActiveSheet(id: ID): void;
  setTitle(title: string): void;
  replaceRoot(root: Topic): void;
}

let saveTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleSave() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(flushSave, 400);
}

/** Есть несохранённые изменения открытой карты */
export const hasPendingSave = () => !!saveTimer || !!useDoc.getState().saveError;

/** Сохранение, которое идёт прямо сейчас (таймер уже снят, а запись в базу не закончилась) */
let inflight: Promise<void> | null = null;
/** Дождаться отложенного и уже идущего сохранения: после него на диске — правки этого устройства */
export async function settleSave() {
  await flushSave();
  while (inflight) await inflight;
}

/** force — записать, даже если автосохранение ничего не ждёт (кнопка «Сохранить», прошлая запись не удалась) */
export function flushSave(force = false): Promise<void> {
  // нечего сохранять — не трогаем базу (иначе синхронизация считала бы карту изменённой)
  if (!saveTimer && !force && !useDoc.getState().saveError) return inflight ?? Promise.resolve();
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
  // карта — на момент вызова: close() сразу после flushSave() не должен оставить запись без карты
  const { doc, password, shared } = useDoc.getState();
  if (!doc) return inflight ?? Promise.resolve();
  // writeOpen ошибок не бросает, но и чужая ошибка в цепочке не должна отменять следующую запись
  const p = (inflight ?? Promise.resolve()).catch(() => {}).then(() => (shared ? writeShared(doc, shared.token) : writeOpen(doc, password)));
  inflight = p;
  void p.finally(() => {
    if (inflight === p) inflight = null;
  });
  return p;
}

/** Кнопка «Сохранить»: забрать набранное в открытых полях, записать карту и проверить, что она на диске */
export async function saveNow(): Promise<{ ok: boolean; doc: MindDoc | null }> {
  if (!useDoc.getState().doc) return { ok: false, doc: null };
  // поле ввода (тема, название, панель формата) записывает текст при закрытии
  const el = typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;
  if (el?.matches('input, textarea, [contenteditable=true]')) el.blur();
  if (useDoc.getState().editingId) useDoc.getState().setEditing(null);
  // поле темы записывает текст при размонтировании — после отрисовки
  await new Promise((r) => setTimeout(r, 30));
  const doc = useDoc.getState().doc;
  if (!doc) return { ok: false, doc: null };
  await flushSave(true);
  while (inflight) await inflight;
  if (useDoc.getState().saveError) return { ok: false, doc };
  // карту закрыли при сохранении (пароль поставили на другом устройстве) — правки сохранены отдельной картой
  if (useDoc.getState().doc?.id !== doc.id) return { ok: true, doc };
  // чужая карта по ссылке хранится у владельца: записана, если сервер принял правку
  if (useDoc.getState().shared) return { ok: true, doc };
  try {
    const disk = await kvGet<MindDoc | LockedDoc>(`doc:${doc.id}`);
    const ok = !!disk && ('locked' in disk ? !!useDoc.getState().password : disk.updatedAt >= doc.updatedAt);
    if (!ok) useDoc.setState({ saveError: t('Карта не нашлась на диске после записи') });
    return { ok, doc };
  } catch (e) {
    useDoc.setState({ saveError: errText(e) });
    return { ok: false, doc };
  }
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)) || t('Ошибка записи');

/**
 * Правка чужой карты по ссылке — сразу владельцу. Карту тем временем изменили (409) — берём номер свежей версии
 * и записываем свою: как и между своими устройствами, побеждает последняя правка.
 */
async function writeShared(doc: MindDoc, token: string) {
  const cur = () => useDoc.getState().shared;
  if (cur()?.token !== token || cur()?.role !== 'edit') return;
  useDoc.setState({ saving: true });
  try {
    const { saveShared } = await import('../share/api');
    let seq = cur()!.seq;
    for (let attempt = 0; ; attempt++) {
      const r = await saveShared(token, doc, seq);
      if (r.ok) {
        seq = r.seq;
        break;
      }
      if (attempt >= 2 || !r.seq) throw new Error(t('Карту одновременно меняют — попробуйте ещё раз'));
      seq = r.seq;
    }
    const sh = cur();
    if (sh?.token === token) useDoc.setState({ shared: { ...sh, seq } });
    if (useDoc.getState().saveError) useDoc.setState({ saveError: null });
  } catch (e) {
    const first = !useDoc.getState().saveError;
    useDoc.setState({ saveError: errText(e) });
    if (first) {
      const { toast } = await import('./appStore');
      toast(t('Правка не дошла до владельца карты: {error}', { error: errText(e) }), { label: t('Ещё раз'), run: () => void flushSave(true) });
    }
  } finally {
    useDoc.setState({ saving: false });
  }
}

/** «Только просмотр»: правка не применяется, подсказка — не чаще раза в несколько секунд */
let viewHintAt = 0;
function viewOnlyHint() {
  if (Date.now() - viewHintAt < 4000) return;
  viewHintAt = Date.now();
  void import('./appStore').then(({ toast }) => toast(t('Эту карту можно только смотреть — так решил владелец')));
}

async function writeOpen(doc: MindDoc, password: string | null) {
  useDoc.setState({ saving: true });
  try {
    // на другом устройстве на карту поставили пароль, а здесь она открыта без него:
    // не перезаписываем зашифрованную версию открытой (иначе пароль слетел бы везде)
    if (!password && (await lockedElsewhere(doc))) return;
    if (!password) await keepRemoteVersion(doc);
    if (password) await saveLocked(await encryptDoc(doc, password), doc.title);
    else {
      await saveDoc(doc);
      // пока сохраняли, могли поставить пароль — тогда без снимка
      if (!useDoc.getState().password) maybeSnapshot(doc);
    }
    if (useDoc.getState().doc?.id === doc.id) base = { id: doc.id, rev: remoteRev(`doc:${doc.id}`), updatedAt: doc.updatedAt };
    if (useDoc.getState().saveError) useDoc.setState({ saveError: null });
  } catch (e) {
    // раньше ошибка терялась, а значок показывал «сохранено»: теперь видно, и следующая правка или кнопка повторят запись
    console.error('Карта не сохранилась', e);
    // в отчёты об ошибках (раньше она попадала туда сама, как необработанная)
    void import('../ui/errorReport').then((m) => m.recordError(e, 'error')).catch(() => {});
    const first = !useDoc.getState().saveError;
    useDoc.setState({ saveError: errText(e) });
    if (first) {
      const { toast } = await import('./appStore');
      toast(t('Карта не сохранилась'), { label: t('Сохранить'), run: () => void flushSave(true) });
    }
  } finally {
    useDoc.setState({ saving: false });
  }
}

/** Какую версию открытой карты видели: если синхронизация записала новее — это правка с другого устройства */
let base: { id: ID; rev: number; updatedAt: number } | null = null;
export function markOpened(doc: MindDoc) {
  base = { id: doc.id, rev: remoteRev(`doc:${doc.id}`), updatedAt: doc.updatedAt };
}

/** На диске — зашифрованная версия, а пароль здесь не снимали: правки — отдельной картой, открытая карта закрывается */
async function lockedElsewhere(doc: MindDoc): Promise<boolean> {
  const disk = await kvGet<MindDoc | LockedDoc>(`doc:${doc.id}`);
  if (!disk || !('locked' in disk) || (doc.unlockedAt ?? 0) >= (disk.updatedAt ?? 0)) return false;
  const copy: MindDoc = { ...doc, id: uid(), title: t('{title} (правки без пароля)', { title: doc.title || t('Карта') }), updatedAt: Date.now() };
  delete copy.unlockedAt;
  await saveDoc(copy);
  const { useApp, toast } = await import('./appStore');
  if (useDoc.getState().doc?.id === doc.id) {
    useDoc.setState({ doc: null, password: null, selection: [], editingId: null, past: [], future: [], focusId: null });
    if (useApp.getState().view === 'editor') useApp.getState().go('home');
  }
  useApp.setState({ docsVersion: Date.now() });
  toast(t('На другом устройстве на карту поставили пароль — откройте её с паролем. Ваши правки сохранены отдельной картой'));
  return true;
}

/** Карту изменили на другом устройстве, пока она открыта здесь: та версия сохраняется отдельной картой */
async function keepRemoteVersion(doc: MindDoc) {
  if (!base || base.id !== doc.id || remoteRev(`doc:${doc.id}`) === base.rev) return;
  const disk = await kvGet<MindDoc | LockedDoc>(`doc:${doc.id}`);
  base.rev = remoteRev(`doc:${doc.id}`);
  if (!disk || 'locked' in disk || !(disk.updatedAt > base.updatedAt)) return;
  const copy: MindDoc = { ...disk, id: uid(), title: t('{title} (версия с другого устройства)', { title: disk.title || t('Карта') }), updatedAt: Date.now() };
  await saveDoc(copy);
  const { useApp, toast } = await import('./appStore');
  useApp.setState({ docsVersion: Date.now() });
  toast(t('Карту одновременно меняли на другом устройстве — та версия сохранена отдельной картой'));
}

const HISTORY_LIMIT = 150;

/**
 * Тема, созданная цепочкой (Enter или «Рядом» прямо во время ввода): человек закончил список, ничего в ней
 * не написав, — такая тема лишняя. from — где он был до неё, doc — карта сразу после создания.
 */
let chained: { id: ID; from: ID; beside: boolean; doc: MindDoc } | null = null;

/** Только что добавленная тема: её первый текст — тот же шаг отмены, что и добавление */
let freshId: ID | null = null;
/** Тема, ввод в которой отменили «Отменить»/«Повторить»: поле закроется — набранное не записывать */
let droppedEdit: ID | null = null;
/** Поле ввода закрылось: записывать ли набранное (false — его отменили) */
export function takeDroppedEdit(id: ID): boolean {
  if (droppedEdit !== id) return false;
  droppedEdit = null;
  return true;
}

/** Пакет изменений (перетаскивание ползунка) — один шаг отмены */
let batch: 'off' | 'open' | 'pushed' = 'off';
export function beginBatch() {
  batch = 'open';
}
export function endBatch() {
  batch = 'off';
}

export const useDoc = create<DocState>((set, get) => {
  const activeSheet = (d: MindDoc) => d.sheets.find((s) => s.id === d.activeSheet) ?? d.sheets[0];

  const commit = (next: MindDoc, history = true) => {
    if (get().shared?.role === 'view') return viewOnlyHint();
    const { doc, past } = get();
    if (history) freshId = null;
    if (history && batch === 'pushed') history = false;
    else if (history && batch === 'open') batch = 'pushed';
    next.updatedAt = Date.now();
    set({
      doc: next,
      past: history && doc ? [...past.slice(-HISTORY_LIMIT), doc] : past,
      future: history ? [] : get().future,
    });
    scheduleSave();
  };

  const target = (id?: ID) => id ?? get().selection[get().selection.length - 1];

  return {
    doc: null,
    shared: null,
    password: null,
    selection: [],
    editingId: null,
    pendingText: null,
    selectedRel: null,
    past: [],
    future: [],
    clipboard: null,
    clipboardText: null,
    saving: false,
    saveError: null,
    focusReq: null,
    focusId: null,

    setFocus(id) {
      const s = get().sheet();
      const real = id && s && id !== s.root.id && findInSheet(s, id) ? id : null;
      set({ focusId: real, editingId: null, selectedRel: null, ...(real ? { selection: [real] } : {}) });
    },

    open(doc, password = null) {
      // на телефоне ничего не выделяем: первый тап по теме — выбор, а не редактирование
      const touch = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;
      markOpened(doc);
      // версия «до правок» — в историю (для карт с паролем история не ведётся)
      if (!password) void snapshot(doc).catch(() => {});
      set({ doc, shared: null, password, selection: touch ? [] : [activeSheet(doc).root.id], editingId: null, pendingText: null, past: [], future: [], selectedRel: null, focusId: null, saveError: null });
    },
    openShared(doc, info) {
      const touch = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;
      // чужая карта: без локальной истории версий и без копии в своих картах
      set({ doc, shared: info, password: null, selection: touch ? [] : [activeSheet(doc).root.id], editingId: null, pendingText: null, past: [], future: [], selectedRel: null, focusId: null, saveError: null });
    },
    close() {
      flushSave();
      set({ doc: null, shared: null, password: null, selection: [], editingId: null, past: [], future: [], focusId: null });
    },
    sheet() {
      const d = get().doc;
      return d ? activeSheet(d) : null;
    },
    mutate(fn, opts) {
      const d = get().doc;
      if (!d) return;
      const next = clone(d);
      fn(activeSheet(next), next);
      commit(next, opts?.history ?? true);
    },
    mutateDoc(fn) {
      const d = get().doc;
      if (!d) return;
      const next = clone(d);
      fn(next);
      commit(next);
    },
    undo() {
      const { past, doc, future } = get();
      if (!past.length || !doc || get().shared?.role === 'view') return;
      const prev = past[past.length - 1];
      droppedEdit = get().editingId;
      freshId = null;
      set({ doc: stepped(prev), past: past.slice(0, -1), future: [doc, ...future], editingId: null, pendingText: null, selection: cleanSelection(prev, get().selection) });
      scheduleSave();
    },
    redo() {
      const { past, doc, future } = get();
      if (!future.length || !doc || get().shared?.role === 'view') return;
      const nxt = future[0];
      droppedEdit = get().editingId;
      freshId = null;
      set({ doc: stepped(nxt), past: [...past, doc], future: future.slice(1), editingId: null, pendingText: null, selection: cleanSelection(nxt, get().selection) });
      scheduleSave();
    },
    setPassword(p) {
      // свежая отметка: эта версия (с паролем или явно без него) — новее правок, сделанных раньше на других устройствах
      const now = Date.now();
      const cur = get().doc;
      if (cur) {
        const next: MindDoc = { ...cur, updatedAt: now };
        if (p) delete next.unlockedAt;
        else if (get().password) next.unlockedAt = now;
        set({ doc: next });
      }
      set({ password: p });
      // с паролем история не ведётся — старые снимки без шифрования удаляем
      const d = get().doc;
      if (p && d) void deleteHistory(d.id).catch(() => {});
      scheduleSave();
    },

    select(ids, add) {
      const arr = ids == null ? [] : Array.isArray(ids) ? ids : [ids];
      if (add) {
        const cur = get().selection;
        const res = [...cur];
        for (const id of arr) {
          const i = res.indexOf(id);
          if (i >= 0) res.splice(i, 1);
          else res.push(id);
        }
        set({ selection: res, selectedRel: null });
      } else set({ selection: arr, selectedRel: null });
    },
    setEditing(id) {
      // ввод в новой теме закончился — следующая правка её текста уже отдельный шаг
      if (id !== freshId) freshId = null;
      // начали новый ввод — старая отметка «ввод отменён» к нему не относится
      if (id) droppedEdit = null;
      set({ editingId: id });
    },
    selectRel(id) {
      set({ selectedRel: id, selection: id ? [] : get().selection });
    },
    focusTopic(id) {
      const n = (get().focusReq?.n ?? 0) + 1;
      // раскрыть предков
      const s = get().sheet();
      if (s) {
        const path = pathTo(s, id).slice(0, -1);
        if (path.some((p) => p.collapsed)) {
          get().mutate((sh) => {
            for (const p of path) {
              const f = findInSheet(sh, p.id);
              if (f) f.topic.collapsed = false;
            }
          }, { history: false });
        }
      }
      set({ focusReq: { id, n }, selection: [id] });
    },

    setText(id, text) {
      // первый текст новой темы — вместе с её добавлением: одно «Отменить» убирает тему целиком
      const merge = id === freshId;
      freshId = null;
      get().mutate(
        (s, d) => writeText(d, s, id, text),
        { history: !merge },
      );
    },
    chain(from, kind, text) {
      const c = chained;
      // «Подтема» сразу после «Рядом»: в новой теме ещё пусто — значит, подтема нужна той, что перед ней
      if (kind === 'child' && c?.id === from && c.beside && get().dropChained(from)) from = c.from;
      const before = get().doc;
      const id = kind === 'child' ? get().addChild(from, text) : get().addSibling(from, false, text);
      const doc = get().doc;
      const sh = get().sheet();
      chained = id && doc && sh && doc !== before ? { id, from, beside: findInSheet(sh, id)?.parent?.id !== from, doc } : null;
      return id;
    },
    dropChained(id) {
      const c = chained;
      if (c?.id !== id) return false;
      chained = null;
      const { doc, past } = get();
      // после создания темы карту уже меняли — не трогаем
      if (doc !== c.doc || !past.length) return false;
      const prev = past[past.length - 1];
      const sel = get().selection;
      freshId = null;
      // выбрали другую тему или сняли выделение — так и оставить
      const next = sel.length === 1 && sel[0] === id ? [c.from] : sel;
      set({ doc: stepped(prev), past: past.slice(0, -1), editingId: null, pendingText: null, selection: next.length ? cleanSelection(prev, next) : [] });
      scheduleSave();
      return true;
    },
    updateTopic(id, patch) {
      get().mutate((s) => {
        const f = findInSheet(s, id);
        if (f) Object.assign(f.topic, patch);
      });
    },
    updateTopics(ids, fn) {
      get().mutate((s) => {
        for (const f of findMany(s, ids)) fn(f.topic);
      });
    },
    updateStyle(ids, patch) {
      get().mutate((s) => {
        for (const f of findMany(s, ids)) {
          const st = { ...f.topic.style, ...patch };
          for (const k of Object.keys(st) as (keyof TopicStyle)[]) if (st[k] === undefined) delete st[k];
          f.topic.style = st;
        }
      });
    },
    setSide(id, side) {
      get().mutate((s) => {
        freezeMainSides(s);
        const f = findInSheet(s, id);
        if (!f) return;
        f.topic.side = side;
        // сторону выбрали явно — место, выбранное раньше, больше не нужно
        if (f.parent) leaveLine(f.parent.children, id);
        delete f.topic.pos;
      });
    },
    addChild(id, text, side) {
      const tid = target(id);
      if (!tid) return null;
      const sh = get().sheet();
      const pf = sh ? findInSheet(sh, tid) : null;
      if (!pf) return null;
      const t = newTopic(text ?? defaultTopicText(sh, pf.topic));
      if (side && sh && pf.topic.id === sh.root.id) t.side = side;
      get().mutate((s) => {
        const f = findInSheet(s, tid);
        if (!f) return;
        if (t.side && f.topic.id === s.root.id) freezeMainSides(s);
        f.topic.collapsed = false;
        f.topic.children.push(t);
      });
      set({ selection: [t.id], editingId: t.id });
      freshId = t.id;
      return t.id;
    },
    addSibling(id, before, text) {
      const tid = target(id);
      if (!tid) return null;
      const s = get().sheet();
      const f = s && findInSheet(s, tid);
      if (!f) return null;
      if (!f.parent || tid === get().focusId) {
        // у корня/плавающей (и у ветки в фокусе — она здесь центр) нет соседей — добавляем ребёнка
        return get().addChild(tid, text);
      }
      const t = newTopic(text ?? defaultTopicText(s, f.parent));
      if (f.parent.id === s.root.id && s.structure === 'map') t.side = topicSide(s, f.topic.id);
      get().mutate((sh) => {
        const ff = findInSheet(sh, tid);
        if (!ff || !ff.parent) return;
        if (t.side) freezeMainSides(sh);
        // сосед ветки, поставленной вручную, встаёт в её ряд
        joinLine(ff.parent.children, ff.topic, t, !!before);
        ff.parent.children.splice(ff.index + (before ? 0 : 1), 0, t);
      });
      set({ selection: [t.id], editingId: t.id });
      freshId = t.id;
      return t.id;
    },
    addParent(id) {
      const tid = target(id);
      const s = get().sheet();
      const f = s && tid ? findInSheet(s, tid) : null;
      if (!f || !f.parent) return null;
      const nt = newTopic(t('Тема'));
      get().mutate((sh) => {
        const ff = findInSheet(sh, tid!);
        if (!ff || !ff.parent) return;
        // главная тема карты: новый родитель встаёт на её сторону, у неё сторона больше не нужна
        if (ff.parent.id === sh.root.id && sh.structure === 'map') {
          nt.side = ff.topic.side ?? topicSide(sh, ff.topic.id);
          delete ff.topic.side;
        }
        // место, выбранное вручную, тоже переходит к новому родителю
        if (ff.topic.pos) {
          nt.pos = ff.topic.pos;
          delete ff.topic.pos;
        }
        const [moved] = ff.parent.children.splice(ff.index, 1, nt);
        nt.children.push(moved);
      });
      set({ selection: [nt.id], editingId: nt.id });
      freshId = nt.id;
      return nt.id;
    },
    addFloating(x, y) {
      const ft: FloatingTopic = { ...newTopic(t('Плавающая тема')), x, y };
      get().mutate((s) => {
        s.floating.push(ft);
      });
      set({ selection: [ft.id], editingId: ft.id });
      freshId = ft.id;
      return ft.id;
    },
    insertChildren(parentId, topics) {
      get().mutate((s) => {
        const f = findInSheet(s, parentId);
        if (!f) return;
        f.topic.collapsed = false;
        // место выбиралось у прежнего родителя — здесь вставленные ветки встают сами
        f.topic.children.push(
          ...topics.map((x) => {
            const c = reId(x);
            delete c.pos;
            return c;
          }),
        );
      });
    },
    deleteTopics(ids) {
      const s = get().sheet();
      if (!s) return;
      const list = (ids ?? get().selection).filter((id) => id !== s.root.id);
      if (!list.length) return;
      // выбрать соседа/родителя после удаления
      const first = findInSheet(s, list[0]);
      let nextSel: ID | null = s.root.id;
      if (first?.parent) {
        const sib = first.parent.children[first.index + 1] ?? first.parent.children[first.index - 1];
        nextSel = sib && !list.includes(sib.id) ? sib.id : first.parent.id;
      }
      get().mutate((sh) => {
        const removed = new Set<ID>();
        for (const id of list) {
          const fl = sh.floating.findIndex((x) => x.id === id);
          if (fl >= 0) {
            const [r] = sh.floating.splice(fl, 1);
            collectIds(r, removed);
            continue;
          }
          const f = findInSheet(sh, id);
          if (f?.parent) {
            leaveLine(f.parent.children, id);
            f.parent.children.splice(f.index, 1);
            collectIds(f.topic, removed);
          }
        }
        sh.relationships = sh.relationships.filter((r) => !removed.has(r.from) && !removed.has(r.to));
        sh.boundaries = sh.boundaries.filter((b) => !removed.has(b.topicId));
        sh.summaries = sh.summaries.filter((b) => !removed.has(b.topicId));
      });
      // сосед мог быть потомком другой удалённой темы — выбранной остаётся существующая
      const d = get().doc;
      set({ selection: d ? cleanSelection(d, nextSel ? [nextSel] : []) : [], editingId: null });
    },
    toggleCollapse(id, value) {
      get().mutate((s) => {
        const f = findInSheet(s, id);
        if (f && f.topic.children.length) f.topic.collapsed = value ?? !f.topic.collapsed;
      });
      const d = get().doc;
      const cur = get().selection;
      if (d && cur.length) {
        // если выделенная тема скрылась внутри свёрнутой ветви — выделить саму ветвь
        const visible = cleanSelection(d, cur).filter((x) => cur.includes(x));
        if (visible.length !== cur.length) set({ selection: [...new Set([...visible, id])] });
      }
    },
    collapseAll(collapsed, depth = 1) {
      queueMicrotask(() => {
        const d = get().doc;
        // на телефоне без выделения — не выделять центральную тему
        if (d && get().selection.length) set({ selection: cleanSelection(d, get().selection) });
      });
      get().mutate((s) => {
        const rec = (t: Topic, d: number) => {
          if (t.children.length) t.collapsed = collapsed ? d >= depth : false;
          t.children.forEach((c) => rec(c, d + 1));
        };
        rec(s.root, 0);
        s.floating.forEach((f) => rec(f, 0));
      });
    },
    collapseBranch(id, depth) {
      get().mutate((s) => {
        const f = findInSheet(s, id);
        if (!f) return;
        const rec = (t: Topic, d: number) => {
          if (t.children.length) t.collapsed = d >= depth;
          t.children.forEach((c) => rec(c, d + 1));
        };
        rec(f.topic, 0);
      });
      const d = get().doc;
      const cur = get().selection;
      if (d && cur.length) {
        // скрытые темы — снять выделение, выделить саму ветвь
        const visible = cleanSelection(d, cur).filter((x) => cur.includes(x));
        if (visible.length !== cur.length) set({ selection: [...new Set([...visible, id])] });
      }
    },
    move(id, newParentId, index, side) {
      const s = get().sheet();
      if (!s || id === s.root.id || isAncestor(s, id, newParentId)) return;
      get().mutate((sh) => {
        let node: Topic | undefined;
        const fl = sh.floating.findIndex((x) => x.id === id);
        let oldParent: Topic | null = null;
        let oldIndex = -1;
        if (fl >= 0) {
          const [r] = sh.floating.splice(fl, 1);
          const { x: _x, y: _y, ...rest } = r;
          void _x; void _y;
          node = rest;
        } else {
          const f = findInSheet(sh, id);
          if (!f?.parent) return;
          oldParent = f.parent;
          oldIndex = f.index;
          leaveLine(f.parent.children, id);
          node = f.parent.children.splice(f.index, 1)[0];
        }
        const p = findInSheet(sh, newParentId);
        if (!p || !node) return;
        // новый родитель или новый порядок — место, выбранное вручную, сбрасывается
        delete node.pos;
        let idx = index;
        if (oldParent && oldParent.id === p.topic.id && oldIndex < idx) idx--;
        p.topic.collapsed = false;
        if (p.topic.id === sh.root.id && sh.structure === 'map') {
          if (side) {
            freezeMainSides(sh);
            node.side = side;
          }
        } else delete node.side;
        p.topic.children.splice(Math.max(0, Math.min(idx, p.topic.children.length)), 0, node);
      });
    },
    moveFloating(id, x, y) {
      get().mutate((s) => {
        const f = s.floating.find((t) => t.id === id);
        if (f) {
          f.x = x;
          f.y = y;
        }
      });
    },
    detach(id, x, y) {
      const s = get().sheet();
      if (!s || id === s.root.id) return;
      get().mutate((sh) => {
        const f = findInSheet(sh, id);
        if (!f?.parent) return;
        leaveLine(f.parent.children, id);
        const [node] = f.parent.children.splice(f.index, 1);
        delete node.pos;
        sh.floating.push({ ...node, x, y });
      });
    },
    place(id, plan) {
      if (plan.kind === 'detach') return get().detach(id, plan.x, plan.y);
      const s = get().sheet();
      if (!s || isNoop(s, id, plan)) return;
      get().mutate((sh) => applyDrop(sh, id, plan));
    },
    resetPos(ids) {
      get().mutate((sh) => {
        for (const id of ids) {
          const f = findInSheet(sh, id);
          if (!f?.topic.pos) continue;
          if (f.parent) leaveLine(f.parent.children, id);
          delete f.topic.pos;
        }
      });
    },
    tidyMap() {
      const from = get().focusId;
      get().mutate((sh) => clearManual(sh, from));
    },
    reorder(id, dir) {
      get().mutate((s) => {
        const f = findInSheet(s, id);
        if (!f?.parent) return;
        const j = f.index + dir;
        if (j < 0 || j >= f.parent.children.length) return;
        const arr = f.parent.children;
        [arr[f.index], arr[j]] = [arr[j], arr[f.index]];
      });
    },
    indent(id) {
      const s = get().sheet();
      const f = s && findInSheet(s, id);
      if (!f?.parent || f.index === 0) return;
      const prev = f.parent.children[f.index - 1];
      get().move(id, prev.id, prev.children.length);
    },
    outdent(id) {
      const s = get().sheet();
      const f = s && findInSheet(s, id);
      if (!f?.parent) return;
      const gp = findInSheet(s!, f.parent.id);
      if (!gp?.parent) return;
      // стала основной темой карты — на той же стороне, где была её ветка
      const side = gp.parent.id === s!.root.id && s!.structure === 'map' ? topicSide(s!, gp.topic.id) : undefined;
      get().move(id, gp.parent.id, gp.index + 1, side);
    },
    copy(cut) {
      const s = get().sheet();
      if (!s) return;
      const sel = new Set(get().selection);
      // тема, выделенная вместе с предком, уже входит в его копию
      const items = [...sel]
        .filter((id) => !pathTo(s, id).slice(0, -1).some((p) => sel.has(p.id)))
        .map((id) => findInSheet(s, id)?.topic)
        .filter(Boolean) as Topic[];
      if (!items.length) return;
      const outline = items.map((t) => toOutline(t)).join('');
      set({ clipboard: clone(items), clipboardText: outline });
      try {
        navigator.clipboard?.writeText(outline);
      } catch {
        /* нет доступа к буферу */
      }
      if (cut) get().deleteTopics(items.map((t) => t.id).filter((id) => id !== s.root.id));
    },
    paste(targetId) {
      const tid = target(targetId);
      const cb = get().clipboard;
      if (!tid || !cb) return;
      get().insertChildren(tid, cb);
    },
    duplicate(id) {
      const tid = target(id);
      const s = get().sheet();
      const f = s && tid ? findInSheet(s, tid) : null;
      if (!f?.parent) return;
      const copy = reId(f.topic);
      get().mutate((sh) => {
        const ff = findInSheet(sh, tid!);
        if (!ff?.parent) return;
        joinLine(ff.parent.children, ff.topic, copy, false);
        ff.parent.children.splice(ff.index + 1, 0, copy);
      });
      set({ selection: [copy.id] });
    },
    navigate(dir) {
      // в фокусе на ветке — по видимому дереву (тема-фокус — его центр, выше неё не уходим)
      const real = get().sheet();
      const s = real ? (focusSheet(real, get().focusId) ?? real) : null;
      const cur = target();
      if (!s || !cur) return;
      const f = findInSheet(s, cur);
      if (!f) return;
      // ветки стоят по-своему — стрелки идут по тому, что видно на экране
      // (только в таком дереве: в обычном раскладка не отмечает, с какой стороны подвешена тема)
      const lay = hasManual(s) ? layoutSheet(s) : null;
      if (lay?.nodes.get(cur)?.grow) {
        const id = navigateByPlace(lay, cur, dir);
        if (id) set({ selection: [id] });
        return;
      }
      const side = topicSide(s, cur);
      let next: Topic | undefined;
      const goParent = () => f.parent ?? undefined;
      const goChild = (pickRight?: boolean) => {
        if (f.topic.collapsed) return undefined;
        if (!f.parent && s.structure === 'map' && f.root === s.root) {
          // в центральной теме: вправо — правые ветви, влево — левые
          const n = f.topic.children.length;
          const half = Math.ceil(n / 2);
          return pickRight ? f.topic.children[0] : f.topic.children[half] ?? f.topic.children[0];
        }
        return f.topic.children[0];
      };
      const vertical = s.structure === 'org' || s.structure === 'fishbone';
      if (vertical) {
        if (dir === 'up') next = goParent();
        else if (dir === 'down') next = goChild();
        else if (f.parent) next = f.parent.children[f.index + (dir === 'left' ? -1 : 1)];
      } else {
        const outward = side === 'left' ? 'left' : 'right';
        const inward = side === 'left' ? 'right' : 'left';
        if (!f.parent) {
          if (dir === 'right') next = goChild(true);
          else if (dir === 'left') next = goChild(false);
        } else if (dir === outward) next = goChild();
        else if (dir === inward) next = goParent();
        else {
          // вверх/вниз — по видимому порядку среди соседей, затем по обходу
          const sib = f.parent.children[f.index + (dir === 'up' ? -1 : 1)];
          if (sib) next = sib;
          else {
            const order = visibleOrder(s);
            const i = order.findIndex((t) => t.id === cur);
            next = order[i + (dir === 'up' ? -1 : 1)];
          }
        }
      }
      if (next) set({ selection: [next.id] });
    },

    addRelationship(from, to) {
      if (from === to) return;
      const r: Relationship = { id: uid(), from, to, label: '' };
      get().mutate((s) => {
        s.relationships.push(r);
      });
      set({ selectedRel: r.id, selection: [] });
    },
    updateRelationship(id, patch) {
      get().mutate((s) => {
        const r = s.relationships.find((x) => x.id === id);
        if (r) Object.assign(r, patch);
      });
    },
    removeRelationship(id) {
      get().mutate((s) => {
        s.relationships = s.relationships.filter((r) => r.id !== id);
      });
      set({ selectedRel: null });
    },
    addBoundary(topicId) {
      const ids = topicId ? [topicId] : get().selection;
      get().mutate((s) => {
        for (const id of ids) if (!s.boundaries.some((b) => b.topicId === id)) s.boundaries.push({ id: uid(), topicId: id, label: '' });
      });
    },
    updateBoundary(id, patch) {
      get().mutate((s) => {
        const b = s.boundaries.find((x) => x.id === id);
        if (b) Object.assign(b, patch);
      });
    },
    removeBoundary(id) {
      get().mutate((s) => {
        s.boundaries = s.boundaries.filter((b) => b.id !== id);
      });
    },
    addSummary(topicId) {
      const ids = topicId ? [topicId] : get().selection;
      get().mutate((s) => {
        for (const id of ids) if (!s.summaries.some((b) => b.topicId === id)) s.summaries.push({ id: uid(), topicId: id, text: t('Итог') });
      });
    },
    updateSummary(id, patch) {
      get().mutate((s) => {
        const b = s.summaries.find((x) => x.id === id);
        if (b) Object.assign(b, patch);
      });
    },
    removeSummary(id) {
      get().mutate((s) => {
        s.summaries = s.summaries.filter((b) => b.id !== id);
      });
    },

    setSheetProps(patch) {
      get().mutate((s) => {
        // в другой структуре прежние места веток не подходят (одно «Отменить» вернёт и структуру, и места)
        if (patch.structure && patch.structure !== s.structure) clearManual(s);
        Object.assign(s, patch);
      });
    },
    addSheet(sheet) {
      const sh = sheet ?? newSheet(t('Лист {n}', { n: (get().doc?.sheets.length ?? 0) + 1 }));
      get().mutateDoc((d) => {
        d.sheets.push(sh);
        d.activeSheet = sh.id;
      });
      set({ selection: [sh.root.id] });
    },
    removeSheet(id) {
      const d = get().doc;
      if (!d || d.sheets.length <= 1) return;
      get().mutateDoc((doc) => {
        doc.sheets = doc.sheets.filter((s) => s.id !== id);
        if (doc.activeSheet === id) doc.activeSheet = doc.sheets[0].id;
      });
      const nd = get().doc!;
      set({ selection: cleanSelection(nd, get().selection), editingId: null });
    },
    duplicateSheet(id) {
      const d = get().doc;
      const src = d?.sheets.find((s) => s.id === id);
      if (!src) return;
      const copy = clone(src);
      copy.id = uid();
      copy.title = t('{title} (копия)', { title: src.title });
      // новые id у всех тем, чтобы задачи копии не путались с оригиналом
      const map = new Map<ID, ID>();
      const re = (t: Topic) => {
        const nid = uid();
        map.set(t.id, nid);
        t.id = nid;
        t.children.forEach(re);
      };
      re(copy.root);
      copy.floating.forEach(re);
      const m = (id: ID) => map.get(id) ?? id;
      copy.relationships = copy.relationships.map((r) => ({ ...r, id: uid(), from: m(r.from), to: m(r.to) }));
      copy.boundaries = copy.boundaries.map((b) => ({ ...b, id: uid(), topicId: m(b.topicId) }));
      copy.summaries = copy.summaries.map((b) => ({ ...b, id: uid(), topicId: m(b.topicId) }));
      get().addSheet(copy);
    },
    setActiveSheet(id) {
      const d = get().doc;
      if (!d) return;
      const next = { ...d, activeSheet: id };
      set({ doc: next, selection: [next.sheets.find((s) => s.id === id)!.root.id], editingId: null, pendingText: null, selectedRel: null, focusId: null });
      scheduleSave();
    },
    setTitle(title) {
      get().mutateDoc((d) => retitle(d, title));
    },
    replaceRoot(root) {
      get().mutate((s) => {
        s.root = root;
        s.relationships = [];
        s.boundaries = [];
        s.summaries = [];
      });
      set({ selection: [root.id] });
    },
  };
});

/**
 * Карта после «Отменить»/«Повторить» — самая новая версия, хотя содержимое прежнее: со старым временем
 * другое устройство считало бы отменённую правку свежее и возвращало бы её при синхронизации.
 */
const stepped = (d: MindDoc): MindDoc => ({ ...d, updatedAt: Date.now() });

/** Оставить в выделении только существующие и видимые темы */
function cleanSelection(d: MindDoc, sel: ID[]): ID[] {
  const sh = d.sheets.find((x) => x.id === d.activeSheet) ?? d.sheets[0];
  if (!sel.length) return [sh.root.id];
  const seen = new Set<ID>();
  walkSheet(sh, (x) => {
    seen.add(x.id);
    if (x.collapsed) return false;
  });
  const ok = sel.filter((id) => seen.has(id));
  return ok.length ? ok : [sh.root.id];
}

/** Текст новой темы по умолчанию, как в Xmind */
function defaultTopicText(s: Sheet | null, parent: Topic | null): string {
  if (!s || !parent) return t('Тема');
  if (parent.id === s.root.id) return t('Основная тема {n}', { n: parent.children.length + 1 });
  return t('Подтема');
}

function collectIds(t: Topic, out: Set<ID>) {
  out.add(t.id);
  t.children.forEach((c) => collectIds(c, out));
}

function toOutline(t: Topic, depth = 0): string {
  return '  '.repeat(depth) + '- ' + t.text + '\n' + t.children.map((c) => toOutline(c, depth + 1)).join('');
}

/** С какой стороны от центра находится тема (для навигации стрелками) */
export function topicSide(s: Sheet, id: ID): 'left' | 'right' {
  if (s.structure === 'logic-left') return 'left';
  if (s.structure !== 'map') return 'right';
  const path = pathTo(s, id);
  if (path.length < 2 || path[0] !== s.root) return 'right';
  return mapSides(s.root).get(path[1].id) ?? 'right';
}

export type { LineStyle };
