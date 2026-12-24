/** Одна запись дня на «Привычки» и заметку дня: пишется в одно место, старый текст заметки цел */
import { before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/appHooks.ts';

const notes = await import('../src/notes/store.ts');
const daily = await import('../src/notes/daily.ts');
const core = await import('../src/notes/dailyCore.ts');
const dj = await import('../src/notes/dayJournal.ts');
const db = await import('../src/store/db.ts');
const { newBlock } = await import('../src/notes/model.ts');

const DAY = '2026-12-20';
const habitsSide = async () => (await db.loadPlanner()).days[DAY]?.journal;

describe('запись дня', () => {
  before(() => notes.ensureNotes().then(() => undefined));

  test('написали в заметке — видно в «Привычках», и наоборот; настроение и отметки дня целы', async () => {
    const p = await db.loadPlanner();
    await db.savePlanner({ ...p, days: { ...p.days, [DAY]: { journal: 'Из привычек', tasks: [], mood: '🙂', habits: ['h1'] } } });
    assert.equal(await dj.readDayJournal(DAY), 'Из привычек');
    await dj.editDayJournal(DAY, () => 'Из заметки');
    const day = (await db.loadPlanner()).days[DAY];
    assert.deepEqual([day.journal, day.mood, day.habits], ['Из заметки', '🙂', ['h1']]);
    assert.equal(await dj.editDayJournal(DAY, (x) => x), false);
  });

  test('«итоги дня» голосом и ассистентом — в общую запись; «Отменить» убирает только их; старый текст заметки не тронут', async () => {
    const id = (await daily.ensureDailyNote(DAY))!;
    await notes.flushNotes();
    const body = await notes.loadNoteBody(id);
    notes.saveNoteBody(id, { ...body, blocks: core.insertIntoSection(body.blocks, core.DAILY_SECTIONS.results, [newBlock('p', { text: 'старый итог в заметке' })]) });
    await notes.flushNotes();
    const r = (await daily.appendToDaily('подписали договор', 'results', DAY))!;
    assert.match((await habitsSide())!, /^Из заметки\n\d\d:\d\d · подписали договор$/);
    assert.ok((await notes.loadNoteBody(id)).blocks.some((b) => b.text === 'старый итог в заметке'));
    await daily.undoDaily(r);
    assert.equal(await habitsSide(), 'Из заметки');
    assert.ok((await notes.loadNoteBody(id)).blocks.some((b) => b.text === 'старый итог в заметке'));
  });

  test('«мысли» — по-прежнему строкой заметки', async () => {
    const r = (await daily.appendToDaily('идея', 'thoughts', DAY))!;
    assert.equal(r.blockIds.length, 1);
    await daily.undoDaily(r);
    assert.ok(!(await notes.loadNoteBody(r.noteId)).blocks.some((b) => b.id === r.blockIds[0]));
  });

  test('в файл заметки дня запись дня попадает под «Итоги дня»', async () => {
    const out = await dj.blocksWithJournal(core.dailyBlocks({ ymd: DAY, tasks: [] }), DAY);
    assert.equal(out[core.resultsHeading(out) + 1].text, 'Из заметки');
    const plain = [newBlock('p', { text: 'x' })];
    assert.equal(await dj.blocksWithJournal(plain, undefined), plain);
  });

  test('одновременные записи не теряют друг друга', async () => {
    await Promise.all(['а', 'б', 'в'].map((x) => dj.addToDayJournal(DAY, x)));
    assert.equal(await habitsSide(), 'Из заметки\nа\nб\nв');
  });
});
