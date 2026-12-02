/**
 * Перенос задач на другой день и его отмена — чистая логика (запись и уведомление — в store.ts).
 *
 * Повторяющаяся задача: переносится только текущий повтор. Он становится отдельной задачей, а серия переходит
 * к ближайшему дню по своему расписанию. Если в новый день у серии и так есть повтор — копия не нужна.
 * Отмена возвращает только то, что изменил перенос, и только если человек с тех пор этого не менял.
 */
import type { ID } from '../types';
import { uid } from '../utils/tree';
import { addDaysYmd } from '../utils/mapTasks';
import { advanceRepeatSteps, isActive, occurrences, pruneSkip, type TaskItem } from './model';

/** Что меняет перенос */
const PLAIN = ['date', 'time', 'duration', 'repeat', 'repeatDone'] as const;
/** …и когда повтор вынесен в отдельную задачу: подзадачи серии начинаются заново */
const SPLIT = [...PLAIN, 'checklist'] as const;
/** …и когда дату убирают: напоминания и будильник без неё не звонят */
const NO_DATE = [...PLAIN, 'reminders', 'alarm'] as const;
type Key = (typeof SPLIT)[number] | (typeof NO_DATE)[number];
type Part = Partial<Pick<TaskItem, Key>>;

export interface MoveStep {
  id: ID;
  before: Part;
  after: Part;
  /** отдельная задача, в которую вынесен повтор */
  copy?: TaskItem;
}
/** Что нужно для отмены одного переноса */
export type MoveUndo = MoveStep[];

const pick = (x: TaskItem, keys: readonly Key[]): Part => structuredClone(Object.fromEntries(keys.map((k) => [k, x[k]]))) as Part;

/** Убрать пустые поля, чтобы задача осталась точно такой же, как без них */
function clean(x: TaskItem) {
  for (const k of [...SPLIT, ...NO_DATE]) if (x[k] === undefined) delete x[k];
}

/** Запись для отмены правки «когда»: чем задача была и чем стала; copy — повтор, вынесенный отдельной задачей */
export function stepOf(x: TaskItem, next: TaskItem, copy?: TaskItem): MoveStep {
  const keys: readonly Key[] = copy ? [...NO_DATE, 'checklist'] : NO_DATE;
  clean(next);
  if (copy) clean(copy);
  return { id: x.id, before: pick(x, keys), after: pick(next, keys), ...(copy ? { copy: structuredClone(copy) } : {}) };
}

/** Равны ли значения; отметки времени (их ставит запись) и пустые поля не считаются */
export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b || Array.isArray(a) !== Array.isArray(b)) return false;
  const x = a as Record<string, unknown>;
  const y = b as Record<string, unknown>;
  return [...new Set([...Object.keys(x), ...Object.keys(y)])].every((k) => k === 'updatedAt' || same(x[k], y[k]));
}

/** Дату убрать нельзя: от неё считаются повторы */
export const needsDate = (x: Pick<TaskItem, 'repeat'>) => !!x.repeat;

