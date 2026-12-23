/**
 * Напоминания о сроках целей и этапов: за неделю, накануне и в сам день (в 09:00) — с прогрессом.
 * И раз в неделю, в воскресенье, — обзор целей (если на этой неделе его ещё не делали).
 * Модуль чистый — тесты гоняют его в Node; расписание собирает tasks/sync.ts.
 */
import { addDaysYmd, fromYmd } from '../utils/mapTasks';
import { daysBetween } from '../tasks/model';
import { goalProgress, goalsDueBetween, REVIEW_ID, stalledDays, type GoalsData, type TaskLookup } from './model';
import { t, tn } from '../i18n/index';

export interface GoalReminder {
  /** ключ для id уведомления */
  key: string;
  /** день напоминания */
  day: string;
  goalId: string;
  title: string;
  body: string;
}

/** за сколько дней до срока напоминать */
export const GOAL_REMIND_DAYS = [7, 1, 0] as const;

const WHEN: Record<(typeof GOAL_REMIND_DAYS)[number], string> = { 7: t('Через неделю срок'), 1: t('Завтра срок'), 0: t('Сегодня срок') };

/** Напоминания, приходящиеся на дни [from, to] */
export function goalReminders(d: GoalsData | null | undefined, look: TaskLookup, from: string, to: string): GoalReminder[] {
  const out: GoalReminder[] = [];
  if (!d) return out;
  const goals = new Map(d.goals.map((g) => [g.id, g]));
  for (const due of goalsDueBetween(d, from, addDaysYmd(to, 7), look)) {
    const g = goals.get(due.goalId);
    if (!g) continue;
    const pct = goalProgress(g, look);
    // цель уже достигнута (100%), но не отмечена — напоминать о сроке незачем
    if (due.kind === 'goal' && pct >= 100) continue;
    for (const off of GOAL_REMIND_DAYS) {
      const day = addDaysYmd(due.date, -off);
      if (day < from || day > to) continue;
      const body =
        due.kind === 'goal'
          ? pct > 0
            ? off
              ? t('Прогресс {pct}% — ещё есть время сделать шаг', { pct })
              : t('Прогресс {pct}% — отметьте, что сделано', { pct })
            : off
              ? t('Пора начать: выберите первый шаг')
              : t('Загляните в цель: перенести срок или отметить сделанное')
          : off
            ? t('Этап цели — отметьте шаги, когда сделаете')
            : t('Этап цели — сегодня последний день');
      out.push({ key: `goal|${due.id}|${due.date}|${off}`, day, goalId: due.goalId, title: `${due.emoji || '🎯'} ${WHEN[off]}: ${due.title}`, body });
    }
  }
  out.push(...reviewReminders(d, look, from, to));
  return out.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
}

/** Обзор недели: по воскресеньям, если есть активные цели, обзор не выключен и на этой неделе его не было */
export function reviewReminders(d: GoalsData, look: TaskLookup, from: string, to: string): GoalReminder[] {
  const out: GoalReminder[] = [];
  if (d.prefs.reviewOff) return out;
  // достигнутые (100%), но не отмеченные цели обзора не требуют
  const active = d.goals.filter((g) => g.status === 'active' && goalProgress(g, look) < 100);
  if (!active.length) return out;
  const stalled = active.filter((g) => stalledDays(g, look, from) !== null).length;
  for (let day = from; day <= to; day = addDaysYmd(day, 1)) {
    if (fromYmd(day).getDay() !== 0) continue;
    // уже подводили итоги на этой неделе (с понедельника)
    if (d.prefs.reviewAt && daysBetween(d.prefs.reviewAt, day) < 7 && d.prefs.reviewAt <= day) continue;
    const body = stalled
      ? t('{n} без движения больше двух недель — решите, что с ними', { n: `${stalled} ${tn(stalled, 'цель', 'цели', 'целей')}` })
      : t('Как идут цели? Отметьте прогресс и что мешает — пара минут');
    out.push({ key: `goal-review|${day}`, day, goalId: REVIEW_ID, title: `🗓 ${t('Обзор целей за неделю')}`, body });
  }
  return out;
}
