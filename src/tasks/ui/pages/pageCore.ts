/** Общее для страниц дока (Важно, Куда, Теги) и тех, кто показывает их значения: подписи, цвета, подсчёт */
import { t } from '../../../i18n/index';
import type { ID } from '../../../types';
import { PRIORITY_META } from '../../../utils/mapTasks';
import { isActive, type Priority, type TaskItem } from '../../model';

/** Ступени важности слева направо: нет → высокая (в задаче 1 — высокий, 3 — низкий) */
export const LEVELS: Priority[] = [0, 3, 2, 1];

/** «Высокая», «Нет» */
export const priorityName = (p: Priority) => [t('Нет'), t('Высокая'), t('Средняя'), t('Низкая')][p];
/** Короткое значение для дока (≤ 7 знаков): «Выс.»; без важности — пусто */
export const priorityShort = (p: Priority) => ['', t('Выс.'), t('Сред.'), t('Низк.')][p];
/** Цвет ступени — как у флажка в строке задачи */
export const priorityColor = (p: Priority): string | undefined => (p ? PRIORITY_META[p].color : undefined);

/** Незакрытые дела по спискам */
export function listCounts(tasks: TaskItem[]): Map<ID, number> {
  const m = new Map<ID, number>();
  for (const x of tasks) if (isActive(x)) m.set(x.listId, (m.get(x.listId) ?? 0) + 1);
  return m;
}

/** «#Новый тег » → «Новый_тег»: так теги пишутся в тексте задачи */
export const cleanTag = (s: string) => s.trim().replace(/^#+/, '').replace(/\s+/g, '_');
