/**
 * Что человек поменял в окне «Когда» — чистая логика для массовой правки (WhenSheet → BulkBar → planBulkWhen).
 * Подстроившееся само (напоминания по умолчанию при новой дате или времени, день от времени или повтора) правкой
 * не считается: иначе у всех выбранных задач затёрлись бы их собственные значения.
 */
import type { BulkWhen } from '../../bulkWhen';
import { WHEN_KEYS, type When, type WhenDraft, type WhenFields } from '../../when';

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * Что человек поменял этим касанием. Подстроившееся само не считается: напоминания по умолчанию при новой дате
 * или времени, день, поставленный временем или повтором.
 */
export function touched(prev: WhenDraft, next: WhenDraft): (keyof When)[] {
  const diff = WHEN_KEYS.filter((k) => !same(prev[k], next[k]));
  if (!diff.length) return [];
  const out = new Set<keyof When>();
  // «Без даты» снимает всё — для нескольких задач это и есть правка всех полей.
  // Но день, который дал только что выбранный и снятый повтор, уходит вместе с ним — это правка одного повтора
  const byRepeat = diff.includes('repeat') && !prev.chosen;
  if (prev.date && !next.date && !byRepeat) return [...WHEN_KEYS];
  if (next.chosen !== prev.chosen && next.chosen) out.add('date');
  const clock = diff.includes('time') || diff.includes('duration');
  if (clock) for (const k of ['time', 'duration'] as const) if (diff.includes(k)) out.add(k);
  if (diff.includes('repeat')) out.add('repeat');
  // напоминания и будильник — только когда меняли их самих (а не день и не время)
  if (!out.has('date') && !clock && !diff.includes('date'))
    for (const k of ['reminders', 'alarm'] as const) if (diff.includes(k)) out.add(k);
  return [...out];
}

/** Правка для нескольких задач — только то, что человек поменял в окне (остальное у каждой задачи своё) */
export function bulkChange(next: WhenFields, changed: (keyof When)[]): BulkWhen {
  const ch: BulkWhen = {};
  for (const k of changed) {
    if (k === 'date') ch.date = next.date ?? null;
    else if (k === 'time') ch.time = next.time ?? null;
    else if (k === 'duration') ch.duration = next.duration ?? null;
    else if (k === 'repeat') ch.repeat = next.repeat ?? null;
    else if (k === 'alarm') ch.alarm = !!next.alarm;
    // числа напоминаний значат разное у задач со временем и на весь день
    else if (k === 'reminders') ch.reminders = next.time || ch.time ? { timed: next.reminders } : { allDay: next.reminders };
  }
  return ch;
}
