// Слова категорий: «Magnum» → «Продукты» при записи, импорте и голосом
import { test } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/srcHooks.ts';

const { emptyFinance, normalizeFinance } = await import('../src/finance/model.ts');
const { autoCategory, buildImport, historyIndex } = await import('../src/finance/csv.ts');
const { suggest } = await import('../src/finance/suggest.ts');
const { revert } = await import('../src/finance/undo.ts');
const { mergeValues } = await import('../src/store/merge.ts');
const W = await import('../src/finance/words.ts');

type Tx = { note?: string; categoryId?: string; type?: string; splitId?: string };
const mk = (txs: Tx[] = [], catWords?: Record<string, string[]>) => {
  const d = emptyFinance();
  d.transactions = txs.map((x, i) => ({ id: `t${i}`, type: 'expense', amount: 1, accountId: 'a', date: '2026-12-01', tags: [], createdAt: i, updatedAt: i, ...x })) as never;
  if (catWords) d.prefs.catWords = catWords;
  return d;
};
const cat = (words: Record<string, string[]>, desc: string, kind: 'expense' | 'income' = 'expense') => W.wordsCategory(words, mk().categories, desc, kind);

test('слово узнаётся в любом регистре, с окончанием и среди других слов', () => {
  const w = { 'c-home': ['Magnum', 'пекарня Алёна'] };
  assert.equal(cat(w, 'ИП MAGNUM CASH&CARRY 123'), 'c-home');
  assert.equal(cat(w, 'Пекарня «Алена», хлеб'), 'c-home');
  assert.equal(cat({ 'c-home': ['магнум'] }, 'из Магнума'), 'c-home');
  assert.equal(cat({ 'c-home': ['h&m'] }, 'H&M ALMATY'), 'c-home');
});

test('середина чужого слова не считается, а в китайском и тайском — ищем где угодно', () => {
  assert.equal(cat({ 'c-home': ['кар'] }, 'Оскар'), undefined);
  assert.equal(cat({ 'c-cafe': ['星巴克'] }, '在星巴克买咖啡'), 'c-cafe');
  assert.equal(cat({ 'c-cafe': ['กาแฟ'] }, 'ร้านกาแฟ'), 'c-cafe');
});

test('длинное слово точнее короткого; доходы и расходы не путаются', () => {
  const w = { 'c-transport': ['яндекс'], 'c-cafe': ['яндекс еда'], 'i-cashback': ['магнум'] };
  assert.equal(cat(w, 'Яндекс Еда 500'), 'c-cafe');
  assert.equal(cat(w, 'Яндекс Go'), 'c-transport');
  assert.equal(cat(w, 'магнум'), undefined);
  assert.equal(cat(w, 'магнум', 'income'), 'i-cashback');
});

test('удалённая категория и испорченные слова не мешают', () => {
  assert.equal(cat({ deleted: ['магнум'] }, 'магнум'), undefined);
  assert.equal(cat({ 'c-food': 'магнум' as never, 'c-home': [5 as never, 'small'] }, 'магнум small'), 'c-home');
  assert.equal(W.wordsCategory(undefined, mk().categories, 'магнум', 'expense'), undefined);
});

test('список слов: запятые, повторы, одна буква', () => {
  assert.deepEqual(W.parseWords(' Magnum,  small ;magnum\nпекарня  у дома, к, ,!'), ['Magnum', 'small', 'пекарня у дома']);
  assert.deepEqual(W.parseWords('スタバ、ローソン'), ['スタバ', 'ローソン']);
  assert.deepEqual(W.parseWords(''), []);
});

test('слово переходит из другой категории, пустой список убирает запись', () => {
  const { categories } = mk();
  const was = { 'c-home': ['Magnum', 'икеа'], 'i-salary': ['magnum'] };
  assert.deepEqual(W.takenWords(was, categories, 'expense', 'c-food', ['MAGNUM', 'small']).map((x) => [x.word, x.from.id]), [['MAGNUM', 'c-home']]);
  assert.deepEqual(W.withWords(was, categories, 'expense', 'c-food', ['MAGNUM']), { 'c-home': ['икеа'], 'i-salary': ['magnum'], 'c-food': ['MAGNUM'] });
  assert.deepEqual(W.withWords({ 'c-food': ['a b'] }, categories, 'expense', 'c-food', []), {});
  assert.deepEqual(was, { 'c-home': ['Magnum', 'икеа'], 'i-salary': ['magnum'] }, 'исходные слова не меняются');
});

test('название из описания выписки', () => {
  assert.equal(W.keyWord('ИП MAGNUM CASH&CARRY 0123 ALMATY'), 'magnum');
  assert.equal(W.keyWord('YANDEX EDA MOSCOW'), 'yandex eda');
  assert.equal(W.keyWord('Покупка 1234 ТОО Арбуз'), 'арбуз');
  assert.equal(W.keyWord('ИП 12'), undefined);
  assert.equal(W.keyWord('Арбуз', 1), undefined, 'длиннее взять нечего');
});

