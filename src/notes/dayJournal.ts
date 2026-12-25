/**
 * Запись дня — одна на приложение: «Как прошёл день» в «Привычках» и «Итоги дня» в заметке дня правят один и тот же
 * PlannerDay.journal. То, что раньше писали под «Итогами дня» в самой заметке, остаётся в ней нетронутым.
 */
import type { PlannerDay } from '../types';
import { loadPlannerData } from '../journal/data';
import { loadPlanner, savePlanner } from '../store/db';
import { type Block, newBlock } from './model';
import { DAILY_OLD, DAILY_SECTIONS, insertIntoSection } from './dailyCore';

export const readDayJournal = async (ymd: string): Promise<string> => (await loadPlannerData()).days[ymd]?.journal ?? '';

let chain: Promise<unknown> = Promise.resolve();
/** Изменить запись дня на свежих данных; записи — по очереди. false — менять нечего */
export function editDayJournal(ymd: string, fn: (text: string) => string): Promise<boolean> {
  const run = async () => {
    const p = await loadPlanner();
    const day: PlannerDay = p.days?.[ymd] ?? { journal: '', tasks: [] };
    const next = fn(day.journal ?? '');
    if (next === (day.journal ?? '')) return false;
    await savePlanner({ ...p, days: { ...p.days, [ymd]: { ...day, journal: next } } });
    if (typeof window !== 'undefined') window.dispatchEvent(new Event('sm-planner-changed'));
    return true;
  };
  const p = chain.then(run, run);
  chain = p.catch(() => undefined);
  return p;
}

/** Дописать строку в конец записи дня */
export const addToDayJournal = (ymd: string, line: string) => editDayJournal(ymd, (x) => (x.trim() ? `${x.replace(/\s+$/, '')}\n${line}` : line));

/** Убрать дописанную строку («Отменить»); её уже поправили — не трогать */
export const dropFromDayJournal = (ymd: string, line: string) =>
  editDayJournal(ymd, (x) => {
    const lines = x.split('\n');
    const i = lines.lastIndexOf(line);
    return i < 0 ? x : [...lines.slice(0, i), ...lines.slice(i + 1)].join('\n');
  });

/** Текст заметки дня вместе с записью дня — для экспорта, печати и «Поделиться» */
export async function blocksWithJournal(blocks: Block[], ymd: string | undefined): Promise<Block[]> {
  const text = ymd ? (await readDayJournal(ymd).catch(() => '')).trim() : '';
  if (!text) return blocks;
  return insertIntoSection(blocks, DAILY_SECTIONS.results, text.split('\n').filter((x) => x.trim()).map((x) => newBlock('p', { text: x })), DAILY_OLD.results);
}
