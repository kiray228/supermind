import { create } from 'zustand';
import { get, set } from '../store/kv';
import { blobSync } from '../store/blobSync';
import type { ID, PlannerData } from '../types';
import { uid } from '../utils/tree';
import { addDaysYmd, fromYmd, todayYmd, toYmd, updateMapTask, updateMapTopic } from '../utils/mapTasks';
import { toast } from '../store/appStore';
import { focusQuickInput } from '../ui/keyboard';
import { rateTaskDone } from '../native/rateApp';
import { playDoneSound, warmDoneSound } from './doneSound';
import { editWhen, healWhen, normalizeWhen, touchesWhen } from './when';
import { pastDeadline } from './deadline';
import { dropFromFilter } from './filter';
import type { QuickPreset } from './quickResolve';
import {
  advanceRepeatSteps,
  compareTasks,
  pinRule,
  pruneSkip,
  snapToRule,
  type ChecklistItem,
  type CompletionLog,
  DEFAULT_PREFS,
  dayLabelInline,
  dayMonth,
  emptyTasksData,
  healKind,
  INBOX,
  isEvent,
  kidCounts,
  LIST_COLORS,
  shortDate,
  type Countdown,
  type FocusSession,
  type TaskFilter,
  type TaskItem,
  type TaskKind,
  type TaskList,
  type TaskPrefs,
  type TasksData,
  type TaskSection,
  type TaskView,
} from './model';
import { checkAt } from './checkRemind';
import { planMove, undoMove, type MoveUndo } from './reschedule';
import { endOrder, reorderTasks, seedOrder, type Place } from './order';
import { moveSection, nextOrder, sectionOf } from './sections';
import { t } from '../i18n/index';

const KEY = 'tasks';

// тексты подсказок (здесь, а не в функциях: там `t` — это задача)
const MSG = {
  undo: () => t('Отменить'),
  restore: () => t('Вернуть'),
  doneNext: (next: string) => t('Готово! Следующий — {day}', { day: dayLabelInline(next) }),
  done: () => t('Задача выполнена'),
  doneOccurrence: (date: string) => t('Готово: повтор {day}', { day: dayLabelInline(date) }),
  skippedOccurrence: (date: string) => t('Пропущен повтор {day}', { day: dayLabelInline(date) }),
  skippedNext: (next: string) => t('Пропущено. Следующий — {day}', { day: dayLabelInline(next) }),
  lastDeleted: () => t('Это был последний повтор — задача удалена'),
  moved: (to: string) => t('Повтор перенесён на {day}', { day: dayLabelInline(to) }),
  movedAll: {
    today: (n: number) => t('Перенесено на сегодня: {n}', { n }),
    tomorrow: (n: number) => t('Перенесено на завтра: {n}', { n }),
    none: (n: number) => t('Дата убрана: {n}', { n }),
  },
  movedTo: (to: string, n: number) => t('Перенесено на {date}: {n}', { date: shortDate(to), n }),
  keptAfterMove: (n: number) => t('Оставлены как есть, вы их уже изменили: {n}', { n }),
  wontDo: () => t('Отмечено «Не буду делать»'),
  afterDeadline: (d: string) => t('Позже крайнего срока, {date}', { date: dayMonth(fromYmd(d)) }),
  copy: (title: string) => t('{title} (копия)', { title }),
  saveFailed: () => t('Не удалось сохранить задачи'),
};

interface TasksState {
  data: TasksData | null;
  /** открытая карточка задачи (окно подробностей поверх любого раздела) */
  openTaskId: ID | null;
  /** быстрое добавление: окно с предзаполненными полями */
  quickAdd: QuickPreset | null;
}

export const useTasks = create<TasksState>(() => ({ data: null, openTaskId: null, quickAdd: null }));

let loading: Promise<TasksData> | null = null;

function normalize(raw: Partial<TasksData> | undefined): TasksData {
  const base = emptyTasksData();
  if (!raw) return base;
  const d: TasksData = {
    ...base,
    ...raw,
    lists: raw.lists?.length ? raw.lists : base.lists,
    tasks: (raw.tasks ?? []).map((t) => healKind(healWhen({
      ...t,
      tags: t.tags ?? [],
      reminders: t.reminders ?? [],
      checklist: t.checklist ?? [],
      priority: t.priority ?? 0,
      ...(t.repeat && t.date ? { repeat: pinRule(t.repeat, t.date) } : {}),
    }))),
    filters: raw.filters ?? [],
    tagColors: raw.tagColors ?? {},
    log: raw.log ?? [],
    focus: raw.focus ?? [],
    countdowns: raw.countdowns ?? [],
    prefs: { ...DEFAULT_PREFS, ...(raw.prefs ?? {}), pomo: { ...DEFAULT_PREFS.pomo, ...(raw.prefs?.pomo ?? {}) } },
  };
  if (!d.lists.some((l) => l.id === INBOX)) d.lists.unshift(base.lists[0]);
  return d;
}

/** Загрузить задачи (один раз). Заодно переносит старые задачи ежедневника в общий список задач */
export function ensureTasks(): Promise<TasksData> {
  if (useTasks.getState().data) return Promise.resolve(useTasks.getState().data!);
  if (!loading) {
    loading = (async () => {
      const d = normalize(await get<TasksData>(KEY));
      await absorbPlanner(d);
      useTasks.setState({ data: d });
      store.loaded();
      warmDoneSound();
      return d;
    })().catch((e) => {
      // следующая попытка загрузки начнётся заново
      loading = null;
      throw e;
    });
  }
  return loading;
}

