/**
 * Свои фильтры задач. Чистая логика: что подходит, «кроме», период, длительность, что подставить новой задаче.
 * Поля «кроме», период, длительность, вид и «на Сегодня» необязательные: старая версия показывает фильтр без них
 * (для периода в when лежит ближайшее, что она знает) и хранит их как есть.
 */
import { addDaysYmd } from '../utils/mapTasks';
import { knownMinutes, matchesWhen, type TaskFilter, type TaskItem } from './model';

/** Период фильтра: next — просроченные и ближайшие n дней (как «Ближайшие 7 дней»), past — сегодня и n−1 день до него */
export type DaysFilter = NonNullable<TaskFilter['days']>;

export const DAYS_MAX = 365;

function inDays(x: TaskItem, d: DaysFilter, today: string): boolean {
  if (!x.date) return false;
  if (d.dir === 'next') return x.date <= addDaysYmd(today, d.n - 1);
  return x.date <= today && x.date >= addDaysYmd(today, 1 - d.n);
}

export function applyFilter(x: TaskItem, f: TaskFilter, today: string): boolean {
  if (f.lists?.length && !f.lists.includes(x.listId)) return false;
  if (f.notLists?.includes(x.listId)) return false;
  if (f.tags?.length && !f.tags.some((g) => x.tags.includes(g))) return false;
  if (f.notTags?.some((g) => x.tags.includes(g))) return false;
  if (f.priorities?.length && !f.priorities.includes(x.priority)) return false;
  if (f.notPriorities?.includes(x.priority)) return false;
  if (f.days ? !inDays(x, f.days, today) : f.when && !matchesWhen(x, f.when, today)) return false;
  if (f.maxMinutes && !((knownMinutes(x) ?? Infinity) <= f.maxMinutes)) return false;
  if (f.query && !(x.title + ' ' + (x.notes ?? '')).toLowerCase().includes(f.query.toLowerCase())) return false;
  return true;
}

export type Pick3 = 'yes' | 'no' | undefined;

/** Состояние чипа: выбран, «кроме», не участвует */
export const pickOf = <T>(yes: T[] | undefined, no: T[] | undefined, v: T): Pick3 => (yes?.includes(v) ? 'yes' : no?.includes(v) ? 'no' : undefined);

/** Касание чипа по кругу: выбрать → «кроме» → убрать. Пустых массивов не оставляем */
export function nextPick<T>(yes: T[] | undefined, no: T[] | undefined, v: T): { yes?: T[]; no?: T[] } {
  const was = pickOf(yes, no, v);
  const without = (a: T[] | undefined) => (a ?? []).filter((x) => x !== v);
  const y = was === undefined ? [...without(yes), v] : without(yes);
  const n = was === 'yes' ? [...without(no), v] : without(no);
  return { yes: y.length ? y : undefined, no: n.length ? n : undefined };
}

/** Период для старой версии приложения: ближайшее, что она умеет */
export const oldWhen = (d: DaysFilter): TaskFilter['when'] => (d.dir === 'next' ? (d.n === 1 ? 'today' : d.n <= 7 ? 'week' : 'hasdate') : 'hasdate');

/** Новая задача, добавленная прямо в фильтре, должна в нём и остаться: то, что фильтр задаёт однозначно */
export function filterPreset(f: TaskFilter, today: string): Partial<TaskItem> {
  const p: Partial<TaskItem> = {};
  if (f.lists?.length === 1) p.listId = f.lists[0];
  if (f.tags?.length === 1) p.tags = [f.tags[0]];
  if (f.priorities?.length === 1 && f.priorities[0]) p.priority = f.priorities[0] as TaskItem['priority'];
  if (f.days || f.when === 'today' || f.when === 'week' || f.when === 'hasdate') p.date = today;
  else if (f.when === 'tomorrow') p.date = addDaysYmd(today, 1);
  return p;
}

/** Список или тег исчез (to — переименован): в фильтрах его больше нет */
export function dropFromFilter(f: TaskFilter, what: 'list' | 'tag', from: string, to?: string): TaskFilter {
  const fix = (a: string[] | undefined) => {
    if (!a?.includes(from)) return a;
    const out = to === undefined ? a.filter((x) => x !== from) : [...new Set(a.map((x) => (x === from ? to : x)))];
    return out;
  };
  const next = what === 'list' ? { ...f, lists: fix(f.lists), notLists: fix(f.notLists) } : { ...f, tags: fix(f.tags), notTags: fix(f.notTags) };
  for (const k of Object.keys(next) as (keyof TaskFilter)[]) if (next[k] === undefined) delete next[k];
  return next;
}
