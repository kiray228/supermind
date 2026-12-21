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

describe('темп и прогноз (линия темпа)', () => {
  const { goalPace, paceNeed, needText, paceLabel } = m;
  const jan1 = new Date(2026, 0, 1).getTime();
  const year = (p: Partial<GoalIn> = {}) => goal({ period: 'year', start: '2026-01-01', deadline: '2026-12-31', createdAt: jan1, mode: 'manual', ...p });
  const info = (pct: number, done = 0, total = 0) => ({ pct, done, total });

  test('середина года: 20% — отстаёт, 50% — в графике, 70% — опережает', () => {
    const g = year();
    const today = '2026-07-02';
    const behind = goalPace(g, info(20), today);
    assert.equal(behind.state, 'behind');
    assert.ok(behind.expected >= 49 && behind.expected <= 51, String(behind.expected));
    assert.equal(paceLabel(behind), `Отстаёт на ${Math.round(-behind.diff)}%`);
    assert.equal(goalPace(g, info(50), today).state, 'on');
    assert.equal(goalPace(g, info(70), today).state, 'ahead');
  });

  test('в начале пути не ругаем: ожидалось меньше 15% — «в графике»', () => {
    assert.equal(goalPace(year(), info(0), '2026-01-20').state, 'on');
  });

  test('цель на год, заведённая в ноябре, считает темп со дня создания', () => {
    const g = year({ createdAt: new Date(2026, 10, 1).getTime() });
    const p = goalPace(g, info(0), '2026-11-03');
    assert.equal(p.state, 'on');
    assert.ok(p.expected < 10);
  });

  test('прогноз: 10% за 10 дней — ещё 90 дней', () => {
    const p = goalPace(year(), info(10), '2026-01-10');
    assert.equal(p.forecast, '2026-04-10');
    // свой темп за последние недели (из графика) важнее среднего
    assert.equal(goalPace(year(), info(10), '2026-01-10', 3).forecast, '2026-02-09');
  });

  test('без движения и в первые дни прогноза нет; без срока — только прогноз', () => {
    assert.equal(goalPace(year(), info(0), '2026-03-01').forecast, undefined);
    assert.equal(goalPace(year(), info(5), '2026-01-02').forecast, undefined);
    const free = goal({ start: '2026-01-01', createdAt: jan1, mode: 'manual' });
    const p = goalPace(free, info(10), '2026-01-10');
    assert.equal(p.state, 'none');
    assert.equal(p.forecast, '2026-04-10');
  });

  test('выполненная, отложенная и дошедшая до 100% — без темпа; срок прошёл — late', () => {
    assert.equal(goalPace(year({ status: 'done' }), info(40), '2026-07-01').state, 'none');
    assert.equal(goalPace(year({ status: 'paused' }), info(40), '2026-07-01').state, 'none');
    assert.equal(goalPace(year(), info(100), '2026-07-01').state, 'none');
    assert.equal(goalPace(year(), info(60), '2027-01-05').state, 'late');
  });

  test('чтобы успеть: число — в удобном периоде, перед сроком — «до срока»', () => {
    const books = year({ mode: 'target', deadline: '2026-03-11', target: { start: 0, target: 12, current: 2, unit: 'книг', step: 1 } });
    // 10 книг за 70 дней → 1 в неделю
    const n = paceNeed(books, info(16.7), '2026-01-01');
    assert.deepEqual(n, { amount: 1, per: 'week', kind: 'target', unit: 'книг' });
    assert.equal(needText(n!), '+1 книг в неделю');
    // 10 книг за 5 дней — 2 в день
    assert.deepEqual(paceNeed(books, info(16.7), '2026-03-07'), { amount: 2, per: 'day', kind: 'target', unit: 'книг' });
    // 3 книги за 5 дней — меньше одной в день, неделя длиннее срока: «+3 книг до срока»
    const near = { ...books, target: { ...books.target!, current: 9 } };
    const last = paceNeed(near, info(75), '2026-03-07');
    assert.equal(last?.per, 'end');
    assert.equal(last?.amount, 3);
    assert.equal(needText(last!), '+3 книг до срока');
    // много за короткий срок — в день
    const run = year({ mode: 'target', deadline: '2026-01-10', target: { start: 0, target: 100, current: 0, unit: 'км', step: 1 } });
    assert.deepEqual(paceNeed(run, info(0), '2026-01-01'), { amount: 10, per: 'day', kind: 'target', unit: 'км' });
  });

  test('чтобы успеть: шаги этапов — с долями, по-русски «≈1,5 шага»', () => {
    const g = year({ mode: 'stages', deadline: '2026-01-28' });
    const n = paceNeed(g, info(40, 4, 10), '2026-01-01');
    // осталось 6 шагов за 28 дней → 1,5 в неделю
    assert.equal(n?.per, 'week');
    assert.equal(n?.amount, 1.5);
    assert.equal(needText(n!), '≈1,5 шага в неделю');
  });
});
