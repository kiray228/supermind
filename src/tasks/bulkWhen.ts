/**
 * «Когда» сразу у нескольких задач — чистая логика (запись и «Отменить» — в bulk.ts).
 * Меняется только то, что есть в правке: новый день не стирает время, новое время не трогает день.
 * У серии новый день переносит только текущий повтор — по тем же правилам, что и перенос просроченных (reschedule.ts).
 */
import type { ID } from '../types';
import { uid } from '../utils/tree';
import { isActive, pinRule, snapToRule, type RepeatRule, type TaskItem } from './model';
import { moveOne, same, stepOf, type MoveUndo } from './reschedule';
import { editWhen, remindersFor, WHEN_KEYS, type DefaultReminders, type When } from './when';

/** Только изменённое: нет поля — не менять, null — убрать */
export interface BulkWhen {
  date?: string | null;
  time?: string | null;
  duration?: number | null;
  /** новое правило (или null) — для всей серии, а не для одного повтора */
  repeat?: RepeatRule | null;
  /** отдельно для задач со временем и на весь день: числа у них значат разное */
  reminders?: Partial<DefaultReminders>;
  alarm?: boolean;
}

/** Сколько задач осталось как есть и почему */
export interface BulkSkipped {
  /** повторяющиеся нельзя оставить без даты: от неё считаются повторы */
  repeating: number;
  /** время, повтор и напоминания без даты не ставятся */
  noDate: number;
  /** длительность бывает только у задач со временем */
  noTime: number;
}

/** Правка задачи целиком (без переноса повтора) */
function edit(x: TaskItem, ch: BulkWhen, rem: DefaultReminders): TaskItem {
  const patch: Partial<When> = {};
  if (ch.date !== undefined) patch.date = ch.date ?? undefined;
  if (ch.time !== undefined) patch.time = ch.time ?? undefined;
  if (ch.duration !== undefined) patch.duration = ch.duration ?? undefined;
  if (ch.repeat !== undefined) patch.repeat = ch.repeat ?? undefined;
  if (ch.alarm !== undefined) patch.alarm = ch.alarm || undefined;
  const timed = !!('time' in patch ? patch.time : x.time);
  const list = timed ? ch.reminders?.timed : ch.reminders?.allDay;
  if (list) patch.reminders = [...list];
  // будильнику нужно напоминание, иначе он молча не включится (как setAlarm в окне)
  if (ch.alarm && !(patch.reminders ?? x.reminders).length) patch.reminders = remindersFor(rem, timed).length ? remindersFor(rem, timed) : [timed ? 0 : 540];

  const next: TaskItem = { ...x, ...patch, ...editWhen(x, { ...x, ...patch }, patch, rem) };
  if (ch.repeat !== undefined) delete next.repeatDone;
  if (ch.repeat && next.repeat && next.date) {
    next.date = snapToRule(next.repeat, next.date);
    next.repeat = pinRule(next.repeat, next.date);
  }
  return next;
}

/** Применить правку к выбранным; выполненные и удалённые не трогаются */
export function planBulkWhen(
  tasks: TaskItem[],
  ids: ID[],
  ch: BulkWhen,
  o: DefaultReminders & { today: string },
  now = Date.now(),
  newId: () => ID = uid,
): { tasks: TaskItem[]; undo: MoveUndo; skipped: BulkSkipped } {
  const want = new Set(ids);
  const undo: MoveUndo = [];
  const skipped: BulkSkipped = { repeating: 0, noDate: 0, noTime: 0 };
  const { date: _date, ...rest } = ch;
  const only = Object.keys(ch).length === 1;

  const one = (x: TaskItem): TaskItem[] => {
    if (!want.has(x.id) || !isActive(x)) return [x];
    let series: TaskItem | undefined;
    let target = x;
    let todo = ch;
    if (x.repeat && ch.repeat === undefined && ch.date !== undefined) {
      if (ch.date === null) {
        skipped.repeating++;
        return [x];
      }
      const moved = moveOne(x, ch.date, o.today, now, newId);
      // повтор вынесен отдельной задачей — остальная правка относится к ней, серия дальше как была
      if (moved?.step.copy) series = moved.next;
      target = moved?.step.copy ?? moved?.next ?? x;
      todo = rest;
    } else if (!x.date && !ch.date) {
      if (ch.date === undefined) skipped.noDate++;
      return [x];
    }
    if (only && ch.duration && !x.time) {
      skipped.noTime++;
      return [x];
    }
    const next = edit(target, todo, o);
    const changed = series || next.repeatDone !== x.repeatDone || WHEN_KEYS.some((k) => !same(next[k], x[k]));
    if (!changed) return [x];
    next.updatedAt = now;
    undo.push(series ? stepOf(x, series, next) : stepOf(x, next));
    return series ? [next, series] : [next];
  };
  return { tasks: tasks.flatMap(one), undo, skipped };
}

/** Общие значения выбранных задач; undefined — у задач они разные («Не менять»), null — ни у кого нет */
export function commonWhen(list: TaskItem[]): { [K in 'date' | 'time' | 'duration' | 'repeat']: NonNullable<TaskItem[K]> | null | undefined } {
  const of = <K extends 'date' | 'time' | 'duration' | 'repeat'>(k: K) => {
    const v = list[0]?.[k];
    return list.every((x) => same(x[k], v)) ? (v ?? null) : undefined;
  };
  return { date: of('date'), time: of('time'), duration: of('duration'), repeat: of('repeat') };
}
