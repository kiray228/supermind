import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import './tsResolve.ts';
import { CORPUS } from './fixtures/corpus.ts';

const { buildIndex, extractFeatures, findDuplicates, duplicatesOf, DUP_SCORE } = await import('../src/notes/links.ts');


describe('дубли', () => {
  const budget = CORPUS.find((f) => f.id === 'fin-budget')!;
  const items = [
    ...CORPUS,
    { id: 'copy', title: 'Бюджет октябрь', text: budget.text.replace('кафе', 'ресторанах').replace('450 000', '460 000') },
    { id: 'exact', title: budget.title, text: budget.text },
  ];
  const ix = buildIndex(items.map((f) => ({ id: f.id, f: extractFeatures(f) })));

  test('почти одинаковые заметки — дубли, со счётом', () => {
    const d = duplicatesOf(ix, 'fin-budget');
    assert.deepEqual(d.map((x) => x.id).sort(), ['copy', 'exact']);
    assert.ok(d.every((x) => x.score >= DUP_SCORE && x.score <= 1));
  });

  test('разные заметки на одну тему — не дубли', () => {
    for (const f of CORPUS) {
      if (f.id === 'fin-budget') continue;
      assert.deepEqual(duplicatesOf(ix, f.id), [], f.id);
    }
  });

  test('пустая заметка (одно название) — не дубль заметки, где это название упомянуто', () => {
    const ix2 = buildIndex(
      [
        { id: 'empty', title: 'Чек-лист перелёта', text: '' },
        { id: 'empty2', title: 'Чек-лист перелёта', text: '' },
        { id: 'links', title: 'Сборы', text: 'Паспорт и страховка — см. [[Чек-лист перелёта]].' },
      ].map((f) => ({ id: f.id, f: extractFeatures(f) })),
    );
    assert.deepEqual(findDuplicates(ix2, ['empty', 'empty2', 'links']), []);
  });

  test('короткая заметка внутри длинной — не дубль (объёмы несопоставимы)', () => {
    const long = budget.text + ' ' + CORPUS.find((f) => f.id === 'fin-cushion')!.text + ' ' + CORPUS.find((f) => f.id === 'fin-broker')!.text;
    const ix3 = buildIndex([...CORPUS, { id: 'big', title: 'Все финансы', text: long }].map((f) => ({ id: f.id, f: extractFeatures(f) })));
    assert.ok(!duplicatesOf(ix3, 'big').some((d) => d.id === 'fin-budget'));
  });

  test('все пары — по одному разу, только среди переданных', () => {
    const all = findDuplicates(ix, items.map((f) => f.id));
    assert.equal(all.length, 3, JSON.stringify(all));
    const keys = all.map((p) => p.a + '|' + p.b);
    assert.equal(new Set(keys).size, keys.length);
    assert.ok(all.every((p) => p.a < p.b));
    assert.deepEqual(findDuplicates(ix, ['fin-budget', 'run-plan']), []);
    assert.deepEqual(duplicatesOf(ix, 'нет-такой'), []);
  });
});
