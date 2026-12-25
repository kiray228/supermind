/** 1.64: следующий шаг цели на «Сегодня», цель без плана, строка недели и план недели из шагов целей */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/srcHooks.ts';
import type { TaskItem } from '../src/tasks/model.ts';
import type { WeekGoal } from '../src/types.ts';

const m = await import('../src/goals/model.ts');
const td = await import('../src/goals/today.ts');
const { setHabitSource } = await import('../src/goals/habitLink.ts');
const { setSavingsSource } = await import('../src/goals/savings.ts');
const { mergeValues } = await import('../src/store/merge.ts');
const { goalPace, goalProgress, goalProgressInfo, makeTaskLookup, nextMove, nextStep, normalizeGoal, normalizeGoalsData } = m;

type GoalIn = Parameters<typeof normalizeGoal>[0];
const TODAY = '2026-12-25';
const at = (ymd: string, h = 10) => new Date(`${ymd}T${String(h).padStart(2, '0')}:00:00`).getTime();
const OLD = at('2026-12-01');
let seq = 0;
const goal = (g: Partial<GoalIn>) => normalizeGoal({ id: `g${++seq}`, title: `Цель ${seq}`, createdAt: OLD, updatedAt: OLD, start: '2026-12-01', ...g } as GoalIn);
const task = (p: Partial<TaskItem> = {}) =>
  ({ id: `t${++seq}`, title: `Задача ${seq}`, listId: 'inbox', done: false, createdAt: 1, updatedAt: 1, priority: 0, tags: [], reminders: [], checklist: [], order: seq, ...p }) as TaskItem;
const step = (id: string, p: object = {}) => ({ id, title: `Шаг ${id}`, done: false, ...p });
const stage = (id: string, steps: object[] = [], p: object = {}) => ({ id, title: `Этап ${id}`, steps, taskIds: [], ...p }) as never;
const none = makeTaskLookup([]);
const today = (goals: ReturnType<typeof goal>[], tasks: TaskItem[] = [], o = {}) => td.todayGoals({ goals }, makeTaskLookup(tasks), TODAY, o);

