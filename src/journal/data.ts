/**
 * Данные для «В этот день» и «Года в пикселях»: настроение и запись дня, заметка дня, сделанные задачи.
 * Читает хранилище (ежедневник — напрямую, без записи), сборка и подсчёт — в onThisDay.ts и pixels.ts.
 */
import type { PlannerData } from '../types';
import { get } from '../store/kv';
import { DAILY_OLD, DAILY_SECTIONS } from '../notes/dailyCore';
import { dailyNoteText, doneByDay, lately, onThisDay, sameDayMonthAgo, sameDayYearsAgo, snippet, weekAgo, type DoneTask, type WrittenNote, type YearAgo, ymdOfMs } from './yearsAgo';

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
    for (const x of d.tasks) if (x.done && x.completedAt && !x.deleted && !x.wontDo && !x.doneBy) done.push({ id: x.id, title: x.title, at: x.completedAt });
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
    const list = (await ensureNotes()).notes;
    const map = dailyNotes();
    const skip = [DAILY_SECTIONS.tasks, ...(DAILY_OLD.tasks ?? [])].map((s) => s.trim().toLowerCase());
    for (const ymd of ymds) {
      const id = map.get(ymd);
      if (!id || list.some((n) => n.id === id && n.locked)) continue;
      const text = dailyNoteText((await loadNoteBody(id)).blocks, skip);
      if (text) out[ymd] = text;
    }
  } catch {
    /* заметок нет — остальное покажем */
  }
  return out;
}

/** Обычные заметки, созданные в нужные дни: без корзины, шаблонов, конспектов ИИ и закрытых замком. Самые большие — первыми */
async function writtenOn(ymds: string[]): Promise<Record<string, WrittenNote[]>> {
  const out: Record<string, WrittenNote[]> = {};
  try {
    const [{ ensureNotes }, { isTemplateNote, templateFolderIds }] = await Promise.all([import('../notes/store'), import('../notes/templates')]);
    const d = await ensureNotes();
    const want = new Set(ymds);
    const tpl = templateFolderIds(d);
    for (const n of d.notes.slice().sort((a, b) => (b.wordCount ?? 0) - (a.wordCount ?? 0))) {
      if (n.trashed || n.locked || n.day || n.digest || isTemplateNote(n, tpl)) continue;
      const ymd = ymdOfMs(n.createdAt);
      if (!want.has(ymd) || (!n.title.trim() && !n.preview.trim())) continue;
      const list = (out[ymd] ??= []);
      if (list.length < 5) list.push({ id: n.id, title: n.title.trim(), text: snippet(n.preview, 160) });
    }
  } catch {
    /* заметок нет — остальное покажем */
  }
  return out;
}

/** Что было в этот день: месяц и неделю назад и в прошлые годы (ymd — «сегодня» или другой день) */
export async function loadOnThisDay(ymd: string): Promise<YearAgo[]> {
  const [planner, tasks] = await Promise.all([loadPlannerData(), doneTasks()]);
  const days: string[] = [];
  for (let n = 1; n <= 40; n++) {
    const d = sameDayYearsAgo(ymd, n);
    if (d) days.push(d);
  }
  for (const d of [sameDayMonthAgo(ymd), weekAgo(ymd)]) if (d) days.push(d);
  const [notes, written] = await Promise.all([dailyTexts(days), writtenOn(days)]);
  const src = { days: planner.days, habits: planner.habits, done: tasks.done, archive: tasks.archive, notes, written };
  const doneMap = doneByDay(tasks.done);
  // от ближнего к дальнему
  return [...lately(src, ymd, doneMap).reverse(), ...onThisDay(src, ymd, 40, doneMap)];
}
