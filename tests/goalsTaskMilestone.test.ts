/**
 * Вехи цели, когда задачу или подзадачу отмечают не в карточке цели, а в разделе «Задачи» (tasks/store):
 * цели ставят обёртку setDoneWrap и поздравляют с 25/50/75% и «Прогресс 100%», один раз на отметку.
 */
import { test, describe, before } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/appHooks.ts';

const tasks = await import('../src/tasks/store.ts');
const goals = await import('../src/goals/store.ts');
const { useApp } = await import('../src/store/appStore.ts');

/** все сообщения, показанные за время fn */
function toastsOf(fn: () => void): string[] {
  const seen: string[] = [];
  const un = useApp.subscribe((s, p) => {
    if (s.toast && (s.toast !== p.toast || s.toastAction !== p.toastAction)) seen.push(String(s.toast));
  });
  try {
    fn();
  } finally {
    un();
  }
  return seen;
}

before(async () => {
  await tasks.ensureTasks();
  await goals.ensureGoals();
});

describe('вехи цели при отметке задачи в «Задачах»', () => {
  test('25% и 75% — сообщение, 50% — конфетти, 100% — «Завершить цель?»', () => {
    const g = goals.addGoal({ title: 'Ремонт кухни', mode: 'tasks' })!;
    const ids = ['Обои', 'Плитка', 'Свет', 'Мебель'].map((title) => tasks.addTask({ title })!.id);
    for (const id of ids) goals.linkTask(g.id, id);
    goals.clearCelebration();

    const m25 = toastsOf(() => tasks.toggleDone(ids[0]));
    assert.ok(m25.some((x) => x.includes('Ремонт кухни')), `25%: ${m25.join(' | ')}`);

    toastsOf(() => tasks.toggleDone(ids[1]));
    const c = goals.useGoals.getState().celebrate;
    assert.ok(c?.half, 'половина пути — конфетти');
    assert.equal(c?.title, 'Ремонт кухни');

    const m75 = toastsOf(() => tasks.toggleDone(ids[2]));
    assert.ok(m75.some((x) => x.includes('Ремонт кухни')), `75%: ${m75.join(' | ')}`);

    const m100 = toastsOf(() => tasks.toggleDone(ids[3]));
    assert.equal(m100.filter((x) => x.includes('100%')).length, 1, `100% — один раз: ${m100.join(' | ')}`);
  });

  test('подзадачи (чек-лист) тоже двигают вехи', () => {
    const g = goals.addGoal({ title: 'Права', mode: 'tasks' })!;
    const task = tasks.addTask({ title: 'Подготовка' })!;
    tasks.updateChecklist(task.id, () => [
      { id: 'a', text: 'Теория', done: false },
      { id: 'b', text: 'Вождение', done: false },
    ]);
    goals.linkTask(g.id, task.id);
    goals.clearCelebration();
    // 1 из 2 подзадач — половина задачи — половина цели
    toastsOf(() => tasks.updateChecklist(task.id, (c) => c.map((x) => (x.id === 'a' ? { ...x, done: true } : x))));
    assert.ok(goals.useGoals.getState().celebrate?.half, 'половина пути по подзадачам');
  });

  test('отметка из карточки цели поздравляет один раз (без двойного «100%»)', () => {
    const g = goals.addGoal({ title: 'Одна задача', mode: 'tasks' })!;
    const id = tasks.addTask({ title: 'Сделать' })!.id;
    goals.linkTask(g.id, id);
    const seen = toastsOf(() => goals.toggleGoalTask(g.id, id));
    assert.equal(seen.filter((x) => x.includes('100%')).length, 1, seen.join(' | '));
  });

  test('задача без цели — без поздравлений целей', () => {
    const id = tasks.addTask({ title: 'Просто задача' })!.id;
    const seen = toastsOf(() => tasks.toggleDone(id));
    assert.ok(!seen.some((x) => x.includes('100%') || x.includes('пути')), seen.join(' | '));
  });
});