describe('следующее действие по цели', () => {
  test('шаг, задача, этап без шагов', () => {
    assert.deepEqual(nextMove(goal({ stages: [stage('s', [step('a', { done: true }), step('b')])] }), none), { kind: 'step', id: 'b', stageId: 's', title: 'Шаг b' });
    const t = task();
    assert.deepEqual(nextMove(goal({ mode: 'tasks', taskIds: [t.id] }), makeTaskLookup([t])), { kind: 'task', id: t.id, title: t.title });
    assert.deepEqual(nextMove(goal({ stages: [stage('s')] }), none), { kind: 'stage', id: 's', title: 'Этап s' });
  });

  test('шаг, отмеченный своей задачей, пропускается; задача шага видна в действии', () => {
    const t1 = task({ done: true });
    const t2 = task();
    const g = goal({ stages: [stage('s', [step('a', { taskId: t1.id }), step('b', { taskId: t2.id })])] });
    assert.deepEqual(nextMove(g, makeTaskLookup([t1, t2])), { kind: 'step', id: 'b', stageId: 's', taskId: t2.id, title: 'Шаг b' });
    // задачу удалили — шаг остаётся обычным шагом
    assert.deepEqual(nextMove(g, makeTaskLookup([t1])), { kind: 'step', id: 'b', stageId: 's', title: 'Шаг b' });
  });

  test('этап, чьи задачи удалены, отмечается целиком, а не теряется', () => {
    assert.deepEqual(nextMove(goal({ stages: [stage('s', [], { taskIds: ['нет'] })] }), none), { kind: 'stage', id: 's', title: 'Этап s' });
  });

  test('событие календаря отметить нельзя — берётся следующее', () => {
    const ev = task({ kind: 'event' } as never);
    const t = task();
    assert.equal((nextMove(goal({ mode: 'tasks', taskIds: [ev.id, t.id] }), makeTaskLookup([ev, t])) as { id: string }).id, t.id);
  });

  test('число: вверх и вниз, не больше остатка; дошли — завершить', () => {
    const num = (start: number, target: number, current: number, st: number) => nextMove(goal({ mode: 'target', target: { start, target, current, unit: 'кг', step: st } }), none);
    assert.deepEqual(num(0, 12, 4, 1), { kind: 'number', delta: 1, left: 'Осталось 8 кг' });
    assert.deepEqual(num(80, 70, 75, 0.5), { kind: 'number', delta: -0.5, left: 'Осталось 5 кг' });
    assert.equal((num(0, 100, 97, 5) as { delta: number }).delta, 3);
    assert.equal((num(0, 10, 9.9, 1) as { delta: number }).delta, 0.1);
    assert.deepEqual(num(0, 12, 12, 1), { kind: 'finish' });
    assert.deepEqual(num(80, 70, 69, 1), { kind: 'finish' });
    // битый шаг кнопки
    assert.equal((num(0, 12, 0, 0) as { delta: number }).delta, 1);
  });

  test('число «по привычке» — само; привычку удалили — снова вручную', () => {
    const g = goal({ mode: 'target', target: { start: 0, target: 30, current: 2, unit: 'дней', step: 1, habitId: 'h' } });
    setHabitSource(() => ({ days: {}, habits: [{ id: 'h', name: 'Медитация', color: '#000' }] }) as never);
    assert.equal(nextMove(g, none)?.kind, 'habit');
    setHabitSource(() => ({ days: {}, habits: [] }) as never);
    assert.equal(nextMove(g, none)?.kind, 'number');
    setHabitSource(() => null);
  });

  test('ручной процент, копилка без загруженных финансов, цель без шагов, выполненная', () => {
    assert.deepEqual(nextMove(goal({ mode: 'manual', manual: 95 }), none), { kind: 'percent', delta: 5 });
    assert.deepEqual(nextMove(goal({ mode: 'manual', manual: 40 }), none), { kind: 'percent', delta: 10 });
    setSavingsSource(() => null);
    assert.equal(nextMove(goal({ mode: 'savings', savings: { accountId: 'a', amount: 100, currency: 'KZT' } }), none), null);
    assert.deepEqual(nextMove(goal({}), none), { kind: 'first', any: false });
    assert.deepEqual(nextMove(goal({ mode: 'tasks' }), none), { kind: 'first', any: false });
    assert.equal(nextMove(goal({ status: 'done' }), none), null);
    // «следующий шаг» словами — для ассистента, как раньше
    assert.equal(nextStep(goal({ stages: [stage('s', [step('a')])] }), none), 'Шаг a');
    assert.equal(nextStep(goal({ mode: 'target', target: { start: 0, target: 2, current: 2, unit: '', step: 1 } }), none), 'Цель по числу достигнута');
  });
});

describe('цель без плана: один первый шаг', () => {
  const g = (n: number, open = 0, p: Partial<GoalIn> = {}) =>
    goal({ unplanned: true, stages: [stage('s', [...Array.from({ length: n }, (_, i) => step(`d${i}`, { done: true, doneAt: at(TODAY) })), ...Array.from({ length: open }, (_, i) => step(`o${i}`))])], ...p });

  test('первый же шаг не делает 100% и не предлагает завершить цель', () => {
    assert.equal(goalProgress(g(1), none), 20);
    assert.deepEqual(nextMove(g(1), none), { kind: 'first', any: true });
    assert.equal(goalProgress(g(0, 1), none), 0);
  });

  test('прогресс только растёт: новый шаг его не уменьшает, 100% не бывает', () => {
    assert.equal(goalProgress(g(2), none), goalProgress(g(2, 1), none));
    let prev = -1;
    for (let n = 0; n < 60; n++) {
      const v = goalProgressInfo(g(n), none).pct;
      assert.ok(v > prev && v < 100);
      prev = v;
    }
  });

  test('темпа нет (сколько всего шагов — неизвестно), прошедший срок виден', () => {
    const late = g(0, 1, { deadline: '2026-12-20' });
    assert.equal(goalPace(late, goalProgressInfo(late, none), TODAY).state, 'late');
    const soon = g(0, 1, { deadline: '2026-12-26' });
    assert.equal(goalPace(soon, goalProgressInfo(soon, none), TODAY).state, 'none');
  });

  test('старая цель с одним шагом считается по-прежнему', () => {
    const old = goal({ stages: [stage('s', [step('a', { done: true })])] });
    assert.equal(goalProgress(old, none), 100);
    assert.deepEqual(nextMove(old, none), { kind: 'finish' });
    assert.ok(!('unplanned' in old));
    assert.ok(!('unplanned' in goal({ unplanned: 'да' as never })), 'мусор в поле отбрасывается');
  });
});

