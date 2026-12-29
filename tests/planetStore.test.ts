/** Планета в хранилище: запись максимума, синхронизация, смена аккаунта, новая ступень и сон */
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/appHooks.ts';
import type { ProgressStats } from '../src/progress/model.ts';
import type { PlanetData } from '../src/planet/data.ts';

const kv = await import('../src/store/kv.ts');
const S = await import('../src/planet/store.ts');
const Seen = await import('../src/planet/seen.ts');
const { noXp } = await import('../src/planet/data.ts');

const stats = (byArea: Partial<Record<string, number>>, days: Record<string, number> = { '2026-12-01': 5 }, today = '2026-12-29') =>
  ({ byArea: { ...noXp(), ...byArea }, dayTotal: new Map(Object.entries(days)), today }) as unknown as ProgressStats;
const disk = () => kv.get<PlanetData>('planet');
const data = () => S.usePlanetStore.getState().data!;

test('новая планета записывается сразу целиком, рост — перед синхронизацией', async () => {
  await S.ensurePlanet();
  const { seed } = data();
  assert.ok(seed > 0);
  // приложение закрыли в первую минуту: зерно уже на диске, камень останется тем же
  await new Promise((r) => setTimeout(r, 50));
  assert.equal((await disk())?.seed, seed);
  S.growPlanet(stats({ tasks: 120 }, { '2026-12-05': 60, '2026-12-01': 60, '2026-11-20': 0 }));
  await S.flushPlanet();
  const d = (await disk())!;
  assert.equal(d.seed, seed);
  assert.deepEqual(d.max, { tasks: 120 });
  assert.equal(d.born, '2026-12-01', 'день без опыта — не день рождения');
  assert.ok('planet' in (await kv.dirtyKeys()), 'уйдёт на сервер');
});

test('опыт упал — на планете прежние дела', () => {
  const v = S.planetView(data(), stats({ tasks: 10 }));
  assert.equal(v.deeds.tasks, 12);
  assert.equal(v.day, 29);
  S.growPlanet(stats({ tasks: 10 }));
  assert.equal(data().max.tasks, 120);
});

test('с другого устройства: чужой максимум и имя приходят, свой несохранённый не теряется', async () => {
  S.growPlanet(stats({ tasks: 200 }));
  await kv.setFromSync('planet', { seed: 77, seedAt: 1, name: 'Дом', nameAt: 5, max: { tasks: 90, focus: 300 } });
  await S.reloadPlanet();
  assert.equal(data().seed, 77);
  assert.equal(data().name, 'Дом');
  assert.deepEqual(data().max, { tasks: 200, focus: 300 });
  await S.flushPlanet();
  assert.deepEqual((await disk())!.max, { tasks: 200, focus: 300 });
});

test('имя: записывается сразу; пустое возвращает готовое', async () => {
  S.setPlanetName('  Терра  ');
  assert.equal(S.planetView(data(), stats({})).name, 'Терра');
  assert.equal(S.planetView(data(), stats({})).named, true);
  S.setPlanetName('');
  assert.equal(S.planetView(data(), stats({})).named, false);
  assert.ok(S.planetView(data(), stats({})).name.length > 2);
});

test('другой аккаунт на том же устройстве: чужой опыт не запоминается', async () => {
  mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.now() });
  const old = stats({ tasks: 5000 });
  S.growPlanet(old);
  // как при входе: сначала дописать своё, потом убрать данные прошлого человека
  await S.flushPlanet();
  await kv.delFromSync('planet');
  await S.reloadPlanet(true);
  assert.notEqual(data().seed, 77);
  // разделы ещё перечитываются: пришёл подсчёт со старыми данными
  S.growPlanet(old);
  assert.deepEqual(data().max, {});
  S.growPlanet(stats({ habits: 15 }));
  mock.timers.tick(7000);
  assert.deepEqual(data().max, { habits: 15 }, 'через несколько секунд — свой опыт');
  mock.timers.reset();
});

test('новая ступень сообщается один раз; первый запуск и чужая планета — молча', () => {
  assert.equal(Seen.takeRise(1, { stage: 5, stars: 0 }), null, 'взрослая планета у давнего пользователя');
  assert.equal(Seen.takeRise(1, { stage: 5, stars: 0 }), null);
  assert.deepEqual(Seen.takeRise(1, { stage: 6, stars: 0 }), { stage: 6, stars: 0 });
  assert.equal(Seen.takeRise(1, { stage: 6, stars: 0 }), null);
  assert.equal(Seen.takeRise(2, { stage: 9, stars: 0 }), null, 'планета сменилась');
  assert.deepEqual(Seen.takeRise(2, { stage: 9, stars: 1 }), { stage: 9, stars: 1 });
});

test('сон: три дня без захода и без дел; дело на другом устройстве не даёт уснуть', () => {
  localStorage.setItem('sm-planet-visit', '2027-01-01');
  assert.equal(Seen.sleptBefore(stats({}, {}, '2027-01-03')), false);
  assert.equal(localStorage.getItem('sm-planet-visit'), '2027-01-03');
  assert.equal(Seen.sleptBefore(stats({}, {}, '2027-01-06')), true);
  assert.equal(Seen.sleptBefore(stats({}, {}, '2027-01-06')), true, 'в этот день ответ один');
  assert.equal(Seen.dawnDue(stats({}, {}, '2027-01-06')), true);
  Seen.dawnShown(stats({}, {}, '2027-01-06'));
  assert.equal(Seen.dawnDue(stats({}, {}, '2027-01-06')), false, 'рассвет — один раз');
  assert.equal(Seen.sleptBefore(stats({}, { '2027-01-09': 10 }, '2027-01-10')), false);
});