/** Перезагрузить из базы (после восстановления резервной копии) */
export async function reloadTasks() {
  loading = null;
  useTasks.setState({ data: null });
  await ensureTasks();
}

/** Задачи дня из ежедневника (версии до 1.4) переезжают в общий список задач */
async function absorbPlanner(d: TasksData) {
  const p = await get<PlannerData>('planner');
  if (!p?.days) return;
  let moved = 0;
  for (const [ymd, day] of Object.entries(p.days)) {
    if (!day.tasks?.length) continue;
    for (const pt of day.tasks) {
      d.tasks.push(
        makeTask(d, {
          title: pt.text,
          date: ymd,
          time: pt.time,
          priority: (pt.priority ?? 0) as TaskItem['priority'],
          done: pt.done,
          completedAt: pt.done ? Date.now() : undefined,
          reminders: [],
        }),
      );
      moved++;
    }
    day.tasks = [];
  }
  if (!moved) return;
  await set(KEY, d);
  await (await import('../store/db')).savePlanner(p);
}

// ---------- Сохранение ----------

/** Запись со слиянием: копия в памяти не перетирает пришедшее с другого устройства */
const store = blobSync<TasksData>({
  key: KEY,
  read: () => useTasks.getState().data,
  write: (data) => useTasks.setState({ data }),
  normalize: (raw) => normalize(raw),
  onError: () => {
    saveFailed = true;
    toast(MSG.saveFailed());
  },
});
/** последняя запись не удалась: изменения есть только в памяти */
let saveFailed = false;

export function flushTasks(): Promise<void> {
  // сохраняем только несохранённые изменения
  return store.flush();
}

/** Сохранить сейчас; false — не удалось (данные виджета тогда остаются в его журнале) */
export async function saveTasksNow(): Promise<boolean> {
  if (saveFailed) store.schedule();
  saveFailed = false;
  await store.flush();
  return !saveFailed;
}

/** Изменить данные задач: fn получает копию, изменения сохраняются автоматически */
export function mutateTasks(fn: (d: TasksData) => void) {
  const cur = useTasks.getState().data;
  if (!cur) return;
  const d = structuredClone(cur);
  fn(d);
  useTasks.setState({ data: d });
  store.schedule();
}

export const tasksData = () => useTasks.getState().data;

/** Заменить данные целиком: fn возвращает новые (неизменённое — те же объекты) или те же самые — тогда записи нет */
export function patchTasks(fn: (d: TasksData) => TasksData) {
  const cur = useTasks.getState().data;
  const next = cur && fn(cur);
  if (!next || next === cur) return;
  useTasks.setState({ data: next });
  store.schedule();
}

/**
 * Изменить одну задачу без копирования всего блока: копируется только она, остальные задачи —
 * те же объекты (сравнение при сохранении их пропускает, подписчики строк не перерисовываются).
 * fn получает копию задачи и поверхностную копию данных: поля верхнего уровня (журнал, отметки удаления)
 * можно заменять, но не менять на месте.
 */
export function mutateTask(id: ID, fn: (x: TaskItem, d: TasksData) => void) {
  const cur = useTasks.getState().data;
  if (!cur) return;
  const i = cur.tasks.findIndex((t) => t.id === id);
  if (i < 0) return;
  const tasks = cur.tasks.slice();
  const x = structuredClone(cur.tasks[i]);
  tasks[i] = x;
  const d: TasksData = { ...cur, tasks };
  fn(x, d);
  useTasks.setState({ data: d });
  store.schedule();
}

// ---------- Задачи ----------

export function defaultReminders(d: TasksData, timed: boolean): number[] {
  return [...(timed ? d.prefs.timedReminders : d.prefs.allDayReminders)];
}

function makeTask(d: TasksData, p: Partial<TaskItem>): TaskItem {
  const now = Date.now();
  const listId = p.listId && d.lists.some((l) => l.id === p.listId) ? p.listId : INBOX;
  return {
    id: uid(),
    title: '',
    listId,
    done: false,
    createdAt: now,
    updatedAt: now,
    priority: 0,
    tags: [],
    checklist: [],
    order: -now,
    ...p,
    reminders: p.reminders ?? (p.date ? defaultReminders(d, !!p.time) : []),
  } as TaskItem;
}

export function addTask(p: Partial<TaskItem>): TaskItem | null {
  const d = useTasks.getState().data;
  if (!d) return null;
  // событие без даты — на сегодня (без даты его некуда поставить); выполненным оно не бывает
  if (p.kind === 'event') p = { ...p, date: p.date ?? todayYmd(), done: false };
  const t = makeTask(d, normalizeWhen(p));
  t.listId = p.listId && d.lists.some((l) => l.id === p.listId) ? p.listId : INBOX;
  // раздел — только из этого списка (в быстром вводе могли выбрать другой)
  if (!sectionOf(t, d.lists.find((l) => l.id === t.listId))) delete t.sectionId;
  if (t.repeat && t.date) {
    t.date = snapToRule(t.repeat, t.date);
    t.repeat = pinRule(t.repeat, t.date);
  }
  // «Вручную»: новая задача — в конец списка, а не наверх
  if (!('order' in p) && d.prefs.sortBy === 'manual') t.order = endOrder(d.tasks.filter((x) => !x.deleted));
  mutateTasks((x) => void x.tasks.unshift(t));
  return t;
}

