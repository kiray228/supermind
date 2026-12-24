/**
 * План задачи в помидорах («1 из 4»): сколько завершённых сессий фокуса уже было. Чистые функции без хранилища.
 * Прерванная сессия (планета рассыпалась или остановили раньше времени) помидором не считается, минуты её — считаются.
 */
import type { CompletionLog, FocusSession, TaskItem } from './model';

export const POMOS_MAX = 20;

/** Помидор засчитан: время дошло до конца (минута в запас — округление); у старых сессий плана нет — как раньше */
export const fullPomo = (s: FocusSession): boolean => s.kind === 'pomo' && !s.broken && (!s.planned || s.minutes >= s.planned - 1);

/** Сколько помидоров по задаче сделано; у повторяющейся — с прошлого выполнения (каждый повтор считается заново) */
export function pomosDone(task: Pick<TaskItem, 'id' | 'repeat'>, focus: FocusSession[], log: CompletionLog[]): number {
  let since = 0;
  if (task.repeat) for (const l of log) if (l.taskId === task.id && l.at > since) since = l.at;
  let n = 0;
  for (const s of focus) if (s.taskId === task.id && s.start >= since && fullPomo(s)) n++;
  return n;
}

/** Записи «Что успели?» по задаче, свежие сверху */
export const focusNotes = (taskId: string, focus: FocusSession[]): FocusSession[] => focus.filter((s) => s.taskId === taskId && !!s.note).sort((a, b) => b.start - a.start);
