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

describe('график прогресса', () => {
  const { progressSeries, seriesGain, recentRate } = m;
  const at = (d: number, mo = 0) => new Date(2026, mo, d, 12).getTime();
  const base = { start: '2026-01-01', createdAt: at(1), period: 'custom' as const };
  const last = (s: { p: number }[]) => Math.round(s[s.length - 1].p);
  const day = (s: { d: string; p: number }[], d: string) => Math.round(s.find((x) => x.d === d)!.p);

  test('число: по истории прибавлений, последняя точка — текущий прогресс', () => {
    const g = goal({
      ...base,
      mode: 'target',
      target: { start: 0, target: 10, current: 6, unit: '', step: 1 },
      history: [
        { id: 'h1', at: at(3), text: '+2', delta: 2, kind: 'target' },
        { id: 'h2', at: at(5), text: '+4', delta: 4, kind: 'target' },
      ],
    });
    const s = progressSeries(g, makeTaskLookup([]), '2026-01-06');
    assert.deepEqual(
      s.map((x) => Math.round(x.p)),
      [0, 0, 20, 20, 60, 60],
    );
    assert.equal(s[0].d, '2026-01-01');
    // значение поменяли в редакторе без записи — разница уходит в начальную точку
    const g2 = { ...g, target: { ...g.target!, current: 8 } };
    const s2 = progressSeries(g2, makeTaskLookup([]), '2026-01-06');
    assert.equal(day(s2, '2026-01-01'), 20);
    assert.equal(last(s2), 80);
  });

  test('этапы: шаги, задачи и подзадачи — в свои дни', () => {
    const tk = task({ done: true, completedAt: at(4), checklist: [{ id: 'c1', text: 'а', done: true, doneAt: at(2) }, { id: 'c2', text: 'б', done: true, doneAt: at(3) }] });
    const g = goal({
      ...base,
      mode: 'stages',
      stages: [
        {
          id: 's',
          title: 'Этап',
          taskIds: [],
          steps: [
            { id: 'a', title: 'Шаг', done: true, doneAt: at(2) },
            { id: 'b', title: 'Задача', done: false, taskId: tk.id },
          ],
        },
      ],
    });
    const s = progressSeries(g, makeTaskLookup([tk]), '2026-01-05');
    // 2 шага по 50%: шаг 2-го; задача шага — по четверти за подзадачи 2-го и 3-го, остаток 0 в день выполнения
    assert.deepEqual(
      s.map((x) => Math.round(x.p)),
      [0, 75, 100, 100, 100],
    );
  });

  test('ручной процент: из истории (и из текста старых записей)', () => {
    const g = goal({
      ...base,
      mode: 'manual',
      manual: 70,
      history: [
        { id: 'h1', at: at(2), text: 'Прогресс: 30%', kind: 'manual' },
        { id: 'h2', at: at(4), text: 'Progress: 70%', kind: 'manual', pct: 70 },
      ],
    });
    const s = progressSeries(g, makeTaskLookup([]), '2026-01-05');
    assert.deepEqual(
      s.map((x) => Math.round(x.p)),
      [0, 30, 30, 70, 70],
    );
  });

  test('прирост за неделю и темп за последние недели', () => {
    const tasks = Array.from({ length: 10 }, (_, i) => task(i < 4 ? { done: true, completedAt: at(10 + i * 3) } : {}));
    const g = goal({ ...base, mode: 'tasks', taskIds: tasks.map((x) => x.id) });
    const s = progressSeries(g, makeTaskLookup(tasks), '2026-01-31');
    assert.equal(last(s), 40);
    // задачи выполнены 10, 13, 16 и 19 января: за неделю до 31-го — ничего, за две — одна (10%)
    assert.equal(seriesGain(s, 7, '2026-01-31'), 0);
    assert.equal(Math.round(seriesGain(s, 14, '2026-01-31')!), 10);
    const r = recentRate(s, '2026-01-31');
    assert.ok(r && Math.abs(r - 40 / 28) < 0.01, String(r));
  });

  test('выполненная цель: график заканчивается в день выполнения на 100%', () => {
    const g = goal({ ...base, mode: 'manual', manual: 80, status: 'done', completedAt: at(3) });
    const s = progressSeries(g, makeTaskLookup([]), '2026-01-20');
    assert.equal(s[s.length - 1].d, '2026-01-03');
    assert.equal(last(s), 100);
  });

  test('копилка: по движениям счёта', async () => {
    const { setSavingsSource } = await import('../src/goals/savings.ts');
    const fin = {
      accounts: [{ id: 'acc', name: 'Копилка', currency: 'KZT', initial: 0 }, { id: 'card', name: 'Карта', currency: 'KZT', initial: 0 }],
      transactions: [
        { id: 'x1', type: 'transfer', amount: 20000, accountId: 'card', toAccountId: 'acc', date: '2026-01-02' },
        { id: 'x2', type: 'transfer', amount: 30000, accountId: 'card', toAccountId: 'acc', date: '2026-01-04' },
      ],
      prefs: { mainCurrency: 'KZT', rates: {} },
    };
    setSavingsSource(() => fin as never);
    try {
      const g = goal({ ...base, mode: 'savings', savings: { accountId: 'acc', amount: 100000, currency: 'KZT' } });
      const s = progressSeries(g, makeTaskLookup([]), '2026-01-05');
      assert.deepEqual(
        s.map((x) => Math.round(x.p)),
        [0, 20, 20, 50, 50],
      );
    } finally {
      setSavingsSource(() => null);
    }
  });
});