export function updateTask(id: ID, patch: Partial<TaskItem>) {
  let late: string | undefined;
  mutateTask(id, (next, d) => {
    const old = { ...next };
    Object.assign(next, patch, { updatedAt: Date.now() });
    // в другом списке — свои разделы
    if (next.listId !== old.listId && !('sectionId' in patch)) delete next.sectionId;
    // правила даты, времени, повтора и напоминаний — в when.ts (пустые поля удаляются ниже)
    if (touchesWhen(patch)) Object.assign(next, editWhen(old, next, patch, { timed: d.prefs.timedReminders, allDay: d.prefs.allDayReminders }));
    // новое правило повтора закрепляем по дате; перенос задачи расписание не меняет
    if ('repeat' in patch && next.repeat && next.date) {
      if (!('date' in patch)) next.date = snapToRule(next.repeat, next.date);
      next.repeat = pinRule(next.repeat, next.date);
    }
    for (const k of Object.keys(next) as (keyof TaskItem)[]) if (next[k] === undefined) delete next[k];
    // событие без даты снова задача (healKind)
    if (next.kind === 'event' && !next.date) delete next.kind;
    // дату поставили позже крайнего срока — не запрет, но сказать
    if ('date' in patch && next.date !== old.date && pastDeadline(next)) late = next.deadline;
  });
  if (late) toast(MSG.afterDeadline(late));
  syncToMap(id, patch);
}

/**
 * Задача ↔ событие (выбор в карточке). Событие без даты встаёт на сегодня; выполненная задача, ставшая событием,
 * снова открыта (у события нет отметки), её запись в журнале выполнений остаётся
 */
export function setTaskKind(id: ID, kind: TaskKind | undefined) {
  const x = getTask(id);
  if (!x || (x.kind ?? undefined) === kind) return;
  if (kind === 'event') updateTask(id, { kind, ...(x.date ? {} : { date: todayYmd() }), done: false, completedAt: undefined, wontDo: undefined });
  else updateTask(id, { kind: undefined });
}

/** Задача, положенная в карту («В карту»): название, срок и важность — и в её теме */
function syncToMap(id: ID, patch: Partial<TaskItem>) {
  if ('deleted' in patch) return void (patch.deleted ? mapHide([id]) : mapShow(id));
  if (!('title' in patch) && !('priority' in patch) && !touchesWhen(patch)) return;
  const x = getTask(id);
  const src = x?.source;
  if (!x || !src?.added) return;
  void updateMapTopic(src.docId, src.topicId, {
    ...('title' in patch && x.title.trim() ? { text: x.title.trim() } : {}),
    task: { due: x.date, priority: x.priority || undefined },
  }).catch(() => {});
}

export function getTask(id: ID): TaskItem | undefined {
  return useTasks.getState().data?.tasks.find((t) => t.id === id);
}

export type Snapshot = Pick<TaskItem, 'date' | 'repeatDone' | 'checklist' | 'done' | 'completedAt' | 'wontDo' | 'repeat'> & { logged: boolean };

export function snapshotOf(t: TaskItem, logged: boolean): Snapshot {
  return { date: t.date, repeatDone: t.repeatDone, checklist: t.checklist, done: t.done, completedAt: t.completedAt, wontDo: t.wontDo, repeat: t.repeat, logged };
}

/** Вернуть задачу в состояние до выполнения (кнопка «Отменить») */
export function restoreSnapshot(id: ID, snap: Snapshot) {
  mutateTask(id, (x, d) => {
    x.date = snap.date;
    x.repeatDone = snap.repeatDone;
    x.checklist = snap.checklist;
    x.done = snap.done;
    x.completedAt = snap.completedAt;
    x.wontDo = snap.wontDo;
    delete x.doneBy;
    x.repeat = snap.repeat;
    for (const k of ['date', 'repeatDone', 'completedAt', 'wontDo', 'repeat'] as const) if (x[k] === undefined) delete x[k];
    x.updatedAt = Date.now();
    if (snap.logged) unlogLast(d, id);
  });
}

/**
 * Отметить выполненной / снять отметку. Для повторяющихся — перенос на следующий повтор (с кнопкой «Отменить»).
 * Выполнение звучит (doneSound.ts); quiet — без звука: массовая отметка или звук уже сыграл при касании (doneMotion)
 */
/**
 * Обёртка вокруг отметки задачи и подзадач в любом разделе. Её ставят цели (goals/store): запоминают свой прогресс
 * до отметки и после поздравляют с вехой 25/50/75% или предлагают завершить цель. Так задачи не импортируют цели.
 */
export type DoneWrap = (taskId: ID, run: () => void) => void;
let doneWrap: DoneWrap | null = null;
export function setDoneWrap(fn: DoneWrap | null) {
  doneWrap = fn;
}
const withDoneWrap = (id: ID, run: () => void) => (doneWrap ? doneWrap(id, run) : run());

export function toggleDone(id: ID, quiet = false) {
  withDoneWrap(id, () => toggleDoneNow(id, quiet));
}

function toggleDoneNow(id: ID, quiet: boolean) {
  const t = getTask(id);
  // у события нет отметки выполнения
  if (!t || isEvent(t)) return;
  if (t.done || t.wontDo) {
    const wasDone = t.done;
    mutateTask(id, (x, d) => {
      x.done = false;
      delete x.wontDo;
      delete x.completedAt;
      delete x.doneBy;
      x.updatedAt = Date.now();
      // запись в статистике есть только у выполненных (не у «Не буду делать»)
      if (wasDone) unlogLast(d, id);
    });
    if (t.source) void updateMapTask(t.source.docId, t.source.topicId, { status: 'todo' }).catch(() => {});
    return;
  }
  completeNow(t, Date.now());
  if (!quiet) playDoneSound();
}

