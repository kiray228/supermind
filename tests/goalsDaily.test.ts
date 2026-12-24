/** 1.64: отметка цели в одно касание и «Отменить», шаги без захода в цель, план недели закрывает шаг */
import { test, describe, before } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/appHooks.ts';

const tasks = await import('../src/tasks/store.ts');
const goals = await import('../src/goals/store.ts');
const { goalProgress, makeTaskLookup, nextMove } = await import('../src/goals/model.ts');
const { useApp } = await import('../src/store/appStore.ts');
const { addDaysYmd, todayYmd } = await import('../src/utils/mapTasks.ts');

const look = () => makeTaskLookup(tasks.useTasks.getState().data?.tasks);
const get = (id: string) => goals.getGoal(id)!;
const next = (id: string) => nextMove(get(id), look())!;
const tap = (id: string) => goals.doMove(id, next(id));
const undo = () => {
  const a = useApp.getState().toastAction;
  assert.equal(a?.label, 'Отменить', `сообщение: ${useApp.getState().toast}`);
  a!.run();
};
const stage = (steps: string[]) => ({ id: 's', title: 'Шаги', taskIds: [], steps: steps.map((title, i) => ({ id: `p${i}`, title, done: false })) });

before(async () => {
  await tasks.ensureTasks();
  await goals.ensureGoals();
});

describe('одно касание и «Отменить»', () => {
  test('шаг: отмечен, отмена возвращает как было — и в истории тоже', () => {
    const g = goals.addGoal({ title: 'Книга', stages: [stage(['а', 'б', 'в', 'г', 'д'])] })!;
    const hist = get(g.id).history.length;
    tap(g.id);
    assert.equal(goalProgress(get(g.id), look()), 20);
    assert.equal((next(g.id) as { id: string }).id, 'p1');
    undo();
    assert.equal(goalProgress(get(g.id), look()), 0);
    assert.equal(get(g.id).history.length, hist, 'снятая отметка не осталась в истории');
  });

  test('шаг, из которого сделана задача: отмена снимает и шаг, и задачу', async () => {
    const g = goals.addGoal({ title: 'Права', stages: [stage(['а', 'б', 'в', 'г', 'д'])] })!;
    const id = (await goals.createGoalTask(g.id, 'а', { stageId: 's', stepId: 'p0' }))!;
    tap(g.id);
    assert.equal(tasks.getTask(id)!.done, true);
    undo();
    assert.equal(tasks.getTask(id)!.done, false);
    assert.equal(get(g.id).stages[0].steps[0].done, false);
  });

  test('число: +1 и отмена; второе касание отменяется отдельно', () => {
    const g = goals.addGoal({ title: '100 книг', mode: 'target', target: { start: 0, target: 100, current: 4, unit: 'книг', step: 1 } })!;
    const hist = get(g.id).history.length;
    tap(g.id);
    tap(g.id);
    assert.equal(get(g.id).target!.current, 6);
    undo();
    assert.equal(get(g.id).target!.current, 5);
    assert.equal(get(g.id).history.length, hist + 1);
  });

  test('ручной процент: отмена второго касания возвращает первое', () => {
    const g = goals.addGoal({ title: 'Ремонт', mode: 'manual', manual: 0 })!;
    tap(g.id);
    assert.equal(get(g.id).manual, 10);
    tap(g.id);
    assert.equal(get(g.id).manual, 20);
    undo();
    assert.equal(get(g.id).manual, 10);
    assert.equal(get(g.id).history.filter((h) => h.kind === 'manual').at(-1)?.pct, 10);
  });

  test('последний шаг: «Завершить цель?» важнее «Отменить»; завершение тоже отменяется', () => {
    const g = goals.addGoal({ title: 'Почти', stages: [{ ...stage(['а', 'б']), steps: [{ id: 'p0', title: 'а', done: true }, { id: 'p1', title: 'б', done: false }] }] })!;
    tap(g.id);
    assert.equal(useApp.getState().toastAction?.label, 'Завершить');
    assert.equal(next(g.id).kind, 'finish');
    tap(g.id);
    assert.equal(get(g.id).status, 'done');
    undo();
    assert.equal(get(g.id).status, 'active');
  });
});

