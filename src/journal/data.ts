/**
 * Данные для «В этот день» и «Года в пикселях»: настроение и запись дня, заметка дня, сделанные задачи.
 * Читает хранилище (ежедневник — напрямую, без записи), сборка и подсчёт — в onThisDay.ts и pixels.ts.
 */
import type { PlannerData } from '../types';
import { get } from '../store/kv';
import { DAILY_OLD, DAILY_SECTIONS } from '../notes/dailyCore';
import { dailyNoteText, doneByDay, onThisDay, sameDayYearsAgo, type DoneTask, type YearAgo } from './yearsAgo';

export async function loadPlannerData(): Promise<PlannerData> {
  const p = await get<PlannerData>('planner');
  return { days: p?.days ?? {}, habits: p?.habits ?? [] };
}

/** Сделанные задачи: выполненные и записи журнала (повторяющиеся задачи) */
async function doneTasks(): Promise<{ done: DoneTask[]; archive: Record<string, number> }> {
  try {
    const { ensureTasks } = await import('../tasks/store');
    const d = await ensureTasks();
    const done: DoneTask[] = [];
    for (const x of d.tasks) if (x.done && x.completedAt && !x.deleted && !x.wontDo) done.push({ id: x.id, title: x.title, at: x.completedAt });
    for (const l of d.log) done.push({ id: l.taskId, title: l.title, at: l.at });
    const archive: Record<string, number> = {};
    for (const [ymd, v] of Object.entries(d.logArchive ?? {})) archive[ymd] = v.n;
    return { done, archive };
  } catch {
    return { done: [], archive: {} };
  }
}

/** Тексты заметок дня за нужные дни */
async function dailyTexts(ymds: string[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  try {
    const [{ ensureNotes, loadNoteBody }, { dailyNotes }] = await Promise.all([import('../notes/store'), import('../notes/daily')]);
    await ensureNotes();
    const map = dailyNotes();
    const skip = [DAILY_SECTIONS.tasks, ...(DAILY_OLD.tasks ?? [])].map((s) => s.trim().toLowerCase());
    for (const ymd of ymds) {
      const id = map.get(ymd);
      if (!id) continue;
      const text = dailyNoteText((await loadNoteBody(id)).blocks, skip);
      if (text) out[ymd] = text;
    }
  } catch {
    /* заметок нет — остальное покажем */
  }
  return out;
}

/** Что было в этот день в прошлые годы (ymd — «сегодня» или другой день) */
export async function loadOnThisDay(ymd: string): Promise<YearAgo[]> {
  const [planner, tasks] = await Promise.all([loadPlannerData(), doneTasks()]);
  const days: string[] = [];
  for (let n = 1; n <= 40; n++) {
    const d = sameDayYearsAgo(ymd, n);
    if (d) days.push(d);
  }
  const notes = await dailyTexts(days);
  return onThisDay({ days: planner.days, habits: planner.habits, done: tasks.done, archive: tasks.archive, notes }, ymd, 40, doneByDay(tasks.done));
}
