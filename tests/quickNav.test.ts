/** Кнопки разделов на «Сегодня»: порядок, частота, настройка */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/appHooks.ts';

const { TAB_BLOCKS } = await import('../src/store/phoneNav.ts');
const { countUse, moveQuick, parseQuick, parseUses, QUICK_AUTO, quickOrder, quickRaw, quickTiles, scoreUses } = await import('../src/nav/quickNav.ts');
const { mergePrefs, SHARED_LOCAL } = await import('../src/store/sharedPrefs.ts');
type Uses = import('../src/nav/quickNav.ts').Uses;

const TABS = ['today', 'home', 'finance'] as const;
const auto = { prefs: QUICK_AUTO, tabs: [...TABS] };

test('все разделы, кроме «Сегодня»; стоящие в нижней панели — в конце', () => {
  const list = quickOrder(auto);
  assert.deepEqual([...list].sort(), TAB_BLOCKS.filter((x) => x !== 'today').sort());
  assert.deepEqual(list.slice(-2).sort(), ['finance', 'home']);
});

test('чем чаще открывают, тем левее; раздел из панели вперёд не лезет', () => {
  const uses: Uses = { '2026-12-28': { goals: 3, health: 1, finance: 5 } };
  const list = quickOrder({ ...auto, score: scoreUses(uses, '2026-12-29') });
  assert.deepEqual(list.slice(0, 2), ['goals', 'health']);
  assert.equal(list[list.length - 2], 'finance');
});

test('сегодняшние открытия порядок не меняют до завтра, старое забывается', () => {
  const uses: Uses = { '2026-12-29': { board: 9 }, '2026-10-01': { focus: 9 } };
  assert.deepEqual(scoreUses(uses, '2026-12-29'), {});
  assert.ok((scoreUses(uses, '2026-12-30').board ?? 0) > 0);
  // пять открытий вчера дороже пяти месяц назад
  const s = scoreUses({ '2026-12-28': { notes: 5 }, '2026-12-05': { health: 5 } }, '2026-12-29');
  assert.ok(s.notes! > s.health!);
});

test('выбранное при знакомстве — первым, пока своей статистики нет', () => {
  assert.equal(quickOrder({ ...auto, picks: ['goals', 'finance', 'notes'] })[0], 'goals');
  assert.equal(quickOrder({ ...auto, picks: ['goals', 'finance', 'notes'] })[1], 'notes');
  assert.equal(quickOrder({ ...auto, picks: ['goals'], score: { board: 2 } })[0], 'board');
});

test('счётчик: по дням, без хвоста старше месяца, порченые данные не роняют', () => {
  let u = countUse({ '2026-11-01': { notes: 4 } }, 'notes', '2026-12-29');
  u = countUse(u, 'notes', '2026-12-29');
  assert.deepEqual(u, { '2026-12-29': { notes: 2 } });
  for (const bad of ['{', '[]', 'null', '{"x":1}', '7']) assert.deepEqual(parseUses(bad), {});
});

test('свой порядок держится, новый раздел встаёт в конец, выключенный исчезает', () => {
  const prefs = { off: ['notes'], order: ['goals', 'notes', 'tasks'] };
  assert.deepEqual(quickOrder({ ...auto, prefs, score: { board: 9 } }).slice(0, 4), ['goals', 'notes', 'tasks', 'board']);
  assert.ok(!quickTiles({ ...auto, prefs }).includes('notes'));
  assert.deepEqual(quickTiles({ ...auto, prefs: { ...prefs, hide: true } }), []);
});

test('перестановка: на одно место, у края — на месте', () => {
  assert.deepEqual(moveQuick(['tasks', 'goals', 'notes'], 'notes', -1), ['tasks', 'notes', 'goals']);
  assert.deepEqual(moveQuick(['tasks', 'goals'], 'tasks', -1), ['tasks', 'goals']);
  assert.deepEqual(moveQuick(['tasks', 'goals'], 'goals', 1), ['tasks', 'goals']);
});

test('настройка читается обратно; порченая и пустая — «всё само»', () => {
  const p = { hide: true, off: ['health', 'раздел-из-новой-версии'], order: ['goals'] };
  assert.deepEqual(parseQuick(quickRaw(p)), p);
  assert.equal(quickRaw(QUICK_AUTO), null);
  for (const bad of [null, '', '{', '5', '{"off":3}']) assert.deepEqual(parseQuick(bad), QUICK_AUTO);
});

test('настройка общая для устройств: побеждает более поздняя, другие настройки целы', () => {
  assert.ok((SHARED_LOCAL as readonly string[]).includes('sm-quick-nav'));
  const f = 'ls:sm-quick-nav';
  const phone = { v: { [f]: '{"hide":true}', 'settings.theme': 'dark' }, at: { [f]: 10, 'settings.theme': 50 } };
  const tablet = { v: { [f]: null, 'settings.theme': 'light' }, at: { [f]: 20, 'settings.theme': 5 } };
  for (const m of [mergePrefs(phone, tablet), mergePrefs(tablet, phone)]) {
    assert.equal(m.v[f], null);
    assert.equal(m.v['settings.theme'], 'dark');
  }
});
