/**
 * Заметка ↔ задача: действия. Пункт чек-листа, ставший задачей, отмечается вместе с ней — в каком бы разделе, виджете
 * или устройстве это ни сделали; напоминание о заметке — событие, которое ставится, переименовывается и удаляется
 * вместе с ней. Правила — taskLinkCore.ts.
 */
import type { ID } from '../types';
import { t } from '../i18n/index';
import { toast } from '../store/appStore';
import { whenLabel, type TaskItem } from '../tasks/model';
import { addTask, ensureTasks, getTask, mutateTask, restoreTask, tasksData, toggleDone, updateTask, useTasks } from '../tasks/store';
import type { WhenFields } from '../tasks/when';
import { type Block, type NoteBody, stripInline } from './model';
import { editOpenBody, ensureNotes, loadNoteBody, onChecksChanged, openNote, saveNoteBody, useNotes } from './store';
import { outOfStep, reminderOf, reminderOps, reminderTitle, settle, tasksByBlock, type NoteRef } from './taskLinkCore';

const untitled = () => t('Заметка');

/** Задача и пункт согласны: запомнить общую отметку и время */
function agree(id: ID, done: boolean) {
  mutateTask(id, (x) => {
    if (!x.noteRef) return;
    const { done: _d, ...ref } = x.noteRef;
    x.noteRef = { ...ref, ...(done ? { done } : {}), at: Date.now() };
    x.updatedAt = Date.now();
  });
}

const withCheck = (blocks: Block[], id: ID, checked: boolean) => blocks.map((b) => (b.id === id && b.type === 'todo' && !!b.checked !== checked ? { ...b, checked } : b));

/** Отметить пункт заметки (открытой — через редактор, чтобы было видно сразу и работала отмена) */
async function markBlock(ref: NoteRef, checked: boolean): Promise<void> {
  const block = ref.block;
  if (!block) return;
  const differs = (blocks: Block[]) => blocks.some((b) => b.id === block && b.type === 'todo' && !!b.checked !== checked);
  const editOpen = () => {
    const s = useNotes.getState();
    if (s.openId !== ref.id || !s.openBody) return false;
    if (differs(s.openBody.blocks)) editOpenBody((bd) => void (bd.blocks = withCheck(bd.blocks, block, checked)));
    return true;
  };
  if (editOpen()) return;
  if (!useNotes.getState().data?.notes.some((n) => n.id === ref.id)) return;
  const body = await loadNoteBody(ref.id).catch(() => null);
  // пока читали, заметку открыли
  if (!body || editOpen() || !differs(body.blocks)) return;
  saveNoteBody(ref.id, { ...body, blocks: withCheck(body.blocks, block, checked) });
}

/** В заметке отметили или сняли пункт (касанием, «Отменить», «Повторить») — то же с его задачей */
function onChecks(noteId: ID, prev: NoteBody, next: NoteBody) {
  const d = tasksData();
  if (!d) return;
  const links = tasksByBlock(d.tasks, noteId);
  if (!links.size) return;
  const was = new Map(prev.blocks.map((b) => [b.id, !!b.checked]));
  for (const b of next.blocks) {
    const task = links.get(b.id);
    if (!task || b.type !== 'todo' || !was.has(b.id) || was.get(b.id) === !!b.checked) continue;
    follow(task, !!b.checked);
  }
}

/** Привести задачу к отметке пункта. Повторяющаяся уходит на следующий раз — её пункт снова пустой */
function follow(task: TaskItem, checked: boolean, quiet = false) {
  if (!!task.done === checked || (!checked && task.wontDo)) return;
  toggleDone(task.id, quiet);
  const after = getTask(task.id);
  if (!after?.noteRef) return;
  agree(task.id, !!after.done);
  if (!!after.done !== checked) setTimeout(() => void markBlock(after.noteRef!, !!after.done), 350);
}

/** Заметку открыли: отметки, разошедшиеся на другом устройстве или в старой версии, — к общему виду */
export function settleOpen() {
  const { openId, openBody } = useNotes.getState();
  const d = tasksData();
  if (!openId || !openBody || !d) return;
  const links = tasksByBlock(d.tasks, openId);
  if (!links.size) return;
  let blocks = openBody.blocks;
  const finish: TaskItem[] = [];
  let late = false;
  for (const b of openBody.blocks) {
    const task = links.get(b.id);
    if (!task || b.type !== 'todo') continue;
    // задачу только что отметили — пункт догонит её с записью (scan)
    if (outOfStep(task)) {
      late = true;
      continue;
    }
    const what = settle(task, !!b.checked, openBody.updatedAt);
    if (what === 'complete') finish.push(task);
    else if (what !== 'ok') blocks = withCheck(blocks, b.id, what === 'tick');
  }
  // только на экране, без записи: свой текст заметки мог ещё не дойти с другого устройства — перетирать его нельзя
  if (blocks !== openBody.blocks) useNotes.setState({ openBody: { ...openBody, blocks } });
  for (const task of finish) follow(task, true, true);
  if (late) void linksNow();
}

