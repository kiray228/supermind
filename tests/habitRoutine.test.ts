/** «Начать утро»: порядок, таймер по часам, пропуск, назад, пауза, закрытое приложение */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/appHooks.ts';
import type { Habit, PlannerData } from '../src/types.ts';

const R = await import('../src/habits/routine.ts');
const M = await import('../src/habits/model.ts');

const DAY = '2026-12-25';
const T0 = new Date(2026, 11, 25, 7, 0).getTime();
const MIN = 60_000;
const h = (id: string, x: Partial<Habit> = {}): Habit => ({ id, name: id, color: '#000', part: 'morning', ...x });
const wash = h('wash');
const gym = h('gym', { time: '07:00', duration: 15 });
const med = h('med', { duration: 10 });
const list = [wash, gym, med];
const none: PlannerData['days'] = {};
const mark = (days: PlannerData['days'], x: Habit) => ({ ...days, [DAY]: M.withDone(days[DAY] ?? { journal: '', tasks: [] }, x, true) });

describe('что предложить', () => {
  test('порядок тот же, что в списке: со временем — первыми, отмеченное — нет', () => {
    assert.deepEqual(R.pendingIn(none, list, DAY, 'morning').map((x) => x.id), ['gym', 'wash', 'med']);
    assert.deepEqual(R.pendingIn(mark(none, gym), list, DAY, 'morning').map((x) => x.id), ['wash', 'med']);
  });
  test('кнопка: две привычки — да, одна — только с таймером', () => {
    assert.equal(R.worthStarting([wash, gym]), true);
    assert.equal(R.worthStarting([med]), true);
    assert.equal(R.worthStarting([wash]), false);
    assert.equal(R.worthStarting([]), false);
  });
  test('«Сегодня»: часть дня по часам; вечер раньше времени не предлагаем', () => {
    const eve = [h('a', { part: 'evening' }), h('b', { part: 'evening' })];
    assert.equal(R.suggestPart(none, [...list, ...eve], DAY, 8), 'morning');
    assert.equal(R.suggestPart(none, [...list, ...eve], DAY, 19), 'evening');
    assert.equal(R.suggestPart(none, eve, DAY, 8), null);
    // утро не сделано, а уже день — догоняем утро
    assert.equal(R.suggestPart(none, [...list, ...eve], DAY, 14), 'morning');
  });
});

describe('таймер', () => {
  test('идёт по часам, а не по тикам; ниже нуля не уходит', () => {
    const r = R.startRun(DAY, 'morning', [gym, wash], T0);
    assert.equal(R.leftMs(r, T0 + 4 * MIN), 11 * MIN);
    assert.equal(R.leftMs(r, T0 + 40 * MIN), 0);
  });
  test('пауза останавливает и таймер, и общее время', () => {
    let r = R.pauseRun(R.startRun(DAY, 'morning', [gym, wash], T0), T0 + 5 * MIN);
    assert.equal(R.leftMs(r, T0 + 60 * MIN), 10 * MIN);
    r = R.resumeRun(r, T0 + 25 * MIN);
    assert.equal(R.leftMs(r, T0 + 27 * MIN), 8 * MIN);
    assert.equal(R.elapsedMs(r, T0 + 27 * MIN), 7 * MIN);
  });
  test('+1 мин: и после конца, и у привычки без таймера', () => {
    let r = R.addTime(R.startRun(DAY, 'morning', [gym], T0), MIN, T0 + 20 * MIN);
    assert.equal(R.leftMs(r, T0 + 20 * MIN), MIN);
    r = R.addTime(R.startRun(DAY, 'morning', [wash], T0), MIN, T0);
    assert.equal(R.leftMs(r, T0 + 30_000), 30_000);
  });
  test('+1 мин на паузе не запускает таймер', () => {
    const r = R.addTime(R.pauseRun(R.startRun(DAY, 'morning', [gym], T0), T0 + 5 * MIN), MIN, T0 + 6 * MIN);
    assert.equal(R.leftMs(r, T0 + 50 * MIN), 11 * MIN);
  });
  test('подпись', () => {
    assert.equal(R.clockText(15 * MIN), '15:00');
    assert.equal(R.clockText(61_000), '1:01');
    assert.equal(R.clockText(62 * MIN), '1:02:00');
    assert.equal(R.clockText(0), '0:00');
  });
});

