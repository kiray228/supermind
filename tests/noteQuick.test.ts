/** Заметки: строка быстрой записи — текст → название и блоки */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import './tsResolve.ts';

const { quickNote, QUICK_TITLE_MAX } = await import('../src/notes/quickCore.ts');
const shape = (s: string) => {
  const q = quickNote(s);
  return q && { title: q.title, blocks: q.blocks.map((b) => `${b.type}${b.checked ? '+' : ''}:${b.text ?? ''}`) };
};

describe('быстрая запись', () => {
  test('одна строка — только название', () => {
    assert.deepEqual(shape('  Позвонить в банк '), { title: 'Позвонить в банк', blocks: [] });
  });

  test('первая строка — название, остальное — текст', () => {
    assert.deepEqual(shape('Идея\nсделать вывеску\n\nкрасную'), { title: 'Идея', blocks: ['p:сделать вывеску', 'p:красную'] });
  });

  test('строки с «- » — чек-лист, отмеченное остаётся отмеченным, номера — списком', () => {
    assert.deepEqual(shape('Купить\n- молоко\n- [x] хлеб\n1. первое'), { title: 'Купить', blocks: ['todo:молоко', 'todo+:хлеб', 'number:первое'] });
  });

  test('подпункты чек-листа сохраняют уровень', () => {
    assert.equal(quickNote('Дом\n- кухня\n  - кран')?.blocks[1].level, 1);
  });

  test('сразу список — первый пункт не уходит в название', () => {
    assert.deepEqual(shape('- молоко\n- хлеб'), { title: '', blocks: ['todo:молоко', 'todo:хлеб'] });
  });

  test('длинная строка: в названии начало, в тексте — вся целиком', () => {
    const long = 'слово '.repeat(40).trim();
    const q = quickNote(long)!;
    assert.ok(q.title.length <= QUICK_TITLE_MAX + 1 && q.title.endsWith('…'));
    assert.deepEqual(q.blocks.map((b) => b.text), [long]);
  });

  test('пустое и одни пробелы — не заметка; пустые строки по краям не мешают', () => {
    assert.equal(quickNote(' \n \n'), null);
    assert.deepEqual(shape('\n\nМысль\n\n'), { title: 'Мысль', blocks: [] });
  });
});
