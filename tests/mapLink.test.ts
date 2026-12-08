// «В карту»: ветки карты, ветка по умолчанию, тема-задача и её удаление
import { test } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/srcHooks.ts';
import type { MindDoc, Sheet, Topic } from '../src/types.ts';
const { branchesOf, insertTaskTopic, orderMaps, pushRecent, removeTaskTopic, suggestBranch, taskInfoOf } = await import('../src/tasks/mapLinkCore.ts');

const tp = (id: string, text: string, children: Topic[] = [], extra: Partial<Topic> = {}): Topic => ({ id, text, children, ...extra });

function doc(root: Topic, more: Partial<Sheet> = {}): MindDoc {
  const sheet = { id: 's1', title: 'Лист 1', root, floating: [], relationships: [], boundaries: [], summaries: [], structure: 'map', themeId: 'x', ...more } as unknown as Sheet;
  return { id: 'd1', title: 'Проект', sheets: [sheet], activeSheet: 's1', createdAt: 1, updatedAt: 1 };
}

const sample = () =>
  doc(
    tp('root', 'Проект', [
      tp('a', 'Дизайн', [tp('a1', 'Макет', [], { task: { status: 'todo' } })]),
      tp('b', 'Разработка', [tp('b1', 'API', [], { task: { status: 'todo' } }), tp('b2', 'Сайт', [], { task: { status: 'done' } }), tp('b3', 'Бэкенд')]),
    ]),
  );

test('ветки: сверху вниз, с путём и счётчиком задач; темы-задачи — не ветки', () => {
  const list = branchesOf(sample(), '—');
  assert.deepEqual(
    list.map((b) => [b.id, b.depth, b.tasks, b.path.join('/')]),
    [
      ['root', 0, 0, ''],
      ['a', 1, 1, 'Проект'],
      ['b', 1, 2, 'Проект'],
      ['b3', 2, 0, 'Проект/Разработка'],
    ],
  );
});

test('ветка по умолчанию — где больше задач, иначе центр', () => {
  const d = sample();
  assert.equal(suggestBranch(d, branchesOf(d, '—'))?.id, 'b');
  const empty = doc(tp('root', 'Пусто', [tp('x', 'Идеи')]));
  assert.equal(suggestBranch(empty, branchesOf(empty, '—'))?.id, 'root');
});

test('задача встаёт последней в ветку, свёрнутая ветка раскрывается; срок и важность — в теме', () => {
  const d = sample();
  d.sheets[0].root.children[0].collapsed = true;
  const id = insertTaskTopic(d, 'a', { title: '  Иконки ', date: '2026-12-10', priority: 1 });
  assert.ok(id);
  const a = d.sheets[0].root.children[0];
  assert.equal(a.collapsed, false);
  const last = a.children.at(-1)!;
  assert.equal(last.id, id);
  assert.equal(last.text, 'Иконки');
  assert.deepEqual(last.task, { status: 'todo', priority: 1, due: '2026-12-10' });
  assert.equal(insertTaskTopic(d, 'nope', { title: 'x' }), null);
});

test('выполненная задача — выполненная тема', () => {
  assert.deepEqual(taskInfoOf({ title: 'x', done: true }), { status: 'done', progress: 100 });
});

test('убрать тему: только лист без детей', () => {
  const d = sample();
  assert.equal(removeTaskTopic(d, 'b1'), true);
  assert.deepEqual(d.sheets[0].root.children[1].children.map((c) => c.id), ['b2', 'b3']);
  assert.equal(removeTaskTopic(d, 'a'), false);
  assert.equal(removeTaskTopic(d, 'root'), false);
});

test('карты: недавно выбранные первыми, дальше по изменению; недавних не больше 5', () => {
  const maps = [
    { id: 'm1', updatedAt: 10 },
    { id: 'm2', updatedAt: 30 },
    { id: 'm3', updatedAt: 20 },
  ];
  assert.deepEqual(orderMaps(maps, ['m3']).map((m) => m.id), ['m3', 'm2', 'm1']);
  assert.deepEqual(pushRecent(['a', 'b', 'c', 'd', 'e'], 'c'), ['c', 'a', 'b', 'd', 'e']);
  assert.equal(pushRecent(['a', 'b', 'c', 'd', 'e'], 'z').length, 5);
});