/** Выполнить задачу; at — когда её отметили (в виджете — раньше, чем открыли приложение) */
function completeNow(t: TaskItem, at: number) {
  const id = t.id;
  const snap = snapshotOf(t, true);
  const adv = t.repeat ? advanceRepeatSteps(t, toYmd(new Date(at))) : null;
  const next = adv?.next ?? null;
  mutateTask(id, (x, d) => {
    // повтор: чек-лист сейчас сбросится — отмеченные пункты остаются в журнале (их опыт не пропадёт)
    const ck = next ? x.checklist.filter((c) => c.done).length : 0;
    pushLog(d, { taskId: x.id, title: x.title, listId: x.listId, at, date: x.date, ...(ck ? { ck } : {}) });
    if (next) {
      x.date = next;
      x.repeatDone = (x.repeatDone ?? 0) + (adv?.steps ?? 1);
      x.checklist = x.checklist.map(({ doneAt: _d, ...c }) => ({ ...c, done: false }));
      if (x.repeat) x.repeat = pruneSkip(x.repeat, next);
    } else {
      x.done = true;
      x.completedAt = at;
    }
    x.updatedAt = Date.now();
  });
  const undo = {
    label: MSG.undo(),
    run: () => {
      restoreSnapshot(id, snap);
      if (t.source && !next) void updateMapTask(t.source.docId, t.source.topicId, { status: 'todo' }).catch(() => {});
    },
  };
  toast(next ? MSG.doneNext(next) : MSG.done(), undo);
  if (t.source && !next) void updateMapTask(t.source.docId, t.source.topicId, { status: 'done', progress: 100 }).catch(() => {});
  rateTaskDone(at, () => logged(id, at));
}

/** Запись о выполнении ещё в журнале (не отменили) */
const logged = (id: ID, at: number) => !!useTasks.getState().data?.log.some((l) => l.taskId === id && l.at === at);

/**
 * Выполнить конкретный повтор (из уведомления или виджета; at — когда отметили). false — если этот повтор уже выполнен.
 */
export function completeOccurrence(id: ID, date?: string, at = Date.now()): boolean {
  const t = getTask(id);
  if (!t || t.done || t.wontDo || t.deleted || isEvent(t)) return false;
  if (t.repeat && date && t.date && date < t.date) return false;
  if (t.repeat?.skip?.includes(date ?? '')) return false;
  // будущий повтор, а прошлый ещё не выполнен: отметить именно его, прошлый остаётся
  if (t.repeat && date && t.date && date > t.date) {
    const snap = snapshotOf(t, true);
    mutateTask(id, (x, d) => {
      pushLog(d, { taskId: x.id, title: x.title, listId: x.listId, at, date });
      x.repeat = { ...x.repeat!, skip: [...new Set([...(x.repeat!.skip ?? []), date])].sort() };
      x.updatedAt = Date.now();
    });
    toast(MSG.doneOccurrence(date), { label: MSG.undo(), run: () => restoreSnapshot(id, snap) });
    rateTaskDone(at, () => logged(id, at));
    return true;
  }
  completeNow(t, at);
  return true;
}

/**
 * Пропустить один повтор повторяющейся задачи (остальные остаются). Текущий — задача переходит к следующему;
 * будущий — он просто исчезает из списков и напоминаний. Возвращает false, если задача не повторяется.
 */
export function skipOccurrence(id: ID, date: string): boolean {
  const t = getTask(id);
  if (!t?.repeat || !t.date) return false;
  const snap = snapshotOf(t, false);
  if (date > t.date) {
    mutateTask(id, (x) => {
      if (!x.repeat) return;
      x.repeat = { ...x.repeat, skip: [...new Set([...(x.repeat.skip ?? []), date])].sort() };
      x.updatedAt = Date.now();
    });
    toast(MSG.skippedOccurrence(date), { label: MSG.restore(), run: () => restoreSnapshot(id, snap) });
    return true;
  }
  // текущий повтор: дальше, к следующему (после него — без ожидания сегодняшнего дня)
  const adv = advanceRepeatSteps(t, t.date < todayYmd() ? todayYmd() : t.date);
  const next = adv?.next ?? null;
  mutateTask(id, (x) => {
    if (next) {
      x.date = next;
      x.repeatDone = (x.repeatDone ?? 0) + (adv?.steps ?? 1);
      x.checklist = x.checklist.map(({ doneAt: _d, ...c }) => ({ ...c, done: false }));
      if (x.repeat) x.repeat = pruneSkip(x.repeat, next);
    } else x.deleted = Date.now();
    x.updatedAt = Date.now();
  });
  if (!next) mapHide([id]);
  toast(next ? MSG.skippedNext(next) : MSG.lastDeleted(), { label: MSG.restore(), run: () => (next ? restoreSnapshot(id, snap) : restoreTask(id)) });
  return true;
}

