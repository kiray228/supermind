/**
 * Подпункты в списках заметок (пожелание №13): уровень пункта, номера по уровням, отступы в Markdown и Obsidian.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import './tsResolve.ts';
import type { Block, NoteBody } from '../src/notes/model.ts';

const { blockLevel, bodyPlainText, listLabel, listLevels, listNumbers, markdownToBlocks, MAX_LEVEL, normalizeBody, noteToMarkdown, withLevel, bulletGlyph } = await import('../src/notes/model.ts');
const { canShift, convertBlock, shiftLevel } = await import('../src/notes/ui/editorOps.ts');
const { buildVault } = await import('../src/notes/obsidian.ts');
const { parseVault } = await import('../src/notes/obsidianImport.ts');
const { embedBlocks, sectionBlocks } = await import('../src/notes/embedCore.ts');

type B = Partial<Block> & { type: Block['type'] };
const mk = (list: B[]): Block[] => list.map((b, i) => ({ id: 'b' + i, text: '', ...b }) as Block);
const body = (list: B[], title = ''): NoteBody => ({ title, updatedAt: 1, blocks: mk(list) });
/** [тип, текст, уровень] */
const shape = (blocks: Block[]) => blocks.map((b) => [b.type, b.text ?? '', blockLevel(b)]);

/** Пример пользователя: «Есть 3 персонажа: * Матео: ** Спокойный человек…» */
const mateo: B[] = [
  { type: 'p', text: 'Есть 3 персонажа:' },
  { type: 'bullet', text: 'Матео:' },
  { type: 'bullet', text: 'Спокойный человек', level: 1 },
  { type: 'bullet', text: 'Любит читать', level: 1 },
  { type: 'bullet', text: 'Хуан:' },
  { type: 'bullet', text: 'Шумный', level: 1 },
  { type: 'bullet', text: 'очень', level: 2 },
];

describe('подпункты: уровень', () => {
  test('уровень есть только у списков и не выходит за пределы', () => {
    assert.equal(blockLevel({ id: 'a', type: 'bullet', level: 2 }), 2);
    assert.equal(blockLevel({ id: 'a', type: 'number', level: 99 }), MAX_LEVEL);
    assert.equal(blockLevel({ id: 'a', type: 'todo', level: -3 }), 0);
    assert.equal(blockLevel({ id: 'a', type: 'todo', level: 'x' as unknown as number }), 0);
    assert.equal(blockLevel({ id: 'a', type: 'p', level: 2 }), 0);
    assert.equal(blockLevel({ id: 'a', type: 'bullet' }), 0);
  });

  test('уровень 0 — поля нет: у тех, кто подпунктами не пользуется, данные не меняются', () => {
    const b: Block = { id: 'a', type: 'bullet', text: 'x', level: 1 };
    assert.deepEqual(withLevel(b, 0), { id: 'a', type: 'bullet', text: 'x' });
    assert.equal('level' in withLevel(b, 0), false);
    assert.equal(withLevel(b, 2).level, 2);
    assert.equal(withLevel(b, 10).level, MAX_LEVEL);
    assert.equal('level' in withLevel({ id: 'p', type: 'p', text: '' }, 2), false);
  });

  test('старые данные и данные с подпунктами открываются: поле сохраняется при загрузке', () => {
    const raw = { title: 'Т', updatedAt: 5, blocks: [{ id: 'a', type: 'bullet', text: 'раз' }, { id: 'b', type: 'bullet', text: 'два', level: 1 }] };
    const n = normalizeBody(raw as never);
    assert.equal(n.blocks[1].level, 1);
    assert.equal(n.blocks[0].level, undefined);
    // правка текста в старой версии — блок копируется целиком, уровень не теряется
    const edited = { ...n.blocks[1], text: 'два!' };
    assert.equal(blockLevel(edited), 1);
  });

  test('показ: подпункт не глубже родителя + 1, первый пункт списка — верхний', () => {
    assert.deepEqual(listLevels(mk(mateo)), [0, 0, 1, 1, 0, 1, 2]);
    // родителя удалили — подпункт поднимается
    assert.deepEqual(listLevels(mk([{ type: 'p' }, { type: 'bullet', level: 2 }, { type: 'bullet', level: 3 }])), [0, 0, 1]);
    // абзац между пунктами начинает новый список
    assert.deepEqual(listLevels(mk([{ type: 'bullet' }, { type: 'bullet', level: 1 }, { type: 'p' }, { type: 'bullet', level: 1 }])), [0, 1, 0, 0]);
    // заголовок — тоже
    assert.deepEqual(listLevels(mk([{ type: 'bullet' }, { type: 'h2' }, { type: 'todo', level: 1 }])), [0, 0, 0]);
  });
});