describe('цели на «Сегодня»', () => {
  test('у каждой активной цели одна строка; отложенные, выполненные и архивные — нет', () => {
    const a = goal({ stages: [stage('s', [step('a'), step('b')])] });
    const r = today([a, goal({ status: 'paused' }), goal({ status: 'done' }), goal({ status: 'archived' })]);
    assert.equal(r.rows.length, 1);
    assert.equal((r.rows[0].move as { id: string }).id, 'a');
    assert.deepEqual(today([]), { rows: [], more: [] });
  });

  test('задача цели уже стоит в плане дня — второй строки нет', () => {
    const t = task({ date: TODAY });
    const g = goal({ stages: [stage('s', [step('a', { taskId: t.id }), step('b')])] });
    assert.equal(today([g], [t]).rows.length, 0);
    // просрочена — тоже в плане
    assert.equal(today([g], [{ ...t, date: '2026-12-20' }]).rows.length, 0);
    // выполнена сегодня из плана
    assert.equal(today([g], [{ ...t, done: true, completedAt: at(TODAY) }]).rows.length, 0);
    // любая другая задача этой же цели на сегодня
    const other = goal({ taskIds: [t.id], stages: [stage('s', [step('x')])] });
    assert.equal(today([other], [t]).rows.length, 0);
  });

  test('задача на будущий день сама придёт в план; без даты — видна, если её нет в «Без даты»', () => {
    const t = task({ date: '2026-12-28' });
    const g = goal({ stages: [stage('s', [step('a', { taskId: t.id })])] });
    assert.equal(today([g], [t]).rows.length, 0);
    const nd = { ...t, date: undefined } as TaskItem;
    assert.equal(today([g], [nd]).rows.length, 1);
    assert.equal(today([g], [nd], { shown: new Set([t.id]) }).rows.length, 0);
  });

  test('сделанный шаг остаётся отмеченным до завтра, завтра — следующий', () => {
    const g = goal({ stages: [stage('s', [step('a', { done: true, doneAt: at(TODAY) }), step('b'), step('c'), step('d')])] });
    const [r] = today([g]).rows;
    assert.deepEqual(r.done, { kind: 'step', id: 'a', stageId: 's', title: 'Шаг a' });
    assert.equal(r.gain, 25);
    const [n] = td.todayGoals({ goals: [g] }, none, '2026-12-26').rows;
    assert.equal(n.done, undefined);
    assert.equal((n.move as { id: string }).id, 'b');
  });

  test('последняя из нескольких отметок дня; отметка числа и процента', () => {
    const two = goal({ stages: [stage('s', [step('a', { done: true, doneAt: at(TODAY, 9) }), step('b', { done: true, doneAt: at(TODAY, 11) }), step('c')])] });
    assert.equal((today([two]).rows[0].done as { id: string }).id, 'b');
    const h = (delta: number, day = TODAY) => ({ id: `h${++seq}`, at: at(day), text: '', kind: 'target' as const, delta });
    const num = goal({ mode: 'target', target: { start: 0, target: 10, current: 3, unit: '', step: 1 }, history: [h(1, '2026-12-24'), h(1), h(1)] });
    assert.deepEqual(today([num]).rows[0].done, { kind: 'number', sum: 2 });
    // прибавили и отменили — не сделано
    const back = goal({ mode: 'target', target: { start: 0, target: 10, current: 3, unit: '', step: 1 }, history: [h(1), h(-1)] });
    assert.equal(today([back]).rows[0].done, undefined);
  });

  test('скрытые до завтра не показываются, и на их место никто не встаёт', () => {
    const gs = Array.from({ length: 5 }, () => goal({ stages: [stage('s', [step('a')])] }));
    const all = today(gs);
    assert.equal(all.rows.length, 3);
    assert.equal(all.more.length, 2);
    const hid = today(gs, [], { skipped: new Set([all.rows[0].goal.id]) });
    assert.deepEqual(hid.rows.map((r) => r.goal.id), all.rows.slice(1).map((r) => r.goal.id));
    assert.equal(hid.more.length, 2);
  });

  test('порядок: новая сегодня, стоящая и просроченная, важная, со сроком; отметка его не меняет', () => {
    const calm = goal({ start: TODAY, createdAt: at('2026-12-24'), stages: [stage('s', [step('a'), step('b')])] });
    const important = goal({ ...calm, id: 'imp', priority: 1 });
    const stalled = goal({ id: 'st', stages: [stage('s', [step('a'), step('b')])] });
    const fresh = goal({ id: 'new', createdAt: at(TODAY), stages: [stage('s', [step('a')])] });
    const ids = (gs: ReturnType<typeof goal>[]) => today(gs).rows.concat(today(gs).more).map((r) => r.goal.id);
    const order = ['new', 'st', 'imp', calm.id];
    assert.deepEqual(ids([calm, important, stalled, fresh]), order);
    const marked = goal({ ...calm, stages: [stage('s', [step('a', { done: true, doneAt: at(TODAY) }), step('b')])] });
    assert.deepEqual(ids([marked, important, stalled, fresh]), order);
    // стоявшую цель сдвинули — строка остаётся на месте до завтра
    const moved = goal({ ...stalled, stages: [stage('s', [step('a', { done: true, doneAt: at(TODAY) }), step('b')])] });
    assert.deepEqual(ids([calm, important, moved, fresh]), order);
  });

  test('цель без шагов не вытесняет готовые шаги других, но в день создания стоит первой', () => {
    const blank = goal({ id: 'blank', priority: 1 });
    const ready = goal({ id: 'ready', stages: [stage('s', [step('a')])] });
    assert.deepEqual(today([blank, ready]).rows.map((r) => r.goal.id), ['ready', 'blank']);
    assert.deepEqual(today([{ ...blank, createdAt: at(TODAY) }, ready]).rows.map((r) => r.goal.id), ['blank', 'ready']);
  });

  test('число «по привычке» не дублирует привычку', () => {
    setHabitSource(() => ({ days: {}, habits: [{ id: 'h', name: 'Медитация', color: '#000' }] }) as never);
    assert.equal(today([goal({ mode: 'target', target: { start: 0, target: 30, current: 0, unit: '', step: 1, habitId: 'h' } })]).rows.length, 0);
    setHabitSource(() => null);
  });

  test('битые данные не роняют экран: удалённый шаг, цель без целевого числа', () => {
    const d = normalizeGoalsData({ goals: [{ id: 'x', title: 'X', mode: 'target' }, { id: 'y', stages: [{ id: 's', title: 'Э' }] }, null] } as never);
    assert.doesNotThrow(() => td.todayGoals(d, none, TODAY, { week: [{ id: 'w', text: 'т', goalId: 'x', stepId: 'нет' }] }));
  });
});

