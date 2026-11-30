/** Строгий фокус: решение об уходе, «Щит», калитка «сначала отсутствие — потом засчитано» и сам таймер */
import { test, describe, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/appHooks.ts';

const { AwayGate, afterShield, judgeAway, shieldReady, steadyEnd, workedMinutes } = await import('../src/focus/strict.ts');
const MIN = 60_000;

describe('решение об уходе', () => {
  const T = 1_800_000_000_000;
  const w = { start: T, endAt: T + 25 * MIN, total: 25 * MIN };
  const away = (from: number, to: number, excused = false) => judgeAway(w, { from: T + from, to: T + to, excused }, T + to);

  test('дольше 20 секунд — рассыпалась в момент ухода; минуты считаются до ухода', () => {
    assert.deepEqual(away(10 * MIN, 12 * MIN), { kind: 'broken', at: T + 10 * MIN });
    assert.equal(workedMinutes(w, T + 10 * MIN + 59_000), 10);
    assert.equal(workedMinutes(w, T + 30_000), 0);
    assert.equal(workedMinutes(w, T + 99 * MIN), 25);
  });

  test('вернулся вовремя (ровно 20 секунд — ещё можно)', () => {
    assert.equal(away(MIN, MIN + 20_000).kind, 'grace');
    assert.equal(away(MIN, MIN + 20_001).kind, 'broken');
  });

  test('экран погас или звонок — не уход, сколько бы ни прошло', () => {
    assert.equal(away(MIN, 20 * MIN, true).kind, 'ok');
    assert.equal(away(MIN, 90 * MIN, true).kind, 'ok');
  });

  test('ушёл перед самым концом: фаза кончилась в льготные секунды — засчитана', () => {
    assert.equal(away(25 * MIN - 20_000, 60 * MIN).kind, 'ok');
    assert.equal(away(25 * MIN - 20_001, 60 * MIN).kind, 'broken');
    assert.equal(away(25 * MIN + 1, 60 * MIN).kind, 'ok', 'ушёл уже после конца');
  });

  test('отсутствие из прошлой сессии и мусор не трогают новую', () => {
    assert.equal(away(-5 * MIN, 2 * MIN).kind, 'ok');
    assert.equal(judgeAway(w, { from: NaN, to: T, excused: false }, T).kind, 'ok');
  });

  test('часы перевели назад: не нарушение, но и время не в подарок — остаток тот же', () => {
    const from = T + 10 * MIN;
    const now = T - 60 * MIN;
    assert.deepEqual(judgeAway(w, { from, to: from, excused: false }, now), { kind: 'shift', endAt: now + 15 * MIN });
    assert.equal(judgeAway(w, { from, to: from + MIN, excused: false }, now).kind, 'broken', 'телефон сам отмерил долгий уход');
  });

  test('часы ушли назад, пока человек на экране: остаток тот же, а не на часы больше', () => {
    assert.equal(steadyEnd(T + 10 * MIN, 10 * MIN, T), null);
    assert.equal(steadyEnd(T + 10 * MIN, 10 * MIN, T - 1500), null, 'поправка на секунду — не повод');
    assert.equal(steadyEnd(T + 10 * MIN, 10 * MIN, T - 600 * MIN), T - 590 * MIN);
    assert.equal(steadyEnd(T + 10 * MIN, 10 * MIN, T + 5 * MIN), null, 'вперёд — не трогаем');
  });

  test('«Щит»: раз в день; время вышло — засчитана, нет — продолжается', () => {
    assert.equal(shieldReady(undefined, '2026-11-30'), true);
    assert.equal(shieldReady('2026-11-30', '2026-11-30'), false);
    assert.equal(shieldReady('2026-11-30', '2026-12-01'), true, 'после полуночи — новый');
    assert.deepEqual(afterShield({ at: 1000, endAt: 5000 }, 5000), { done: true });
    assert.deepEqual(afterShield({ at: 1000, endAt: 5000 }, 3000), { done: false, endAt: 5000 });
    assert.deepEqual(afterShield({ at: 1000, endAt: 5000 }, 500), { done: false, endAt: 4500 }, 'часы назад — остаток как при уходе');
  });
});

describe('калитка', () => {
  test('обычные секунды — сразу можно', () => {
    const g = new AwayGate();
    g.resolved(0);
    assert.equal(g.tick(1000, true), true);
    assert.equal(g.tick(2000, true), true);
  });

  test('скрыто — нельзя; после возвращения — ждём ответ охраны, но не вечно', () => {
    const g = new AwayGate();
    g.resolved(0);
    g.hide();
    assert.equal(g.tick(1000, false), false, 'таймер в фоне не засчитывает');
    g.show(60_000);
    assert.equal(g.tick(60_000, true), false);
    g.resolved(60_100);
    assert.equal(g.tick(61_000, true), true);
    g.hide();
    g.show(100_000);
    assert.equal(g.tick(103_000, true), false);
    assert.equal(g.tick(104_100, true), true, 'охрана молчит — ухода не было');
  });

  test('приложение спало без события «скрыто»: опоздавший тик тоже ждёт', () => {
    const g = new AwayGate();
    g.resolved(0);
    assert.equal(g.tick(1000, true), true);
    assert.equal(g.tick(900_000, true), false);
    assert.equal(g.tick(904_100, true), true);
  });

  test('часы ушли назад — ожидание не затягивается', () => {
    const g = new AwayGate();
    g.resolved(1_000_000);
    g.hide();
    g.show(1_000_000);
    assert.equal(g.tick(10_000, true), false);
    assert.equal(g.tick(12_000, true), false);
    assert.equal(g.tick(14_100, true), true);
  });
});

describe('таймер', async () => {
  const gl = globalThis as Record<string, unknown>;
  gl.document ??= { visibilityState: 'visible', addEventListener() {}, removeEventListener() {} };
  gl.window ??= globalThis;
  (gl.window as Record<string, unknown>).addEventListener ??= () => {};
  const real = globalThis.setInterval;
  // «тик» раз в секунду тесту не нужен и не дал бы процессу завершиться
  globalThis.setInterval = ((...a: Parameters<typeof setInterval>) => real(...a).unref()) as typeof setInterval;

  const tasks = await import('../src/tasks/store.ts');
  const timer = await import('../src/tasks/focusTimer.ts');
  const { applyFocusAction } = await import('../src/native/focusLive.ts');
  const { todayYmd } = await import('../src/utils/mapTasks.ts');
  const st = () => timer.useFocus.getState();
  const settle = () => new Promise((r) => setTimeout(r, 10));

  /** Строгая фаза на 25 минут, начатая ago минут назад */
  const strict = (ago: number) => {
    const start = Date.now() - ago * MIN;
    timer.useFocus.setState({
      mode: 'pomo', phase: 'work', running: true, strict: true, sessionStart: start, endAt: start + 25 * MIN, total: 25 * MIN,
      remaining: null, planet: 'azure', result: null, shieldDay: undefined, forgiven: undefined, completedPomos: 1, small: false, taskId: undefined,
    });
    return start;
  };
  const sessions = () => tasks.tasksData()!.focus;

  before(() => tasks.ensureTasks());
  beforeEach(async () => {
    tasks.mutateTasks((d) => void (d.focus = []));
    timer.useFocus.setState({ running: false, sessionStart: null, strict: false, result: null, endAt: null });
  });

  test('обычный старт на сайте — без строгости, с планетой из открытых', () => {
    timer.start();
    assert.equal(st().strict, false);
    assert.ok(['basalt', 'oasis'].includes(st().planet!));
    timer.stop();
    assert.equal(st().result, null, 'меньше 10 минут — планеты нет');
  });

  test('в строгой фазе нет паузы и пропуска, кнопки с экрана блокировки ничего не портят', async () => {
    strict(5);
    const was = st();
    timer.pause();
    timer.skip();
    await applyFocusAction('pause');
    await applyFocusAction('stop');
    await applyFocusAction('resume');
    await applyFocusAction('start');
    assert.equal(st().running, true);
    assert.equal(st().endAt, was.endAt);
    assert.equal(st().sessionStart, was.sessionStart);
    await settle();
    assert.equal(sessions().length, 0);
  });

  test('сдался: минуты записаны, планета рассыпалась, помидор не засчитан, «Щита» нет', async () => {
    const start = strict(12);
    timer.giveUp();
    timer.giveUp();
    await settle();
    assert.equal(st().result?.kind, 'broken');
    assert.equal(st().result?.held, undefined);
    assert.equal(st().completedPomos, 1);
    assert.deepEqual(sessions().map(({ start: s, minutes, broken, planned, planet }) => ({ s, minutes, broken, planned, planet })), [{ s: start, minutes: 12, broken: true, planned: 25, planet: 'azure' }]);
  });

  test('«стоп» в строгой фазе (смена режима) — тоже сдался', async () => {
    strict(12);
    timer.setMode('stopwatch');
    await settle();
    assert.equal(sessions()[0].broken, true);
    assert.equal(st().result, null);
    assert.equal(st().strict, false);
    timer.setMode('pomo');
  });

  test('ушёл: остановлено моментом ухода и ждёт решения; повторное событие ничего не меняет; отказ — запись', async () => {
    const start = strict(20);
    const a = { from: start + 10 * MIN, to: start + 19 * MIN, excused: false };
    timer.resolveAway(a);
    timer.resolveAway(a);
    await settle();
    assert.equal(st().running, false);
    assert.equal(st().result?.held, true);
    assert.equal(st().result?.minutes, 10);
    assert.equal(sessions().length, 0, 'пока решает — не записано');
    timer.dropResult();
    timer.dropResult();
    await settle();
    assert.equal(sessions().length, 1);
    assert.equal(sessions()[0].broken, true);
    assert.equal(sessions()[0].minutes, 10);
  });

  test('«Щит»: таймер идёт дальше, то же отсутствие прощено; второй за день не дают', async () => {
    const start = strict(20);
    const a = { from: start + 10 * MIN, to: start + 19 * MIN, excused: false };
    timer.resolveAway(a);
    timer.spendShield();
    assert.equal(st().running, true);
    assert.equal(st().strict, true);
    assert.equal(st().endAt, start + 25 * MIN);
    assert.equal(st().shieldDay, todayYmd());
    timer.resolveAway(a);
    assert.equal(st().running, true, 'повтор события не рушит спасённую');
    // настоящий новый уход — уже без «Щита», запись сразу
    timer.useFocus.setState({ forgiven: start + 15 * MIN });
    timer.resolveAway({ from: start + 18 * MIN, to: start + 19 * MIN, excused: false });
    await settle();
    assert.equal(st().result?.held, undefined);
    assert.equal(sessions()[0].minutes, 18);
    timer.spendShield();
    assert.equal(st().running, false);
  });

  test('конец фазы вдруг через сутки (часы ушли назад): не дольше всей фазы', () => {
    const start = strict(5);
    timer.useFocus.setState({ endAt: start + 24 * 60 * MIN });
    timer.guardBooted();
    assert.ok(Math.abs(st().endAt! - Date.now() - 25 * MIN) < 1000);
    assert.equal(st().strict, true);
  });

  test('повреждённая запись: непонятные сессия и итог отброшены, целые — нет', () => {
    const start = Date.now();
    const good = { mode: 'pomo', phase: 'work', running: true, strict: true, sessionStart: start, endAt: start + MIN, total: MIN, volume: 0.3 } as const;
    assert.deepEqual(timer.saneState(good), good);
    const bad = timer.saneState({ ...good, endAt: null });
    assert.equal(bad.strict, false);
    assert.equal(bad.sessionStart, null);
    assert.equal(bad.volume, 0.3);
    assert.equal(timer.saneState({ ...good, total: 'x' as never }).running, false);
    const paused = { ...good, running: false, strict: false, endAt: null, remaining: 5000 };
    assert.deepEqual(timer.saneState(paused), paused);
    const watch = { mode: 'stopwatch', phase: 'work', running: false, startedAt: null, acc: 9000, sessionStart: start, total: MIN } as const;
    assert.deepEqual(timer.saneState(watch), watch);
    const result = { kind: 'done', start, at: start, endAt: start, total: MIN, minutes: 10, planet: 'azure', shownAt: start } as const;
    assert.deepEqual(timer.saneState({ result }).result, result);
    assert.equal(timer.saneState({ result: { ...result, planet: 'нет такой' } }).result, null);
    assert.equal(timer.saneState({ result: {} as never }).result, null);
  });

  test('«Щит», когда время уже вышло: сессия засчитана целиком', async () => {
    const start = strict(40);
    timer.resolveAway({ from: start + 10 * MIN, to: start + 39 * MIN, excused: false });
    assert.equal(st().result?.kind, 'broken');
    timer.spendShield();
    await settle();
    assert.equal(st().result?.kind, 'done');
    assert.equal(st().completedPomos, 2);
    assert.deepEqual(sessions().map((s) => [s.minutes, s.broken, s.planet]), [[25, undefined, 'azure']]);
  });

  test('вернулся через час, отсутствие прощено (экран погас) — сразу засчитано', async () => {
    const start = strict(60);
    timer.resolveAway({ from: start + 5 * MIN, to: start + 59 * MIN, excused: true });
    await settle();
    assert.equal(st().result?.kind, 'done');
    assert.equal(sessions()[0].minutes, 25);
  });

  test('обычный стоп: от 10 минут — планета поменьше; свёрнутый режим итогом не мешает', async () => {
    strict(12);
    timer.useFocus.setState({ strict: false });
    timer.stop();
    await settle();
    assert.equal(st().result?.kind, 'done');
    assert.equal(sessions()[0].planet, 'azure');
    assert.equal(sessions()[0].planned, 25);
    timer.dropResult();
    strict(13);
    timer.useFocus.setState({ strict: false, small: true });
    timer.stop();
    assert.equal(st().result, null);
  });
});

test('награды: рассыпавшаяся не считается завершённой, минуты считаются; слияние сохраняет новые поля', async () => {
  const tasks = await import('../src/tasks/store.ts');
  const merge = await import('../src/store/merge.ts');
  const { computeProgress } = await import('../src/progress/model.ts');
  const { todayYmd } = await import('../src/utils/mapTasks.ts');
  await tasks.ensureTasks();
  tasks.mutateTasks((d) => void (d.focus = []));
  tasks.addFocusSession({ start: Date.now() - 1e6, minutes: 25, kind: 'pomo', planet: 'frost', planned: 25 });
  tasks.addFocusSession({ start: Date.now() - 2e6, minutes: 8, kind: 'pomo', planet: 'frost', broken: true, planned: 25 });
  const a = tasks.tasksData()!;
  const p = computeProgress({ tasks: a, goals: null, finance: null, notes: null, docs: null, planner: null } as never, todayYmd());
  assert.equal(p.counters.focusSessions, 1);
  assert.equal(p.counters.focusMinutes, 33);
  const old = structuredClone(a);
  old.focus = [{ id: 'old', start: 5, minutes: 30, kind: 'pomo' }];
  const m = merge.mergeValues('tasks', old, a) as typeof a;
  assert.equal(m.focus.length, 3);
  assert.equal(m.focus.find((s) => s.broken)?.planned, 25);
  assert.equal(m.focus.filter((s) => s.planet === 'frost').length, 2);
});
