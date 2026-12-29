/**
 * Напоминание о пункте чек-листа. Чистая логика, tests/checkRemind.test.ts
 * У задачи с датой хранится только время: пункт напоминает в день задачи, переезжает вместе с ней и работает у каждого повтора.
 * У задачи без даты у пункта свой день (on). Поле необязательное: старая версия приложения хранит его как есть.
 */
import { t } from '../i18n/index';
import { addDaysYmd, fromYmd, toYmd } from '../utils/mapTasks';
import { dayLabelInline, dayMonth, forMe, isLive, occurrences, timeOf, type ChecklistItem, type TaskItem } from './model';

export type CheckRemind = NonNullable<ChecklistItem['remind']>;

const goodTime = (s: unknown): s is string => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
const goodDay = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);

const atOf = (day: string, time: string): number => {
  const d = fromYmd(day);
  d.setHours(Number(time.slice(0, 2)), Number(time.slice(3)), 0, 0);
  return d.getTime();
};

/** Когда пункт напомнит в ближайший день задачи; нет времени или дня — null */
export function checkAt(task: Pick<TaskItem, 'date'>, c: Pick<ChecklistItem, 'remind'>): { day: string; time: string; at: number } | null {
  const time = c.remind?.time;
  const day = c.remind?.on ?? task.date;
  return goodTime(time) && goodDay(day) ? { day, time, at: atOf(day, time) } : null;
}

export interface CheckFire {
  task: TaskItem;
  item: ChecklistItem;
  date: string;
  at: number;
}

/** Срабатывания в интервале [fromMs, toMs]: отмеченный пункт молчит, но у следующих повторов задачи он снова не отмечен */
export function checkFires(tasks: TaskItem[], fromMs: number, toMs: number): CheckFire[] {
  const out: CheckFire[] = [];
  const fromDay = toYmd(new Date(fromMs));
  const toDay = toYmd(new Date(toMs));
  for (const task of tasks) {
    if (!task.checklist?.some((c) => c.remind) || !isLive(task) || !forMe(task)) continue;
    let days: string[] | null = null;
    for (const item of task.checklist) {
      const first = checkAt(task, item);
      if (!first || !item.text.trim()) continue;
      const own = !!item.remind!.on;
      for (const date of own ? [first.day] : (days ??= occurrences(task, fromDay, toDay, 120))) {
        if (item.done && (own || date === task.date)) continue;
        const at = atOf(date, first.time);
        if (at >= fromMs && at <= toMs) out.push({ task, item, date, at });
      }
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

/** Подпись в строке: «18:30» у задачи с датой; у пункта со своим днём — «завтра, 18:30» или «1 янв, 18:30» */
export function checkRemindLabel(task: Pick<TaskItem, 'date'>, c: Pick<ChecklistItem, 'remind'>, today: string): string {
  const x = checkAt(task, c);
  if (!x) return c.remind?.time ?? '';
  if (!c.remind?.on) return x.time;
  const near = x.day === today || x.day === addDaysYmd(today, 1);
  return t('{day}, {time}@@check', { day: near ? dayLabelInline(x.day, today) : dayMonth(fromYmd(x.day), false, true), time: x.time });
}

/** С чего начать выбор: сегодня — через час (ближайшие полчаса), в другой день — время задачи или 09:00 */
export function suggestRemind(task: Pick<TaskItem, 'date' | 'time'>, now: Date): CheckRemind {
  const today = toYmd(now);
  const soon = Math.ceil((now.getHours() * 60 + now.getMinutes() + 60) / 30) * 30;
  if (task.date) return { time: task.date === today && soon < 1440 ? timeOf(soon) : (task.time ?? '09:00') };
  return soon < 1440 ? { time: timeOf(soon), on: today } : { time: '09:00', on: addDaysYmd(today, 1) };
}
