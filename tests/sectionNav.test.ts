/** Навигация разделов: группы, вкладки панели, сравнение описаний, страницы настроек */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import './tsResolve.ts';

const { NAV_GROUPS } = await import('../src/nav/groups.ts');
const { TAB_BLOCKS } = await import('../src/store/phoneNav.ts');
const { SETTINGS_INDEX, SETTINGS_PAGES, findSettings } = await import('../src/settings/pages.ts');
const { nextHint } = await import('../src/nav/hint.ts');
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('группы разделов: каждый раздел ровно в одной', () => {
  const all = NAV_GROUPS.flatMap((g) => g.items);
  assert.equal(new Set(all).size, all.length);
  assert.deepEqual([...all].sort(), [...TAB_BLOCKS].sort());
});

test('панель раздела: до четырёх вкладок (пять — только с самыми короткими подписями)', () => {
  const src = read('src/nav/catalog.ts');
  const lists = [...src.matchAll(/export const (\w+_NAV): [^=]+= \[([\s\S]*?)\n\];/g)];
  assert.ok(lists.length >= 5, 'каталог вкладок не прочитан');
  for (const [, name, body] of lists) {
    const rows = [...body.matchAll(/\{ id: '(\w+)', label: t\('([^']+)'\)[^}]*\}/g)];
    assert.ok(rows.length >= 2 && rows.length <= 5, `${name}: ${rows.length}`);
    for (const r of rows) assert.ok(r[2].replace(/@@.*/, '').length <= (rows.length === 5 ? 6 : 11), `${name}: «${r[2]}» не поместится`);
  }
});

test('каждый раздел с вкладками описывает панель сам (useSectionNav)', () => {
  const src = read('src/nav/catalog.ts');
  const views = readdirSync(new URL('../src/views', import.meta.url)).filter((f) => f.endsWith('.tsx')).map((f) => read(`src/views/${f}`)).join('\n');
  const catalog = src.slice(src.indexOf('export const CATALOG'));
  for (const [, view] of catalog.matchAll(/^ {2}(\w+): \{/gm)) assert.match(views, new RegExp(`useSectionNav(<\\w+>)?\\('${view}'`), view);
});

test('подсказки об удержании: сначала голос, потом «Главная», каждая один раз', () => {
  assert.equal(nextHint([], true), 'voice');
  assert.equal(nextHint([], false), 'home', 'сфера на виду — про голос не говорим');
  assert.equal(nextHint(['voice'], true), 'home');
  assert.equal(nextHint(['home'], true), 'voice');
  assert.equal(nextHint(['voice', 'home'], true), null);
  assert.equal(nextHint(['home'], false), null);
});

test('настройки: каждая строка указателя есть на своей странице', () => {
  const files: Record<string, string[]> = {
    account: ['src/settings/AccountPage.tsx', 'src/ui/AccountCard.tsx'],
    day: ['src/settings/DayPage.tsx', 'src/ui/AccountCard.tsx'],
    look: ['src/settings/LookPage.tsx', 'src/ui/AppIconPicker.tsx'],
    calendar: ['src/settings/CalendarPage.tsx'],
    privacy: ['src/settings/PrivacyPage.tsx', 'src/ui/LockSettings.tsx', 'src/ui/AiPrivacySettings.tsx'],
    data: ['src/ui/DataCard.tsx'],
    about: ['src/settings/AboutPage.tsx'],
  };
  assert.deepEqual(Object.keys(files), SETTINGS_PAGES.map((p) => p.id));
  for (const x of SETTINGS_INDEX) assert.ok(files[x.page].some((f) => read(f).includes(`t('${x.title}`)), `${x.page}: «${x.title}»`);
});

test('поиск по настройкам: по названию, синониму, странице; лишнее слово — ничего', () => {
  const first = (q: string) => findSettings(q)[0]?.title;
  assert.equal(first('язык'), 'Язык');
  assert.equal(first('тёмная'), 'Тема');
  assert.equal(first('пин'), 'Код-пароль');
  assert.equal(first('бэкап'), 'Автокопии на устройстве');
  assert.equal(first('ошибк'), 'Отправлять отчёты об ошибках');
  assert.deepEqual(findSettings('   '), []);
  assert.deepEqual(findSettings('язык абракадабра'), []);
});
