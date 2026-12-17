/** Заметки: папки внутри папок (дерево из плоского списка, защита от петель и потерянных родителей) */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import './tsResolve.ts';

const { canNest, childFolders, folderPath, folderRows, parentOf, subtreeIds } = await import('../src/notes/folderTree.ts');

const f = (id: string, order: number, parentId?: string) => ({ id, order, ...(parentId ? { parentId } : {}) });

describe('дерево папок', () => {
  const list = [f('study', 1), f('math', 0, 'study'), f('ideas', 0), f('algebra', 0, 'math'), f('physics', 1, 'study')];

  test('порядок дерева: родитель, затем его вложенные по order; глубина и признак вложенных', () => {
    const rows = folderRows(list).map((r) => `${'-'.repeat(r.depth)}${r.folder.id}${r.hasKids ? '+' : ''}`);
    assert.deepEqual(rows, ['ideas', 'study+', '-math+', '--algebra', '-physics']);
  });

  test('свёрнутая папка прячет вложенные, но сама видна', () => {
    const rows = folderRows(list, new Set(['study'])).map((r) => r.folder.id);
    assert.deepEqual(rows, ['ideas', 'study']);
  });

  test('путь от верхней папки и прямые вложенные', () => {
    assert.deepEqual(folderPath(list, 'algebra').map((x) => x.id), ['study', 'math', 'algebra']);
    assert.deepEqual(childFolders(list, 'study').map((x) => x.id), ['math', 'physics']);
    assert.deepEqual(childFolders(list, undefined).map((x) => x.id), ['ideas', 'study']);
  });

  test('нельзя положить папку в себя или в свою вложенную', () => {
    assert.equal(canNest(list, 'study', 'algebra'), false);
    assert.equal(canNest(list, 'study', 'study'), false);
    assert.equal(canNest(list, 'math', 'ideas'), true);
    assert.equal(canNest(list, 'math', undefined), true);
    assert.equal(canNest(list, 'math', 'нет-такой'), false);
    assert.deepEqual([...subtreeIds(list, 'study')].sort(), ['algebra', 'math', 'physics', 'study']);
  });

  test('родитель удалён или ещё не пришёл с другого устройства — папка на верхнем уровне', () => {
    const l = [f('a', 0, 'потерян'), f('b', 1)];
    assert.equal(parentOf(l, 'a'), undefined);
    assert.deepEqual(folderRows(l).map((r) => [r.folder.id, r.depth]), [['a', 0], ['b', 0]]);
  });

  test('петля с двух устройств (A в B, B в A) не зависает и показывает обе папки', () => {
    const l = [f('a', 0, 'b'), f('b', 1, 'a'), f('c', 2, 'a')];
    const rows = folderRows(l);
    assert.deepEqual(rows.map((r) => r.folder.id).sort(), ['a', 'b', 'c']);
    assert.equal(parentOf(l, 'a'), undefined);
    assert.equal(parentOf(l, 'c'), 'a');
    assert.ok(folderPath(l, 'c').length <= 3);
  });
});
