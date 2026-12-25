/**
 * «В этот день»: что было в тот же месяц и число год, два и больше лет назад — настроение, запись дня,
 * заметка дня, другие заметки, сделанные задачи, привычки; ближе года — что человек написал месяц и неделю назад.
 * Чистые функции; данные собирает data.ts.
 */
import type { Habit, PlannerData } from '../types';
import { doneOn } from '../habits/model';
import { dayNoteOf } from '../habits/dayNotes';

/** Сделанная задача: id, название, когда отметили (мс) */
export interface DoneTask {
  id: string;
  title: string;
  at: number;
}

/** Обычная заметка, написанная в какой-то день */
export interface WrittenNote {
  id: string;
  title: string;
  /** начало текста */
  text: string;
}

export interface OnThisDaySource {
  days: PlannerData['days'];
  habits?: Habit[];
  /** сделанные задачи за всё время */
  done?: DoneTask[];
  /** заметка дня (её текст без шаблона): YYYY-MM-DD → текст */
  notes?: Record<string, string>;
  /** обычные заметки по дню создания */
  written?: Record<string, WrittenNote[]>;
  /** сколько задач сделано в дни, чьи записи уже вытеснены из журнала: YYYY-MM-DD → число */
  archive?: Record<string, number>;
}

export interface YearAgo {
  /** сколько лет назад; 0 — ближе года (near) */
  years: number;
  near?: 'week' | 'month';
  /** тот же день тогда, YYYY-MM-DD */
  ymd: string;
  mood?: string;
  /** запись дня целиком (без лишних пробелов по краям) */
  journal: string;
  note?: string;
  /** обычные заметки этого дня */
  written?: WrittenNote[];
  taskCount: number;
  /** первые названия сделанных задач */
  tasks: string[];
  habitCount: number;
  /** что повлияло на настроение — метки дня (factors.ts) */
  factors?: string[];
  /** записи к отметкам привычек: «🏋️ Тренировка — 40 кг» */
  habitNotes?: { name: string; icon?: string; text: string }[];
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Тот же месяц и число n лет назад; null, если такого дня не было (29 февраля не в високосный год) или дата неверна */
export function sameDayYearsAgo(ymd: string, years: number): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!m) return null;
  const y = Number(m[1]) - years;
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (y < 1900) return null;
  const date = new Date(y, mo - 1, d);
  if (date.getFullYear() !== y || date.getMonth() !== mo - 1 || date.getDate() !== d) return null;
  return `${y}-${pad(mo)}-${pad(d)}`;
}

/** День по метке времени (местное время) */
export function ymdOfMs(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Короткий отрывок: пробелы сжаты, обрезано по слову, в конце «…» */
export function snippet(text: string | undefined, max = 90): string {
  const s = (text ?? '').replace(/\s+/g, ' ').trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  const sp = cut.lastIndexOf(' ');
  return (sp > max * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s,.;:—-]+$/, '') + '…';
}

/** Сколько привычек отмечено в день: по списку привычек (удалённые не считаются), без списка — по отметкам дня */
export function habitsDone(day: PlannerData['days'][string] | undefined, ymd: string, days: PlannerData['days'], habits?: Habit[]): number {
  if (!day) return 0;
  if (!habits) return new Set(day.habits ?? []).size;
  return habits.filter((h) => !h.deleted && doneOn(days, h, ymd)).length;
}

/** Записи к отметкам привычек за день (удалённых привычек нет) */
export function habitNotesOf(day: PlannerData['days'][string] | undefined, habits?: Habit[]): { name: string; icon?: string; text: string }[] {
  if (!day?.habitNotes || !habits) return [];
  return habits.flatMap((h) => {
    const text = h.deleted ? '' : dayNoteOf(day, h.id);
    return text ? [{ name: h.name, ...(h.icon ? { icon: h.icon } : {}), text }] : [];
  });
}