export function moveOne(x: TaskItem, to: string | null, today: string, now: number, newId: () => ID): { next: TaskItem; step: MoveStep } | null {
  if (!isActive(x) || !x.date || x.date === to) return null;
  const next: TaskItem = { ...x, updatedAt: now };
  const done = (keys: readonly Key[], copy?: TaskItem) => {
    clean(next);
    return { next, step: { id: x.id, before: pick(x, keys), after: pick(next, keys), ...(copy ? { copy } : {}) } };
  };

  if (to === null) {
    if (needsDate(x)) return null;
    // вместе с датой уходит всё, что от неё зависит (как в updateTask)
    Object.assign(next, { date: undefined, time: undefined, duration: undefined, alarm: undefined, reminders: [] });
    return done(NO_DATE);
  }
  if (!x.repeat) {
    next.date = to;
    return done(PLAIN);
  }
  // «от даты выполнения»: расписания нет, следующий срок всё равно считается от выполнения
  if (x.repeat.fromCompletion && (!x.repeat.until || to <= x.repeat.until)) {
    next.date = to;
    const skip = x.repeat.skip?.filter((d) => d !== to) ?? [];
    next.repeat = { ...x.repeat };
    if (skip.length) next.repeat.skip = skip;
    else delete next.repeat.skip;
    return done(PLAIN);
  }
  // ближайший повтор по расписанию: сегодняшний не теряется, давно прошедшие не копятся (как при выполнении)
  const yesterday = addDaysYmd(today, -1);
  const adv = x.repeat.fromCompletion ? null : advanceRepeatSteps(x, x.date > yesterday ? x.date : yesterday);
  if (!adv) {
    // это был последний повтор: серия закончилась, остаётся обычная задача
    next.date = to;
    delete next.repeat;
    return done(PLAIN);
  }
  next.date = adv.next;
  next.repeat = pruneSkip(x.repeat, adv.next);
  // в новый день у серии и так есть повтор — это одно и то же дело: без двойника, подзадачи остаются как есть
  const passed = (x.repeatDone ?? 0) + adv.steps - 1;
  if (occurrences({ ...next, repeatDone: passed }, to, to).length) {
    if (adv.steps > 1) next.repeatDone = passed;
    return done(PLAIN);
  }
  next.repeatDone = (x.repeatDone ?? 0) + adv.steps;
  next.checklist = x.checklist.map(({ doneAt: _d, ...c }) => ({ ...c, done: false }));
  const copy: TaskItem = { ...structuredClone(x), id: newId(), date: to, createdAt: now, updatedAt: now };
  // у копии свои id пунктов: удаление пункта в ней не должно задеть серию
  copy.checklist = copy.checklist.map((c) => ({ ...c, id: newId() }));
  // связь с темой карты, событие календаря и минуты фокуса остаются у серии
  for (const k of ['repeat', 'repeatDone', 'cal', 'source', 'focusMinutes'] as const) delete copy[k];
  return done(SPLIT, copy);
}

/** Перенести задачи на день to (null — убрать дату; повторяющиеся тогда не трогаются) */
export function planMove(
  tasks: TaskItem[],
  ids: ID[],
  to: string | null,
  today: string,
  now = Date.now(),
  newId: () => ID = uid,
): { tasks: TaskItem[]; undo: MoveUndo } {
  const want = new Set(ids);
  const undo: MoveUndo = [];
  const out: TaskItem[] = [];
  for (const x of tasks) {
    const r = want.has(x.id) ? moveOne(x, to, today, now, newId) : null;
    if (!r) {
      out.push(x);
      continue;
    }
    if (r.step.copy) out.push(r.step.copy);
    out.push(r.next);
    // в записи отмены — своя копия: задача в списке может поменяться
    undo.push(r.step.copy ? { ...r.step, copy: structuredClone(r.step.copy) } : r.step);
  }
  return { tasks: out, undo };
}

/**
 * Отменить перенос. kept — сколько задач оставлено как есть: их успели изменить, выполнить или удалить.
 * gone — id убранных копий (для отметки об удалении).
 */
export function undoMove(tasks: TaskItem[], undo: MoveUndo, now = Date.now()): { tasks: TaskItem[]; restored: number; kept: number; gone: ID[] } {
  const byId = new Map(tasks.map((x) => [x.id, x]));
  const back = new Map<ID, TaskItem>();
  const gone = new Set<ID>();
  let kept = 0;
  for (const s of undo) {
    const cur = byId.get(s.id);
    const copy = s.copy && byId.get(s.copy.id);
    // событие в календаре телефона и черновик ИИ появляются сами — это не правка человека
    const auto = { cal: undefined, aiNoteId: undefined };
    const copySame = !s.copy || (!!copy && same({ ...copy, ...auto }, { ...s.copy, ...auto }));
    if (!cur || !isActive(cur) || !copySame || !same(pick(cur, Object.keys(s.after) as Key[]), s.after)) {
      kept++;
      continue;
    }
    const x: TaskItem = { ...cur, ...structuredClone(s.before), updatedAt: now };
    clean(x);
    if (copy) {
      gone.add(copy.id);
      if (copy.aiNoteId) x.aiNoteId = copy.aiNoteId;
    }
    back.set(s.id, x);
  }
  return { tasks: tasks.filter((x) => !gone.has(x.id)).map((x) => back.get(x.id) ?? x), restored: back.size, kept, gone: [...gone] };
}
