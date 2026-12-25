/**
 * Цели на «Сегодня»: у каждой активной цели — один ближайший шаг прямо в плане дня.
 * Правила без состояния (тесты гоняют их в Node):
 * — цель не повторяется, если её задача уже стоит в плане дня или её шаг — в плане недели;
 * — отмеченный сегодня шаг остаётся отмеченным до завтра: список заканчивается, а не подсовывает следующий;
 * — порядок не зависит от сегодняшних отметок, поэтому строки не прыгают под пальцем.
 */
import { daysBetween, type TaskItem } from '../tasks/model';
import type { WeekGoal } from '../types';
import { addDaysYmd, toYmd } from '../utils/mapTasks';
import {
  compareGoals,
  dayGain,
  goalPace,
  goalProgressInfo,
  lastMoveDay,
  linkedTaskIds,
  nextMove,
  STALL_DAYS,
  taskClosed,
  type Goal,
  type GoalMove,
  type GoalsData,
  type TaskLookup,
} from './model';

/** Сколько целей видно на «Сегодня», остальные — под «Ещё» */
export const TODAY_GOALS = 3;

/** Что по цели уже сделано сегодня (последняя отметка) */
export type DoneMark =
  | { kind: 'step'; id: string; stageId: string; title: string }
  | { kind: 'stage'; id: string; title: string }
  | { kind: 'task'; id: string; title: string }
  /** прибавляли число, процент или пополняли копилку: sum — на сколько всего за день */
  | { kind: 'number'; sum: number }
  | { kind: 'percent' }
  | { kind: 'savings'; sum: number };

export interface TodayRow {
  goal: Goal;
  move: GoalMove | null;
  done?: DoneMark;
  /** на сколько процентов цель продвинулась за сегодня */
  gain: number;
}

export interface TodayOpts {
  /** задачи, которые и так видны на «Сегодня» (без даты — первые три) */
  shown?: ReadonlySet<string>;
  /** план этой недели: шаг цели, который в нём есть, второй раз не показываем */
  week?: readonly WeekGoal[];
  /** цели, скрытые до завтра */
  skipped?: ReadonlySet<string>;
}

const dayOf = (ms: number | undefined) => (ms ? toYmd(new Date(ms)) : '');

/** Последняя сегодняшняя отметка цели; снятую отметку не считаем */
export function doneMark(g: Goal, look: TaskLookup, today: string): DoneMark | undefined {
  let best: { at: number; m: DoneMark } | undefined;
  const put = (at: number | undefined, m: DoneMark) => {
    if (dayOf(at) === today && (!best || at! >= best.at)) best = { at: at!, m };
  };
  const task = (id: string) => {
    const t = look(id);
    if (t?.done) put(t.completedAt, { kind: 'task', id, title: t.title });
  };
  for (const st of g.stages) {
    for (const s of st.steps) {
      const t = s.taskId ? look(s.taskId) : undefined;
      if (s.done) put(s.doneAt, { kind: 'step', id: s.id, stageId: st.id, title: s.title });
      else if (t?.done) put(t.completedAt, { kind: 'step', id: s.id, stageId: st.id, title: s.title });
    }
    st.taskIds.forEach(task);
    if (st.done) put(st.doneAt, { kind: 'stage', id: st.id, title: st.title });
  }
  g.taskIds.forEach(task);
  if (best) return best.m;
  if (g.mode === 'target' || g.mode === 'savings') {
    let sum = 0;
    for (const h of g.history) if (h.kind === 'target' && h.delta && dayOf(h.at) === today) sum += h.delta;
    sum = Math.round(sum * 1000) / 1000;
    return sum ? { kind: g.mode === 'savings' ? 'savings' : 'number', sum } : undefined;
  }
  if (g.mode === 'manual' && g.history.some((h) => h.kind === 'manual' && dayOf(h.at) === today) && dayGain(g, look, today) > 0) return { kind: 'percent' };
  return undefined;
}

/** Задача цели уже видна в плане дня: на сегодня (и выполненная), просрочена или среди «Без даты» */
function inDayPlan(g: Goal, look: TaskLookup, today: string, shown: ReadonlySet<string> | undefined): boolean {
  return linkedTaskIds(g).some((id) => {
    const t = look(id);
    if (!t) return false;
    if (taskClosed(t)) return t.date === today && dayOf(t.completedAt ?? t.updatedAt) === today;
    return (!!t.date && t.date <= today) || !!shown?.has(id);
  });
}

/** Шаг намечен на будущий день — в этот день он сам придёт в план */
const later = (t: TaskItem | undefined, today: string) => !!t?.date && t.date > today;

/** Чем раньше, тем нужнее: новая сегодня → отстаёт, стоит или просрочена → остальные → без шагов. Без сегодняшних отметок */
function urgency(g: Goal, look: TaskLookup, today: string, blank: boolean): number {
  if (dayOf(g.createdAt) === today) return 0;
  // делать пока нечего — вопрос «какой первый шаг?» не вытесняет готовые шаги других целей
  if (blank) return 3;
  // копилку пополняют не каждый день — она не вытесняет шаги
  if (g.mode === 'savings') return 2;
  if (g.deadline && g.deadline < today) return 1;
  const info = goalProgressInfo(g, look);
  const before = { ...info, pct: Math.max(0, info.pct - dayGain(g, look, today)) };
  if (goalPace(g, before, today).state === 'behind') return 1;
  // стояла ли к началу дня: сегодняшняя отметка строку не переставляет
  if (daysBetween(lastMoveDay(g, look, addDaysYmd(today, -1)), today) >= STALL_DAYS) return 1;
  return 2;
}

