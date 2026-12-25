/**
 * Карточки, запись в заметку дня (голосом и из «Поделиться»), дописать в заметку — поверх настоящих хранилищ
 * (fake-indexeddb, ИИ — заглушка).
 */
import { test, describe, before } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/appHooks.ts';
import { CORPUS } from './fixtures/corpus.ts';

const notes = await import('../src/notes/store.ts');
const model = await import('../src/notes/model.ts');
const tasks = await import('../src/tasks/store.ts');
const daily = await import('../src/notes/daily.ts');
const { readDayJournal } = await import('../src/notes/dayJournal.ts');
const share = await import('../src/native/share.ts');
const voice = await import('../src/voice/run.ts');
const { todayYmd } = await import('../src/utils/mapTasks.ts');
const ai = await import('./fixtures/aiStub.ts');

const ids: Record<string, string> = {};
const data = () => notes.useNotes.getState().data!;
const lines = async (id: string) => (await notes.loadNoteBody(id)).blocks.map((b) => `${b.type}:${b.text ?? (b.src ? 'img' : '')}`);

before(async () => {
  await notes.ensureNotes();
  await tasks.ensureTasks();
  for (const f of CORPUS) ids[f.id] = notes.createNote({ title: f.title, blocks: model.markdownToBlocks(f.text) })!.id;
  ids.short = notes.createNote({ title: 'Коротко', blocks: model.markdownToBlocks('Три слова всего') })!.id;
  await notes.flushNotes();
});

describe('заметка дня: записи', () => {
  test('голосом: «Запиши в дневник» — в «Мысли» с временем; отмена убирает', async () => {
    const { actions } = await voice.interpret('Запиши в дневник: придумал идею для приложения');
    assert.equal(actions[0].type, 'add_journal');
    const done = await voice.execute(actions[0]);
    assert.ok(done.ok);
    const id = daily.dailyNoteOf(todayYmd())!;
    const l = await lines(id);
    const i = l.indexOf('h2:Мысли');
    assert.match(l[i + 1], /^p:\d\d:\d\d · Придумал идею для приложения$/);
    assert.equal(l[i + 2], 'h2:Итоги дня');
    await done.undo!();
    assert.ok(!(await lines(id)).some((x) => x.includes('Придумал идею')));
  });

  test('итоги дня — в общую запись дня, а не вторым дневником в заметке; отмена убирает', async () => {
    const { actions } = await voice.interpret('Итоги дня: закрыл проект');
    const done = await voice.execute(actions[0]);
    assert.match(await readDayJournal(todayYmd()), /· Закрыл проект$/);
    assert.ok(!(await lines(daily.dailyNoteOf(todayYmd())!)).some((x) => x.includes('Закрыл проект')));
    await done.undo!();
    assert.doesNotMatch(await readDayJournal(todayYmd()), /Закрыл проект/);
  });

  test('открытая заметка дня — запись появляется в редакторе', async () => {
    const id = daily.dailyNoteOf(todayYmd())!;
    await notes.openNote(id);
    await daily.appendToDaily('прямо в открытую');
    assert.ok(notes.useNotes.getState().openBody!.blocks.some((b) => b.text?.endsWith('· прямо в открытую')));
    notes.closeNote?.();
  });
});

describe('«Поделиться»', () => {
  test('новая заметка: название — первая строка, остальное — текст', async () => {
    await share.shareToNote({ text: 'Идея для поста\nНаписать про интервальные тренировки' });
    const m = data().notes.find((n) => n.title === 'Идея для поста')!;
    assert.deepEqual(await lines(m.id), ['p:Написать про интервальные тренировки']);
  });

  test('в заметку дня: текст одной записью, картинки — следом', async () => {
    await share.shareToDaily({ text: 'Красивый закат\nу реки' }, ['data:image/png;base64,AA']);
    const l = await lines(daily.dailyNoteOf(todayYmd())!);
    const i = l.findIndex((x) => x.endsWith('· Красивый закат у реки'));
    assert.ok(i > 0, l.join(' | '));
    assert.equal(l[i + 1], 'image:img');
  });

  test('дописать в заметку: подсказки по словам текста, текст — в конец', async () => {
    const s = await share.suggestNotes('длинная пробежка по выходным и темповый бег');
    assert.ok(s.length > 0 && s.length <= 3);
    const top = s[0];
    assert.ok(CORPUS.some((f) => ids[f.id] === top.id && f.topic === CORPUS.find((x) => x.id === 'run-plan')!.topic), top.title);
    await share.shareAppend(top.id, { text: 'Статья: как бегать медленно' });
    assert.equal((await lines(top.id)).at(-1), 'p:Статья: как бегать медленно');
    // без слов — недавние заметки (не заметки дня)
    const recent = await share.suggestNotes('https://example.com');
    assert.equal(recent.length, 3);
    assert.ok(recent.every((r) => !data().notes.find((n) => n.id === r.id)!.day));
  });
});
