/**
 * Первое дело: что предложить и какое напоминание человек получит. Чистые расчёты (tests/onboarding164.test.ts);
 * сама запись создаётся в saveDeed.ts.
 */
import { addDaysYmd, fromYmd, toYmd } from '../utils/mapTasks';
import { reminderFires, timeOf, type TaskItem } from '../tasks/model';
import type { ParsedTask } from '../tasks/parse';
import { fmtDate } from '../i18n/dates';
import { t } from '../i18n/index';

/** Когда сделать; пусто — без даты */
export interface When {
  date?: string;
  time?: string;
}
export const sameWhen = (a: When | undefined, b: When | undefined) => a?.date === b?.date && a?.time === b?.time;

/** Позже этого «сегодня вечером» не предлагаем, мин от полуночи */
const EVENING_LAST = 18 * 60 + 30;
/** Готовые варианты: сегодня вечером (пока он впереди) и завтра утром. Последний — выбран сразу */
export function whenChoices(now: Date): When[] {
  const today = toYmd(now);
  const tomorrow: When = { date: addDaysYmd(today, 1), time: '10:00' };
  return now.getHours() * 60 + now.getMinutes() < EVENING_LAST ? [{ date: today, time: '19:00' }, tomorrow] : [tomorrow];
}

/** Дата и время, написанные словами («завтра в 15 к врачу»); не написаны — undefined */
export const whenFromText = (p: ParsedTask): When | undefined => (p.date || p.time ? { ...(p.date ? { date: p.date } : {}), ...(p.time ? { time: p.time } : {}) } : undefined);

/** Что пришлёт телефон: одно напоминание, каждый день, вопрос о тратах или план на утро */
export type Remind = { kind: 'once'; at: number } | { kind: 'daily' | 'spend' | 'brief'; time: string };

/** Ближайшее напоминание задачи; нет или уже прошло — null */
export function taskRemind(task: TaskItem, now: number): Remind | null {
  const at = reminderFires([task], now + 1, now + 400 * 86400000).map((f) => f.at).sort((a, b) => a - b)[0];
  return at ? { kind: 'once', at } : null;
}

/** «Напомним завтра в 10:00» — словами, на примере созданного */
export function remindText(r: Remind, now: Date): string {
  if (r.kind !== 'once') {
    if (r.kind === 'daily') return t('Напомним каждый день в {time}', { time: r.time });
    if (r.kind === 'spend') return t('Завтра в {time} спросим, на что ушли деньги', { time: r.time });
    return t('Каждое утро в {time} пришлём план на день', { time: r.time });
  }
  const d = new Date(r.at);
  const time = timeOf(d.getHours() * 60 + d.getMinutes());
  const day = toYmd(d);
  const today = toYmd(now);
  if (day === today) return t('Напомним сегодня в {time}', { time });
  if (day === addDaysYmd(today, 1)) return t('Напомним завтра в {time}', { time });
  return t('Напомним {date} в {time}', { date: fmtDate(fromYmd(day), { day: 'numeric', month: 'long' }), time });
}

/** Ветки из готового примера: «Билеты · Жильё · Бюджет» (в арабском и японском запятые свои) */
export const branchesOf = (s: string): string[] => s.split(/\s*[·,،、]\s*/).filter(Boolean).slice(0, 4);