/** Перенести один повтор на другую дату: он становится отдельной задачей, серия остаётся как была */
export function moveOccurrence(id: ID, from: string, to: string): TaskItem | null {
  const t = getTask(id);
  if (!t) return null;
  if (!t.repeat || !t.date || from === t.date) {
    updateTask(id, { date: to });
    return t;
  }
  const snap = snapshotOf(t, false);
  const copy = addTask({
    title: t.title,
    ...(t.kind ? { kind: t.kind } : {}),
    notes: t.notes,
    listId: t.listId,
    priority: t.priority,
    tags: [...t.tags],
    date: to,
    time: t.time,
    duration: t.duration,
    reminders: [...t.reminders],
    checklist: t.checklist.map((c) => ({ ...c, id: uid(), done: false })),
  });
  mutateTask(id, (x) => {
    if (!x.repeat) return;
    x.repeat = { ...x.repeat, skip: [...new Set([...(x.repeat.skip ?? []), from])].sort() };
    x.updatedAt = Date.now();
  });
  toast(MSG.moved(to), {
    label: MSG.undo(),
    run: () => {
      restoreSnapshot(id, snap);
      if (copy) purgeTask(copy.id);
    },
  });
  return copy;
}

/**
 * Перенести сразу несколько задач (разбор просроченных) с одной кнопкой «Отменить» на всех.
 * День считается в момент нажатия. Возвращает, сколько задач перенесено.
 */
export function rescheduleTasks(ids: ID[], to: 'today' | 'tomorrow' | 'none'): number {
  const cur = useTasks.getState().data;
  if (!cur) return 0;
  const today = todayYmd();
  const day = to === 'none' ? null : to === 'today' ? today : addDaysYmd(today, 1);
  const { tasks, undo } = planMove(cur.tasks, ids, day, today);
  commitMove(tasks, undo, MSG.movedAll[to])?.();
  return undo.length;
}

/**
 * «На сегодня» в виджете: перенести просроченные на день нажатия to (приложение могли открыть позже), если с тех пор
 * их не перенесли дальше. Правила — как у rescheduleTasks. copyId — id задачи, в которую выносится повтор серии.
 * Возвращает показ уведомления с «Отменить» или null, если переносить нечего.
 */
export function moveOverdueTo(ids: ID[], to: string, copyId: (seriesId: ID) => ID): (() => void) | null {
  const cur = useTasks.getState().data;
  if (!cur) return null;
  let tasks = cur.tasks;
  const undo: MoveUndo = [];
  for (const x of cur.tasks) {
    if (!ids.includes(x.id) || !x.date || x.date >= to) continue;
    let first = true;
    const r = planMove(tasks, [x.id], to, to, Date.now(), () => {
      const id = first ? copyId(x.id) : uid();
      first = false;
      return id;
    });
    tasks = r.tasks;
    undo.push(...r.undo);
  }
  return commitMove(tasks, undo, to === todayYmd() ? MSG.movedAll.today : (n) => MSG.movedTo(to, n));
}

/** Записать перенос; возвращает показ уведомления с одной кнопкой «Отменить» на всех */
function commitMove(tasks: TaskItem[], undo: MoveUndo, message: (n: number) => string): (() => void) | null {
  const cur = useTasks.getState().data;
  if (!cur || !undo.length) return null;
  useTasks.setState({ data: { ...cur, tasks } });
  store.schedule();
  let used = false;
  const notify = () => toast(message(undo.length), {
    label: MSG.undo(),
    run: () => {
      const d = useTasks.getState().data;
      if (used || !d) return;
      used = true;
      const now = Date.now();
      const r = undoMove(d.tasks, undo, now);
      if (r.restored) {
        const gone = { ...(d.gone ?? {}), ...Object.fromEntries(r.gone.map((id) => [id, now])) };
        useTasks.setState({ data: { ...d, tasks: r.tasks, gone } });
        store.schedule();
      }
      // чуть позже: после нажатия «Отменить» текущее уведомление закрывается
      if (r.kept) setTimeout(() => toast(MSG.keptAfterMove(r.kept)), 50);
    },
  });
  return notify;
}

/** «Не буду делать»: у повторяющейся задачи пропускается только этот повтор */
export function setWontDo(id: ID) {
  const t = getTask(id);
  if (!t || isEvent(t)) return;
  const snap = snapshotOf(t, false);
  const adv = t.repeat ? advanceRepeatSteps(t, todayYmd()) : null;
  const next = adv?.next ?? null;
  mutateTask(id, (x) => {
    if (next) {
      x.date = next;
      x.repeatDone = (x.repeatDone ?? 0) + (adv?.steps ?? 1);
      x.checklist = x.checklist.map(({ doneAt: _d, ...c }) => ({ ...c, done: false }));
    } else {
      x.wontDo = true;
      x.completedAt = Date.now();
    }
    x.updatedAt = Date.now();
  });
  toast(next ? MSG.skippedNext(next) : MSG.wontDo(), { label: MSG.undo(), run: () => restoreSnapshot(id, snap) });
}

/** Изменить подзадачи по самому свежему состоянию задачи (правки подряд не перетирают друг друга) */
export function updateChecklist(id: ID, fn: (c: ChecklistItem[]) => ChecklistItem[]) {
  withDoneWrap(id, () => updateChecklistNow(id, fn));
}

function updateChecklistNow(id: ID, fn: (c: ChecklistItem[]) => ChecklistItem[]) {
  mutateTask(id, (x) => {
    const now = Date.now();
    const was = new Map(x.checklist.map((c) => [c.id, c.done]));
    // время отметки пункта — опыт засчитывается в день отметки, а не в день последней правки задачи
    x.checklist = fn(x.checklist).map((c) => {
      if (c.done && !c.doneAt && !was.get(c.id)) return { ...c, doneAt: now };
      if (!c.done && c.doneAt) {
        const { doneAt: _d, ...rest } = c;
        return rest;
      }
      return c;
    });
    x.updatedAt = now;
  });
}

