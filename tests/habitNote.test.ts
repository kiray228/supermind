import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/appHooks.ts';

const { cleanNote, noteFirstLine, NOTE_MAX } = await import('../src/habits/note.ts');
const { cleanHabit } = await import('../src/habits/model.ts');
const { habitsForDay } = await import('../src/assistant/briefing.ts');

describe('описание привычки', () => {
  test('cleanNote: пусто и пробелы → undefined', () => {
    assert.equal(cleanNote(undefined), undefined);
    assert.equal(cleanNote('  \n \r\n '), undefined);
    assert.equal(cleanNote(5), undefined);
  });
  test('cleanNote: сохраняет переводы строк, чистит хвосты и лишние пустые строки', () => {
    assert.equal(cleanNote('  Присед 3×15  \r\n\r\n\r\n\r\nПланка 1 мин \n'), 'Присед 3×15\n\nПланка 1 мин');
  });
  test('cleanNote: режет по пределу', () => {
    assert.equal(cleanNote('я'.repeat(NOTE_MAX + 50))!.length, NOTE_MAX);
  });
  test('noteFirstLine', () => {
    assert.equal(noteFirstLine('\n  Присед 3×15\nПланка'), 'Присед 3×15');
    assert.equal(noteFirstLine(undefined), '');
  });
  test('cleanHabit хранит описание у обычной и у «бросить»', () => {
    const base = { id: 'a', name: 'Тренировка', color: '#fff' };
    assert.equal(cleanHabit({ ...base, note: ' Присед \n' }).note, 'Присед');
    assert.equal('note' in cleanHabit({ ...base, note: '  ' }), false);
    assert.equal(cleanHabit({ ...base, kind: 'quit', note: 'Тянет вечером — выпить воды' }).note, 'Тянет вечером — выпить воды');
    assert.equal('note' in cleanHabit({ ...base, kind: 'quit', note: '' }), false);
  });
  test('«Сегодня» получает описание', () => {
    const planner = { days: {}, habits: [{ id: 'a', name: 'Тренировка', color: '#fff', note: 'Присед 3×15' }, { id: 'b', name: 'Вода', color: '#fff' }] };
    const out = habitsForDay(planner as never, '2026-12-18');
    assert.equal(out.find((h) => h.id === 'a')?.note, 'Присед 3×15');
    assert.equal('note' in out.find((h) => h.id === 'b')!, false);
  });
});