/** Строки «Целей» на «Сегодня»: первые — видны сразу, more — под «Ещё» */
export function todayGoals(d: Pick<GoalsData, 'goals'>, look: TaskLookup, today: string, o: TodayOpts = {}): { rows: TodayRow[]; more: TodayRow[] } {
  const inWeek = new Set((o.week ?? []).map((w) => (w.goalId && w.stepId ? `${w.goalId}:${w.stepId}` : '')));
  const all: { row: TodayRow; u: number }[] = [];
  for (const g of d.goals) {
    if (g.status !== 'active') continue;
    if (inDayPlan(g, look, today, o.shown)) continue;
    const move = nextMove(g, look);
    const done = doneMark(g, look, today);
    // число «по привычке» отмечают в привычках — они уже есть на «Сегодня»
    if (!move || move.kind === 'habit') continue;
    if (!done) {
      const id = 'id' in move ? move.id : '';
      const taskId = move.kind === 'task' ? move.id : move.kind === 'step' ? move.taskId : undefined;
      if (taskId && later(look(taskId), today)) continue;
      if (id && inWeek.has(`${g.id}:${id}`)) continue;
    } else if ('id' in done && inWeek.has(`${g.id}:${done.id}`)) continue;
    all.push({ row: { goal: g, move, done, gain: Math.round(dayGain(g, look, today)) }, u: urgency(g, look, today, move.kind === 'first' && !done) });
  }
  const pr = (g: Goal) => g.priority || 9;
  all.sort((a, b) => a.u - b.u || pr(a.row.goal) - pr(b.row.goal) || compareGoals(a.row.goal, b.row.goal));
  const live = (x: { row: TodayRow }) => !o.skipped?.has(x.row.goal.id);
  return {
    rows: all.slice(0, TODAY_GOALS).filter(live).map((x) => x.row),
    more: all.slice(TODAY_GOALS).filter(live).map((x) => x.row),
  };
}

// ---------- План недели ----------

/** Подсказка для плана недели: ближайший шаг цели */
export interface WeekHint {
  goalId: string;
  stepId: string;
  text: string;
  emoji: string;
  goal: string;
}

/** Ближайшие шаги активных целей: сначала по одному от каждой, потом по второму. Уже взятые в план — не повторяем */
export function weekHints(d: Pick<GoalsData, 'goals'>, look: TaskLookup, today: string, taken: ReadonlySet<string> = new Set(), max = 6): WeekHint[] {
  const goals = d.goals
    .filter((g) => g.status === 'active')
    .map((g) => ({ g, u: urgency(g, look, today, false) }))
    .sort((a, b) => a.u - b.u || (a.g.priority || 9) - (b.g.priority || 9) || compareGoals(a.g, b.g))
    .map(({ g }) => {
      const out: WeekHint[] = [];
      const add = (stepId: string, text: string) => text.trim() && !taken.has(stepId) && out.push({ goalId: g.id, stepId, text, emoji: g.emoji || '🎯', goal: g.title });
      for (const { id, title, done } of goalSteps(g, look)) {
        if (!done) add(id, title);
        if (out.length === 2) break;
      }
      return out;
    });
  return [...goals.flatMap((x) => x.slice(0, 1)), ...goals.flatMap((x) => x.slice(1))].slice(0, max);
}

/** Всё, что можно отметить в цели, по порядку: шаги, задачи, этапы без шагов */
export function goalSteps(g: Goal, look: TaskLookup): { id: string; stageId?: string; kind: 'step' | 'stage' | 'task'; title: string; done: boolean }[] {
  const out: ReturnType<typeof goalSteps> = [];
  const task = (id: string) => {
    const t = look(id);
    if (t) out.push({ id, kind: 'task', title: t.title, done: taskClosed(t) });
  };
  for (const st of g.stages) {
    for (const s of st.steps) {
      const t = s.taskId ? look(s.taskId) : undefined;
      out.push({ id: s.id, stageId: st.id, kind: 'step', title: s.title, done: s.done || (!!t && taskClosed(t)) });
    }
    st.taskIds.forEach(task);
    if (!st.steps.length && !st.taskIds.some((id) => look(id))) out.push({ id: st.id, kind: 'stage', title: st.title, done: !!st.done });
  }
  g.taskIds.forEach(task);
  return out;
}

/**
 * План недели с отметками из целей: шаг выполнен в цели — результат получился; отметку с шага сняли — снята и здесь.
 * Отметку, поставленную в самом плане (в том числе старой версией), шаг не отменяет. Цели или шага нет — план как есть.
 */
export function weekWithSteps(list: readonly WeekGoal[], d: Pick<GoalsData, 'goals'> | null, look: TaskLookup): WeekGoal[] {
  return list.map((w) => {
    const g = w.goalId && w.stepId ? d?.goals.find((x) => x.id === w.goalId) : undefined;
    const s = g && goalSteps(g, look).find((x) => x.id === w.stepId);
    if (!s || !!w.done === s.done) return w;
    if (s.done) return { ...w, done: true, viaStep: true };
    if (!w.viaStep) return w;
    const { done: _d, viaStep: _v, ...rest } = w;
    return rest;
  });
}
