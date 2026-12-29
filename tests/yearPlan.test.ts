/** «План на год»: сезон, черновик, настоящие цели без копий, правка, удалённые цели, слияние устройств */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/srcHooks.ts';
import type { YearItem, YearPlan } from '../src/year/plan.ts';

const m = await import('../src/goals/model.ts');
const td = await import('../src/goals/today.ts');
const pl = await import('../src/year/plan.ts');
const { applyPlan, putFirst } = await import('../src/year/apply.ts');
const { YEAR_IDEAS, hintsFor, ideaOf, presetOf } = await import('../src/year/ideas.ts');
const { mergeValues } = await import('../src/store/merge.ts');
const { stampChanged } = await import('../src/store/blobSync.ts');
const { emptyGoalsData, goalProgress, makeTaskLookup, nextMove, normalizeGoal, normalizeGoalsData } = m;

type GoalIn = Parameters<typeof normalizeGoal>[0];
const TODAY = '2026-12-29';
const NOW = new Date(`${TODAY}T10:00:00`).getTime();
const none = makeTaskLookup([]);
const ctx = { today: TODAY, now: NOW, look: none };
let seq = 0;
const goal = (g: Partial<GoalIn>) => normalizeGoal({ id: `g${++seq}`, title: `Цель ${seq}`, createdAt: 1, updatedAt: 1, start: '2026-12-01', ...g } as GoalIn);
const item = (p: Partial<YearItem> = {}): YearItem => ({ id: `i${++seq}`, title: 'Открыть кофейню', emoji: '🎯', deadline: '2027-12-31', step: '', ...p });
const plan = (items: YearItem[], p: Partial<YearPlan> = {}): YearPlan => ({ items, word: '', ...p });
const stored = (d: ReturnType<typeof emptyGoalsData>) => pl.planOf(d, 2027)!;

describe('какой год и когда звать', () => {
  test('с 1 декабря — следующий год, приглашение до 15 февраля', () => {
    assert.deepEqual(['2026-11-30', '2026-12-01', '2026-12-31', '2027-01-01', '2027-02-16'].map(pl.planYear), [2026, 2027, 2027, 2027, 2027]);
    assert.deepEqual(['2026-11-30', '2026-12-01', '2027-02-15', '2027-02-16', '2027-07-01'].map(pl.inSeason), [false, true, true, false, false]);
  });
  test('готовый план и крестик убирают приглашение, черновик — нет', () => {
    assert.equal(pl.invites(null, TODAY), true);
    assert.equal(pl.invites(plan([item()]), TODAY), true);
    assert.equal(pl.isDraft(plan([item()])), true);
    assert.equal(pl.isDraft(plan([])), false);
    assert.equal(pl.invites(plan([], { off: true }), TODAY), false);
    assert.equal(pl.invites(plan([item()], { doneAt: 1 }), TODAY), false);
    assert.equal(pl.invites(null, '2027-03-01'), false);
  });
  test('концы кварталов, которые прошли, не предлагаются', () => {
    assert.equal(pl.quarterEnds(2027, TODAY).length, 4);
    assert.deepEqual(pl.quarterEnds(2027, '2027-08-10'), ['2027-09-30', '2027-12-31']);
  });
});

