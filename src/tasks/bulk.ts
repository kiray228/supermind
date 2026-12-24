/**
 * Несколько задач сразу: выбор (долгое нажатие → «Выбрать несколько», Ctrl/⌘ + щелчок, меню «Ещё»)
 * и действия над выбранными — выполнить, дата, список, приоритет, тег, удалить. Всё одной кнопкой «Отменить».
 */
import { create } from 'zustand';
import type { ID } from '../types';
import type { TaskItem } from './model';
import { toast } from '../store/appStore';
import { t, nw } from '../i18n/index';
import { todayYmd, updateMapTask } from '../utils/mapTasks';
import { planBulkWhen, type BulkSkipped, type BulkWhen } from './bulkWhen';
import { planPlaces, type Place } from './placeDay';
import { undoMove, type MoveUndo } from './reschedule';
import { getTask, mapHide, mapShow, mutateTasks, restoreSnapshot, snapshotOf, tasksData, toggleDone, updateTask } from './store';

interface BulkState {
  /** выбранные задачи; null — режим выбора выключен */
  ids: ID[] | null;
}

export const useBulk = create<BulkState>(() => ({ ids: null }));

export const selecting = () => useBulk.getState().ids !== null;

export function startSelect(id?: ID) {
  useBulk.setState({ ids: id ? [id] : [] });
}
export function toggleSelect(id: ID) {
  const ids = useBulk.getState().ids ?? [];
  useBulk.setState({ ids: ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id] });
}
export function selectAll(ids: ID[]) {
  const cur = useBulk.getState().ids ?? [];
  // все уже выбраны — снять выбор
  useBulk.setState({ ids: ids.every((x) => cur.includes(x)) ? [] : [...new Set([...cur, ...ids])] });
}
export function endSelect() {
  useBulk.setState({ ids: null });
}

export const tasksWord = (n: number) => `${nw(n, 'задача', 'задачи', 'задач')}`;

/** Существующие (не удалённые навсегда) задачи из списка */
const alive = (ids: ID[]) => ids.map(getTask).filter((t): t is TaskItem => !!t);

/** Изменить задачи с возможностью вернуть: прежние версии ставятся обратно со свежей отметкой времени */
function undoable(list: TaskItem[], run: () => void, msg: string, undone?: () => void) {
  const before = list.map((t) => structuredClone(t));
  run();
  toast(msg, {
    label: t('Отменить'),
    run: () => {
      mutateTasks((d) => {
        const now = Date.now();
        for (const b of before) {
          const i = d.tasks.findIndex((t) => t.id === b.id);
          if (i >= 0) d.tasks[i] = { ...b, updatedAt: now };
        }
      });
      undone?.();
    },
  });
}

/** Выполнить выбранные (повторяющиеся — переходят на следующий повтор) */
export function bulkComplete(ids: ID[]): number {
  const list = alive(ids).filter((t) => !t.done && !t.wontDo && !t.deleted);
  if (!list.length) return 0;
  const snaps = list.map((t) => [t.id, snapshotOf(t, true)] as const);
  // массовая отметка — без звука выполнения
  for (const t of list) toggleDone(t.id, true);
  toast(t('Выполнено: {n}', { n: tasksWord(list.length) }), {
    label: t('Отменить'),
    run: () => {
      for (const [id, s] of snaps) restoreSnapshot(id, s);
      // темы карт, отмеченные выполненными вместе с задачами, — обратно
      for (const t of list) if (t.source && !t.repeat) void updateMapTask(t.source.docId, t.source.topicId, { status: 'todo' }).catch(() => {});
    },
  });
  return list.length;
}

