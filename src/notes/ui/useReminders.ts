/** Подписи напоминаний заметок: id → «Завтра, 9:00». Прошедшие не показываются (в календаре событие остаётся) */
import { useEffect, useMemo } from 'react';
import type { ID } from '../../types';
import { pad2, whenLabel } from '../../tasks/model';
import { ensureTasks, useTasks } from '../../tasks/store';
import { todayYmd } from '../../utils/mapTasks';
import { reminderPast, remindersByNote } from '../taskLinkCore';

export function useReminderLabels(): Map<ID, string> {
  const tasks = useTasks((s) => s.data?.tasks);
  useEffect(() => void ensureTasks().catch(() => undefined), []);
  return useMemo(() => {
    const now = new Date();
    const hm = `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
    const out = new Map<ID, string>();
    for (const [id, x] of remindersByNote(tasks)) if (!reminderPast(x, todayYmd(), hm)) out.set(id, whenLabel(x));
    return out;
  }, [tasks]);
}