/** Пункт заметки → задача «Входящих», связанная с ним. Уже есть — вернёт её. Обычный пункт списка становится чек-листом */
export async function taskFromBlock(noteId: ID, b: Block): Promise<TaskItem | null> {
  const title = stripInline(b.text ?? '').trim();
  if (!title) return null;
  const d = await ensureTasks().catch(() => null);
  if (!d) return null;
  const have = tasksByBlock(d.tasks, noteId).get(b.id);
  if (have) return have;
  const done = b.type === 'todo' && !!b.checked;
  if (b.type !== 'todo')
    editOpenBody((bd) => {
      const i = bd.blocks.findIndex((x) => x.id === b.id);
      if (i >= 0) bd.blocks[i] = { ...bd.blocks[i], type: 'todo', checked: false };
    });
  const now = Date.now();
  return addTask({ title, noteRef: { id: noteId, block: b.id, at: now, ...(done ? { done } : {}) }, ...(done ? { done, completedAt: now } : {}) });
}

// ---------- Напоминания ----------

/** Поставить или перенести напоминание о заметке */
export async function setNoteReminder(noteId: ID, w: WhenFields): Promise<TaskItem | null> {
  if (!w.date) return null;
  const [d, nd] = await Promise.all([ensureTasks(), ensureNotes()]);
  const n = nd.notes.find((x) => x.id === noteId);
  if (!n) return null;
  const have = reminderOf(d.tasks, noteId);
  if (have) updateTask(have.id, { ...w });
  const set = Object.fromEntries(Object.entries(w).filter(([, v]) => v !== undefined)) as Partial<TaskItem>;
  const task = have ? getTask(have.id) : addTask({ ...set, kind: 'event', title: reminderTitle(n, untitled()), noteRef: { id: noteId } });
  if (task) toast(t('Напомню: {when}', { when: whenLabel(task) }));
  return task ?? null;
}

/** Убрать напоминания заметки (в корзину задач, с «Отменить») */
export function clearNoteReminder(noteId: ID) {
  const ids = (tasksData()?.tasks ?? []).filter((x) => x.noteRef && !x.noteRef.block && x.noteRef.id === noteId && !x.deleted).map((x) => x.id);
  if (!ids.length) return;
  for (const id of ids) updateTask(id, { deleted: Date.now() });
  toast(t('Напоминание убрано'), { label: t('Отменить'), run: () => ids.forEach(restoreTask) });
}

/** Окно «когда напомнить»: новое — на завтра, 9:00; готовое — с его датой, временем и повтором */
export async function askNoteReminder(noteId: ID) {
  const [{ WhenSheet }, { mountNoteSheet }, { addDaysYmd, todayYmd }, { createElement }] = await Promise.all([
    import('../tasks/ui/when/WhenSheet'),
    import('./ui/openers'),
    import('../utils/mapTasks'),
    import('react'),
    ensureTasks(),
  ]);
  const have = reminderOf(tasksData()?.tasks, noteId);
  const value = have ?? { date: addDaysYmd(todayYmd(), 1), time: '09:00', reminders: [0] };
  await mountNoteSheet((onClose) =>
    createElement(WhenSheet, { value, title: t('Напомнить о заметке'), dated: true, exclude: have?.id, onClose, onDone: (w: WhenFields) => void setNoteReminder(noteId, w).then(async (x) => x && (await import('../tasks/sync')).askNotifyIfNeeded()) }),
  );
}

/** Открыть заметку, к которой относится задача или напоминание. false — заметки нет (удалена или ещё не пришла) */
export async function openNoteOf(ref: Pick<NoteRef, 'id'>): Promise<boolean> {
  const d = await ensureNotes();
  if (!d.notes.some((n) => n.id === ref.id && !n.trashed)) return false;
  await openNote(ref.id);
  await (await import('../search/sources')).nav('notes');
  return true;
}

// ---------- Согласование ----------

async function scan() {
  const d = tasksData();
  if (!d?.tasks.some((x) => x.noteRef)) return;
  await ensureNotes();
  for (const x of tasksData()?.tasks ?? []) {
    if (!outOfStep(x)) continue;
    await markBlock(x.noteRef!, !!x.done);
    agree(x.id, !!x.done);
  }
  const nd = useNotes.getState().data;
  const td = tasksData();
  if (!nd || !td) return;
  for (const op of reminderOps(td.tasks, new Map(nd.notes.map((n) => [n.id, n])), nd.gone ?? {}, untitled())) {
    if (op.op === 'rename') updateTask(op.id, { title: op.title });
    else
      mutateTask(op.id, (x) => {
        if (!x.noteRef) return;
        const { hid: _h, ...ref } = x.noteRef;
        x.noteRef = op.op === 'trash' ? { ...ref, hid: true } : ref;
        if (op.op === 'trash') x.deleted = Date.now();
        else delete x.deleted;
        x.updatedAt = Date.now();
      });
  }
}

let timer: ReturnType<typeof setTimeout> | null = null;
let busy: Promise<void> = Promise.resolve();
function scanSoon(ms: number) {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    void linksNow();
  }, ms);
}

/** Согласовать сейчас (тесты и запуск приложения) */
export function linksNow(): Promise<void> {
  busy = busy.then(scan).catch(() => undefined);
  return busy;
}

let started = false;
/** Следить за задачами и заметками (один раз, при запуске приложения) */
export function initNoteLinks() {
  if (started) return;
  started = true;
  onChecksChanged(onChecks);
  let tasks = useTasks.getState().data?.tasks;
  useTasks.subscribe((s) => {
    if (s.data?.tasks === tasks) return;
    tasks = s.data?.tasks;
    scanSoon(300);
  });
  let notes = useNotes.getState().data?.notes;
  useNotes.subscribe((s) => {
    if (s.data?.notes === notes) return;
    notes = s.data?.notes;
    scanSoon(1200);
  });
  if (tasks) scanSoon(1500);
}