const LOG_CAP = 5000;
/**
 * Запись в журнал выполнений. Журнал хранит последние 5000 записей; вытесненные складываются в итоги по дням
 * (logArchive), чтобы опыт и счётчики не уменьшались. Записи выполненных (не повторяющихся) задач не нужны:
 * их и так засчитывает completedAt.
 */
export function pushLog(d: TasksData, entry: CompletionLog) {
  // новые массив и объекты (не меняем на месте: прежнее состояние могут ещё читать)
  d.log = [...d.log, entry];
  if (d.log.length <= LOG_CAP) return;
  const cut = d.log.slice(0, d.log.length - LOG_CAP);
  d.log = d.log.slice(-LOG_CAP);
  const byId = new Map(d.tasks.map((t) => [t.id, t]));
  const arch = (d.logArchive = { ...(d.logArchive ?? {}) });
  for (const l of cut) {
    const t = byId.get(l.taskId);
    if (t?.done && t.completedAt) continue;
    const at = new Date(l.at);
    const k = toYmd(at);
    const a = (arch[k] = { ...(arch[k] ?? { n: 0, hi: 0, med: 0, early: 0, late: 0 }) });
    a.n++;
    if (t?.priority === 1) a.hi++;
    else if (t?.priority === 2) a.med++;
    const h = at.getHours();
    if (h >= 4 && h < 9) a.early++;
    else if (h >= 23 || h < 4) a.late++;
    if (l.ck) a.ck = (a.ck ?? 0) + l.ck;
  }
}

export function trashTask(id: ID) {
  updateTask(id, { deleted: Date.now() });
}
export function restoreTask(id: ID) {
  mutateTask(id, (x) => {
    delete x.deleted;
    // свежая отметка — восстановление побеждает удаление и на других устройствах
    x.updatedAt = Date.now();
  });
  mapShow(id);
}

/** Задачи, положенные в карту: в корзине их тем в карте нет, восстановили — темы снова там (mapLink) */
export function mapHide(ids: ID[]) {
  const added = ids.filter((id) => getTask(id)?.source?.added);
  if (added.length) void import('./mapLink').then((m) => Promise.all(added.map((id) => m.hideInMap(id)))).catch(() => {});
}
export function mapShow(id: ID) {
  if (getTask(id)?.source?.added) void import('./mapLink').then((m) => m.showInMap(id)).catch(() => {});
}
/** Убрать последнюю запись журнала о выполнении задачи (с отметкой об удалении — синхронизация её не вернёт) */
export function unlogLast(d: TasksData, id: ID) {
  const li = d.log.map((l) => l.taskId).lastIndexOf(id);
  if (li < 0) return;
  const l = d.log[li];
  d.log = d.log.filter((_, j) => j !== li);
  d.gone = { ...(d.gone ?? {}), [`log:${l.taskId}|${l.at}`]: Date.now() };
}

/** Отметка «удалено навсегда» для синхронизации */
function bury(d: TasksData, ...ids: string[]) {
  const now = Date.now();
  d.gone ??= {};
  for (const id of ids) d.gone[id] = now;
}

export function purgeTask(id: ID) {
  mutateTasks((d) => {
    d.tasks = d.tasks.filter((t) => t.id !== id);
    bury(d, id);
  });
}
export function emptyTrash() {
  mutateTasks((d) => {
    bury(d, ...d.tasks.filter((t) => t.deleted).map((t) => t.id));
    d.tasks = d.tasks.filter((t) => !t.deleted);
  });
}

/** Данные задач изменились на другом устройстве: свои правки — сохранить со слиянием, затем перечитать */
export async function reloadTasksFromSync(): Promise<boolean> {
  if (!useTasks.getState().data) return true;
  await store.reload();
  return true;
}

/**
 * Пункт чек-листа → отдельная задача (своя дата, напоминания, повтор), связанная с родительской (parentId).
 * Пункт из чек-листа убирается. Выполненный пункт становится выполненной задачей.
 */
export function promoteChecklistItem(taskId: ID, itemId: ID): TaskItem | null {
  const t = getTask(taskId);
  const item = t?.checklist.find((c) => c.id === itemId);
  if (!t || !item || !item.text.trim()) return null;
  // напоминание пункта переезжает: задача встаёт на его день и время
  const at = item.done ? null : checkAt(t, item);
  const rem = at && at.at > Date.now() ? at : null;
  const child = addTask({ ...(rem ? { date: rem.day, time: rem.time, reminders: [0] } : {}), title: item.text.trim(), listId: t.listId, tags: [...t.tags], priority: t.priority, parentId: t.id, sectionId: t.sectionId });
  if (!child) return null;
  mutateTasks((d) => {
    const p = d.tasks.find((x) => x.id === taskId);
    if (p) {
      p.checklist = p.checklist.filter((c) => c.id !== itemId);
      p.updatedAt = Date.now();
    }
    const c = d.tasks.find((x) => x.id === child.id);
    if (c && item.done) Object.assign(c, { done: true, completedAt: Date.now() });
  });
  return getTask(child.id) ?? child;
}

/** Задачи, сделанные из пунктов этой задачи (без удалённых) */
export const childTasks = (d: TasksData, id: ID) => d.tasks.filter((t) => t.parentId === id && !t.deleted);

/** Счёт отдельных задач по родителю: один проход на состояние задач (строкам списков не искать каждой) */
const kidsCache = new WeakMap<TaskItem[], Map<ID, { done: number; total: number }>>();
export function kidsProgress(tasks: TaskItem[], id: ID): { done: number; total: number } | undefined {
  let m = kidsCache.get(tasks);
  if (!m) {
    const by = new Map<ID, TaskItem[]>();
    for (const t of tasks) if (t.parentId) by.set(t.parentId, [...(by.get(t.parentId) ?? []), t]);
    m = new Map([...by].map(([p, kids]) => [p, kidCounts(kids)] as const).filter(([, c]) => c.total > 0));
    kidsCache.set(tasks, m);
  }
  return m.get(id);
}