describe('шаги', () => {
  test('готово → следующий, в конце — итог со временем', () => {
    let days = none;
    let r = R.startRun(DAY, 'morning', [gym, wash, med], T0);
    days = mark(days, gym);
    r = R.finishStep(r, 'done', days, list, T0 + 10 * MIN);
    assert.equal(R.currentId(r), 'wash');
    assert.equal(R.leftMs(r, T0 + 11 * MIN), null);
    r = R.finishStep(r, 'skip', days, list, T0 + 12 * MIN);
    assert.equal(R.currentId(r), 'med');
    days = mark(days, med);
    r = R.finishStep(r, 'done', days, list, T0 + 18 * MIN);
    assert.equal(R.currentId(r), undefined);
    assert.equal(R.elapsedMin(r, T0 + 900 * MIN), 18);
    assert.deepEqual([R.doneIds(r), R.skippedIds(r)], [['gym', 'med'], ['wash']]);
  });
  test('пропуск ничего не отмечает и не портит', () => {
    const r = R.finishStep(R.startRun(DAY, 'morning', [gym, wash], T0), 'skip', none, list, T0 + MIN);
    assert.equal(r.res.gym, 'skip');
    assert.equal(R.currentId(r), 'wash');
  });
  test('назад: таймер продолжает с того же места, отмеченная остаётся отмеченной', () => {
    let r = R.startRun(DAY, 'morning', [gym, med, wash], T0);
    r = R.finishStep(r, 'skip', none, list, T0 + 5 * MIN);
    r = R.stepBack(r, list, T0 + 6 * MIN);
    assert.equal(R.currentId(r), 'gym');
    assert.equal(R.leftMs(r, T0 + 6 * MIN), 10 * MIN);
    const days = mark(none, gym);
    r = R.finishStep(r, 'done', days, list, T0 + 7 * MIN);
    r = R.stepBack(r, list, T0 + 8 * MIN);
    assert.equal(r.res.gym, 'done');
    assert.equal(r.at, undefined, 'у отмеченной таймер стоит');
    // «Дальше» с отмеченной — не пропуск
    assert.equal(R.finishStep(r, 'skip', days, list, T0 + 9 * MIN).res.gym, 'done');
    assert.equal(R.stepBack(R.startRun(DAY, 'morning', [gym], T0), list, T0).i, 0);
  });
  test('сняли отметку — шаг снова ждёт, таймер идёт', () => {
    let r = R.finishStep(R.startRun(DAY, 'morning', [gym, wash], T0), 'done', mark(none, gym), list, T0 + 5 * MIN);
    r = R.reopenStep(R.stepBack(r, list, T0 + 6 * MIN), list, T0 + 6 * MIN);
    assert.equal(r.res.gym, undefined);
    assert.equal(R.leftMs(r, T0 + 7 * MIN), 9 * MIN);
  });
  test('отмеченное не здесь и удалённое — проскакиваем', () => {
    const days = mark(none, wash);
    const r = R.finishStep(R.startRun(DAY, 'morning', [gym, wash, h('gone'), med], T0), 'skip', days, list, T0 + MIN);
    assert.equal(R.currentId(r), 'med');
    assert.equal(r.res.wash, 'done');
  });
  test('пропущенные можно пройти ещё раз, время без простоя', () => {
    let r = R.startRun(DAY, 'morning', [gym, wash], T0);
    r = R.finishStep(r, 'skip', none, list, T0 + 5 * MIN);
    const days = mark(none, wash);
    r = R.finishStep(r, 'done', days, list, T0 + 6 * MIN);
    r = R.retrySkipped(r, days, list, T0 + 16 * MIN);
    assert.deepEqual([r.ids, r.i], [['wash', 'gym'], 1]);
    assert.equal(R.elapsedMs(r, T0 + 16 * MIN), 6 * MIN);
    assert.equal(R.leftMs(r, T0 + 16 * MIN), 10 * MIN);
  });
  test('«утром и вечером»: утренний приём отмечен — утром больше не спрашиваем', () => {
    const pills = h('pills', { part: undefined, times: ['08:00', '20:00'], target: 2, time: '08:00' });
    const one = { [DAY]: M.withCount({ journal: '', tasks: [] }, pills, 1) };
    const all = [...list, pills];
    const r = R.finishStep(R.startRun(DAY, 'morning', [gym, pills, wash], T0), 'skip', one, all, T0);
    assert.equal(R.currentId(r), 'wash');
    assert.deepEqual(R.pendingIn(one, all, DAY, 'evening').map((x) => x.id), ['pills']);
  });
});

