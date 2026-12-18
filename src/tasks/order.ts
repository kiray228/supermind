/**
 * Ручной порядок задач («Вручную»): чистые функции без хранилища.
 * Порядок хранится в TaskItem.order (меньше — выше). Перенос меняет только одну задачу:
 * её order становится серединой между соседями; если места между ними не осталось, перенумеровываются все.
 */
export interface Ordered {
  id: string;
  order: number;
  createdAt?: number;
}

export type Place = 'before' | 'after';

const bySeq = (a: Ordered, b: Ordered) => a.order - b.order || (b.createdAt ?? 0) - (a.createdAt ?? 0) || a.id.localeCompare(b.id);

/** Слишком близко для надёжного деления пополам */
const TIGHT = 1e-6;

/**
 * Новые значения order после переноса задачи movedId перед/после targetId.
 * Возвращает только изменившиеся (id → order); пустой объект — переносить нечего.
 * Закреплённые и выполненные здесь не учитываются: они разводятся при показе, а относительный порядок остаётся.
 */
export function reorderTasks(tasks: Ordered[], movedId: string, targetId: string, place: Place): Record<string, number> {
  if (movedId === targetId) return {};
  const moved = tasks.find((t) => t.id === movedId);
  if (!moved || !tasks.some((t) => t.id === targetId)) return {};
  const seq = tasks.filter((t) => t.id !== movedId).sort(bySeq);
  const ti = seq.findIndex((t) => t.id === targetId);
  const at = place === 'before' ? ti : ti + 1;
  const lo = seq[at - 1];
  const hi = seq[at];
  if (lo && hi && hi.order - lo.order > TIGHT) return { [movedId]: (lo.order + hi.order) / 2 };
  if (!lo && hi) return { [movedId]: hi.order - 1 };
  if (lo && !hi) return { [movedId]: lo.order + 1 };
  // соседи с одинаковым order — перенумеруем всех
  seq.splice(at, 0, moved);
  const out: Record<string, number> = {};
  seq.forEach((t, i) => {
    if (t.order !== i) out[t.id] = i;
  });
  return out;
}

/** Соседняя задача для «Выше»/«Ниже»: ids — показанный порядок группы; нет соседа или он закреплён иначе — null */
export function stepTarget(list: { id: string; pinned?: boolean }[], id: string, dir: 'up' | 'down'): { targetId: string; place: Place } | null {
  const i = list.findIndex((t) => t.id === id);
  const n = list[dir === 'up' ? i - 1 : i + 1];
  if (i < 0 || !n || !!n.pinned !== !!list[i].pinned) return null;
  return { targetId: n.id, place: dir === 'up' ? 'before' : 'after' };
}

/**
 * Первое включение «Вручную»: порядок, который человек видел. Если у задач уже есть ручной порядок
 * (order >= 0 — значения по умолчанию отрицательные), ничего не меняется (пустой объект).
 * sorted — задачи в том порядке, как они показаны сейчас.
 */
export function seedOrder(all: Ordered[], sorted: Ordered[]): Record<string, number> {
  if (all.some((t) => t.order >= 0)) return {};
  const out: Record<string, number> = {};
  sorted.forEach((t, i) => {
    out[t.id] = i;
  });
  return out;
}

/** order для новой задачи: в конец ручного списка */
export function endOrder(all: Ordered[]): number {
  return all.reduce((m, t) => Math.max(m, t.order), -1) + 1;
}
