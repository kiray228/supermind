import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import './tsResolve.ts';
import { CORPUS } from './fixtures/corpus.ts';

const { bestPassages, buildIndex, extractFeatures, queryTerms, searchIndex, termKey } = await import('../src/notes/links.ts');

const ix = buildIndex(CORPUS.map((f) => ({ id: f.id, f: extractFeatures(f) })));
const top = (q: string, extra?: string[]) => searchIndex(ix, q, { limit: 3, extra }).map((h) => h.id);

describe('поиск по записям', () => {
  test('вопрос своими словами находит нужную заметку первой', () => {
    assert.equal(top('Сколько откладывать в подушку безопасности?')[0], 'fin-cushion');
    assert.equal(top('Как подготовиться к полумарафону?')[0], 'run-plan');
    assert.equal(top('какие хуки в React и зачем useEffect')[0], 'dev-hooks');
    assert.ok(['trip-food', 'trip-plan'].includes(top('что поесть в Стамбуле')[0]));
    assert.equal(top('какую комиссию берёт брокер')[0], 'fin-broker');
  });

  test('запись про все слова вопроса выше записи про одно', () => {
    // «пульс» есть в плане и дневнике, а в заметке о кроссовках — нет
    const r = searchIndex(ix, 'длинная пробежка и пульс');
    assert.ok(['run-plan', 'run-log'].includes(r[0].id), r.map((h) => h.id).join(', '));
    const shoes = r.findIndex((h) => h.id === 'run-shoes');
    assert.ok(shoes === -1 || shoes > r.findIndex((h) => h.id === 'run-plan'), r.map((h) => h.id).join(', '));
    for (let i = 1; i < r.length; i++) assert.ok(r[i - 1].score >= r[i].score);
  });

  test('найденные слова — в форме записи', () => {
    const h = searchIndex(ix, 'стамбул')[0];
    assert.ok(h.terms.some((t) => /Стамбул/.test(t)), h.terms.join(', '));
  });

  test('слово из одной-единственной записи тоже находится (самое точное)', () => {
    assert.deepEqual(top('амортизация'), ['run-shoes']);
  });

  test('синонимы от ИИ помогают найти запись, где нет слов вопроса', () => {
    const plain = searchIndex(ix, 'спорт');
    assert.equal(plain.length, 0, 'слова «спорт» нет ни в одной заметке');
    const withSyn = searchIndex(ix, 'спорт', { extra: ['пробежка', 'тренировка', 'бег'] });
    assert.ok(withSyn.length >= 3);
    assert.ok(withSyn.every((h) => h.id.startsWith('run-')), withSyn.map((h) => h.id).join(', '));
  });

  test('пустой вопрос и вопрос из служебных слов — ничего', () => {
    assert.deepEqual(searchIndex(ix, ''), []);
    assert.deepEqual(searchIndex(ix, 'а что это было и как'), []);
  });

  test('лимит соблюдается, счёт — от 0 до 1', () => {
    const r = searchIndex(ix, 'бюджет расходы деньги пробежка Стамбул', { limit: 4 });
    assert.ok(r.length <= 4);
    for (const h of r) assert.ok(h.score > 0 && h.score <= 1);
  });

  test('ключи вопроса: синонимы весят меньше слов вопроса', () => {
    const q = queryTerms(ix, 'бег', ['пробежка']);
    assert.ok(q.get(termKey('бег')!)! > q.get(termKey('пробежка')!)!);
  });
});

describe('выбор абзацев', () => {
  const keys = [termKey('подушка')!, termKey('безопасности')!];
  const long = ['Вступление о финансах и планах на год.', 'Про отпуск и билеты.', 'Подушка безопасности — шесть месяцев расходов.', 'Рецепт пирога.', 'Ещё раз про подушку безопасности: держать на счёте.'].join('\n');

  test('короткий текст — целиком', () => {
    assert.equal(bestPassages('коротко', keys, 1000), 'коротко');
  });

  test('длинный — первый абзац и абзацы со словами вопроса, в исходном порядке, пропуски — «…»', () => {
    const p = bestPassages(long, keys, 140);
    const lines = p.split('\n');
    assert.equal(lines[0], 'Вступление о финансах и планах на год.');
    assert.ok(p.includes('Подушка безопасности — шесть'));
    assert.ok(!p.includes('Рецепт пирога'));
    assert.ok(lines.includes('…'));
    assert.ok(p.length <= 160, String(p.length));
  });

  test('ни одного совпадения — только начало', () => {
    const p = bestPassages(long, ['zzz'], 60);
    assert.ok(p.startsWith('Вступление'));
    assert.ok(!p.includes('Подушка'));
  });
});