test('запоминаем слово, которое не заденет другие категории', () => {
  const d = mk([{ note: 'Green Market', categoryId: 'c-food' }, { note: 'Green Taxi', categoryId: 'c-transport' }, { note: 'Арбуз' }]);
  assert.equal(W.wordToRemember(d, 'Арбуз 12', 'expense', 'c-food'), 'арбуз');
  assert.equal(W.wordToRemember(d, 'GREEN MARKET 5', 'expense', 'c-food'), 'green market');
  assert.equal(W.wordToRemember(d, 'Green', 'expense', 'c-food'), undefined);
  // правится сама операция: её прежняя категория не помеха
  assert.equal(W.wordToRemember(d, 'Green Taxi', 'expense', 'c-food', 't1'), 'green');
});

test('у другой категории слово длиннее — берём ещё длиннее или не предлагаем', () => {
  const d = mk([], { 'c-cafe': ['арбуз доставка'] });
  assert.equal(W.wordToRemember(d, 'Арбуз доставка ночью', 'expense', 'c-food'), 'арбуз доставка');
  assert.equal(W.wordToRemember(mk([], { 'c-cafe': ['арбуз доставка ночью'] }), 'Арбуз доставка ночью', 'expense', 'c-food'), 'арбуз доставка ночью');
});

test('порядок подсказки: слова человека, прошлые операции, общий словарь', () => {
  const d = mk([{ note: 'Магнум', categoryId: 'c-home' }]);
  const s = (note: string, x = d) => suggest(x, historyIndex(x), note, 'expense');
  assert.deepEqual(s('магнум 7'), { id: 'c-home', by: 'past' });
  assert.deepEqual(s('такси домой'), { id: 'c-transport', by: 'word' });
  assert.equal(s('та'), undefined);
  assert.equal(s('непонятно что'), undefined);
  d.prefs.catWords = { 'c-food': ['магнум'] };
  assert.deepEqual(s('магнум 7'), { id: 'c-food', by: 'word' });
});

test('импорт: слова человека важнее категории банка, остаток собран по названиям', () => {
  const d = mk([], { 'c-home': ['magnum'] });
  const rows = [['01.12.2026', '-100', 'MAGNUM 1', 'Кафе'], ['02.12.2026', '-50', 'ARBUZ 11', ''], ['03.12.2026', '-60', 'ARBUZ 12', ''], ['04.12.2026', '-70', 'QWERTY', '']];
  const r = buildImport(d, rows, { date: 0, amount: 1, description: 2, category: 3 }, 'a');
  assert.deepEqual(r.items.map((x) => x.categoryId), ['c-home', undefined, undefined, undefined]);
  assert.deepEqual(W.looseGroups(r.items).map((g) => [g.word, g.n]), [['arbuz', 2], ['qwerty', 1]]);
  assert.equal(autoCategory(d, 'Magnum', 'expense', new Map()), 'c-home');
});

test('операции без категории, которым подходит слово', () => {
  const d = mk([{ note: 'Арбуз 1' }, { note: 'Арбуз 2', categoryId: 'c-home' }, { note: 'арбузный сок' }, { note: 'Арбуз', type: 'income' }, {}]);
  assert.deepEqual(W.looseFor(d.transactions, 'expense', ['арбуз']), ['t0', 't2']);
  assert.deepEqual(W.looseFor(d.transactions, 'expense', []), []);
});

test('слова переживают загрузку и слияние устройств: побеждает позднее изменение', () => {
  const a = mk([], { 'c-food': ['magnum'] });
  const b = mk();
  a.gone = { 'set:prefs.catWords': 5 };
  assert.deepEqual((mergeValues('finance', b, a) as typeof a).prefs.catWords, { 'c-food': ['magnum'] });
  assert.deepEqual((mergeValues('finance', a, b) as typeof a).prefs.catWords, { 'c-food': ['magnum'] });
  assert.deepEqual(normalizeFinance(structuredClone(a)).prefs.catWords, { 'c-food': ['magnum'] });
});

test('«Вернуть» возвращает и слова, и категории операций, если их с тех пор не меняли', () => {
  const before = mk([{ note: 'Арбуз' }]);
  const after = structuredClone(before);
  after.prefs.catWords = { 'c-food': ['арбуз'] };
  after.transactions[0].categoryId = 'c-food';
  const d = structuredClone(after);
  revert(d, before, after, 9);
  assert.equal(d.prefs.catWords, undefined);
  assert.equal(d.transactions[0].categoryId, undefined);
  const later = structuredClone(after);
  later.prefs.catWords = { 'c-food': ['арбуз', 'дыня'] };
  revert(later, before, after, 9);
  assert.deepEqual(later.prefs.catWords, { 'c-food': ['арбуз', 'дыня'] });
});
