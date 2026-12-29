import { addDaysYmd, fromYmd, toYmd } from '../utils/mapTasks';
import type { RepeatRule, TaskItem } from './model';
import { startAt } from './model';

const WD = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

/** Кто читает правило: файл .ics (Google, Outlook, Календарь) или календарь самого телефона */
export type CalendarTarget = 'ics' | 'android' | 'ios';

/** RRULE (без префикса «RRULE:») для правила повтора */
export function toRRule(r: RepeatRule, date: string, opts: { allDay?: boolean; done?: number; target?: CalendarTarget } = {}): string | null {
  if (r.fromCompletion) return null;
  // Android ведёт ежегодный повтор от 29 февраля только по високосным годам — ему «каждые 12 месяцев, последний день»
  const leap = r.freq === 'yearly' && r.month === 1 && (r.day ?? 0) > 28;
  const by12 = leap && opts.target === 'android' && fromYmd(date).getMonth() === 1;
  const every = by12 ? 12 * Math.max(1, r.interval || 1) : r.interval;
  const parts = [`FREQ=${by12 ? 'MONTHLY' : r.freq.toUpperCase()}`];
  if (every > 1) parts.push(`INTERVAL=${every}`);
  if (r.freq === 'yearly' && r.month != null && r.day != null) {
    const d = fromYmd(date);
    // 29 февраля в обычный год — 28-е, как в приложении, а не пропуск года
    if (leap) parts.push(by12 ? 'BYMONTHDAY=-1' : 'BYMONTH=2;BYMONTHDAY=-1');
    // перенесённая ежегодная задача: дата повтора — закреплённые месяц и число
    else if (d.getMonth() !== r.month || d.getDate() !== r.day) parts.push(`BYMONTH=${r.month + 1};BYMONTHDAY=${r.day}`);
  }
  if (r.freq === 'weekly') parts.push(`BYDAY=${(r.weekdays?.length ? r.weekdays : [fromYmd(date).getDay()]).map((d) => WD[d]).join(',')}`);
  if (r.freq === 'monthly') {
    if (r.monthWeek) parts.push(`BYDAY=${r.monthWeek.n}${WD[r.monthWeek.wd]}`);
    else if (r.lastDay) parts.push('BYMONTHDAY=-1');
    else {
      // «31-го числа» в коротких месяцах — последний день (как в приложении), а не пропуск месяца
      const day = r.day ?? fromYmd(date).getDate();
      const target = opts.target ?? 'ics';
      const own = fromYmd(date).getDate() === Math.min(day, lastOfMonth(date));
      if (day > 30) parts.push('BYMONTHDAY=-1');
      else if (day > 28 && (target === 'ics' || (target === 'ios' && own))) parts.push(`BYMONTHDAY=${Array.from({ length: day - 27 }, (_, i) => 28 + i).join(',')};BYSETPOS=-1`);
      // Android не понимает BYSETPOS с числами (ставил события 28-го, 29-го и 30-го), iPhone — когда ближайший повтор
      // перенесён на другое число: там пишем просто число, февраль без него
      else if (day > 28) parts.push(`BYMONTHDAY=${day}`);
      // задачу перенесли на другое число, а повтор закреплён за прежним
      else if (day !== fromYmd(date).getDate()) parts.push(`BYMONTHDAY=${day}`);
    }
  }
  if (r.count) parts.push(`COUNT=${Math.max(1, r.count - (opts.done ?? 0))}`);
  // конец последнего дня по местному времени, переведённый в UTC: иначе в UTC+5 добавлялся лишний день
  else if (r.until) parts.push(`UNTIL=${opts.allDay ? r.until.replace(/-/g, '') : utcStamp(fromYmd(addDaysYmd(r.until, 1)).getTime() - 1000)}`);
  return parts.join(';');
}

/**
 * Повтор для календаря: правило и даты, которых в SuperMind нет (исключения серии).
 * Кроме пропущенных — закреплённое число того же месяца: «31-го числа» перенесли на 14-е, и следующий повтор
 * у нас через месяц, а по правилу календаря стоял бы ещё и 31-го в этом.
 */
export function seriesOf(t: Pick<TaskItem, 'repeat' | 'repeatDone' | 'time' | 'done'>, date: string, target: CalendarTarget = 'ics'): { rrule: string; skip: string[] } | null {
  const r = t.repeat;
  if (!r || t.done) return null;
  const ghost = pinnedLater(r, date);
  const extra = ghost && (!r.until || ghost <= r.until) ? [ghost] : [];
  // исключённое повторение календарь тоже считает — одним больше
  const rrule = toRRule(r, date, { allDay: !t.time, done: (t.repeatDone ?? 0) - extra.length, target });
  return rrule ? { rrule, skip: [...extra, ...(r.skip ?? []).filter((d) => d >= date && !extra.includes(d))] } : null;
}

