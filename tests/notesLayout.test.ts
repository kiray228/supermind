/**
 * Место для письма в тетради (пожелание №13): свёрнутые колонки запоминаются на устройстве,
 * «весь экран» — только на время работы, панель оформления в нём — запоминается.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import './tsResolve.ts';

const store = new Map<string, string>([['sm-notes-cols', JSON.stringify({ folders: true, pages: 'да' })]]);
(globalThis as Record<string, unknown>).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
};

const { setCol, setZen, toggleZenTools, useNotesLayout } = await import('../src/notes/ui/notesLayout.ts');

test('при запуске колонки читаются из хранилища, мусор — как «развёрнуто»', () => {
  const s = useNotesLayout.getState();
  assert.equal(s.folders, true);
  assert.equal(s.sections, false);
  assert.equal(s.pages, false);
  assert.equal(s.zen, false);
  assert.equal(s.zenTools, false);
});

test('свернуть и развернуть колонку — запоминается', () => {
  setCol('pages', true);
  setCol('sections');
  assert.deepEqual(JSON.parse(store.get('sm-notes-cols') ?? '{}'), { folders: true, sections: true, pages: true });
  setCol('folders');
  assert.equal(useNotesLayout.getState().folders, false);
  assert.equal(JSON.parse(store.get('sm-notes-cols') ?? '{}').folders, false);
});

test('«весь экран» не запоминается, панель оформления в нём — запоминается', () => {
  setZen();
  assert.equal(useNotesLayout.getState().zen, true);
  setZen(true);
  assert.equal(useNotesLayout.getState().zen, true);
  setZen(false);
  assert.equal(useNotesLayout.getState().zen, false);
  assert.ok(![...store.keys()].some((k) => store.get(k)?.includes('zen')));
  toggleZenTools();
  assert.equal(useNotesLayout.getState().zenTools, true);
  assert.equal(store.get('sm-notes-zen-tools'), '1');
});