export function duplicateTask(id: ID): TaskItem | null {
  const t = getTask(id);
  if (!t) return null;
  const copy: Partial<TaskItem> = { ...structuredClone(t), title: MSG.copy(t.title), done: false };
  // копия — новая задача: без отметок выполнения, истории повторов, фокуса и корзины
  for (const k of ['id', 'cal', 'completedAt', 'wontDo', 'repeatDone', 'focusMinutes', 'deleted', 'createdAt', 'updatedAt', 'order', 'noteRef', 'doneBy'] as const) delete copy[k];
  copy.checklist = (copy.checklist ?? []).map((c) => ({ ...c, id: uid() }));
  return addTask(copy);
}

// ---------- Списки, фильтры, теги ----------

export function addList(name: string, color?: string, emoji?: string): TaskList | null {
  const d = useTasks.getState().data;
  if (!d) return null;
  const l: TaskList = { id: uid(), name, color: color ?? LIST_COLORS[d.lists.length % LIST_COLORS.length], emoji, order: d.lists.length };
  mutateTasks((x) => void x.lists.push(l));
  return l;
}
export function updateList(id: ID, patch: Partial<TaskList>) {
  mutateTasks((d) => {
    const i = d.lists.findIndex((l) => l.id === id);
    if (i >= 0) d.lists[i] = { ...d.lists[i], ...patch };
  });
}

// ---------- Разделы внутри списка (sections.ts) ----------

const editSections = (listId: ID, fn: (s: TaskSection[]) => TaskSection[], also?: (d: TasksData) => void) =>
  mutateTasks((d) => {
    d.lists = d.lists.map((l) => (l.id === listId ? { ...l, sections: fn(l.sections ?? []) } : l));
    also?.(d);
  });

/** Новый раздел — в конец; список сразу показывается по разделам */
export function addSection(listId: ID, name: string): TaskSection | null {
  const l = useTasks.getState().data?.lists.find((x) => x.id === listId);
  if (!l) return null;
  const s: TaskSection = { id: uid(), name, order: nextOrder(l.sections) };
  editSections(listId, (all) => [...all, s]);
  if (l.view?.groupBy) setListView(listId, { groupBy: 'section' });
  return s;
}
export function renameSection(listId: ID, id: ID, name: string) {
  editSections(listId, (all) => all.map((s) => (s.id === id ? { ...s, name } : s)));
}
export function placeSection(listId: ID, id: ID, targetId: ID, place: Place) {
  editSections(listId, (all) => moveSection(all, id, targetId, place));
}
/** Удалить раздел: задачи остаются в списке — «Без раздела» (sectionId не трогаем: вернули раздел — они снова в нём) */
export function deleteSection(listId: ID, id: ID) {
  editSections(listId, (all) => all.filter((s) => s.id !== id), (d) => bury(d, `item:${id}`));
}
/** Вернуть удалённый раздел: время новее отметки об удалении, иначе слияние убрало бы его снова */
export function restoreSection(listId: ID, s: TaskSection) {
  editSections(
    listId,
    (all) => (all.some((x) => x.id === s.id) ? all : [...all, { ...s, updatedAt: Date.now() } as TaskSection]),
    (d) => void delete d.gone?.[`item:${s.id}`],
  );
}

/** Свой вид списка с разделами */
export function setListView(id: ID, patch: Partial<TaskView>) {
  mutateTasks((d) => {
    d.lists = d.lists.map((l) => (l.id === id ? { ...l, view: { ...l.view, ...patch } } : l));
  });
}

/** Удалить список: его задачи уходят в корзину */
export function deleteList(id: ID) {
  if (id === INBOX) return;
  mutateTasks((d) => {
    d.lists = d.lists.filter((l) => l.id !== id);
    bury(d, id);
    const now = Date.now();
    for (const t of d.tasks) if (t.listId === id) {
      t.listId = INBOX;
      t.deleted ??= now;
    }
    d.filters = d.filters.map((f) => dropFromFilter(f, 'list', id));
  });
}

export function saveFilter(f: TaskFilter) {
  mutateTasks((d) => {
    const i = d.filters.findIndex((x) => x.id === f.id);
    if (i >= 0) d.filters[i] = f;
    else d.filters.push(f);
  });
}
export function deleteFilter(id: ID) {
  mutateTasks((d) => {
    d.filters = d.filters.filter((f) => f.id !== id);
    bury(d, id);
  });
}

/** Вернуть удалённый фильтр: время новее отметки об удалении, иначе слияние убрало бы его снова */
export function restoreFilter(f: TaskFilter) {
  mutateTasks((d) => {
    if (d.filters.some((x) => x.id === f.id)) return;
    d.filters.push({ ...f, updatedAt: Date.now() } as TaskFilter);
    if (d.gone) delete d.gone[f.id];
  });
}

