import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import './tsResolve.ts';

const { insertIntoSection, journalLine, dailyBlocks, DAILY_OLD, DAILY_SECTIONS } = await import('../src/notes/dailyCore.ts');
const { sharedBlocks, sharedTitle, sharedNoteBlocks } = await import('../src/native/shareCore.ts');
const { parseVoice, parseJournal } = await import('../src/voice/intent.ts');
const { newBlock } = await import('../src/notes/model.ts');

const T = '2026-10-15';

describe('запись в раздел заметки дня', () => {
  const day = () => dailyBlocks({ ymd: T, tasks: ['Купить хлеб'] });
  const types = (bs: { type: string; text?: string }[]) => bs.map((b) => `${b.type}:${b.text ?? ''}`);

  test('в «Мысли»: пустая заглушка заменяется, следующий раздел не трогается', () => {
    const out = insertIntoSection(day(), DAILY_SECTIONS.thoughts, [newBlock('p', { text: 'идея' })]);
    const t = types(out);
    const i = t.indexOf('h2:Мысли');
    assert.deepEqual(t.slice(i, i + 3), ['h2:Мысли', 'p:идея', 'h2:Итоги дня']);
    // вторая запись — после первой
    const out2 = insertIntoSection(out, 'мысли', [newBlock('p', { text: 'ещё' })]);
    assert.deepEqual(types(out2).slice(i, i + 4), ['h2:Мысли', 'p:идея', 'p:ещё', 'h2:Итоги дня']);
  });

  test('прежний заголовок раздела («Day results») тоже находится, новый — главнее', () => {
    const h = (text: string) => newBlock('h2', { text });
    const add = [newBlock('p', { text: 'x' })];
    assert.deepEqual(types(insertIntoSection([h('Day results'), h('Notes')], 'Day summary', add, DAILY_OLD.results)), ['h2:Day results', 'p:x', 'h2:Notes']);
    assert.deepEqual(types(insertIntoSection([h('Day results'), h('Day summary')], 'Day summary', add, DAILY_OLD.results)), ['h2:Day results', 'h2:Day summary', 'p:x']);
  });

  test('в последний раздел и без раздела — в конец', () => {
    const out = insertIntoSection(day(), DAILY_SECTIONS.results, [newBlock('p', { text: 'итог' })]);
    assert.equal(types(out).at(-1), 'p:итог');
    assert.equal(types(out).at(-2), 'h2:Итоги дня');
    const plain = insertIntoSection([newBlock('p', { text: 'а' }), newBlock('p', { text: '' })], 'Нет такого', [newBlock('p', { text: 'б' })]);
    assert.deepEqual(types(plain), ['p:а', 'p:б']);
  });

  test('подзаголовок внутри раздела — часть раздела', () => {
    const bs = [newBlock('h2', { text: 'Мысли' }), newBlock('h3', { text: 'Работа' }), newBlock('p', { text: 'x' }), newBlock('h2', { text: 'Итоги дня' })];
    assert.deepEqual(types(insertIntoSection(bs, 'Мысли', [newBlock('p', { text: 'new' })])), ['h2:Мысли', 'h3:Работа', 'p:x', 'p:new', 'h2:Итоги дня']);
  });

  test('время записи', () => {
    assert.equal(journalLine('  мысль ', new Date(2026, 9, 15, 9, 5)), '09:05 · мысль');
  });
});

describe('«Поделиться»', () => {
  test('название: первая строка, ссылка — нет (тогда заголовок страницы), фото', () => {
    assert.equal(sharedTitle('Идея для поста\nподробности'), 'Идея для поста');
    assert.equal(sharedTitle('https://x.ru/a', 'Статья про бег'), 'Статья про бег');
    assert.equal(sharedTitle('', undefined, 3), 'Фото (3)');
    assert.equal(sharedTitle('', undefined, 1), 'Фото');
    assert.equal(sharedTitle('а'.repeat(100)).length, 80);
  });

  test('блоки: абзацы без пустых строк, затем картинки; название не повторяется', () => {
    const b = sharedBlocks('Строка 1\n\n  Строка 2 ', ['data:image/png;base64,AA']);
    assert.deepEqual(
      b.map((x) => [x.type, x.text ?? x.src]),
      [
        ['p', 'Строка 1'],
        ['p', 'Строка 2'],
        ['image', 'data:image/png;base64,AA'],
      ],
    );
    assert.deepEqual(
      sharedNoteBlocks('Идея\nдетали', 'Идея').map((x) => x.text),
      ['детали'],
    );
    assert.deepEqual(
      sharedNoteBlocks('https://x.ru', 'Статья').map((x) => x.text),
      ['https://x.ru'],
    );
  });
});

describe('голосом в дневник', () => {
  const j = (s: string) => {
    const a = parseVoice(s).actions[0];
    return a?.type === 'add_journal' ? [a.section, a.text] : a?.type;
  };

  test('разные формы команды', () => {
    assert.deepEqual(j('Запиши в дневник: сегодня пробежал 10 км'), ['thoughts', 'Сегодня пробежал 10 км']);
    assert.deepEqual(j('Дневник: устал'), ['thoughts', 'Устал']);
    assert.deepEqual(j('в дневник поругался с братом'), ['thoughts', 'Поругался с братом']);
    assert.deepEqual(j('Записать в журнал встреча прошла'), ['thoughts', 'Встреча прошла']);
    assert.deepEqual(j('добавь в заметку дня позвонил врачу'), ['thoughts', 'Позвонил врачу']);
  });

  test('итоги дня — в свой раздел', () => {
    assert.deepEqual(j('Итоги дня: закрыл проект'), ['results', 'Закрыл проект']);
    assert.deepEqual(j('Запиши в дневник итоги дня — всё хорошо'), ['results', 'Всё хорошо']);
    assert.deepEqual(j('итог за день: выспался'), ['results', 'Выспался']);
  });

  test('не дневник: задачи и заметки — как раньше; пустая запись — нет', () => {
    assert.equal(j('купить дневник завтра'), 'add_task');
    assert.equal(j('запиши заметку купить молоко'), 'add_note');
    assert.equal(parseJournal('запиши в дневник'), null);
    assert.equal(parseJournal('итоги дня'), null);
  });
});