describe('цель с одним первым шагом', () => {
  test('первый шаг сделан — не «100%, завершить?», а «какой следующий»', () => {
    const g = goals.addGoal({ title: 'Полумарафон', unplanned: true, stages: [stage(['Купить кроссовки'])] })!;
    tap(g.id);
    assert.equal(useApp.getState().toastAction?.label, 'Отменить');
    assert.deepEqual(next(g.id), { kind: 'first', any: true });
    // следующий шаг встаёт в тот же этап
    goals.addSteps(g.id, ['Пробежать 2 км']);
    assert.equal(get(g.id).stages.length, 1);
    assert.equal(get(g.id).unplanned, true);
  });

  test('разбили на шаги — план есть: обычный прогресс; отмена возвращает прежнее', () => {
    const g = goals.addGoal({ title: 'Сайт', unplanned: true, stages: [stage(['Выбрать имя'])] })!;
    tap(g.id);
    goals.addSteps(g.id, ['Макет', 'Тексты', 'Запуск']);
    assert.equal(get(g.id).unplanned, undefined);
    assert.equal(goalProgress(get(g.id), look()), 25);
    undo();
    assert.equal(get(g.id).unplanned, true);
    assert.equal(get(g.id).stages[0].steps.length, 1);
  });

  test('шаги для цели без этапов: появляется этап «Шаги», отмена убирает и его; пустые строки не добавляются', () => {
    const g = goals.addGoal({ title: 'Без шагов', mode: 'manual', manual: 0 })!;
    assert.deepEqual(goals.addSteps(g.id, ['  ', '']), []);
    goals.addSteps(g.id, [' Позвонить ']);
    assert.equal(get(g.id).mode, 'stages');
    assert.deepEqual(get(g.id).stages.map((s) => [s.title, s.steps.map((x) => x.title)]), [['Шаги', ['Позвонить']]]);
    undo();
    assert.equal(get(g.id).mode, 'manual');
    assert.equal(get(g.id).stages.length, 0);
  });

  test('ручным процентом уже пользовались — способ счёта не меняем', () => {
    const g = goals.addGoal({ title: 'Ремонт 2', mode: 'manual', manual: 30 })!;
    goals.addSteps(g.id, ['Плитка']);
    assert.equal(get(g.id).mode, 'manual');
    assert.equal(goalProgress(get(g.id), look()), 30);
  });
});

describe('отметка по id (план недели)', () => {
  test('закрывает и открывает шаг, этап и задачу; лишний раз не переключает', () => {
    const tk = tasks.addTask({ title: 'Задача цели' })!;
    const g = goals.addGoal({ title: 'Всё сразу', taskIds: [tk.id], stages: [stage(['а', 'б', 'в']), { id: 'e', title: 'Этап', steps: [], taskIds: [] }] })!;
    for (const id of ['p0', 'e', tk.id]) {
      assert.equal(goals.markStep(g.id, id, true), true);
      assert.equal(goals.markStep(g.id, id, true), false, 'уже отмечен');
    }
    assert.equal(get(g.id).stages[0].steps[0].done, true);
    assert.equal(get(g.id).stages[1].done, true);
    assert.equal(tasks.getTask(tk.id)!.done, true);
    goals.markStep(g.id, 'e', false);
    assert.equal(get(g.id).stages[1].done, false);
    assert.equal(goals.markStep(g.id, 'нет такого', true), false);
    assert.equal(goals.markStep('нет цели', 'p0', true), false);
  });
});

describe('скрыть до завтра', () => {
  test('сегодня скрыта, завтра — снова видна; вернуть можно сразу', () => {
    const day = todayYmd();
    goals.skipGoal('g1', true);
    goals.skipGoal('g2', true);
    assert.deepEqual([...goals.skippedGoals()], ['g1', 'g2']);
    goals.skipGoal('g1', false);
    assert.deepEqual([...goals.skippedGoals()], ['g2']);
    assert.equal(goals.skippedGoals(addDaysYmd(day, 1)).size, 0);
    localStorage.setItem('sm-goals-skip', '{битое');
    assert.equal(goals.skippedGoals().size, 0);
  });
});