describe('приложение закрыли', () => {
  test('сохранение и чтение — тот же проход', () => {
    const r = R.startRun(DAY, 'morning', [gym, wash], T0);
    assert.deepEqual(R.parseRun(JSON.stringify(r)), r);
    for (const bad of [null, '', '{', '[]', '{}', JSON.stringify({ ...r, i: 9 }), JSON.stringify({ ...r, timers: { gym: null } }), JSON.stringify({ ...r, at: 5, timers: {} })]) assert.equal(R.parseRun(bad), null);
  });
  test('недолго свёрнуто — время идёт; медитация с погашенным экраном — тоже', () => {
    const r = R.startRun(DAY, 'morning', [gym, wash], T0);
    assert.equal(R.leftMs(R.wakeRun(r, T0 + 12 * MIN), T0 + 12 * MIN), 3 * MIN);
    const long = R.startRun(DAY, 'morning', [h('run', { duration: 60 })], T0);
    assert.equal(R.leftMs(R.wakeRun(long, T0 + 55 * MIN), T0 + 55 * MIN), 5 * MIN);
  });
  test('вернулись через три часа — это перерыв, а не «утро, 3 часа»', () => {
    const r = { ...R.startRun(DAY, 'morning', [gym, wash], T0), seen: T0 + 5 * MIN };
    const back = R.continueRun(r, none, list, T0 + 180 * MIN);
    assert.equal(R.leftMs(back, T0 + 180 * MIN), 10 * MIN);
    assert.equal(R.elapsedMs(back, T0 + 180 * MIN), 5 * MIN);
  });
  test('«Продолжить» есть, пока есть что делать, и только сегодня', () => {
    const r = R.startRun(DAY, 'morning', [gym, wash], T0);
    assert.equal(R.unfinished(r, none, list, DAY), true);
    assert.equal(R.unfinished(r, none, list, '2026-12-26'), false);
    assert.equal(R.unfinished(r, mark(mark(none, gym), wash), list, DAY), false);
    assert.equal(R.unfinished(null, none, list, DAY), false);
  });
  test('продолжить: текущую отметили в другом месте — следующая; новая привычка — в конец', () => {
    const r = R.pauseRun(R.startRun(DAY, 'morning', [gym, wash], T0), T0 + MIN);
    const back = R.continueRun(r, mark(none, gym), list, T0 + 2 * MIN);
    assert.equal(R.currentId(back), 'wash');
    assert.equal(back.res.gym, 'done');
    assert.deepEqual(back.ids, ['gym', 'wash', 'med']);
  });
});

test('длительность остаётся и без времени: по ней идёт таймер', () => {
  const x = M.cleanHabit(h('walk', { duration: 30 }));
  assert.equal(x.duration, 30);
  assert.equal('time' in x, false);
});

test('два быстрых «+1» подряд — оба на месте', async () => {
  const { bumpHabitOn } = await import('../src/habits/store.ts');
  const { loadPlanner, savePlanner } = await import('../src/store/db.ts');
  (globalThis as Record<string, unknown>).window ??= new EventTarget();
  const water = h('water', { target: 8 });
  await savePlanner({ days: {}, habits: [water] });
  await Promise.all([bumpHabitOn(water, DAY), bumpHabitOn(water, DAY), bumpHabitOn(water, DAY)]);
  assert.equal((await loadPlanner()).days[DAY].habitCounts?.water, 3);
});

describe('первый день и единицы счёта', () => {
  test('привычку завели сегодня и отметили вчера задним числом — серия два дня', () => {
    const now = new Date(2026, 11, 25, 9).getTime();
    const h = { id: 'n', name: 'Зарядка', color: '#000', createdAt: now } as Habit;
    const days = { '2026-12-24': { journal: '', tasks: [], habits: ['n'] }, '2026-12-25': { journal: '', tasks: [], habits: ['n'] } };
    assert.equal(M.currentStreak(days, h, '2026-12-25').n, 2);
  });
  test('«5 / 8 стаканов», своя единица — как написана', () => {
    const w = { id: 'w', name: 'Вода', color: '#000', target: 8, unit: 'стакан' } as Habit;
    assert.equal(M.unitText(w), 'стаканов');
    assert.equal(M.unitText({ ...w, target: 3 }), 'стакана');
    assert.equal(M.unitText({ ...w, unit: 'км' }), 'км');
    assert.equal(M.unitText({ ...w, unit: undefined }), '');
  });
});