describe('привычки двигают цель', async () => {
  const hl = await import('../src/goals/habitLink.ts');
  const { habitTally, habitTargetValue, goalHabits, linkableHabits, setHabitSource } = hl;
  const { progressSeries, nextStep } = m;
  type Habit = import('../src/types.ts').Habit;
  type PlannerData = import('../src/types.ts').PlannerData;
  const med: Habit = { id: 'med', name: 'Медитация', color: '#8b5cf6' };
  const water: Habit = { id: 'water', name: 'Вода', color: '#0ea5e9', target: 8 };
  const quit: Habit = { id: 'sugar', name: 'Без сахара', color: '#ec4899', kind: 'quit' };
  const gone: Habit = { id: 'old', name: 'Старая', color: '#000', deleted: true };
  const p: PlannerData = {
    habits: [med, water, quit, gone],
    days: {
      '2025-12-31': { journal: '', tasks: [], habits: ['med'] },
      '2026-01-02': { journal: '', tasks: [], habits: ['med'], habitCounts: { water: 5 } },
      '2026-01-03': { journal: '', tasks: [], habitCounts: { water: 8 } },
      '2026-01-05': { journal: '', tasks: [], habits: ['med'] },
    },
  };

  test('итог привычки: дни с отметкой, у счётчика — сумма', () => {
    assert.equal(habitTally(p.days, med, '2026-01-01'), 2);
    assert.equal(habitTally(p.days, water, '2026-01-01'), 13);
  });

  test('цели — только обычные привычки; удалённые не находятся', () => {
    assert.deepEqual(linkableHabits(p).map((h) => h.id), ['med', 'water']);
    assert.deepEqual(goalHabits({ habitIds: ['old', 'med', 'nope'] }, p).map((h) => h.id), ['med']);
  });

  test('число по привычке: начальное + отметки с начала цели; без данных — сохранённое значение', () => {
    const g = goal({ mode: 'target', start: '2026-01-01', createdAt: new Date(2026, 0, 1).getTime(), target: { start: 0, target: 30, current: 0, unit: 'дней', step: 1, habitId: 'med' } });
    assert.equal(habitTargetValue(g, p), 2);
    assert.equal(habitTargetValue(g, null), null);
    // вниз (сбросить вес) — привычкой не считается
    assert.equal(habitTargetValue({ ...g, target: { ...g.target!, start: 80, target: 70 } }, p), null);
    setHabitSource(() => p);
    try {
      const look = makeTaskLookup([]);
      const info = goalProgressInfo(g, look);
      assert.equal(info.done, 2);
      assert.equal(Math.round(info.pct), 7);
      assert.equal(nextStep(g, look), 'Осталось 28 дней');
      // график — по дням отметок
      const s = progressSeries(g, look, '2026-01-05');
      assert.deepEqual(
        s.map((x) => Math.round(x.p * 10) / 10),
        [0, 3.3, 3.3, 3.3, 6.7],
      );
    } finally {
      setHabitSource(() => null);
    }
    // привычки не загружены — работает как обычное число (старые версии видят target.current)
    assert.equal(goalProgressInfo({ ...g, target: { ...g.target!, current: 6 } }, makeTaskLookup([])).pct, 20);
  });

  test('normalizeGoal: habitIds — только строки; битое поле убирается', () => {
    assert.deepEqual(normalizeGoal({ id: 'x', habitIds: ['a', 5, ''] } as unknown as GoalIn).habitIds, ['a']);
    assert.equal('habitIds' in normalizeGoal({ id: 'x', habitIds: 'a' } as unknown as GoalIn), false);
  });
});

