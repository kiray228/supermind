/**
 * «Разложить по времени»: дела дня без времени — в свободные окна. Чистая логика, запись и «Вернуть» — в bulk.ts.
 *
 * placeDay — предложение: важное раньше, дальше ручной порядок; каждому делу — самое раннее окно, куда оно помещается.
 * planPlaces — то же предложение задачам: у повторяющейся время получает только этот повтор (он становится отдельной
 * задачей, как при переносе на другой день), серия идёт дальше по своему расписанию.
 */
import type { ID } from '../types';
import { uid } from '../utils/tree';
import { advanceRepeatSteps, isActive, pruneSkip, timeOf, type TaskItem } from './model';
import { stepOf, type MoveUndo } from './reschedule';
import { editWhen, type DefaultReminders } from './when';

/** Между делами — передышка, если с ней дело помещается */
export const PLACE_GAP = 5;
/** «Сейчас» округляется вверх до этого шага: 9:52 → 10:00 */
export const PLACE_STEP = 15;

/** Минуты от полуночи */
export interface Span {
  start: number;
  end: number;
}

export interface PlaceTask {
  id: ID;
  minutes: number;
  /** 1 — высокий … 3 — низкий, 0 — нет */
  priority?: number;
  pinned?: boolean;
  order?: number;
}

export interface Placed extends Span {
  id: ID;
}

export interface DayPlan {
  /** по времени начала */
  placed: Placed[];
  /** не поместились, в порядке важности */
  left: ID[];
}

/** С какой минуты раскладывать: сегодня — от «сейчас», в другой день — с его начала */
export const placeFrom = (now: number | null, dayStart: number) => (now == null ? dayStart : Math.ceil(now / PLACE_STEP) * PLACE_STEP);

/** Занятое по порядку, без наложений и того, что вне окна */
function merged(busy: Span[], from: number, end: number): Span[] {
  const out: Span[] = [];
  for (const b of [...busy].filter((x) => x.end > from && x.start < end && x.end > x.start).sort((a, b) => a.start - b.start)) {
    const last = out[out.length - 1];
    if (last && b.start <= last.end) last.end = Math.max(last.end, b.end);
    else out.push({ start: b.start, end: b.end });
  }
  return out;
}

/** Начало самого раннего окна на minutes; до и после занятого — gap */
function firstFit(busy: Span[], minutes: number, from: number, end: number, gap: number): number | null {
  let at = from;
  for (const b of merged(busy, from - gap, end + gap)) {
    if (at + minutes + gap <= b.start) break;
    // начало — на минуте, кратной пяти: 10:50 + 5 → 10:55, а не 10:53
    at = Math.max(at, Math.ceil((b.end + gap) / 5) * 5);
  }
  return at + minutes <= end ? at : null;
}

const rank = (p: number | undefined) => p || 4;

/** Важное раньше: приоритет, закреплённое, ручной порядок */
export const byWeight = (a: PlaceTask, b: PlaceTask) =>
  rank(a.priority) - rank(b.priority) || Number(!!b.pinned) - Number(!!a.pinned) || (a.order ?? 0) - (b.order ?? 0);

/** Разложить дела по окну [from, end] мимо занятого */
export function placeDay(tasks: PlaceTask[], busy: Span[], from: number, end: number): DayPlan {
  const taken = [...busy];
  const placed: Placed[] = [];
  const left: ID[] = [];
  for (const x of [...tasks].sort(byWeight)) {
    const minutes = Math.max(1, Math.round(x.minutes));
    const start = firstFit(taken, minutes, from, end, PLACE_GAP) ?? firstFit(taken, minutes, from, end, 0);
    if (start === null) {
      left.push(x.id);
      continue;
    }
    const span = { start, end: start + minutes };
    taken.push(span);
    placed.push({ id: x.id, ...span });
  }
  return { placed: placed.sort((a, b) => a.start - b.start), left };
}

/** Что записать: дело id (его повтор в день date) — на минуту start; minutes — длительность, нет — не меняется */
export interface Place {
  id: ID;
  date: string;
  start: number;
  minutes?: number;
}

/** Повтор date вынесен отдельной задачей; серия — к следующему дню расписания (или помечает этот день пропущенным) */
function split(x: TaskItem, date: string, now: number, newId: () => ID): { copy: TaskItem; series: TaskItem } | null {
  const series: TaskItem = { ...x, updatedAt: now };
  if (date !== x.date) series.repeat = { ...x.repeat!, skip: [...new Set([...(x.repeat!.skip ?? []), date])].sort() };
  else {
    const adv = advanceRepeatSteps(x, date);
    // последний повтор: серии больше нет — время получает сама задача
    if (!adv) return null;
    series.date = adv.next;
    series.repeatDone = (x.repeatDone ?? 0) + adv.steps;
    series.repeat = pruneSkip(x.repeat!, adv.next);
    series.checklist = x.checklist.map(({ doneAt: _d, ...c }) => ({ ...c, done: false }));
  }
  const copy: TaskItem = { ...structuredClone(x), id: newId(), date, createdAt: now, updatedAt: now };
  copy.checklist = copy.checklist.map(({ doneAt, ...c }) => ({ ...c, id: newId(), ...(date === x.date && doneAt ? { doneAt } : {}), done: date === x.date && c.done }));
  // связь с темой карты, событие календаря и минуты фокуса остаются у серии
  for (const k of ['repeat', 'repeatDone', 'cal', 'source', 'focusMinutes'] as const) delete copy[k];
  return { copy, series };
}

/** Записать предложение: уже получившие время, выполненные и ушедшие с этого дня не трогаются */
export function planPlaces(tasks: TaskItem[], places: Place[], rem: DefaultReminders, now = Date.now(), newId: () => ID = uid): { tasks: TaskItem[]; undo: MoveUndo } {
  const want = new Map(places.map((p) => [p.id, p]));
  const undo: MoveUndo = [];
  const one = (x: TaskItem): TaskItem[] => {
    const p = want.get(x.id);
    if (!p || !isActive(x) || !x.date || x.time) return [x];
    if (x.date !== p.date && (!x.repeat || p.date < x.date)) return [x];
    const parts = x.repeat ? split(x, p.date, now, newId) : null;
    const target = parts?.copy ?? x;
    const patch = { time: timeOf(p.start), ...(p.minutes ? { duration: p.minutes } : {}) };
    const next: TaskItem = { ...target, ...editWhen(target, { ...target, ...patch }, patch, rem), updatedAt: now };
    if (!parts && x.repeat) delete next.repeat;
    undo.push(parts ? stepOf(x, parts.series, next) : stepOf(x, next));
    return parts ? [next, parts.series] : [next];
  };
  return { tasks: tasks.flatMap(one), undo };
}
