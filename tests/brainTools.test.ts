import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import './tsResolve.ts';
import { CORPUS } from './fixtures/corpus.ts';
import type { NoteBody } from '../src/notes/model.ts';

const { dailyTitle, dailyBlocks, weekdayOf, prevYmd, DAILY_SECTIONS } = await import('../src/notes/dailyCore.ts');
const { buildIndex, extractFeatures, relatedTo, parseWiki } = await import('../src/notes/links.ts');
const { markdownToBlocks } = await import('../src/notes/model.ts');

describe('заметка дня', () => {
  test('название и день недели', () => {
    assert.equal(dailyTitle('2026-10-15'), '15 октября 2026');
    assert.equal(dailyTitle('2027-01-01'), '1 января 2027');
    assert.equal(weekdayOf('2026-10-15'), 'Четверг');
    assert.equal(prevYmd('2026-03-01'), '2026-02-28');
    assert.equal(prevYmd('2027-01-01'), '2026-12-31');
  });

  test('шаблон: задачи — [[ссылками]], без повторов; цели; разделы; прошлая запись', () => {
    const b = dailyBlocks({ ymd: '2026-10-15', tasks: ['Купить билеты', 'Купить билеты', 'Странная [задача]'], goals: ['Полумарафон'], prev: '14 октября 2026' });
    assert.equal(b[0].text, 'Четверг · прошлая запись: [[14 октября 2026]]');
    assert.deepEqual(
      b.filter((x) => x.type === 'h2').map((x) => x.text),
      [DAILY_SECTIONS.tasks, DAILY_SECTIONS.thoughts, DAILY_SECTIONS.results],
    );
    assert.deepEqual(
      b.filter((x) => x.type === 'bullet').map((x) => x.text),
      ['[[Купить билеты]]', 'Странная [задача]', '🎯 срок: [[Полумарафон]]'],
    );
    assert.equal(new Set(b.map((x) => x.id)).size, b.length);
  });

  test('без задач — пустой пункт, без прошлой — только день недели', () => {
    const b = dailyBlocks({ ymd: '2026-10-15', tasks: [] });
    assert.equal(b[0].text, 'Четверг');
    assert.deepEqual([b[2].type, b[2].text], ['bullet', '']);
  });
});

describe('заметка дня в связях', async () => {
  const { noteDoc } = await import('../src/notes/brainDocs.ts');
  const day = (ymd: string, prev: string | undefined, extra: string[]): NoteBody => ({
    title: dailyTitle(ymd),
    updatedAt: 1,
    blocks: [...dailyBlocks({ ymd, tasks: [], prev }), ...extra.map((t, i) => ({ id: 'x' + i, type: 'p' as const, text: t }))],
  });

  test('без названия-даты, шаблона и строки «прошлая запись»; свой текст — остаётся', () => {
    const d = noteDoc(day('2026-10-15', '14 октября 2026', ['Пробежка 10 км в парке']), true);
    assert.equal(d.title, '');
    assert.deepEqual(d.headings, []);
    assert.equal(d.text, 'Пробежка 10 км в парке');
    // обычная заметка — как раньше
    assert.equal(noteDoc(day('2026-10-15', undefined, []), false).title, '15 октября 2026');
  });

  test('дни с одним шаблоном не связаны; день про бег — связан с заметками о беге', () => {
    const docs = [
      { id: 'd1', f: extractFeatures(noteDoc(day('2026-10-14', undefined, ['Купил хлеб']), true)) },
      { id: 'd2', f: extractFeatures(noteDoc(day('2026-10-15', '14 октября 2026', ['Звонил врачу']), true)) },
      { id: 'd3', f: extractFeatures(noteDoc(day('2026-10-16', '15 октября 2026', ['Длинная пробежка 18 км, пульс во второй зоне, план тренировок к полумарафону']), true)) },
      ...CORPUS.map((f) => ({ id: f.id, f: extractFeatures(f) })),
    ];
    const ix = buildIndex(docs);
    assert.ok(!relatedTo(ix, 'd1').some((r) => r.id.startsWith('d')));
    assert.ok(!relatedTo(ix, 'd2').some((r) => r.id.startsWith('d')));
    assert.ok(relatedTo(ix, 'd3').some((r) => r.id.startsWith('run-')), JSON.stringify(relatedTo(ix, 'd3')));
  });
});