const lastOfMonth = (date: string) => new Date(fromYmd(date).getFullYear(), fromYmd(date).getMonth() + 1, 0).getDate();

/** Закреплённое за ежемесячным повтором число того же месяца, если оно позже даты задачи */
function pinnedLater(r: RepeatRule, date: string): string | null {
  if (r.freq !== 'monthly' || r.monthWeek || !(r.lastDay || r.day)) return null;
  const at = fromYmd(date);
  at.setDate(Math.min(lastOfMonth(date), r.lastDay ? 31 : r.day!));
  return toYmd(at) > date ? toYmd(at) : null;
}

export const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

export function utcStamp(ms: number): string {
  return new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

/** Складывание длинных строк по RFC 5545 (75 октетов) */
export function fold(line: string): string {
  const out: string[] = [];
  let cur = '';
  let bytes = 0;
  for (const ch of line) {
    const b = new TextEncoder().encode(ch).length;
    if (bytes + b > 73) {
      out.push(cur);
      cur = ' ';
      bytes = 1;
    }
    cur += ch;
    bytes += b;
  }
  out.push(cur);
  return out.join('\r\n');
}

export function taskDescription(t: TaskItem): string {
  const lines: string[] = [];
  if (t.notes?.trim()) lines.push(t.notes.trim());
  if (t.checklist.length) lines.push(t.checklist.map((c) => `${c.done ? '☑' : '☐'} ${c.text}`).join('\n'));
  if (t.tags.length) lines.push(t.tags.map((g) => '#' + g).join(' '));
  lines.push('— SuperMind');
  return lines.join('\n\n');
}

function trigger(minutes: number): string {
  const neg = minutes < 0;
  let m = Math.abs(minutes);
  const d = Math.floor(m / 1440);
  m -= d * 1440;
  const h = Math.floor(m / 60);
  m -= h * 60;
  let s = 'P';
  if (d) s += `${d}D`;
  if (h || m || !d) s += 'T' + (h ? `${h}H` : '') + (m || (!h && !d) ? `${m}M` : '');
  return (neg ? '-' : '') + s;
}

/** Файл календаря .ics с задачами (события с напоминаниями VALARM) — для iPhone, Google и любых календарей */
export function buildIcs(tasks: TaskItem[], name = 'SuperMind'): string {
  const L: string[] = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//SuperMind//Tasks//RU', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', `X-WR-CALNAME:${esc(name)}`];
  const now = utcStamp(Date.now());
  for (const t of tasks) {
    if (!t.date || t.deleted) continue;
    L.push('BEGIN:VEVENT', `UID:${t.id}@supermind`, `DTSTAMP:${now}`);
    L.push(`SUMMARY:${esc((t.done ? '✓ ' : '') + t.title)}`);
    if (t.time) {
      const s = startAt(t, t.date).getTime();
      L.push(`DTSTART:${utcStamp(s)}`, `DTEND:${utcStamp(s + (t.duration || 30) * 60000)}`);
    } else {
      L.push(`DTSTART;VALUE=DATE:${t.date.replace(/-/g, '')}`, `DTEND;VALUE=DATE:${addDaysYmd(t.date, 1).replace(/-/g, '')}`);
    }
    const series = seriesOf(t, t.date);
    if (series) {
      L.push(`RRULE:${series.rrule}`);
      for (const d of series.skip) L.push(t.time ? `EXDATE:${utcStamp(startAt(t, d).getTime())}` : `EXDATE;VALUE=DATE:${d.replace(/-/g, '')}`);
    }
    L.push(`DESCRIPTION:${esc(taskDescription(t))}`);
    if (t.priority) L.push(`PRIORITY:${t.priority === 1 ? 1 : t.priority === 2 ? 5 : 9}`);
    if (t.tags.length) L.push(`CATEGORIES:${t.tags.map(esc).join(',')}`);
    if (!t.done)
      for (const r of t.reminders) {
        L.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(t.title)}`, `TRIGGER:${trigger(r)}`, 'END:VALARM');
      }
    L.push('END:VEVENT');
  }
  L.push('END:VCALENDAR');
  return L.map(fold).join('\r\n') + '\r\n';
}
