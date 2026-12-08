/**
 * Заметка дня, конспект темы и обзор мозга поверх настоящих хранилищ (fake-indexeddb, ИИ — заглушка).
 */
import { test, describe, before } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/appHooks.ts';
import { CORPUS } from './fixtures/corpus.ts';

const notes = await import('../src/notes/store.ts');
const model = await import('../src/notes/model.ts');
const tasks = await import('../src/tasks/store.ts');
const rel = await import('../src/notes/related.ts');
const daily = await import('../src/notes/daily.ts');
const { todayYmd } = await import('../src/utils/mapTasks.ts');

const ids: Record<string, string> = {};
const data = () => notes.useNotes.getState().data!;
const text = async (id: string) => (await notes.loadNoteBody(id)).blocks.map((b) => b.text ?? '').join('\n');

before(async () => {
  await notes.ensureNotes();
  await tasks.ensureTasks();
  for (const f of CORPUS) {
    const m = notes.createNote({ title: f.title, blocks: model.markdownToBlocks(f.text) })!;
    ids[f.id] = m.id;
  }
  await notes.flushNotes();
  tasks.addTask({ title: 'Купить билеты в Стамбул', date: todayYmd() });
  tasks.addTask({ title: 'Позвонить маме', date: '2020-01-01' });
  tasks.addTask({ title: 'Через месяц', date: '2099-01-01' });
  await tasks.flushTasks();
  await rel.ensureLinkIndex();
});

describe('заметка дня', () => {
  test('создаётся по шаблону в «Дневнике»: задачи дня и просроченные — ссылками', async () => {
    const id = (await daily.ensureDailyNote())!;
    const meta = data().notes.find((n) => n.id === id)!;
    assert.equal(meta.day, todayYmd());
    assert.equal(data().folders.find((f) => f.id === meta.folderId)?.name, 'Дневник');
    const t = await text(id);
    assert.ok(t.includes('[[Купить билеты в Стамбул]]'), t);
    assert.ok(t.includes('[[Позвонить маме]]'), 'просроченные — тоже');
    assert.ok(!t.includes('Через месяц'));
    assert.ok(t.includes('Мысли') && t.includes('Итоги дня'));
  });

  test('повторно — та же заметка; другой день — новая, со ссылкой на прошлую; папка одна', async () => {
    const a = await daily.ensureDailyNote();
    assert.equal(await daily.ensureDailyNote(), a);
    const next = (await daily.ensureDailyNote('2099-01-01'))!;
    assert.notEqual(next, a);
    const t = await text(next);
    assert.ok(t.includes('[[Через месяц]]'));
    assert.ok(new RegExp(`прошлая запись: \\[\\[${data().notes.find((n) => n.id === a)!.title}\\]\\]`).test(t), t);
    assert.equal(data().folders.filter((f) => f.name === 'Дневник').length, 1);
    assert.equal(daily.dailyNoteOf('2099-01-01'), next);
    assert.equal(daily.dailyNotes().size, 2);
  });

  test('одновременные нажатия — одна заметка', async () => {
    const [x, y] = await Promise.all([daily.ensureDailyNote('2098-05-05'), daily.ensureDailyNote('2098-05-05')]);
    assert.equal(x, y);
    assert.equal(data().notes.filter((n) => n.day === '2098-05-05').length, 1);
  });

  test('удалённая в корзину — создаётся заново; копия не становится заметкой дня', async () => {
    const id = (await daily.ensureDailyNote('2097-02-02'))!;
    notes.trashNote(id);
    const again = await daily.ensureDailyNote('2097-02-02');
    assert.notEqual(again, id);
    const copy = (await notes.duplicateNote(again!))!;
    assert.equal(copy.day, undefined);
    assert.equal(daily.dailyNoteOf('2097-02-02'), again);
  });
});
