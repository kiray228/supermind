/**
 * Разделы внутри списка («Кухня», «Ванная» в «Ремонте»): чистые функции без хранилища.
 * Раздел лежит в самом списке (TaskList.sections), задача помнит только его id (TaskItem.sectionId).
 * Раздела нет (удалили здесь или на другом устройстве) — задача просто «Без раздела»: она не прячется, а вернули
 * раздел — снова в нём. Старая версия эти поля не показывает, но и не теряет.
 */
import type { ID } from '../types';
import type { TaskItem, TaskList, TaskSection } from './model';
import { reorderTasks, type Place } from './order';

const NONE: TaskSection[] = [];

/** Разделы списка по порядку */
export function sectionsOf(list: Pick<TaskList, 'sections'> | undefined): TaskSection[] {
  if (!list?.sections?.length) return NONE;
  return [...list.sections].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
}

/** Раздел задачи в её списке; нет такого — undefined («Без раздела») */
export function sectionOf(x: Pick<TaskItem, 'sectionId'>, list: Pick<TaskList, 'sections'> | undefined): TaskSection | undefined {
  return x.sectionId ? list?.sections?.find((s) => s.id === x.sectionId) : undefined;
}

/** Задачи списка по разделам: сначала «Без раздела» (section нет), потом разделы — и пустые тоже */
export function bySection(tasks: TaskItem[], list: TaskList | undefined): { section?: TaskSection; tasks: TaskItem[] }[] {
  const all = sectionsOf(list);
  const at = new Map<ID | undefined, TaskItem[]>([[undefined, []], ...all.map((s) => [s.id, []] as [ID, TaskItem[]])]);
  for (const x of tasks) (at.get(x.sectionId) ?? at.get(undefined)!).push(x);
  return [{ tasks: at.get(undefined)! }, ...all.map((s) => ({ section: s, tasks: at.get(s.id)! }))];
}

/** Перенести раздел перед/после другого; прочие разделы не меняются, если между соседями есть место */
export function moveSection(sections: TaskSection[], id: ID, targetId: ID, place: Place): TaskSection[] {
  const order = reorderTasks(sections, id, targetId, place);
  return sections.map((s) => (order[s.id] === undefined ? s : { ...s, order: order[s.id] }));
}

/** Порядок нового раздела — в конец */
export const nextOrder = (sections: TaskSection[] | undefined) => (sections ?? []).reduce((m, s) => Math.max(m, s.order), -1) + 1;