describe('строка недели', () => {
  test('шаги по дням с понедельника и сколько целей стоит', () => {
    // 25.12.2026 — пятница, понедельник — 21-е
    const g = goal({ stages: [stage('s', [step('a', { done: true, doneAt: at('2026-12-20') }), step('b', { done: true, doneAt: at('2026-12-21') }), step('c', { done: true, doneAt: at(TODAY) }), step('d')])] });
    const stalled = goal({ stages: [stage('s', [step('a')])] });
    const d = { ...m.emptyGoalsData(), goals: [g, stalled, goal({ status: 'paused' })] };
    assert.deepEqual(m.weekMoves(d, none, TODAY), { days: [1, 0, 0, 0, 1, 0, 0], steps: 2, stalled: 1 });
  });

  test('день обзора — воскресенье и понедельник', () => {
    assert.deepEqual(['2026-12-26', '2026-12-27', '2026-12-28', '2026-12-29'].map((x) => m.isReviewDay(x)), [false, true, true, false]);
  });
});

describe('план недели из шагов целей', () => {
  const a = goal({ id: 'A', stages: [stage('s', [step('a1', { done: true }), step('a2'), step('a3'), step('a4')])] });
  const b = goal({ id: 'B', stages: [stage('t', [step('b1')])] });

  test('подсказки: по одному шагу от каждой цели, потом вторые; взятые — не повторяются', () => {
    const h = td.weekHints({ goals: [a, b] }, none, TODAY);
    assert.deepEqual(h.map((x) => x.stepId), ['a2', 'b1', 'a3']);
    assert.deepEqual(td.weekHints({ goals: [a, b] }, none, TODAY, new Set(['a2'])).map((x) => x.stepId), ['a3', 'b1', 'a4']);
    assert.deepEqual(td.weekHints({ goals: [goal({ status: 'paused', stages: [stage('s', [step('z')])] })] }, none, TODAY), []);
  });

  test('шаг выполнен в цели — результат получился; цели нет — остаётся отметка плана', () => {
    const plan: WeekGoal[] = [
      { id: '1', text: 'x', goalId: 'A', stepId: 'a1' },
      { id: '2', text: 'y', goalId: 'A', stepId: 'a2', done: true, viaStep: true },
      { id: '3', text: 'z', goalId: 'нет', stepId: 'a2', done: true },
      { id: '4', text: 'свой' },
    ];
    assert.deepEqual(td.weekWithSteps(plan, { goals: [a, b] }, none).map((w) => !!w.done), [true, false, true, false]);
    assert.deepEqual(td.weekWithSteps(plan, null, none), plan, 'цели не загружены — план как есть');
  });

  test('отметку сняли с шага — снята и в плане; поставленную в самом плане шаг не отменяет', () => {
    const [on] = td.weekWithSteps([{ id: '1', text: 'x', goalId: 'A', stepId: 'a1' }], { goals: [a, b] }, none);
    assert.deepEqual(on, { id: '1', text: 'x', goalId: 'A', stepId: 'a1', done: true, viaStep: true });
    const undone = { ...on, goalId: 'B', stepId: 'b1' };
    assert.deepEqual(td.weekWithSteps([undone], { goals: [a, b] }, none), [{ id: '1', text: 'x', goalId: 'B', stepId: 'b1' }]);
    const byHand = { id: '2', text: 'y', goalId: 'B', stepId: 'b1', done: true };
    assert.deepEqual(td.weekWithSteps([byHand], { goals: [a, b] }, none), [byHand]);
  });

  test('шаг из плана недели на «Сегодня» второй раз не показывается', () => {
    assert.equal(today([b], [], { week: [{ id: '1', text: 'x', goalId: 'B', stepId: 'b1' }] }).rows.length, 0);
    assert.equal(today([b], [], { week: [{ id: '1', text: 'x' }] }).rows.length, 1);
  });
});

describe('старая версия на другом устройстве', () => {
  test('поля 1.64 переживают нормализацию и слияние', () => {
    const mine = { ...m.emptyGoalsData(), goals: [goal({ id: 'g', unplanned: true, stages: [stage('s', [step('a')])], updatedAt: 10 })] };
    // старая версия переименовала цель и сохранила незнакомое поле как есть
    const theirs = { ...mine, goals: [{ ...mine.goals[0], title: 'Новое имя', updatedAt: 20 }] };
    const out = normalizeGoalsData(mergeValues('goals', mine, theirs) as never);
    assert.equal(out.goals[0].title, 'Новое имя');
    assert.equal(out.goals[0].unplanned, true);
    assert.equal(out.goals[0].stages[0].steps[0].id, 'a');
  });
});
