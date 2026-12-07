/** Открыть «Задачи» сразу на умном списке (например, «Без даты»): работает и если раздел уже открыт */
import type { SmartId } from '../tasks/model';
import { useApp } from '../store/appStore';

export const TASKS_SMART_EVENT = 'sm-tasks-smart';

export function openTasksSmart(id: SmartId) {
  try {
    localStorage.setItem('sm-tasks-sel', JSON.stringify({ k: 'smart', id }));
  } catch {
    /* хранилище недоступно */
  }
  window.dispatchEvent(new CustomEvent(TASKS_SMART_EVENT, { detail: id }));
  useApp.getState().go('tasks');
}