/** Записать правку «когда»; в уведомлении — одна кнопка на все задачи, кроме тех, которые с тех пор изменили */
function writeMoves(tasks: TaskItem[], undo: MoveUndo, msg: string, back: string) {
  mutateTasks((d) => void (d.tasks = tasks));
  let used = false;
  toast(msg, {
    label: back,
    run: () => {
      if (used) return;
      used = true;
      let kept = 0;
      mutateTasks((d) => {
        const now = Date.now();
        const r = undoMove(d.tasks, undo, now);
        kept = r.kept;
        d.tasks = r.tasks;
        d.gone = { ...(d.gone ?? {}), ...Object.fromEntries(r.gone.map((id) => [id, now])) };
      });
      // чуть позже: после нажатия «Отменить» текущее уведомление закрывается
      if (kept) setTimeout(() => toast(t('Оставлены как есть, вы их уже изменили: {n}', { n: kept })), 50);
    },
  });
}

/** «Разложить по времени»: записать предложение placeDay. Возвращает, сколько дел получили время */
export function placeTasks(places: Place[]): number {
  const cur = tasksData();
  if (!cur) return 0;
  const { tasks, undo } = planPlaces(cur.tasks, places, { timed: cur.prefs.timedReminders, allDay: cur.prefs.allDayReminders });
  if (undo.length) writeMoves(tasks, undo, t('Время поставлено: {n}', { n: tasksWord(undo.length) }), t('Вернуть'));
  return undo.length;
}

/**
 * Дата, время, повтор, напоминания выбранных задач: меняется только то, что есть в change.
 * skipped — что и почему осталось как есть (покажите человеку). Отменяется целиком одной кнопкой,
 * кроме задач, которые с тех пор изменили.
 */
export function bulkWhen(ids: ID[], change: BulkWhen, msg: string): { changed: number; skipped: BulkSkipped } {
  const cur = tasksData();
  if (!cur) return { changed: 0, skipped: { repeating: 0, noDate: 0, noTime: 0 } };
  const { tasks, undo, skipped } = planBulkWhen(cur.tasks, ids, change, {
    today: todayYmd(),
    timed: cur.prefs.timedReminders,
    allDay: cur.prefs.allDayReminders,
  });
  if (!undo.length) {
    if (skipped.repeating) toast(t('У повторяющихся переносится только этот повтор, остальные — по расписанию. «Без даты» для них недоступно: от даты считаются повторы.'));
    return { changed: 0, skipped };
  }
  writeMoves(tasks, undo, `${msg}: ${tasksWord(undo.length)}`, t('Отменить'));
  return { changed: undo.length, skipped };
}

/** Одно и то же изменение для всех выбранных (список, приоритет…); только дата — по правилам bulkWhen */
export function bulkUpdate(ids: ID[], patch: Partial<TaskItem> | ((t: TaskItem) => Partial<TaskItem> | null), msg: string): number {
  if (typeof patch !== 'function' && 'date' in patch && Object.keys(patch).length === 1) return bulkWhen(ids, { date: patch.date ?? null }, msg).changed;
  const list = alive(ids).filter((t) => !t.deleted);
  if (!list.length) return 0;
  undoable(
    list,
    () => {
      for (const t of list) {
        const p = typeof patch === 'function' ? patch(t) : patch;
        if (p) updateTask(t.id, p);
      }
    },
    `${msg}: ${tasksWord(list.length)}`,
  );
  return list.length;
}

/** Добавить тег всем выбранным */
export const bulkTag = (ids: ID[], tag: string) =>
  bulkUpdate(ids, (x) => (x.tags.includes(tag) ? null : { tags: [...x.tags, tag] }), t('Тег #{tag}', { tag }));

/** В корзину */
export function bulkTrash(ids: ID[]): number {
  const list = alive(ids).filter((t) => !t.deleted);
  if (!list.length) return 0;
  undoable(
    list,
    () => {
      mutateTasks((d) => {
        const now = Date.now();
        for (const t of d.tasks) if (ids.includes(t.id) && !t.deleted) Object.assign(t, { deleted: now, updatedAt: now });
      });
      // положенные в карту — и из карты (вернули — снова там)
      mapHide(list.map((x) => x.id));
    },
    t('Удалено: {n}', { n: tasksWord(list.length) }),
    () => list.forEach((x) => mapShow(x.id)),
  );
  return list.length;
}