describe('подпункты: номера и маркеры', () => {
  test('у каждого уровня свой счёт, подпункты не сбивают счёт родителя', () => {
    const bs = mk([
      { type: 'number', text: 'Один' },
      { type: 'number', text: 'а', level: 1 },
      { type: 'number', text: 'б', level: 1 },
      { type: 'number', text: 'Два' },
      { type: 'number', text: 'а', level: 1 },
      { type: 'bullet', text: 'точка', level: 2 },
      { type: 'number', text: 'б', level: 1 },
      { type: 'number', text: 'Три' },
    ]);
    assert.deepEqual(listNumbers(bs), [1, 1, 2, 2, 1, 0, 2, 3]);
  });

  test('точка на том же уровне прерывает нумерацию, как раньше', () => {
    assert.deepEqual(listNumbers(mk([{ type: 'number' }, { type: 'bullet' }, { type: 'number' }])), [1, 0, 1]);
    assert.deepEqual(listNumbers(mk([{ type: 'number' }, { type: 'p' }, { type: 'number' }])), [1, 0, 1]);
  });

  test('подписи по уровню: 1. → a. → i. → 1.', () => {
    assert.equal(listLabel(3, 0), '3.');
    assert.equal(listLabel(1, 1), 'a.');
    assert.equal(listLabel(27, 1), 'aa.');
    assert.equal(listLabel(4, 2), 'iv.');
    assert.equal(listLabel(9, 2), 'ix.');
    assert.equal(listLabel(2, 3), '2.');
    assert.deepEqual([0, 1, 2, 3].map(bulletGlyph), ['•', '◦', '▪', '•']);
  });
});

describe('подпункты: Tab и Shift+Tab', () => {
  test('вправо — под предыдущий пункт, вместе со своими подпунктами', () => {
    const bs = mk([{ type: 'bullet', text: 'A' }, { type: 'bullet', text: 'B' }, { type: 'bullet', text: 'B1', level: 1 }, { type: 'bullet', text: 'C' }]);
    const r = shiftLevel(bs, 'b1', 1)!;
    assert.deepEqual(shape(r), [
      ['bullet', 'A', 0],
      ['bullet', 'B', 1],
      ['bullet', 'B1', 2],
      ['bullet', 'C', 0],
    ]);
    // исходный массив не меняется (отмена Ctrl+Z держит прежний)
    assert.equal(blockLevel(bs[1]), 0);
  });

  test('первый пункт списка и пункт глубже соседа сдвинуть вправо нельзя', () => {
    const bs = mk([{ type: 'p' }, { type: 'bullet', text: 'A' }, { type: 'bullet', text: 'B', level: 1 }]);
    assert.equal(shiftLevel(bs, 'b1', 1), null);
    assert.equal(shiftLevel(bs, 'b2', 1), null);
    assert.equal(shiftLevel(bs, 'b0', 1), null, 'абзац не пункт списка');
    assert.deepEqual(canShift(bs, 'b2'), [true, false]);
    assert.deepEqual(canShift(bs, 'b1'), [false, false]);
    assert.deepEqual(canShift(bs, null), [false, false]);
  });

  test('влево — вместе с подпунктами; на верхнем уровне — некуда', () => {
    const bs = mk([{ type: 'number', text: 'A' }, { type: 'number', text: 'B', level: 1 }, { type: 'todo', text: 'B1', level: 2 }, { type: 'number', text: 'C', level: 1 }]);
    const r = shiftLevel(bs, 'b1', -1)!;
    assert.deepEqual(shape(r), [
      ['number', 'A', 0],
      ['number', 'B', 0],
      ['todo', 'B1', 1],
      ['number', 'C', 1],
    ]);
    assert.equal('level' in r[1], false);
    assert.equal(shiftLevel(bs, 'b0', -1), null);
  });

  test('глубже четвёртого уровня не уходит', () => {
    let bs = mk([{ type: 'bullet' }, { type: 'bullet' }, { type: 'bullet' }, { type: 'bullet' }, { type: 'bullet' }, { type: 'bullet' }]);
    for (let i = 1; i < 6; i++) for (let k = 0; k < i; k++) bs = shiftLevel(bs, 'b' + i, 1) ?? bs;
    assert.deepEqual(listLevels(bs), [0, 1, 2, 3, 3, 3]);
  });

  test('смена вида списка оставляет подпункт подпунктом, обычный текст — без уровня', () => {
    const b: Block = { id: 'a', type: 'bullet', text: 'x', level: 2 };
    assert.equal(convertBlock(b, 'number').level, 2);
    assert.equal(convertBlock(b, 'todo').level, 2);
    assert.equal('level' in convertBlock(b, 'p'), false);
    assert.equal('level' in convertBlock(b, 'h2'), false);
  });
});

