/** Своя планета: ступени, рост без убыли, слияние устройств, сон, имя */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/appHooks.ts';
import type { AreaXp, PlanetData } from '../src/planet/data.ts';

const M = await import('../src/planet/model.ts');
const { mergeValues } = await import('../src/store/merge.ts');
const { XP } = await import('../src/progress/model.ts');

const xp = (o: Partial<AreaXp>): AreaXp => ({ ...M.noXp(), ...o });
const stageOf = (o: Partial<AreaXp>) => M.growthOf(M.sumDeeds(M.deedsOf(xp(o)))).stage;

test('первые две ступени — в первый день: после первого и третьего дела', () => {
  assert.equal(stageOf({}), 0);
  assert.equal(stageOf({ tasks: 10 }), 1);
  assert.equal(stageOf({ tasks: 20 }), 1);
  assert.equal(stageOf({ tasks: 30 }), 2);
  // одна отметка привычки или одна запись расходов — тоже первое дело
  assert.equal(stageOf({ habits: XP.habit }), 1);
  assert.equal(stageOf({ finance: 2 }), 1);
  assert.equal(stageOf({ habits: XP.habit * 3 }), 2);
});

test('карта-подсказка от приложения — не дело человека: новичок видит камень', async () => {
  const { computeProgress } = await import('../src/progress/model.ts');
  const { welcomeDoc } = await import('../src/templates.ts');
  const own = { ...welcomeDoc(), id: 'моя' };
  const run = (docs: unknown[]) => computeProgress({ tasks: null, goals: null, finance: null, notes: null, planner: null, docs } as never, '2026-12-29');
  const fresh = run([welcomeDoc()]);
  assert.equal(fresh.total, 0);
  assert.equal(fresh.counters.maps, 0);
  assert.equal(stageOf(fresh.byArea), 0);
  assert.equal(run([welcomeDoc(), own]).counters.maps, 1, 'своя карта считается');
});

test('ступеней не меньше десяти, пороги растут; дальние — за месяцы', () => {
  assert.ok(M.STAGES.length >= 10);
  for (let i = 1; i < M.STAGES.length; i++) assert.ok(M.STAGES[i].at > M.STAGES[i - 1].at);
  // шесть дел в день: пятая ступень — на первой неделе, последняя — дольше полугода
  assert.ok(M.growthOf(6 * 7).stage >= 5);
  assert.ok(M.growthOf(6 * 180).stage < M.LAST);
});

test('сколько осталось: никогда не ноль и ведёт ровно к следующей ступени', () => {
  for (let n = 0; n < 3000; n += 0.7) {
    const g = M.growthOf(n);
    assert.ok(g.left >= 1 && Number.isInteger(g.left));
    assert.ok(g.pct >= 0 && g.pct <= 1);
    if (g.stage < M.LAST) assert.ok(M.growthOf(n + g.left).stage > g.stage, `${n} + ${g.left}`);
    else assert.ok(M.growthOf(n + g.left).stars > g.stars);
  }
  assert.equal(M.nextLine(M.growthOf(0)), 'Ещё 1 дело\u00a0— появится воздух');
  assert.equal(M.nextLine(M.growthOf(10)), 'Ещё 4 дела\u00a0— разольются моря');
  assert.equal(M.nextLine(M.growthOf(1405)), 'Ещё 95 дел\u00a0— загорится новая звезда');
});

test('облик только прибавляет: ни одно новое дело ничего не убирает', () => {
  const areas = M.AREAS7;
  let deeds = M.noXp();
  let was = M.lookOf(deeds, 3);
  for (let i = 0; i < 2500; i++) {
    const a = areas[(i * 7 + (i >> 3)) % areas.length];
    deeds = { ...deeds, [a]: deeds[a] + 1 };
    const now = M.lookOf(deeds, 3);
    for (const k of Object.keys(now) as (keyof typeof now)[]) assert.ok(now[k] >= was[k] - 1e-9, `${k} после ${i} дел: ${was[k]} → ${now[k]}`);
    was = now;
  }
});

test('характер: чем занят — то и растёт', () => {
  const look = (a: keyof AreaXp) => M.lookOf({ ...M.noXp(), tasks: 20, [a]: 200 }, 3);
  const even = M.lookOf({ ...M.noXp(), tasks: 20 }, 3);
  assert.ok(look('habits').trees > even.trees * 1.5);
  assert.ok(look('focus').mountains > even.mountains * 2);
  assert.ok(look('goals').beacons > 3 && look('goals').sats > 1 && !even.beacons);
  assert.ok(look('knowledge').rivers > even.rivers + 5);
  assert.ok(look('finance').boats > even.boats + 5);
  assert.ok(look('journal').clouds > even.clouds + 0.2);
  assert.ok(M.lookOf({ ...M.noXp(), tasks: 220 }, 3).buildings > look('habits').buildings);
  assert.equal(M.character(M.noXp()), null);
  assert.equal(M.character(xp({ habits: 40, tasks: 10 })), 'habits');
  assert.equal(M.character(xp({ habits: 12, tasks: 12, focus: 11, goals: 11 })), 'even');
  // текст есть и у нуля дел, и у любой сферы
  for (const a of M.AREAS7) assert.ok(M.characterLine(xp({ [a]: 50 })).length > 10);
  assert.match(M.characterLine(M.noXp()), /у всех разные/);
});

