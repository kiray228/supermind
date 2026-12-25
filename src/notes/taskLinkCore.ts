/**
 * Заметка ↔ задача (TaskItem.noteRef). Два вида связи:
 *  — задача из пункта чек-листа (noteRef.block): одна отметка на двоих;
 *  — напоминание о заметке (без block): событие с её названием, живёт и удаляется вместе с заметкой.
 * Здесь только решения «кто кого правит», без хранилищ — тесты гоняют модуль в Node. Действия — taskLink.ts.
 */
import type { ID } from '../types';
import type { TaskItem } from '../tasks/model';
import { snippet } from '../journal/yearsAgo';

export type NoteRef = NonNullable<TaskItem['noteRef']>;

/** Что сделать с парой «пункт — задача» */
export type Settle = 'ok' | 'tick' | 'untick' | 'complete';

/**
 * Отметки пункта и задачи разошлись: их меняли на разных устройствах или в старой версии, которая о связи не знает.
 * done и at в связи — последняя общая отметка и её время. Правила: выполненная задача всегда главнее неотмеченного пункта
 * (сделанное не снимается само); отмеченный пункт выполняет задачу, только если его отметили после последнего
 * согласования, — иначе это ещё не дошедший текст заметки, и прав тот, кто снял отметку у задачи.
 */
export function settle(task: Pick<TaskItem, 'done' | 'wontDo' | 'noteRef'>, checked: boolean, bodyAt: number): Settle {
  const done = !!task.done;
  if (done === checked) return 'ok';
  if (done) return 'tick';
  if (task.wontDo) return 'ok';
  const ref = task.noteRef;
  if (ref?.done || bodyAt <= (ref?.at ?? 0)) return 'untick';
  return 'complete';
}

/** Отметку задачи поменяли, а пункт об этом ещё не знает */
export const outOfStep = (t: TaskItem) => !!t.noteRef?.block && !t.deleted && !!t.done !== !!t.noteRef.done;

export interface NoteLite {
  id: ID;
  title: string;
  preview: string;
  trashed?: number;
  locked?: boolean;
}

/** Название напоминания: заголовок заметки, без него — начало текста; у закрытой замком — только заголовок */
export const reminderTitle = (n: NoteLite, fallback: string) => n.title.trim() || (n.locked ? '' : snippet(n.preview, 60)) || fallback;

export type ReminderOp = { id: ID; op: 'trash' | 'restore' } | { id: ID; op: 'rename'; title: string };

/**
 * Напоминания о заметках приводятся в соответствие с заметками: удалили заметку — напоминание в корзину, вернули — оно
 * вернулось (кроме удалённого самим человеком), переименовали — новое название. Заметки нет в списке, но и отметки
 * об удалении нет — она ещё не дошла на это устройство: не трогаем.
 */
export function reminderOps(tasks: TaskItem[], notes: Map<ID, NoteLite>, gone: Record<string, number>, fallback: string): ReminderOp[] {
  const out: ReminderOp[] = [];
  for (const t of tasks) {
    const ref = t.noteRef;
    if (!ref || ref.block) continue;
    const n = notes.get(ref.id);
    if (!n) {
      if (gone[ref.id] && !t.deleted) out.push({ id: t.id, op: 'trash' });
      continue;
    }
    if (n.trashed) {
      if (!t.deleted) out.push({ id: t.id, op: 'trash' });
    } else if (t.deleted) {
      if (ref.hid) out.push({ id: t.id, op: 'restore' });
    } else {
      const title = reminderTitle(n, fallback);
      if (title !== t.title) out.push({ id: t.id, op: 'rename', title });
    }
  }
  return out;
}

/** Напоминание заметки: ближайшее из живых (на двух устройствах могли поставить по одному) */
export function reminderOf(tasks: TaskItem[] | undefined, noteId: ID): TaskItem | undefined {
  let best: TaskItem | undefined;
  const key = (t: TaskItem) => `${t.date ?? '9'} ${t.time ?? ''}`;
  for (const t of tasks ?? []) if (t.noteRef && !t.noteRef.block && t.noteRef.id === noteId && !t.deleted && t.date && (!best || key(t) < key(best))) best = t;
  return best;
}

/** Напоминания по заметкам — для карточек списка: id заметки → напоминание */
export function remindersByNote(tasks: TaskItem[] | undefined): Map<ID, TaskItem> {
  const out = new Map<ID, TaskItem>();
  for (const t of tasks ?? []) {
    const id = t.noteRef && !t.noteRef.block && !t.deleted && t.date ? t.noteRef.id : undefined;
    if (id && !out.has(id)) out.set(id, reminderOf(tasks, id)!);
  }
  return out;
}

/** Задачи, сделанные из пунктов этой заметки: id пункта → задача */
export function tasksByBlock(tasks: TaskItem[] | undefined, noteId: ID): Map<ID, TaskItem> {
  const out = new Map<ID, TaskItem>();
  for (const t of tasks ?? []) if (t.noteRef?.block && t.noteRef.id === noteId && !t.deleted) out.set(t.noteRef.block, t);
  return out;
}

/** Напоминание уже прошло и больше не повторится */
export function reminderPast(t: Pick<TaskItem, 'date' | 'time' | 'repeat'>, nowYmd: string, nowHm: string): boolean {
  if (t.repeat || !t.date) return false;
  return t.date < nowYmd || (t.date === nowYmd && !!t.time && t.time <= nowHm);
}
