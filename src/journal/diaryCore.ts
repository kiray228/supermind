/**
 * Дневник целиком → блоки документа для PDF: месяц, день, настроение, запись дня и заметка дня.
 * Чистые функции, tests/diaryExport.test.ts. Собирает данные и сохраняет файл diaryExport.ts
 */
import type { PlannerDay } from '../types';
import { t } from '../i18n/index';
import { monthYear } from '../i18n/dates';
import { type Block, newBlock } from '../notes/model';
import { DAILY_OLD, DAILY_SECTIONS, dailyTitle, weekdayOf } from '../notes/dailyCore';
import { factorOf, factorsOf } from './factors';
import { moodName } from './moods';

export type DiaryPeriod = 'month' | 'all' | `${number}`;

/** Границы периода включительно; месяц — текущий, год — календарный */
export function periodRange(p: DiaryPeriod, today: string): { from: string; to: string } {
  if (p === 'month') return { from: `${today.slice(0, 7)}-01`, to: today };
  if (p === 'all') return { from: '0000-01-01', to: '9999-12-31' };
  return { from: `${p}-01-01`, to: `${p}-12-31` };
}

const low = (s: string | undefined) => (s ?? '').trim().toLowerCase();
const TASKS = [DAILY_SECTIONS.tasks, ...(DAILY_OLD.tasks ?? [])].map(low);
/** Заголовки шаблона: в дневнике они повторялись бы у каждого дня */
const PLAIN = [DAILY_SECTIONS.thoughts, DAILY_SECTIONS.results, ...(DAILY_OLD.thoughts ?? []), ...(DAILY_OLD.results ?? [])].map(low);
const isHead = (b: Block) => /^h[1-3]$/.test(b.type);
const isEmpty = (b: Block) => !['divider', 'image', 'audio'].includes(b.type) && !(b.text ?? '').trim();

/** Что человек написал в заметке дня: без списка задач, строки дня недели, заголовков шаблона и пустых строк */
export function ownBlocks(blocks: readonly Block[], ymd: string): Block[] {
  const out: Block[] = [];
  let skip = false;
  let head = false;
  blocks.forEach((b, i) => {
    if (isHead(b)) {
      head = true;
      skip = TASKS.includes(low(b.text));
      // свои заголовки — мельче заголовка дня
      if (!skip && low(b.text) && !PLAIN.includes(low(b.text))) out.push({ ...b, type: 'h3' });
      return;
    }
    if (skip || isEmpty(b) || (i === 0 && !head && b.type === 'p' && low(b.text).startsWith(low(weekdayOf(ymd))))) return;
    out.push(b);
  });
  // заголовок, под которым ничего не осталось
  return out.filter((b, i) => b.type !== 'h3' || (!!out[i + 1] && out[i + 1].type !== 'h3'));
}

/** «🙂 Хорошо · Спорт, Сон» */
export function moodLine(day: PlannerDay | undefined): string {
  const name = moodName(day?.mood);
  const why = factorsOf(day)
    .map((x) => factorOf(x)?.name)
    .filter(Boolean)
    .join(', ');
  return [day?.mood ? [day.mood, name].filter(Boolean).join(' ') : '', why].filter(Boolean).join(' · ');
}

/** Есть ли что печатать за этот день (кроме заметки дня) */
export const hasEntry = (day: PlannerDay | undefined) => !!day && (!!day.journal?.trim() || !!moodLine(day));

/** Дни по порядку → документ. notes — свои блоки заметок дня (ownBlocks) */
export function diaryBlocks(days: Record<string, PlannerDay>, notes: ReadonlyMap<string, Block[]>, from: string, to: string): Block[] {
  const ymds = [...new Set([...Object.keys(days).filter((d) => hasEntry(days[d])), ...[...notes].filter(([, b]) => b.length).map(([d]) => d)])]
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= from && d <= to)
    .sort();
  const out: Block[] = [];
  let month = '';
  for (const ymd of ymds) {
    if (ymd.slice(0, 7) !== month) {
      month = ymd.slice(0, 7);
      out.push(newBlock('h1', { text: monthTitle(month) }));
    }
    out.push(newBlock('h2', { text: `${dailyTitle(ymd)}, ${weekdayOf(ymd).toLowerCase()}` }));
    const mood = moodLine(days[ymd]);
    if (mood) out.push(newBlock('p', { text: mood }));
    for (const line of (days[ymd]?.journal ?? '').split('\n')) if (line.trim()) out.push(newBlock('p', { text: line.trim() }));
    out.push(...(notes.get(ymd) ?? []));
  }
  return out;
}

const MONTHS = [t('Январь'), t('Февраль'), t('Март'), t('Апрель'), t('Май'), t('Июнь'), t('Июль'), t('Август'), t('Сентябрь'), t('Октябрь'), t('Ноябрь'), t('Декабрь')];
export const monthTitle = (ym: string) => {
  const [y, m] = ym.split('-').map(Number);
  return monthYear(new Date(y, m - 1, 1), MONTHS[m - 1]);
};

/** Годы, за которые в дневнике что-то есть, свежие — первыми */
export function diaryYears(days: Record<string, PlannerDay>, noteDays: Iterable<string>): number[] {
  const out = new Set<number>();
  for (const d of [...Object.keys(days).filter((x) => hasEntry(days[x])), ...noteDays]) {
    const y = Number(d.slice(0, 4));
    if (y > 1900) out.add(y);
  }
  return [...out].sort((a, b) => b - a);
}
