/** Цели как у лучших приложений: подзадачи в процентах, темп и прогноз, график, привычки, обзор недели */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/srcHooks.ts';
import type { TaskItem } from '../src/tasks/model.ts';

const m = await import('../src/goals/model.ts');
const { goalProgress, goalProgressInfo, makeTaskLookup, normalizeGoal, stageUnits, taskShare, taskSubs } = m;

type GoalIn = Parameters<typeof normalizeGoal>[0];
const goal = (g: Partial<GoalIn>) => normalizeGoal({ id: 'g', title: 'Цель', ...g } as GoalIn);

let seq = 0;
function task(p: Partial<TaskItem> = {}): TaskItem {
  seq++;
  return { id: `t${seq}`, title: `Задача ${seq}`, listId: 'inbox', done: false, createdAt: 1, updatedAt: 1, priority: 0, tags: [], reminders: [], checklist: [], order: seq, ...p } as TaskItem;
}
const ck = (done: boolean[]) => done.map((d, i) => ({ id: `c${i}`, text: `п${i}`, done: d }));

describe('подзадачи двигают цель (пожелание №19)', () => {
  test('задача с чек-листом 2 из 4 — половина задачи', () => {
    const a = task({ checklist: ck([true, true, false, false]) });
    const b = task();
    const look = makeTaskLookup([a, b]);
    assert.deepEqual(taskSubs(a, look), { done: 2, total: 4 });
    assert.equal(taskShare(a, look), 0.5);
    const g = goal({ mode: 'tasks', taskIds: [a.id, b.id] });
    const info = goalProgressInfo(g, look);
    assert.equal(info.pct, 25);
    // в подписи «выполнено N из M» — только задачи, выполненные целиком
    assert.equal(info.done, 0);
    assert.equal(goalProgress(g, look), 25);
  });

  test('подзадачи-задачи (из пунктов чек-листа) тоже считаются', () => {
    const parent = task({ checklist: ck([false]) });
    const kid1 = task({ parentId: parent.id, done: true });
    const kid2 = task({ parentId: parent.id, wontDo: true });
    const gone = task({ parentId: parent.id, deleted: Date.now() });
    const look = makeTaskLookup([parent, kid1, kid2, gone]);
    assert.deepEqual(taskSubs(parent, look), { done: 2, total: 3 });
  });

  test('все подзадачи отмечены, а задача — нет: почти, но не 100%', () => {
    const a = task({ checklist: ck([true, true]) });
    const look = makeTaskLookup([a]);
    assert.ok(taskShare(a, look) < 1);
    assert.equal(goalProgress(goal({ mode: 'tasks', taskIds: [a.id] }), look), 99);
  });

  test('выполненная задача — целиком, повторяющаяся — без частичного прогресса', () => {
    const done = task({ done: true, checklist: ck([false, false]) });
    const rep = task({ repeat: { freq: 'daily', interval: 1 } as TaskItem['repeat'], checklist: ck([true, false]) });
    const look = makeTaskLookup([done, rep]);
    assert.equal(taskShare(done, look), 1);
    assert.equal(taskShare(rep, look), 0);
    assert.equal(taskSubs(rep, look), null);
  });

  test('этапы: шаг-задача с подзадачами даёт долю, подпись «из» — целые шаги', () => {
    const tk = task({ checklist: ck([true, false, false, false]) });
    const look = makeTaskLookup([tk]);
    const g = goal({
      mode: 'stages',
      stages: [
        { id: 's1', title: 'Этап', taskIds: [], steps: [
          { id: 'a', title: 'Шаг', done: true },
          { id: 'b', title: 'Шаг-задача', done: false, taskId: tk.id },
        ] },
      ],
    });
    const u = stageUnits(g.stages[0], look);
    assert.equal(u.done, 1);
    assert.equal(u.total, 2);
    assert.equal(u.share, 1.25);
    assert.equal(goalProgress(g, look), 63);
  });

  test('без подзадач всё как раньше', () => {
    const a = task({ done: true });
    const b = task();
    const look = makeTaskLookup([a, b]);
    assert.equal(goalProgress(goal({ mode: 'tasks', taskIds: [a.id, b.id] }), look), 50);
    // поиск без подзадач (как в старом коде и тестах) — тоже работает
    const plain = (id: string) => (id === a.id ? a : id === b.id ? b : undefined);
    assert.equal(goalProgress(goal({ mode: 'tasks', taskIds: [a.id, b.id] }), plain), 50);
  });
});

