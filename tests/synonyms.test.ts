import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import './tsResolve.ts';
import { CORPUS } from './fixtures/corpus.ts';

const { buildIndex, extractFeatures, relatedTo, searchIndex, termKey, vocabulary, buildMentionIndex, findMentions } = await import('../src/notes/links.ts');

const K = (w: string) => termKey(w)!;
const keys = (...ws: string[]) => ws.map(K);

describe('синонимы в связях и поиске', () => {
  const items = [
    { id: 'a', title: 'Утро', text: 'Бег по утрам в парке. Бег медленный, бег для здоровья, полчаса по парку.' },
    { id: 'b', title: 'Вечер', text: 'Пробежка вечером в парке. Пробежка лёгкая, пробежка перед сном, круг по парку.' },
    { id: 'c', title: 'Рецепт', text: 'Пирог с яблоками: мука, сахар, яйца, корица. Печь сорок минут.' },
    { id: 'd', title: 'Покупки', text: 'Купить муку, сахар, яйца и яблоки для пирога к выходным.' },
  ];
  const docs = items.map((f) => ({ id: f.id, f: extractFeatures(f) }));
  const plain = buildIndex(docs);
  const syn = buildIndex(docs, { synonyms: [keys('бег', 'пробежка')] });

  test('без синонимов «бег» и «пробежка» не связаны, с ними — связаны', () => {
    assert.ok(!relatedTo(plain, 'a').some((r) => r.id === 'b'));
    const r = relatedTo(syn, 'a').find((x) => x.id === 'b');
    assert.ok(r, JSON.stringify(relatedTo(syn, 'a')));
  });

  test('общее слово показывается так, как написано в заметке', () => {
    const fromA = relatedTo(syn, 'a').find((x) => x.id === 'b')!;
    const fromB = relatedTo(syn, 'b').find((x) => x.id === 'a')!;
    // у каждой заметки — её собственное слово
    assert.ok(fromA.terms.some((t) => /^бег$/i.test(t)), fromA.terms.join(', '));
    assert.ok(fromB.terms.some((t) => /^пробежка$/i.test(t)), fromB.terms.join(', '));
    assert.ok(!fromB.terms.some((t) => /^бег$/i.test(t)), fromB.terms.join(', '));
  });

  test('прочие связи не меняются', () => {
    const a = relatedTo(plain, 'c').map((r) => r.id);
    const b = relatedTo(syn, 'c').map((r) => r.id);
    assert.deepEqual(a, b);
  });

  test('поиск по «бег» находит записи с «пробежка»', () => {
    assert.deepEqual(searchIndex(plain, 'бег').map((h) => h.id), ['a']);
    assert.deepEqual(searchIndex(syn, 'бег').map((h) => h.id).sort(), ['a', 'b']);
    assert.deepEqual(searchIndex(syn, 'пробежки').map((h) => h.id).sort(), ['a', 'b']);
  });

  test('упоминания названий сравнивают буквально (canonLex — без синонимов)', () => {
    assert.equal(syn.canonLex(K('пробежка')), K('пробежка'));
    assert.notEqual(syn.canon(K('пробежка')), syn.canon(K('пирог')));
    assert.equal(syn.canon(K('пробежка')), syn.canon(K('бег')));
    const mi = buildMentionIndex([{ id: 'x', title: 'Пробежка' }], { canon: syn.canonLex, isRare: () => true });
    assert.equal(findMentions('Утренний бег у реки', mi).length, 0);
    assert.equal(findMentions('Вечерняя пробежка у реки', mi).length, 1);
  });

  test('синонимы в корпусе: «бег» как синоним «пробежки» не ломает темы', () => {
    const cdocs = CORPUS.map((f) => ({ id: f.id, f: extractFeatures(f) }));
    const ix = buildIndex(cdocs, { synonyms: [keys('бег', 'пробежка')] });
    for (const f of CORPUS) {
      const rel = relatedTo(ix, f.id);
      const same = rel.filter((r) => CORPUS.find((x) => x.id === r.id)!.topic === f.topic).length;
      assert.ok(rel.length === 0 || same / rel.length >= 0.5, f.id + ': ' + rel.map((r) => r.id).join(', '));
    }
  });
});

describe('словарь для ИИ', () => {
  const ix = buildIndex(CORPUS.map((f) => ({ id: f.id, f: extractFeatures(f) })));
  test('главные слова, в форме из записей, без словосочетаний, по убыванию веса', () => {
    const v = vocabulary(ix, 50);
    assert.equal(v.length, 50);
    assert.ok(v.every((x) => !x.key.includes(' ') && x.form && !x.form.includes(' ')), v.map((x) => x.form).join(', '));
    for (let i = 1; i < v.length; i++) assert.ok(v[i - 1].weight >= v[i].weight);
    assert.ok(v.some((x) => /пробеж/i.test(x.form)), v.map((x) => x.form).join(', '));
    assert.equal(new Set(v.map((x) => x.key)).size, v.length);
  });
  test('лимит и пустой индекс', () => {
    assert.equal(vocabulary(ix, 3).length, 3);
    assert.deepEqual(vocabulary(buildIndex([])), []);
  });
});