describe('план становится целями', () => {
  test('своя цель: на весь год, первый шаг — на «Сегодня»', () => {
    const d = emptyGoalsData();
    applyPlan(d, 2027, plan([item({ step: ' Найти помещение ' })], { word: ' Смелость ' }), ctx);
    const g = d.goals[0];
    assert.deepEqual([g.title, g.period, g.start, g.deadline, g.mode, g.unplanned], ['Открыть кофейню', 'year', '2027-01-01', '2027-12-31', 'stages', true]);
    const { rows } = td.todayGoals(d, none, TODAY);
    assert.equal(rows.length, 1);
    assert.equal((rows[0].move as { title: string }).title, 'Найти помещение');
    assert.equal(stored(d).word, 'Смелость');
    assert.equal(stored(d).items[0].goalId, g.id);
    assert.equal(stored(d).items[0].stepId, g.stages[0].steps[0].id);
  });

  test('готовый шаблон: этапы на месте, выбранный шаг — первый, без повторов', () => {
    const d = emptyGoalsData();
    const run = ideaOf('run10k')!;
    applyPlan(d, 2027, plan([item({ idea: 'run10k', title: run.title, areaId: run.areaId, step: 'Купить удобные кроссовки' })]), ctx);
    const g = d.goals[0];
    assert.equal(g.areaId, 'area-health');
    assert.equal(g.stages.length, 3);
    assert.equal(g.stages.flatMap((s) => s.steps).filter((s) => s.title === 'Купить удобные кроссовки').length, 1);
    assert.equal(g.stages[0].steps[0].title, 'Купить удобные кроссовки');
    assert.equal(g.unplanned, undefined);
  });

  test('числовая цель: пока число не тронули, на «Сегодня» первый шаг, потом число', () => {
    const d = emptyGoalsData();
    applyPlan(d, 2027, plan([item({ idea: 'books12', title: ideaOf('books12')!.title, step: 'Выбрать первые 3 книги' })]), ctx);
    const g = d.goals[0];
    assert.equal(g.mode, 'target');
    assert.equal((nextMove(g, none) as { title?: string }).title, 'Выбрать первые 3 книги');
    g.stages[0].steps[0].done = true;
    assert.equal(nextMove(g, none)!.kind, 'number');
    g.stages[0].steps[0].done = false;
    g.target!.current = 1;
    assert.equal(nextMove(g, none)!.kind, 'number');
  });

  test('число в названии поправили — цель считает до него; убрали — обычная цель', () => {
    const d = emptyGoalsData();
    applyPlan(d, 2027, plan([item({ idea: 'books12', title: 'Прочитать 20 книг' }), item({ idea: 'books12', title: 'Больше читать' })]), ctx);
    assert.equal(d.goals[0].target!.target, 20);
    assert.equal(d.goals[1].mode, 'stages');
    assert.equal(d.goals[1].target, undefined);
  });

  test('копилка без счёта — обычная цель, а не сломанная', () => {
    const d = emptyGoalsData();
    applyPlan(d, 2027, plan([item({ idea: 'cushion', title: 'Подушка', step: 'Открыть накопительный счёт' })]), ctx);
    assert.equal(d.goals[0].mode, 'stages');
    assert.equal(nextMove(d.goals[0], none)!.kind, 'step');
  });

  test('срок не на весь год: начало — не раньше сегодняшнего дня и 1 января', () => {
    const d = emptyGoalsData();
    applyPlan(d, 2027, plan([item({ deadline: '2027-06-30' })]), ctx);
    assert.deepEqual([d.goals[0].period, d.goals[0].start, d.goals[0].deadline], ['custom', '2027-01-01', '2027-06-30']);
    const e = emptyGoalsData();
    applyPlan(e, 2027, plan([item({ deadline: '2027-06-30' })]), { ...ctx, today: '2027-02-03' });
    assert.equal(e.goals[0].start, '2027-02-03');
  });

  test('пустое название пропускается, порядок целей — как в плане', () => {
    const d = emptyGoalsData();
    d.goals.push(goal({ title: 'Старая' }));
    applyPlan(d, 2027, plan([item({ title: 'А' }), item({ title: '  ' }), item({ title: 'Б' })]), ctx);
    assert.deepEqual(d.goals.map((g) => g.title), ['А', 'Б', 'Старая']);
    assert.equal(stored(d).items.length, 2);
  });
});

describe('повторное «Готово» и правка', () => {
  test('тот же черновик второй раз не создаёт копий', () => {
    const d = emptyGoalsData();
    const p = plan([item({ step: 'Шаг' }), item({ title: 'Вторая' })]);
    applyPlan(d, 2027, p, ctx);
    applyPlan(d, 2027, p, ctx);
    assert.equal(d.goals.length, 2);
    assert.equal(d.goals[0].stages.flatMap((s) => s.steps).length, 1);
  });

  test('правка меняет название, срок и свой шаг, остальное не трогает', () => {
    const d = emptyGoalsData();
    applyPlan(d, 2027, plan([item({ step: 'Найти помещение' })]), ctx);
    d.goals[0].why = 'мечта';
    const p = pl.planForEdit(stored(d), d.goals, none);
    assert.equal(p.items[0].step, 'Найти помещение');
    p.items[0] = { ...p.items[0], title: 'Открыть пекарню', deadline: '2027-09-30', step: 'Посчитать смету' };
    const doneAt = stored(d).doneAt;
    applyPlan(d, 2027, p, { ...ctx, now: NOW + 5 });
    const g = d.goals[0];
    assert.equal(d.goals.length, 1);
    assert.deepEqual([g.title, g.deadline, g.period, g.why], ['Открыть пекарню', '2027-09-30', 'custom', 'мечта']);
    assert.deepEqual(g.stages.flatMap((s) => s.steps.map((x) => x.title)), ['Посчитать смету']);
    assert.equal(stored(d).doneAt, doneAt);
  });

  test('сделанный шаг правка не переписывает — добавляется следующий', () => {
    const d = emptyGoalsData();
    applyPlan(d, 2027, plan([item({ step: 'Найти помещение' })]), ctx);
    d.goals[0].stages[0].steps[0].done = true;
    const p = pl.planForEdit(stored(d), d.goals, none);
    assert.equal(p.items[0].step, '');
    p.items[0].step = 'Подписать договор';
    applyPlan(d, 2027, p, ctx);
    assert.deepEqual(d.goals[0].stages[0].steps.map((x) => [x.title, x.done]), [['Найти помещение', true], ['Подписать договор', false]]);
  });

  test('своя цель, которая уже была: прогресс, этапы и незатронутые поля на месте', () => {
    const d = emptyGoalsData();
    const g = goal({ period: 'quarter', deadline: '2027-03-31', stages: [{ id: 's', title: 'Этап', taskIds: [], steps: [{ id: 'a', title: 'А', done: true }, { id: 'b', title: 'Б', done: false }] }] });
    d.goals.push(g);
    const before = JSON.stringify(g);
    applyPlan(d, 2027, plan([pl.itemFromGoal(g, 'i')]), ctx);
    assert.equal(JSON.stringify(d.goals[0]), before);
    applyPlan(d, 2027, plan([{ ...pl.itemFromGoal(g, 'i'), step: 'Новый' }]), ctx);
    assert.deepEqual(d.goals[0].stages[0].steps.map((x) => x.title), ['А', 'Новый', 'Б']);
    assert.equal(goalProgress(d.goals[0], none), 33);
  });

  test('шаг встаёт ближайшим: перед этапом без шагов — своим этапом', () => {
    const g = goal({ stages: [{ id: 's', title: 'Документы', taskIds: [], steps: [] }] });
    const id = putFirst(g, 'Позвонить', none);
    assert.equal((nextMove(g, none) as { id: string }).id, id);
    assert.deepEqual(g.stages.map((s) => s.title), ['Шаги', 'Документы']);
  });

  test('привычка: привязать новую, отвязать прежнюю', () => {
    const d = emptyGoalsData();
    const p = plan([item({ habit: { name: 'Чтение', id: 'h1' } })]);
    applyPlan(d, 2027, p, ctx);
    const e = pl.planForEdit(stored(d), d.goals, none);
    e.items[0].habit = { name: 'Зарядка' };
    assert.deepEqual(applyPlan(d, 2027, e, ctx), [{ itemId: e.items[0].id, goalId: d.goals[0].id, habit: { name: 'Зарядка' }, drop: 'h1' }]);
  });
});