/** Сделанные задачи по дням (один id — одна запись в день) */
export function doneByDay(done: DoneTask[] | undefined): Map<string, DoneTask[]> {
  const out = new Map<string, DoneTask[]>();
  const seen = new Set<string>();
  for (const x of [...(done ?? [])].sort((a, b) => a.at - b.at)) {
    if (!x.title.trim()) continue;
    const ymd = ymdOfMs(x.at);
    const key = `${ymd}|${x.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    (out.get(ymd) ?? out.set(ymd, []).get(ymd)!).push(x);
  }
  return out;
}

/** Всё, что было в этот день в прошлые годы; годы, где ничего нет, пропускаются. Порядок — от ближнего года к дальнему */
export function onThisDay(src: OnThisDaySource, ymd: string, maxYears = 40, doneMap = doneByDay(src.done)): YearAgo[] {
  const out: YearAgo[] = [];
  for (let n = 1; n <= maxYears; n++) {
    const day = sameDayYearsAgo(ymd, n);
    const e = day && dayRecord(src, day, doneMap);
    if (e) out.push({ years: n, ...e });
  }
  return out;
}

/** Всё, что было в один день; null — ничего */
function dayRecord(src: OnThisDaySource, day: string, doneMap: Map<string, DoneTask[]>): Omit<YearAgo, 'years'> | null {
  const d = src.days[day];
  const mood = d?.mood?.trim() || undefined;
  const journal = (d?.journal ?? '').trim();
  const note = (src.notes?.[day] ?? '').trim() || undefined;
  const written = src.written?.[day]?.length ? src.written[day] : undefined;
  const done = doneMap.get(day) ?? [];
  const habitCount = habitsDone(d, day, src.days, src.habits);
  const taskCount = done.length || src.archive?.[day] || 0;
  const habitNotes = habitNotesOf(d, src.habits);
  const factors = d?.factors?.length ? d.factors : undefined;
  if (!mood && !journal && !note && !written && !taskCount && !habitCount && !habitNotes.length) return null;
  return {
    ymd: day,
    mood,
    journal,
    note,
    ...(written ? { written } : {}),
    taskCount,
    tasks: done.slice(0, 3).map((x) => x.title.trim()),
    habitCount,
    ...(factors ? { factors } : {}),
    ...(habitNotes.length ? { habitNotes } : {}),
  };
}

/** То же число месяц назад; null — такого дня не было (31-е) */
export function sameDayMonthAgo(ymd: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 2, Number(m[3]));
  return d.getDate() === Number(m[3]) ? ymdOfMs(d.getTime()) : null;
}

/** Неделю назад */
export function weekAgo(ymd: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  return m && ymdOfMs(new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]) - 7).getTime());
}

/** Месяц и неделю назад — только дни, где человек что-то написал: сделанные задачи недельной давности и так помнятся */
export function lately(src: OnThisDaySource, ymd: string, doneMap = doneByDay(src.done)): YearAgo[] {
  const out: YearAgo[] = [];
  for (const near of ['month', 'week'] as const) {
    const day = near === 'month' ? sameDayMonthAgo(ymd) : weekAgo(ymd);
    const e = day && dayRecord(src, day, doneMap);
    if (e && (e.journal || e.note || e.written)) out.push({ years: 0, near, ...e });
  }
  return out;
}

/** Что показать на «Сегодня» одной карточкой: ближайший из прошлых годов, а без них — месяц, затем неделю назад */
export const agoForToday = (list: YearAgo[]): YearAgo | undefined => list.find((e) => !e.near) ?? list.find((e) => e.near === 'month') ?? list[0];

/** Заметка, которую карточка показывает целиком: запись дня и заметка дня главнее */
export const soleNote = (e: YearAgo): WrittenNote | undefined => (e.journal || e.note ? undefined : e.written?.[0]);

/** Блок заметки: нужны только тип и текст */
export interface NoteBlockLike {
  type: string;
  text?: string;
}

/**
 * Что человек написал в заметке дня: текст разделов, кроме «Задач на день» и строки-заглушки над ними
 * (день недели и «прошлая запись»). skip — названия разделов, которые не читаем (в нижнем регистре).
 */
export function dailyNoteText(blocks: NoteBlockLike[], skip: string[]): string {
  const out: string[] = [];
  let inSkipped = true; // до первого заголовка — строка дня недели
  for (const b of blocks) {
    if (/^h[1-3]$/.test(b.type)) {
      inSkipped = skip.includes((b.text ?? '').trim().toLowerCase());
      continue;
    }
    if (inSkipped || !['p', 'bullet', 'number', 'quote', 'callout', 'todo'].includes(b.type)) continue;
    const s = (b.text ?? '').trim();
    if (s) out.push(s);
  }
  return out.join(' ');
}
