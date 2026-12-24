/** Открыть «Задачи» сразу на нужном месте (умный список «Без даты», свой фильтр): работает и если раздел уже открыт */
import type { SmartId } from '../tasks/model';
import { useApp } from '../store/appStore';

/** Выбранное в разделе «Задачи» */
export type TasksSel = { k: 'smart'; id: SmartId } | { k: 'list'; id: string } | { k: 'tag'; id: string } | { k: 'filter'; id: string } | { k: 'matrix' };

export const TASKS_SEL_EVENT = 'sm-tasks-sel';

export function openTasksAt(sel: TasksSel) {
  try {
    localStorage.setItem('sm-tasks-sel', JSON.stringify(sel));
  } catch {
    /* хранилище недоступно */
  }
  window.dispatchEvent(new CustomEvent(TASKS_SEL_EVENT, { detail: sel }));
  useApp.getState().go('tasks');
}

export const openTasksSmart = (id: SmartId) => openTasksAt({ k: 'smart', id });