describe('цели удаляют, данные ходят между устройствами', () => {
  const made = () => {
    const d = emptyGoalsData();
    applyPlan(d, 2027, plan([item({ title: 'А' }), item({ title: 'Б' }), item({ title: 'В' })]), ctx);
    return d;
  };
  test('удалённая и архивная цель исчезают из итога и правки, план цел', () => {
    const d = made();
    d.goals.splice(0, 1);
    d.goals[0].status = 'archived';
    const rows = pl.planRows(stored(d), d.goals, none);
    assert.deepEqual(rows.map((r) => r.goal.title), ['В']);
    assert.equal(pl.planForEdit(stored(d), d.goals, none).items.length, 1);
    d.goals = [];
    assert.deepEqual(pl.planScore(pl.planRows(stored(d), d.goals, none)), { n: 0, pct: 0, done: 0 });
  });
  test('средний прогресс: выполненная — 100, но 100% — только когда готово всё', () => {
    const d = made();
    d.goals[0].status = 'done';
    assert.deepEqual(pl.planScore(pl.planRows(stored(d), d.goals, none)), { n: 3, pct: 33, done: 1 });
    d.goals.forEach((g) => (g.status = 'done'));
    assert.equal(pl.planScore(pl.planRows(stored(d), d.goals, none)).pct, 100);
  });
  test('план одного устройства и настройка другого сливаются, план другого года не теряется', () => {
    const base = emptyGoalsData();
    const a = structuredClone(base);
    applyPlan(a, 2027, plan([item({ title: 'А' })]), ctx);
    const b = structuredClone(base);
    b.prefs = { ...b.prefs, view: 'areas', 'year:2026': plan([], { off: true }), updatedAt: NOW + 1000 };
    const sa = stampChanged(a, base).value;
    const sb = stampChanged(b, base).value;
    for (const [l, r] of [[sa, sb], [sb, sa]]) {
      const out = normalizeGoalsData(mergeValues('goals', l, r) as never);
      assert.equal(stored(out).items[0].title, 'А');
      assert.equal(out.prefs['year:2026']?.off, true);
      assert.equal(out.prefs.view, 'areas');
      assert.equal(out.goals.length, 1);
    }
  });
  test('битое в сохранённом не роняет раздел', () => {
    assert.equal(pl.normalizePlan('x'), null);
    const p = pl.normalizePlan({ items: [null, { id: 'a', title: 5, deadline: 'завтра', habit: 'x' }, {}], word: 7, look: { hide: 'x' } })!;
    assert.deepEqual(p.items, [{ id: 'a', title: '', emoji: '🎯', deadline: '', step: '' }]);
    assert.deepEqual([p.word, p.look!.hide], ['', []]);
  });
});

describe('подсказки', () => {
  test('у каждой есть шаги и привычки из библиотеки, id не повторяются', () => {
    assert.equal(new Set(YEAR_IDEAS.map((x) => x.id)).size, YEAR_IDEAS.length);
    for (const x of YEAR_IDEAS) {
      assert.ok(x.steps.length && x.habits.length, x.id);
      for (const h of x.habits) assert.ok(presetOf(h), `${x.id}: ${h}`);
    }
    assert.ok(hintsFor(undefined, undefined).steps.length);
    for (const h of hintsFor(undefined, undefined).habits) assert.ok(presetOf(h), h);
  });
});