const p = (o: Partial<PlanetData>): PlanetData => ({ seed: 5, seedAt: 100, max: {}, ...o });

test('сняли отметку или удалили — планета не уменьшилась', () => {
  let d = M.rememberGrowth(p({}), xp({ tasks: 500, habits: 80 }), '2026-03-01');
  const big = M.lookOf(M.deedsOf(M.grown(xp({ tasks: 500, habits: 80 }), d.max)), 5);
  // опыт упал
  const less = xp({ tasks: 20, habits: 80 });
  assert.equal(M.rememberGrowth(d, less, '2026-03-01'), d, 'записывать нечего — тот же объект');
  assert.deepEqual(M.lookOf(M.deedsOf(M.grown(less, d.max)), 5), big);
  d = M.rememberGrowth(d, xp({ tasks: 20, habits: 90 }), '2026-02-10');
  assert.deepEqual(d.max, { tasks: 500, habits: 90 });
  assert.equal(d.born, '2026-02-10', 'день рождения — самое раннее дело');
  assert.equal(M.rememberGrowth(d, noDay(), undefined).born, '2026-02-10');
});
const noDay = () => M.noXp();

test('слияние устройств: старшее зерно, больший опыт, свежее имя; порядок не важен', () => {
  const a = p({ seed: 11, seedAt: 50, born: '2026-05-02', name: 'Дом', nameAt: 10, max: { tasks: 100, focus: 5 } });
  const b = p({ seed: 22, seedAt: 70, born: '2026-04-01', name: 'Лес', nameAt: 20, max: { tasks: 60, habits: 40 } });
  const ab = mergeValues('planet', a, b) as PlanetData;
  assert.deepEqual(ab, mergeValues('planet', b, a));
  assert.equal(ab.seed, 11);
  assert.equal(ab.seedAt, 50);
  assert.equal(ab.name, 'Лес');
  assert.equal(ab.born, '2026-04-01');
  assert.deepEqual(ab.max, { tasks: 100, habits: 40, focus: 5 });
  // имя стёрли позже — вернулось готовое, а не старое
  const cleared = mergeValues('planet', a, { ...b, name: '', nameAt: 99 }) as PlanetData;
  assert.equal(M.planetNameOf(cleared), M.readyName(11));
  // мусор и пустота ничего не ломают
  assert.deepEqual(mergeValues('planet', a, null), a);
  assert.deepEqual(M.normalizePlanet({ seed: 0 }), null);
  assert.deepEqual(M.normalizePlanet({ seed: 7, seedAt: 'x', max: { tasks: -5, habits: NaN, focus: 3 } }), { seed: 7, seedAt: 0, max: { focus: 3 } });
  // поля будущих версий не теряются
  assert.equal((mergeValues('planet', { ...a, later: 1 }, b) as { later?: number }).later, 1);
});

test('имя, возраст, сон, зерно от аккаунта', () => {
  assert.ok(M.readyName(5).length > 2);
  assert.equal(M.planetNameOf({ seed: 5, name: '  ' }), M.readyName(5));
  assert.equal(M.planetNameOf({ seed: 5, name: ' Терра ' }), 'Терра');
  assert.equal(M.ageOf(undefined, '2026-12-29'), 1);
  assert.equal(M.ageOf('2026-12-29', '2026-12-29'), 1);
  assert.equal(M.ageOf('2026-11-18', '2026-12-29'), 42);
  assert.equal(M.ageOf('2027-01-05', '2026-12-29'), 1, 'часы перевели назад');
  assert.equal(M.isAsleep(null, '2026-12-29'), false);
  assert.equal(M.isAsleep('2026-12-27', '2026-12-29'), false);
  assert.equal(M.isAsleep('2026-12-26', '2026-12-29'), true);
  assert.equal(M.isAsleep('2026-12-30', '2026-12-29'), false);
  assert.equal(M.seedFromId('user-1'), M.seedFromId('user-1'));
  assert.notEqual(M.seedFromId('user-1'), M.seedFromId('user-2'));
  assert.ok(M.seedFromId('') > 0);
});