export function allTags(d: TasksData): string[] {
  const s = new Set<string>();
  for (const t of d.tasks) if (!t.deleted) for (const g of t.tags) s.add(g);
  return [...s].sort((a, b) => a.localeCompare(b, 'ru'));
}
export function renameTag(from: string, to: string) {
  mutateTasks((d) => {
    for (const t of d.tasks) if (t.tags.includes(from)) t.tags = [...new Set(t.tags.map((g) => (g === from ? to : g)))];
    if (d.tagColors[from]) {
      d.tagColors[to] = d.tagColors[from];
      delete d.tagColors[from];
    }
    d.filters = d.filters.map((f) => dropFromFilter(f, 'tag', from, to));
  });
}
export function deleteTag(tag: string) {
  mutateTasks((d) => {
    for (const t of d.tasks) t.tags = t.tags.filter((g) => g !== tag);
    delete d.tagColors[tag];
    d.filters = d.filters.map((f) => dropFromFilter(f, 'tag', tag));
  });
}

// ---------- Фокус, отсчёты, настройки ----------

export function addFocusSession(s: Omit<FocusSession, 'id'>) {
  // id по началу сессии: та же сессия, записанная второй вкладкой или устройством, при слиянии не удвоится
  const id = `focus:${s.kind ?? 'pomo'}:${s.start}`;
  if (useTasks.getState().data?.focus.some((f) => f.id === id)) return;
  mutateTasks((d) => {
    d.focus.push({ ...s, id });
    if (d.focus.length > 5000) d.focus.splice(0, d.focus.length - 5000);
    if (s.taskId) {
      const t = d.tasks.find((x) => x.id === s.taskId);
      if (t) t.focusMinutes = (t.focusMinutes ?? 0) + s.minutes;
    }
  });
}

/** «Что успели?» после сессии фокуса; пустая строка — убрать */
export function setFocusNote(id: ID, note: string) {
  const text = note.trim();
  if ((useTasks.getState().data?.focus.find((f) => f.id === id)?.note ?? '') === text) return;
  mutateTasks((d) => {
    d.focus = d.focus.map((f) => {
      if (f.id !== id) return f;
      const { note: _n, ...rest } = f;
      return text ? { ...rest, note: text } : rest;
    });
  });
}

export function saveCountdown(c: Countdown) {
  mutateTasks((d) => {
    const i = d.countdowns.findIndex((x) => x.id === c.id);
    if (i >= 0) d.countdowns[i] = c;
    else d.countdowns.push(c);
  });
}
export function deleteCountdown(id: ID) {
  mutateTasks((d) => {
    d.countdowns = d.countdowns.filter((c) => c.id !== id);
    bury(d, id);
  });
}

/** Применить новые order (и, если нужно, другие поля) — каждая изменённая задача получает свежий updatedAt для слияния */
export function applyOrder(orders: Record<string, number>) {
  const ids = Object.keys(orders);
  if (!ids.length) return;
  const now = Date.now();
  mutateTasks((d) => {
    for (const x of d.tasks) {
      if (x.id in orders) {
        x.order = orders[x.id];
        x.updatedAt = now;
      }
    }
  });
}

/** Перенести задачу перед/после другой («Вручную»); patch — заодно сменить группу (дату, приоритет, список) */
export function reorderTask(movedId: ID, targetId: ID, place: Place, patch?: Partial<TaskItem>) {
  const d = useTasks.getState().data;
  if (!d) return;
  const orders = reorderTasks(d.tasks.filter((x) => !x.deleted), movedId, targetId, place);
  if (patch) {
    // группа и место — одним изменением задачи
    updateTask(movedId, { ...patch, ...(orders[movedId] !== undefined ? { order: orders[movedId] } : {}) });
    delete orders[movedId];
  }
  applyOrder(orders);
}

/** Выбрать порядок. При первом включении «Вручную» список остаётся таким, каким его видели (по дате) */
export function setSortBy(by: TaskPrefs['sortBy']) {
  const d = useTasks.getState().data;
  if (d && by === 'manual' && d.prefs.sortBy !== 'manual') seedManual(d.prefs.sortBy);
  setPrefs({ sortBy: by });
}

/** Перед первым «Вручную»: запомнить порядок, который человек видел */
export function seedManual(was: TaskPrefs['sortBy']) {
  const live = (useTasks.getState().data?.tasks ?? []).filter((x) => !x.deleted);
  applyOrder(seedOrder(live, [...live].sort((a, b) => compareTasks(a, b, was))));
}

/** Свой вид фильтра: группировка, порядок, список или канбан */
export function setFilterView(id: ID, patch: Partial<TaskView>) {
  mutateTasks((d) => {
    d.filters = d.filters.map((f) => (f.id === id ? { ...f, view: { ...f.view, ...patch } } : f));
  });
}

export function setPrefs(patch: Partial<TaskPrefs>) {
  // отметка времени: при слиянии с другим устройством побеждают свежие настройки, а не «свои»
  mutateTasks((d) => void (d.prefs = { ...d.prefs, ...patch, updatedAt: Date.now() }));
}

// ---------- Окна ----------

export function openTask(id: ID | null) {
  // напоминание о заметке открывает саму заметку: в календаре, на «Сегодня», в поиске и из уведомления
  const ref = id ? getTask(id)?.noteRef : undefined;
  if (ref && !ref.block) {
    void import('../notes/taskLink')
      .then((m) => m.openNoteOf(ref))
      .catch(() => false)
      .then((ok) => !ok && useTasks.setState({ openTaskId: id }));
    return;
  }
  useTasks.setState({ openTaskId: id });
}
export function openQuickAdd(p: QuickPreset = {}) {
  // iOS открывает клавиатуру только при фокусе прямо в обработчике касания:
  // поле ввода уже есть на странице (скрыто), курсор ставится сразу
  focusQuickInput();
  useTasks.setState({ quickAdd: p });
}
