/**
 * «Первые шаги» — чек-лист первой недели. Отметки не хранятся: всё выводится из уже имеющихся данных,
 * поэтому совпадает на всех устройствах. Хранится только «скрыть» (на этом устройстве).
 */
import type { DocMeta, PlannerData } from '../types';
import type { TasksData } from '../tasks/model';
import type { FinanceData } from '../finance/model';
import type { GoalsData } from '../goals/model';
import type { NotesData } from '../notes/model';
import type { Interest } from './picks';
import { lsGet, lsSet, ONBOARDED_KEY } from './state';
import { toYmd } from '../utils/mapTasks';
import { t } from '../i18n/index';

export const HIDDEN_KEY = 'sm-firststeps-hidden';
/** сколько дней после знакомства показывать */
export const SHOW_DAYS = 14;
/** название карты-знакомства (templates.ts): русское или переведённое */
const WELCOME_TITLES = ['Добро пожаловать', t('Добро пожаловать')];

export type StepId = 'task' | 'habit' | 'map' | 'expense' | 'goal' | 'note' | 'notify';

/** Что делает нажатие: сразу действие, а не просто раздел (useFirstSteps.ts) */
export type StepAct = 'task' | 'habit-new' | 'habit-mark' | 'map' | 'expense' | 'goal' | 'note' | 'notify';

export interface Step {
  id: StepId;
  title: string;
  hint: string;
  done: boolean;
  act: StepAct;
}

export interface ChecklistInput {
  tasks: TasksData | null;
  planner: PlannerData | null;
  docs: DocMeta[] | null;
  finance?: Pick<FinanceData, 'transactions'> | null;
  goals?: Pick<GoalsData, 'goals'> | null;
  notes?: Pick<NotesData, 'notes'> | null;
  notifications: boolean;
  /** выбранное при знакомстве: эти шаги — первыми */
  picks?: Interest[];
}

const STEP_OF: Record<Interest, StepId> = { tasks: 'task', finance: 'expense', habits: 'habit', goals: 'goal', home: 'map', notes: 'note' };
/** Шагов вместе с уведомлениями — не больше пяти */
const STEPS_MAX = 4;

/** Сначала то, что человек выбрал сам, затем дела, привычка и карта; последним — уведомления */
export const stepIds = (picks: Interest[] = []): StepId[] => [...new Set<StepId>([...picks.map((x) => STEP_OF[x]), 'task', 'habit', 'map'])].slice(0, STEPS_MAX).concat('notify');

export function firstSteps({ tasks, planner, docs, finance, goals, notes, notifications, picks }: ChecklistInput): Step[] {
  const days = Object.values(planner?.days ?? {});
  const marked = days.some((d) => Array.isArray(d?.habits) && d.habits.length > 0);
  const hasHabit = !!planner?.habits?.some((h) => !h.deleted && !h.archived);
  const all: Record<StepId, Omit<Step, 'id'>> = {
    task: {
      title: t('Добавить дело с датой'),
      hint: t('Напишите «завтра в 10:00» — телефон напомнит'),
      done: !!tasks?.tasks.some((x) => !x.deleted && !!x.date && (x.reminders?.length ?? 0) > 0),
      act: 'task',
    },
    habit: hasHabit
      ? { title: t('Отметить привычку'), hint: t('Одна отметка — и серия началась'), done: marked, act: 'habit-mark' }
      : { title: t('Завести привычку'), hint: t('Выберите готовую — одно касание'), done: marked, act: 'habit-new' },
    map: { title: t('Создать карту'), hint: t('Интеллект-карта для идей или плана'), done: !!docs?.some((d) => !d.trashed && !WELCOME_TITLES.includes(d.title)), act: 'map' },
    expense: { title: t('Записать трату'), hint: t('Сумма и категория — пять секунд'), done: !!finance?.transactions.length, act: 'expense' },
    goal: { title: t('Поставить цель'), hint: t('Хватит названия и первого шага'), done: !!goals?.goals.length, act: 'goal' },
    note: { title: t('Записать мысль'), hint: t('Первая строка станет названием'), done: !!notes?.notes.some((n) => !n.trashed), act: 'note' },
    notify: { title: t('Включить уведомления'), hint: t('Чтобы напоминания приходили вовремя'), done: notifications, act: 'notify' },
  };
  return stepIds(picks).map((id) => ({ id, ...all[id] }));
}

/** Первые 14 дней после знакомства на этом устройстве */
export function newcomerWindow(now = Date.now()): boolean {
  // 'existing' — у пользователя уже были данные до знакомства: чек-лист ему не нужен
  const since = Number(lsGet(ONBOARDED_KEY));
  return since > 0 && now - since < SHOW_DAYS * 86400000;
}

export const checklistHidden = () => !!lsGet(HIDDEN_KEY);

/**
 * Человек уже не новичок, даже если на этом устройстве знакомство было только что:
 * есть записи старше первых 14 дней (данные пришли с другого устройства или из копии)
 */
export function hasHistory({ tasks, planner, docs, finance, goals, notes }: Omit<ChecklistInput, 'notifications' | 'picks'>, now = Date.now()): boolean {
  const edge = now - SHOW_DAYS * 86400000;
  const old = (at: number | undefined) => !!at && at < edge;
  const edgeDay = toYmd(new Date(edge));
  return (
    !!tasks?.tasks.some((x) => old(x.createdAt)) ||
    !!tasks?.log.some((x) => old(x.at)) ||
    !!docs?.some((d) => !d.trashed && !WELCOME_TITLES.includes(d.title) && old(d.createdAt)) ||
    [...(finance?.transactions ?? []), ...(goals?.goals ?? []), ...(notes?.notes ?? [])].some((x) => old(x.createdAt)) ||
    Object.entries(planner?.days ?? {}).some(([day, d]) => day < edgeDay && (!!d?.habits?.length || !!d?.mood || !!d?.journal))
  );
}

export const hideChecklist = () => lsSet(HIDDEN_KEY, '1');
