/** Телефон: к какой вкладке относится раздел и куда ведёт «назад» */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import './tsResolve.ts';

const { phoneTab, isPhoneTab, nextBackTab, moreBlocks, normTabs, migrateBrainTab, DEFAULT_TABS, TAB_BLOCKS, TAB_INFO } = await import('../src/store/phoneNav.ts');

test('разделы раскладываются по четырём вкладкам', () => {
  for (const v of ['today', 'tasks', 'calendar', 'habits', 'focus', 'planner'] as const) assert.equal(phoneTab(v), 'today', v);
  for (const v of ['home', 'editor'] as const) assert.equal(phoneTab(v), 'home', v);
  assert.equal(phoneTab('finance'), 'finance');
  // «Мозга» больше нет: заметки и цели — в «Ещё»
  for (const v of ['more', 'notes', 'goals', 'progress', 'settings', 'assistant', 'board'] as const) assert.equal(phoneTab(v), 'more', v);
  assert.ok(isPhoneTab('today') && isPhoneTab('home') && isPhoneTab('finance') && isPhoneTab('more'));
  assert.ok(!isPhoneTab('notes') && !isPhoneTab('editor'));
});

test('«назад» ведёт туда, откуда пришли', () => {
  // Цели с «Сегодня» — назад на «Сегодня», а не в «Ещё»
  assert.equal(nextBackTab('today', 'goals', null), 'today');
  assert.equal(nextBackTab('more', 'goals', null), 'more');
  // переход внутри (Задачи → Календарь) помнит исходную вкладку
  assert.equal(nextBackTab('tasks', 'calendar', 'today'), 'today');
  // вернулись на вкладку — память сбрасывается
  assert.equal(nextBackTab('finance', 'today', 'today'), null);
  // из карты (редактора) — к «Картам»
  assert.equal(nextBackTab('editor', 'goals', null), 'home');
});

test('«Доска» — раздел для телефона: в «Ещё», в панели по выбору', () => {
  assert.ok(TAB_BLOCKS.includes('board'));
  assert.equal(TAB_BLOCKS.indexOf('board'), TAB_BLOCKS.indexOf('tasks') + 1);
  assert.equal(TAB_INFO.board.label, 'Доска');
  // по умолчанию её нет в панели — она в «Ещё», и «назад» ведёт туда
  assert.ok(moreBlocks(DEFAULT_TABS).includes('board'));
  assert.equal(phoneTab('board'), 'more');
  assert.equal(nextBackTab('more', 'board', null), 'more');
  // поставили в панель — своя вкладка, из «Ещё» пропадает
  const tabs = normTabs(['today', 'board', 'notes']);
  assert.deepEqual(tabs, ['today', 'board', 'notes']);
  assert.equal(phoneTab('board', tabs), 'board');
  assert.ok(isPhoneTab('board', tabs));
  assert.ok(!moreBlocks(tabs).includes('board'));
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
