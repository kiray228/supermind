/** Смены в календарь (.ics): каждая смена — отдельное событие, чтобы подмены и отпуска остались как есть */
import { esc, fold, utcStamp } from '../tasks/ics';
import { addDaysYmd } from '../utils/mapTasks';
import type { RangeKind, ShiftBook } from './model';
import { momentOf, shiftOn } from './model';
import { kindName } from './text';

/** На сколько дней вперёд выгружаются смены */
export const ICS_DAYS = 365;

/** Файл со сменами начиная с дня from; отпуск и больничный — одним событием на весь день */
export function shiftsIcs(books: ShiftBook[], from: string, days = ICS_DAYS): { text: string; count: number } {
  const now = utcStamp(Date.now());
  const L: string[] = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//SuperMind//Shifts//RU', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:SuperMind'];
  let count = 0;
  const event = (uid: string, title: string, start: string, end: string) => {
    count++;
    L.push('BEGIN:VEVENT', `UID:${uid}@supermind`, `DTSTAMP:${now}`, `SUMMARY:${esc(title)}`, `DTSTART${start}`, `DTEND${end}`, 'END:VEVENT');
  };
  const allDay = (ymd: string) => `;VALUE=DATE:${ymd.replace(/-/g, '')}`;
  for (const b of books) {
    const title = (what: string) => [b.name, what].filter(Boolean).join(' · ');
    /** отпуск или больничный, который сейчас тянется */
    let free: { kind: RangeKind; from: string }[] = [];
    const close = (end: string) => {
      for (const f of free) event(`shift-${b.id}-${f.kind}-${f.from}`, title(kindName(f.kind)), allDay(f.from), allDay(end));
      free = [];
    };
    for (let i = 0; i < days; i++) {
      const date = addDaysYmd(from, i);
      const s = shiftOn(b, date);
      const kind = s.state === 'vac' || s.state === 'sick' ? s.state : null;
      if (free[0] && free[0].kind !== kind) close(date);
      if (kind && !free.length) free = [{ kind, from: date }];
      if (s.state !== 'work') continue;
      // конец — по часам на стене: в ночь перевода часов смена всё равно кончается в 08:00
      const end = s.start! + s.dur!;
      event(`shift-${b.id}-${date}`, title(kindName(s.code!)), `:${utcStamp(momentOf(date, s.start!))}`, `:${utcStamp(end >= 1440 ? momentOf(addDaysYmd(date, 1), end - 1440) : momentOf(date, end))}`);
    }
    close(addDaysYmd(from, days));
  }
  L.push('END:VCALENDAR');
  return { text: L.map(fold).join('\r\n') + '\r\n', count };
}
