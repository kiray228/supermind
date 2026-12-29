/**
 * Крайний срок — отдельно от даты: date — день, когда делаем, deadline — позже чего нельзя. Чистая логика.
 * У повторяющейся задачи и события крайнего срока нет: поле не показывается и не напоминает.
 * Поле необязательное: старая версия приложения его не показывает, но хранит как есть.
 */
import { addDaysYmd, fromYmd, toYmd } from '../utils/mapTasks';
import { t } from '../i18n/index';
import { daysBetween, dayMonth, forMe, isEvent, isLive, isMine, startAt, type TaskItem } from './model';

/** За сколько дней до крайнего срока он желтеет, а задача без даты появляется на «Сегодня» */
export const SOON_DAYS = 3;

type DeadlineTask = Pick<TaskItem, 'deadline' | 'repeat' | 'kind'>;

/** Крайний срок задачи, если он у неё действует */
export const deadlineOf = (x: DeadlineTask): string | undefined => (x.deadline && !x.repeat && !isEvent(x) ? x.deadline : undefined);

/** far — ещё не скоро, soon — в ближайшие три дня, due — сегодня или уже прошёл */
export type DeadlineTone = 'far' | 'soon' | 'due';

export function deadlineTone(deadline: string, today: string): DeadlineTone {
  const left = daysBetween(today, deadline);
  return left <= 0 ? 'due' : left <= SOON_DAYS ? 'soon' : 'far';
}

/** Дальше стольких дней у даты пишем год */
const YEAR_FROM = 180;

/** Метка в строке: «до 15 янв», «до завтра», «срок сегодня» */
export function deadlineLabel(deadline: string, today: string): string {
  const left = daysBetween(today, deadline);
  if (left === 0) return t('срок сегодня');
  if (left === 1) return t('до завтра@@deadline');
  // год — только когда без него не понять: в декабре «до 14 янв» и так следующий год
  return t('до {date}', { date: dayMonth(fromYmd(deadline), Math.abs(left) > YEAR_FROM, true) });
}

/** Работа назначена на день после крайнего срока */
export const pastDeadline = (x: DeadlineTask & Pick<TaskItem, 'date'>): boolean => {
  const d = deadlineOf(x);
  return !!d && !!x.date && x.date > d;
};

/**
 * Скоро крайний срок, а на «Сегодня» задачи нет: дата не назначена (или стоит уже после срока).
 * Просроченные и сегодняшние видны и так. Ближайшие — выше.
 */
export function deadlinesSoon(tasks: TaskItem[], today: string): TaskItem[] {
  const to = addDaysYmd(today, SOON_DAYS);
  return tasks
    .filter((x) => {
      const d = deadlineOf(x);
      return !!d && d <= to && isMine(x) && (!x.date || (x.date > d && x.date > today));
    })
    .sort((a, b) => a.deadline!.localeCompare(b.deadline!) || (a.priority || 9) - (b.priority || 9) || a.order - b.order);
}

export interface DeadlineFire {
  task: TaskItem;
  at: number;
  deadline: string;
  /** за сколько дней: 1 — накануне, 0 — в сам день */
  before: 0 | 1;
}

/** Напоминания о крайнем сроке приходят в это время, минут от полуночи */
export const DEADLINE_AT = 9 * 60;

/**
 * Напоминания о крайнем сроке: накануне и в сам день, в 9:00. В сам день молчим, если задача и так стоит на этот день
 * и напомнит о себе сама. deadlineQuiet — человек выключил.
 */
export function deadlineFires(tasks: TaskItem[], fromMs: number, toMs: number): DeadlineFire[] {
  const out: DeadlineFire[] = [];
  const first = toYmd(new Date(fromMs));
  const last = addDaysYmd(toYmd(new Date(toMs)), 1);
  for (const x of tasks) {
    const deadline = deadlineOf(x);
    if (!deadline || x.deadlineQuiet || !isLive(x) || !forMe(x) || deadline < first || deadline > last) continue;
    for (const before of [1, 0] as const) {
      const at = new Date(fromYmd(addDaysYmd(deadline, -before)));
      at.setHours(0, DEADLINE_AT, 0, 0);
      const ms = at.getTime();
      if (ms < fromMs || ms > toMs) continue;
      if (!before && x.date === deadline && ownReminderOn(x, deadline)) continue;
      out.push({ task: x, at: ms, deadline, before });
    }
  }
  return out;
}

/** Своё напоминание задачи срабатывает в этот день */
function ownReminderOn(x: TaskItem, day: string): boolean {
  if (!x.date) return false;
  const start = startAt(x, x.date);
  return x.reminders.some((off) => {
    const s = new Date(start);
    s.setMinutes(s.getMinutes() + off);
    return toYmd(s) === day;
  });
}