describe('подпункты: Markdown', () => {
  test('экспорт — табуляция на уровень, номера по уровням', () => {
    const md = noteToMarkdown(
      body([...mateo, { type: 'p', text: 'Шаги:' }, { type: 'number', text: 'Встать' }, { type: 'number', text: 'Умыться', level: 1 }, { type: 'todo', text: 'Зубы', level: 2, checked: true }, { type: 'number', text: 'Завтрак', level: 1 }, { type: 'number', text: 'Выйти' }]),
      { noTitle: true },
    );
    assert.equal(
      md,
      ['Есть 3 персонажа:', '', '- Матео:', '\t- Спокойный человек', '\t- Любит читать', '- Хуан:', '\t- Шумный', '\t\t- очень', '', 'Шаги:', '', '1. Встать', '\t1. Умыться', '\t\t- [x] Зубы', '\t2. Завтрак', '2. Выйти', ''].join('\n'),
    );
  });

  test('импорт: табуляция, 2 и 4 пробела, нумерованные внутри маркированных', () => {
    assert.deepEqual(shape(markdownToBlocks('- A\n\t- B\n\t\t- C\n- D')), [
      ['bullet', 'A', 0],
      ['bullet', 'B', 1],
      ['bullet', 'C', 2],
      ['bullet', 'D', 0],
    ]);
    assert.deepEqual(shape(markdownToBlocks('* Матео:\n  * Спокойный\n  * Читает\n* Хуан')), [
      ['bullet', 'Матео:', 0],
      ['bullet', 'Спокойный', 1],
      ['bullet', 'Читает', 1],
      ['bullet', 'Хуан', 0],
    ]);
    assert.deepEqual(shape(markdownToBlocks('1. Раз\n    - [ ] дело\n        1. шаг\n2. Два')), [
      ['number', 'Раз', 0],
      ['todo', 'дело', 1],
      ['number', 'шаг', 2],
      ['number', 'Два', 0],
    ]);
    // промежуточный отступ — подпункт того же родителя (как в CommonMark)
    assert.deepEqual(listLevels(markdownToBlocks('- A\n    - B\n  - C')), [0, 1, 1]);
    // весь список с отступом — всё равно верхний уровень
    assert.deepEqual(listLevels(markdownToBlocks('   - A\n   - B\n      - C')), [0, 0, 1]);
    // глубже четвёртого уровня — четвёртый
    assert.deepEqual(listLevels(markdownToBlocks('- 0\n  - 1\n    - 2\n      - 3\n        - 4')), [0, 1, 2, 3, 3]);
    // абзац между пунктами начинает список заново
    assert.deepEqual(listLevels(markdownToBlocks('- A\n  - B\n\nТекст\n  - C')), [0, 1, 0, 0]);
    // пустые строки внутри списка не мешают
    assert.deepEqual(listLevels(markdownToBlocks('- A\n\n  - B\n\n- C')), [0, 1, 0]);
    // маркеры ◦ и ▪ (как их показывает приложение) — тоже пункты
    assert.deepEqual(shape(markdownToBlocks('• A\n  ◦ B\n    ▪ C')), [
      ['bullet', 'A', 0],
      ['bullet', 'B', 1],
      ['bullet', 'C', 2],
    ]);
  });

  test('экспорт → импорт ничего не теряет', () => {
    const src = body([...mateo, { type: 'number', text: 'x' }, { type: 'number', text: 'y', level: 1 }, { type: 'todo', text: 'z', level: 2 }]);
    const back = markdownToBlocks(noteToMarkdown(src, { noTitle: true }));
    assert.deepEqual(shape(back), shape(src.blocks));
  });

  test('поиск и карточка видят текст подпунктов', () => {
    const text = bodyPlainText(body(mateo));
    assert.match(text, /Спокойный человек/);
    assert.match(text, /очень/);
  });
});

describe('подпункты: Obsidian и встраивание', () => {
  test('архив для Obsidian и обратный импорт сохраняют подпункты', () => {
    const files = buildVault([{ id: 'n1', title: 'Персонажи', body: body(mateo), createdAt: 0, updatedAt: 0 }]);
    const md = files.find((f) => f.path === 'Персонажи.md')!.text!;
    assert.match(md, /^- Матео:\n\t- Спокойный человек\n\t- Любит читать\n- Хуан:\n\t- Шумный\n\t\t- очень$/m);
    const [note] = parseVault([{ path: 'Персонажи.md', text: md }]);
    assert.deepEqual(shape(note.blocks), shape(mk(mateo)));
  });

  test('заметка из Obsidian с подпунктами пробелами', () => {
    const [note] = parseVault([{ path: 'Курс/Урок 1.md', text: '# Урок\n- Глаголы\n    - ser\n    - estar\n        - [[Estar|исключения]]\n- Слова' }]);
    assert.deepEqual(
      note.blocks.filter((b) => b.type === 'bullet').map((b) => [b.text, blockLevel(b)]),
      [
        ['Глаголы', 0],
        ['ser', 1],
        ['estar', 1],
        ['[[Estar|исключения]]', 2],
        ['Слова', 0],
      ],
    );
  });

  test('встроенная заметка и её раздел показывают подпункты с уровнем', () => {
    const bs = mk([{ type: 'h2', text: 'Герои' }, ...mateo.slice(1), { type: 'h2', text: 'Дальше' }]);
    const sec = sectionBlocks(bs, 'Герои')!;
    const shown = embedBlocks(sec).blocks;
    assert.deepEqual(listLevels(shown), [0, 0, 1, 1, 0, 1, 2]);
  });
});
