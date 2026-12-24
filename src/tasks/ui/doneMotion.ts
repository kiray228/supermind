/**
 * Отметка «Выполнено»: сначала рисуется галочка, потом меняются данные. Список перерисовывается сразу,
 * исчезнувшая строка и соседи догоняют общим движением списков (ui/motion/listMove.ts).
 * «Отменить» посреди движения возвращает строку с того места, где она сейчас видна.
 */
import type { RefObject } from 'react';
import { moveAround } from '../../ui/motion/listMove';
import { getTask, toggleDone } from '../store';
import { createDoneQueue } from './doneQueue';

/** галочка рисуется и видна до изменения списка, мс */
const CHECK_MS = 240;

/** Строки задач на экране */
const rows = new Map<string, Set<RefObject<HTMLElement | null>>>();

export function registerRow(id: string, ref: RefObject<HTMLElement | null>) {
  const set = rows.get(id) ?? new Set<RefObject<HTMLElement | null>>();
  rows.set(id, set.add(ref));
  return () => {
    set.delete(ref);
    if (!set.size && rows.get(id) === set) rows.delete(id);
  };
}

/** Видимая строка задачи: сюда летит перетащенная */
export const rowsOf = (id: string) => [...(rows.get(id) ?? [])].map((r) => r.current).filter((el) => !!el?.isConnected && !!el.offsetHeight) as HTMLElement[];

// звук выполнения играет при касании (TaskRow), а не через долю секунды, когда меняются данные
export const doneQueue = createDoneQueue({ get: getTask, mark: (id) => toggleDone(id, true), hold: CHECK_MS, around: (id, apply) => moveAround(rowsOf(id), apply) });

if (typeof window !== 'undefined') {
  // сворачивают или закрывают — записать раньше общего сохранения (App.tsx), поэтому capture
  window.addEventListener('pagehide', () => doneQueue.flush(), true);
  window.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && doneQueue.flush(), true);
}