describe('обзор недели', async () => {
  const { lastMoveDay, stalledDays, reviewDue, reviewGoals, lastCheckin, weekSummary, emptyGoalsData, normalizeGoalsData, REVIEW_ID } = m;
  const { reviewReminders, goalReminders } = await import('../src/goals/reminders.ts');
  const at = (d: number, mo = 0) => new Date(2026, mo, d, 12).getTime();
  const look = makeTaskLookup([]);
  const tgt = { start: 0, target: 10, current: 2, unit: '', step: 1 };

  test('без движения: от последнего события (не раньше начала); отметка «как идёт» движением не считается', () => {
    const g = goal({
      mode: 'target',
      start: '2026-01-01',
      createdAt: at(1),
      target: tgt,
      history: [
        { id: 'h1', at: at(3), text: '+2', delta: 2, kind: 'target' },
        { id: 'c1', at: at(20), text: '🟢 Идёт по плану', kind: 'checkin', mood: 'good' },
      ],
    });
    assert.equal(lastMoveDay(g, look, '2026-01-25'), '2026-01-03');
    assert.equal(stalledDays(g, look, '2026-01-16'), null);
    assert.equal(stalledDays(g, look, '2026-01-17'), 14);
    // отложенная и достигнутая — не «застряли»
    assert.equal(stalledDays({ ...g, status: 'paused' }, look, '2026-02-01'), null);
    assert.equal(stalledDays({ ...g, target: { ...tgt, current: 10 } }, look, '2026-02-01'), null);
    // новая цель без событий — считаем от начала
    const fresh = goal({ mode: 'manual', start: '2026-01-10', createdAt: at(10) });
    assert.equal(stalledDays(fresh, look, '2026-01-23'), null);
    assert.equal(stalledDays(fresh, look, '2026-01-24'), 14);
  });

  test('шаги этапов и задачи сдвигают «последнее движение»', () => {
    const done = task({ done: true, completedAt: at(15) } as Partial<TaskItem>);
    const lk = makeTaskLookup([done]);
    const g = goal({
      start: '2026-01-01',
      createdAt: at(1),
      stages: [{ id: 's', title: 'Этап', done: false, steps: [{ id: 'a', title: 'шаг', done: true, doneAt: at(12) }, { id: 'b', title: 'шаг 2', done: false }], taskIds: [done.id] }],
    } as Partial<GoalIn>);
    assert.equal(lastMoveDay(g, lk, '2026-01-30'), '2026-01-15');
  });

  test('пора ли обзор: неделя с прошлого (или с первой цели), «позже» и выключатель', () => {
    const d = emptyGoalsData();
    assert.equal(reviewDue(d, '2026-01-20'), false);
    d.goals.push(goal({ id: 'a', createdAt: at(15) }));
    assert.equal(reviewDue(d, '2026-01-20'), false);
    assert.equal(reviewDue(d, '2026-01-22'), true);
    d.prefs.reviewAt = '2026-01-18';
    assert.equal(reviewDue(d, '2026-01-24'), false);
    assert.equal(reviewDue(d, '2026-01-25'), true);
    d.prefs.reviewSnooze = '2026-01-27';
    assert.equal(reviewDue(d, '2026-01-27'), false);
    assert.equal(reviewDue(d, '2026-01-28'), true);
    d.prefs.reviewOff = true;
    assert.equal(reviewDue(d, '2026-01-28'), false);
  });

  test('порядок обзора: застрявшие, отстающие, остальные; отложенных нет', () => {
    const base = { mode: 'manual' as const, start: '2026-01-01', deadline: '2026-03-01', createdAt: at(1) };
    const hist = (pct: number, d: number) => [{ id: `m${d}`, at: at(d), text: `Прогресс: ${pct}%`, kind: 'manual' as const, pct }];
    const d = emptyGoalsData();
    d.goals.push(
      goal({ ...base, id: 'ok', manual: 50, history: hist(50, 25) }),
      goal({ ...base, id: 'behind', manual: 5, history: hist(5, 28) }),
      goal({ ...base, id: 'stuck', manual: 30, history: hist(30, 5) }),
      goal({ ...base, id: 'paused', status: 'paused' }),
    );
    assert.deepEqual(reviewGoals(d, look, '2026-01-30').map((g) => g.id), ['stuck', 'behind', 'ok']);
  });

  test('итог недели и последняя отметка «как идёт»', () => {
    const g = goal({
      id: 'x',
      mode: 'manual',
      manual: 40,
      start: '2026-01-01',
      createdAt: at(1),
      history: [
        { id: 'a', at: at(10), text: 'Прогресс: 20%', kind: 'manual', pct: 20 },
        { id: 'c', at: at(28), text: '🟡 Есть риски', kind: 'checkin', mood: 'ok' },
        { id: 'b', at: at(27), text: 'Прогресс: 40%', kind: 'manual', pct: 40 },
        { id: 'c0', at: at(14), text: '🟢 Идёт по плану', kind: 'checkin', mood: 'good' },
      ],
    });
    assert.equal(lastCheckin(g)?.id, 'c');
    const d = emptyGoalsData();
    d.goals.push(g, goal({ id: 'y', mode: 'manual', manual: 10, start: '2026-01-01', createdAt: at(1) }));
    assert.deepEqual(weekSummary(d, look, '2026-01-30'), { active: 2, moved: 1, stalled: 1 });
  });

  test('напоминание — по воскресеньям, если на этой неделе обзора не было; выключается', () => {
    const d = emptyGoalsData();
    d.goals.push(goal({ id: 'a', mode: 'manual', start: '2026-01-01', createdAt: at(1) }));
    // воскресенья: 4, 11, 18, 25 января 2026
    let r = reviewReminders(d, look, '2026-01-05', '2026-01-18');
    assert.deepEqual(r.map((x) => x.day), ['2026-01-11', '2026-01-18']);
    assert.equal(r[0].goalId, REVIEW_ID);
    assert.match(r[0].body, /Как идут цели/);
    // цель стоит больше двух недель — об этом и напомним
    assert.match(reviewReminders(d, look, '2026-01-19', '2026-01-25')[0].body, /^1 цель без движения/);
    // обзор в понедельник 12-го: воскресенье 18-го пропускаем
    d.prefs.reviewAt = '2026-01-12';
    r = reviewReminders(d, look, '2026-01-05', '2026-01-25');
    assert.deepEqual(r.map((x) => x.day), ['2026-01-11', '2026-01-25']);
    d.prefs.reviewOff = true;
    assert.equal(reviewReminders(d, look, '2026-01-05', '2026-01-25').length, 0);
    // и в общем расписании целей
    d.prefs.reviewOff = false;
    assert.ok(goalReminders(d, look, '2026-01-10', '2026-01-11').some((x) => x.goalId === REVIEW_ID));
  });

  test('новые поля переживают нормализацию (и старые версии их не трогают)', () => {
    const raw = { version: 1, goals: [{ id: 'g', title: 'Ц', history: [{ id: 'c', at: 1, text: '🔴 Не успеваю', kind: 'checkin', mood: 'bad' }] }], prefs: { view: 'active', reviewAt: '2026-01-12', reviewOff: true, updatedAt: 1 } };
    const d = normalizeGoalsData(raw as unknown as Parameters<typeof normalizeGoalsData>[0]);
    assert.equal(d.prefs.reviewAt, '2026-01-12');
    assert.equal(d.prefs.reviewOff, true);
    assert.equal(d.goals[0].history[0].mood, 'bad');
  });
});

describe('вехи и награда', () => {
  const { crossedMilestone, milestoneText } = m;

  test('веха — когда прогресс перешёл 25 / 50 / 75% вверх; 100% празднует выполнение', () => {
    assert.equal(crossedMilestone(20, 25), 25);
    assert.equal(crossedMilestone(25, 30), null);
    assert.equal(crossedMilestone(49.5, 50), 50);
    // перепрыгнули две — поздравляем с дальней
    assert.equal(crossedMilestone(10, 80), 75);
    assert.equal(crossedMilestone(70, 100), null);
    // вниз — не веха
    assert.equal(crossedMilestone(60, 40), null);
    assert.match(milestoneText(50, 'Марафон'), /Половина пути к «Марафон»/);
  });

  test('награда: строка сохраняется, пустая и битая убираются', () => {
    assert.equal(normalizeGoal({ id: 'x', reward: 'Новые кроссовки' } as GoalIn).reward, 'Новые кроссовки');
    assert.equal('reward' in normalizeGoal({ id: 'x', reward: '  ' } as GoalIn), false);
    assert.equal('reward' in normalizeGoal({ id: 'x', reward: 5 } as unknown as GoalIn), false);
  });
});
