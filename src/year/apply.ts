/**
 * Готовый план — в настоящие цели. Всё меняется в одних данных «Целей» за один раз: цели, шаги и сам план записываются
 * вместе, поэтому повторное «Готово», закрытое приложение или второе устройство не создают вторую копию.
 */
import { t } from '../i18n/index';
import { uid } from '../utils/tree';
import { normalizeGoal, stepDone, type Goal, type GoalsData, type GoalStep, type TaskLookup } from '../goals/model';
import { presetFromTemplate } from '../goals/templates';
import { ideaOf } from './ideas';
import { sameText, yearKey, type YearHabit, type YearItem, type YearPlan } from './plan';

export interface ApplyCtx {
  today: string;
  now: number;
  look: TaskLookup;
}

/** Какую привычку к какой цели привязать; без habit — отвязать прежнюю */
export interface HabitTask {
  itemId: string;
  goalId: string;
  habit?: YearHabit;
  drop?: string;
}

/** Поставить шаг ближайшим: он и будет на «Сегодня». Такой же несделанный шаг не повторяется, а переезжает вперёд */
export function putFirst(g: Goal, title: string, look: TaskLookup): string {
  let step: GoalStep = { id: uid(), title, done: false };
  for (const st of g.stages) {
    const i = st.steps.findIndex((s) => sameText(s.title, title) && !stepDone(s, look));
    if (i >= 0) [step] = st.steps.splice(i, 1);
  }
  const at = g.stages.findIndex((st) => st.steps.some((s) => !stepDone(s, look)));
  if (at >= 0) {
    const steps = g.stages[at].steps;
    steps.splice(steps.findIndex((s) => !stepDone(s, look)), 0, step);
    return step.id;
  }
  // этап без шагов отмечают целиком — своих шагов ему не добавляем
  const own = [...g.stages].reverse().find((st) => st.steps.length);
  const blank = g.stages.findIndex((st) => !st.steps.length && !st.taskIds.length && !st.done);
  if (own && blank < 0) own.steps.push(step);
  else g.stages.splice(blank < 0 ? g.stages.length : blank, 0, { id: uid(), title: t('Шаги'), steps: [step], taskIds: [] });
  return step.id;
}

/** Число в названии поправили («Прочитать 20 книг») — цель считает до него; числа не стало — обычная цель с шагами */
function retarget(g: Partial<Goal>, from: string, title: string): Partial<Goal> {
  const tg = g.target;
  if (g.mode !== 'target' || !tg || sameText(from, title)) return g;
  const was = from.match(/\d+/)?.[0];
  const n = Number(title.replace(/(\d)[\s\u00a0\u202f](?=\d{3})/g, '$1').match(/\d+/)?.[0]);
  if (was && Number(was) === tg.target && n > 0) return { ...g, target: { ...tg, target: n } };
  const { target: _t, mode: _m, ...rest } = g;
  return { ...rest, mode: 'stages' };
}

const yearEnd = (y: number) => `${y}-12-31`;

function newGoal(item: YearItem, year: number, areas: string[], c: ApplyCtx): Goal {
  const idea = ideaOf(item.idea);
  const jan = `${year}-01-01`;
  const whole = item.deadline === yearEnd(year);
  let p: Partial<Goal> = idea?.tpl ? retarget(presetFromTemplate(idea.tpl, areas), idea.title, item.title) : {};
  // копилке нужен счёт в «Финансах» — здесь его не спрашиваем, способ счёта меняется в карточке цели
  if (p.mode === 'savings') p = { ...p, mode: 'stages' };
  const areaId = item.areaId && areas.includes(item.areaId) ? item.areaId : undefined;
  return normalizeGoal({
    ...p,
    id: uid(),
    title: item.title.trim(),
    emoji: item.emoji,
    ...(areaId ? { areaId } : {}),
    period: whole ? 'year' : 'custom',
    start: whole || c.today < jan ? jan : c.today,
    deadline: item.deadline || yearEnd(year),
    createdAt: c.now,
    updatedAt: c.now,
    history: [{ id: uid(), at: c.now, text: t('Цель создана'), kind: 'info' }],
  });
}

/** Один-два шага — это начало, а не весь план: «1 из 1» не должно стать 100% */
function settle(g: Goal) {
  if (g.mode === 'stages' && g.stages.reduce((n, st) => n + Math.max(1, st.steps.length), 0) < 3) g.unplanned = true;
}

/** Записать план в данные целей (d меняется на месте). Возвращает, что сделать с привычками */
export function applyPlan(d: GoalsData, year: number, draft: YearPlan, c: ApplyCtx): HabitTask[] {
  const areas = d.areas.map((a) => a.id);
  const before = new Map((d.prefs[yearKey(year)]?.items ?? []).map((x) => [x.id, x]));
  const tasks: HabitTask[] = [];
  const items: YearItem[] = [];
  const fresh: Goal[] = [];
  for (const raw of draft.items) {
    const was = before.get(raw.id);
    // «Готово» нажали ещё раз (запись не прошла, второе устройство): цель и шаг этого пункта уже есть
    const item: YearItem = { ...(was?.goalId ? { goalId: was.goalId } : {}), ...(was?.stepId ? { stepId: was.stepId } : {}), ...raw, title: raw.title.trim(), step: raw.step.trim() };
    if (!item.title) continue;
    let g = d.goals.find((x) => x.id === item.goalId);
    if (g) {
      const wasStage = JSON.stringify(g.stages);
      let touched = false;
      if (g.title !== item.title) {
        g.title = item.title;
        touched = true;
      }
      if (item.deadline && item.deadline !== g.deadline) {
        // «год», «квартал» — готовые границы; срок сдвинули — он уже свой
        const whole = item.deadline === yearEnd(year) && g.start === `${year}-01-01`;
        g.deadline = item.deadline;
        g.period = whole ? 'year' : 'custom';
        if (g.start > g.deadline) g.start = c.today < g.deadline ? c.today : g.deadline;
        touched = true;
      }
      if (item.step) {
        const mine = item.stepId ? g.stages.flatMap((st) => st.steps).find((s) => s.id === item.stepId && !stepDone(s, c.look)) : undefined;
        const first = !g.stages.length && !g.taskIds.length;
        if (mine) mine.title = item.step;
        else item.stepId = putFirst(g, item.step, c.look);
        if (first && (g.mode === 'stages' || g.mode === 'tasks' || (g.mode === 'manual' && g.manual === 0))) {
          g.mode = 'stages';
          settle(g);
        }
      }
      if (touched || JSON.stringify(g.stages) !== wasStage) g.updatedAt = c.now;
    } else {
      g = newGoal(item, year, areas, c);
      if (item.step) item.stepId = putFirst(g, item.step, c.look);
      else delete item.stepId;
      settle(g);
      fresh.push(g);
      item.goalId = g.id;
    }
    items.push(item);
    const old = was?.habit?.id;
    if (item.habit || old) tasks.push({ itemId: item.id, goalId: g.id, ...(item.habit ? { habit: item.habit } : {}), ...(old && old !== item.habit?.id ? { drop: old } : {}) });
  }
  // порядок целей — как в плане
  d.goals.unshift(...fresh);
  const { at: _at, ...rest } = draft;
  d.prefs = { ...d.prefs, [yearKey(year)]: { ...rest, word: draft.word.trim(), items, doneAt: draft.doneAt ?? c.now }, updatedAt: c.now };
  // новые цели не должны потеряться за открытой вкладкой «Готово»
  if (fresh.length && d.prefs.view === 'done') d.prefs.view = 'active';
  return tasks;
}
