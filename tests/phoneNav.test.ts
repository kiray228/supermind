/** Телефон: где видна главная панель и куда ведёт «Главная» из раздела */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import './tsResolve.ts';

const { isHub, defaultHub, nextBackTab, moreBlocks, normTabs, migrateBrainTab, DEFAULT_TABS, TAB_BLOCKS, TAB_INFO } = await import('../src/store/phoneNav.ts');

test('главная панель — на «Сегодня» и «Ещё», в разделах — их собственная', () => {
  assert.ok(isHub('today') && isHub('more'));
  for (const v of ['home', 'finance', 'tasks', 'calendar', 'habits', 'focus', 'notes', 'goals', 'progress', 'settings', 'assistant', 'board', 'health'] as const) assert.ok(!isHub(v), v);
  // «Сегодня» убрали из панели — это тоже раздел с выходом на «Ещё»
  const tabs = normTabs(['tasks', 'home', 'finance']);
  assert.ok(!isHub('today', tabs) && isHub('more', tabs));
  assert.equal(defaultHub(), 'today');
  assert.equal(defaultHub(tabs), 'more');
});

test('«Главная» ведёт туда, откуда пришли', () => {
  // Цели с «Сегодня» — на «Сегодня», из «Ещё» — в «Ещё»
  assert.equal(nextBackTab('today', 'goals', null), 'today');
  assert.equal(nextBackTab('more', 'goals', null), 'more');
  // переход из раздела в раздел помнит исходный экран
  assert.equal(nextBackTab('tasks', 'calendar', 'today'), 'today');
  assert.equal(nextBackTab('editor', 'goals', 'more'), 'more');
  // вернулись на главный экран — память сбрасывается
  assert.equal(nextBackTab('finance', 'today', 'today'), null);
  // приложение запустили сразу в разделе — решит defaultHub
  assert.equal(nextBackTab('editor', 'goals', null), null);
});

test('«Доска» — раздел для телефона: в «Ещё», в панели по выбору', () => {
  assert.ok(TAB_BLOCKS.includes('board'));
  assert.equal(TAB_BLOCKS.indexOf('board'), TAB_BLOCKS.indexOf('tasks') + 1);
  assert.equal(TAB_INFO.board.label, 'Доска');
  // по умолчанию её нет в панели — она в «Ещё», и «Главная» ведёт туда
  assert.ok(moreBlocks(DEFAULT_TABS).includes('board'));
  assert.equal(nextBackTab('more', 'board', null), 'more');
  // поставили в панель — из «Ещё» пропадает
  const tabs = normTabs(['today', 'board', 'notes']);
  assert.deepEqual(tabs, ['today', 'board', 'notes']);
  assert.ok(!moreBlocks(tabs).includes('board'));
  assert.equal(nextBackTab('today', 'board', null, tabs), 'today');
});

test('1.59: «Финансы» вместо «Мозга» — по умолчанию и в сохранённой панели', () => {
  assert.deepEqual(DEFAULT_TABS, ['today', 'home', 'finance']);
  assert.equal(TAB_INFO.notes.label, 'Заметки');
  assert.deepEqual(migrateBrainTab(['today', 'home', 'notes']), ['today', 'home', 'finance']);
  assert.deepEqual(migrateBrainTab(['notes', 'tasks', 'health']), ['finance', 'tasks', 'health']);
  // «Финансы» уже стоят — место «Мозга» занимает следующий раздел по умолчанию
  assert.deepEqual(migrateBrainTab(['today', 'notes', 'finance']), ['today', 'finance', 'home']);
  // без «Мозга» и испорченное — как было / по умолчанию
  assert.deepEqual(migrateBrainTab(['tasks', 'board', 'health']), ['tasks', 'board', 'health']);
  assert.deepEqual(migrateBrainTab('мусор'), ['today', 'home', 'finance']);
});
