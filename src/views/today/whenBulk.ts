/** Ответ окна «Когда» → правка нескольких задач (bulkWhen): только то, что человек менял сам — остальное у каждой задачи своё */
import type { BulkWhen } from '../../tasks/bulkWhen';
import type { When, WhenFields } from '../../tasks/when';

export function bulkOf(next: WhenFields, changed: (keyof When)[]): BulkWhen {
  const ch: BulkWhen = {};
  for (const k of changed) {
    if (k === 'date') ch.date = next.date ?? null;
    else if (k === 'time') ch.time = next.time ?? null;
    else if (k === 'duration') ch.duration = next.duration ?? null;
    else if (k === 'repeat') ch.repeat = next.repeat ?? null;
    else if (k === 'alarm') ch.alarm = !!next.alarm;
    // напоминания значат разное у задач со временем и на весь день
    else if (k === 'reminders') ch.reminders = next.time ? { timed: next.reminders } : { allDay: next.reminders };
  }
  return ch;
}
