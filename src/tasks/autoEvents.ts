/**
 * События, которые ведёт само приложение: «Режим сна» (отбой и подъём).
 * Это обычные повторяющиеся события — напоминания, будильник, календарь и синхронизация у них уже есть;
 * поле auto говорит, чьё событие, по нему их находят, меняют и убирают вместе.
 */
import { addTask, mutateTasks, tasksData, trashTask, updateTask } from './store';
import type { TaskItem } from './model';

export type AutoRole = NonNullable<TaskItem['auto']>;

/** Действующие события роли (не в корзине), по порядку даты */
export const autoEvents = (role: AutoRole, tasks: TaskItem[] = tasksData()?.tasks ?? []): TaskItem[] =>
  tasks.filter((x) => x.auto === role && !x.deleted).sort((a, b) => (a.date ?? '').localeCompare(b.date ?? '') || a.createdAt - b.createdAt);

/**
 * Привести события роли к списку want: лишние — в корзину, существующие — поправить, недостающие — создать.
 * Название и список, которые человек поменял сам, остаются: title из want — только для новых.
 */
export function setAutoEvents(role: AutoRole, want: Partial<TaskItem>[]) {
  const have = autoEvents(role);
  want.forEach((w, i) => {
    const old = have[i];
    if (!old) return void addTask({ ...w, kind: 'event', auto: role });
    const { title: _title, ...rest } = w;
    updateTask(old.id, { duration: undefined, alarm: undefined, notes: undefined, ...rest });
  });
  for (const x of have.slice(want.length)) trashTask(x.id);
}

/** Убрать события ролей; возвращает, как вернуть всё назад */
export function dropAutoEvents(roles: AutoRole[]): () => void {
  const ids = new Set(roles.flatMap((r) => autoEvents(r).map((x) => x.id)));
  const now = Date.now();
  mutateTasks((d) => {
    for (const x of d.tasks) if (ids.has(x.id)) Object.assign(x, { deleted: now, updatedAt: now });
  });
  return () =>
    mutateTasks((d) => {
      for (const x of d.tasks) if (ids.has(x.id)) (delete x.deleted, (x.updatedAt = Date.now()));
    });
}
