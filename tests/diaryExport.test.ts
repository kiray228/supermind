// Дневник в PDF и привычки таблицей
import { test } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/srcHooks.ts';

const D = await import('../src/journal/diaryCore.ts');
const { habitsCsv } = await import('../src/habits/table.ts');
const { newBlock } = await import('../src/notes/model.ts');
const { dailyBlocks } = await import('../src/notes/dailyCore.ts');
type B = ReturnType<typeof newBlock>;
const txt = (l: B[]) => l.map((b) => [b.type, b.text ?? '']);
const day = (x: object) => ({ journal: '', tasks: [], ...x }) as never;

test('пустая заметка дня по шаблону в дневник не попадает', () => {
  assert.deepEqual(D.ownBlocks(dailyBlocks({ ymd: '2026-12-01', tasks: ['Отчёт'], goals: ['Марафон'], prev: '30 ноября' }), '2026-12-01'), []);
});

test('из заметки дня берётся только написанное человеком', () => {
  const b = dailyBlocks({ ymd: '2026-12-01', tasks: ['Отчёт'] });
  const i = b.findIndex((x) => x.text === 'Мысли');
  b.splice(i + 1, 1, newBlock('p', { text: 'Хорошая мысль' }), newBlock('image', { src: 'data:x' }), newBlock('h2', { text: 'Сны' }), newBlock('p', { text: 'Море' }), newBlock('h2', { text: 'Пусто' }));
  assert.deepEqual(txt(D.ownBlocks(b, '2026-12-01')), [['p', 'Хорошая мысль'], ['image', ''], ['h3', 'Сны'], ['p', 'Море']]);
});

test('заметка без заголовков попадает целиком, свой первый абзац не теряется', () => {
  assert.deepEqual(txt(D.ownBlocks([newBlock('p', { text: 'Просто день' }), newBlock('todo', { text: 'Купить хлеб' })], '2026-12-01')), [['p', 'Просто день'], ['todo', 'Купить хлеб']]);
});

test('документ: месяцы и дни по порядку, настроение с причинами, записи по строкам', () => {
  const days = {
    '2026-12-02': day({ mood: '🙂', factors: ['f:sport'], journal: 'Первая\n\nВторая ' }),
    '2026-11-30': day({ journal: 'Ноябрь' }),
    '2026-12-05': day({ journal: '  ' }),
    '2025-01-01': day({ journal: 'Давно' }),
  };
  const notes = new Map([['2026-12-01', [newBlock('p', { text: 'Из заметки' })]], ['2026-12-03', []]]);
  const r = txt(D.diaryBlocks(days, notes, '2026-01-01', '2026-12-31'));
  assert.deepEqual(r.map((x) => x[0]), ['h1', 'h2', 'p', 'h1', 'h2', 'p', 'h2', 'p', 'p', 'p']);
  assert.match(r[0][1], /Ноябрь/);
  assert.equal(r[1][1], '30 ноября 2026, понедельник');
  assert.equal(r[5][1], 'Из заметки');
  assert.match(r[7][1], /^🙂 .+ · .+/);
  assert.deepEqual([r[8][1], r[9][1]], ['Первая', 'Вторая']);
  assert.deepEqual(D.diaryYears(days, notes.keys()), [2026, 2025]);
});

test('периоды', () => {
  assert.deepEqual(D.periodRange('month', '2026-12-29'), { from: '2026-12-01', to: '2026-12-29' });
  assert.deepEqual(D.periodRange('2025', '2026-12-29'), { from: '2025-01-01', to: '2025-12-31' });
});

test('таблица привычек: сделано, не сделано, не по плану, пропуск, срыв, счётчик, запись', () => {
  const at = new Date(2026, 11, 1).getTime();
  const habits = [
    { id: 'a', name: 'Зарядка', color: '', createdAt: at, order: 0 },
    { id: 'b', name: 'Вода; литры', color: '', target: 8, createdAt: at, order: 1 },
    { id: 'c', name: 'Йога', color: '', freq: 'weekdays', days: [3], createdAt: at, order: 2 },
    { id: 'q', name: 'Курить', color: '', kind: 'quit', quitFrom: '2026-12-01', createdAt: at, order: 3 },
    { id: 'z', name: 'Старая', color: '', archived: true, createdAt: at },
    { id: 'x', name: 'Удалена', color: '', deleted: true },
  ] as never;
  const days = {
    '2026-12-01': day({ habits: ['a', 'z'], habitCounts: { b: 3 }, habitNotes: { a: '=1+1; 40 кг' } }),
    '2026-12-02': day({ skipped: ['a'], slips: ['q'], mood: '🙂' }),
  };
  const csv = habitsCsv({ days, habits }, '2026-12-03')!;
  assert.equal(csv.charCodeAt(0), 0xfeff);
  const rows = csv.slice(1).trimEnd().split('\r\n');
  assert.equal(rows[0], 'Дата;Зарядка;Зарядка: запись;"Вода; литры";Йога;Курить;Старая (архив);Настроение');
  assert.equal(rows[1], `2026-12-01;1;"'=1+1; 40 кг";3;;1;1;`);
  assert.match(rows[2], /^2026-12-02;пропуск;;0;0;срыв;;\S+$/);
  assert.equal(rows[3], '2026-12-03;;;;;1;;');
  assert.equal(rows.length, 4);
  assert.equal(habitsCsv({ days: {}, habits }, '2026-12-03'), null);
});
