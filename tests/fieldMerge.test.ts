/**
 * 1.59: поля без id (настройки раздела, цвета тегов, архив журнала, одиночные значения) при слиянии двух устройств
 * берутся от того, где их меняли позже (отметки gone['set:…']), а не «с этого устройства».
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/srcHooks.ts';

const { mergeValues } = await import('../src/store/merge.ts');
const { stampChanged } = await import('../src/store/blobSync.ts');

type O = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));
/** «Устройство» правит данные: fn меняет копию, запись ставит отметки */
function edit(base: O, fn: (d: O) => void, at: number): O {
  const next = clone(base);
  fn(next);
  return stampAt(next, base, at);
}
function stampAt(next: O, prev: O, at: number): O {
  const real = Date.now;
  Date.now = () => at;
  try {
    return stampChanged(next, prev).value;
  } finally {
    Date.now = real;
  }
}
/** Слить в обе стороны: результат не зависит от того, чьё устройство «это» */
function both(key: string, a: O, b: O, check: (m: O) => void) {
  check(mergeValues(key, a, b) as O);
  check(mergeValues(key, b, a) as O);
}

const finance = (): O => ({
  version: 1,
  accounts: [{ id: 'cash', name: 'Наличные', updatedAt: 1 }],
  transactions: [],
  prefs: { mainCurrency: 'KZT', rates: {}, updatedAt: 1 },
  gone: {},
});
const tasks = (): O => ({
  version: 1,
  tasks: [{ id: 't', title: 'Задача', updatedAt: 1 }],
  tagColors: { работа: '#f00', старый: '#999' },
  log: [],
  prefs: { notify: true, timedReminders: [0], updatedAt: 1 },
  gone: {},
});

describe('настройки раздела на двух устройствах', () => {
  test('поменяли разные настройки — остались обе', () => {
    const base = finance();
    const a = edit(base, (d) => (d.prefs.mainCurrency = 'USD'), 1000);
    const b = edit(base, (d) => (d.prefs.autoRates = false), 2000);
    both('finance', a, b, (m) => {
      assert.equal(m.prefs.mainCurrency, 'USD');
      assert.equal(m.prefs.autoRates, false);
    });
  });

  test('одну и ту же — побеждает более поздняя правка, с какого бы устройства ни пришла', () => {
    const base = finance();
    const a = edit(base, (d) => (d.prefs.mainCurrency = 'USD'), 3000);
    const b = edit(base, (d) => (d.prefs.mainCurrency = 'RUB'), 2000);
    both('finance', a, b, (m) => assert.equal(m.prefs.mainCurrency, 'USD'));
  });

  test('вложенное значение (список напоминаний) — целиком от более поздней правки', () => {
    const base = tasks();
    const a = edit(base, (d) => (d.prefs.timedReminders = [10]), 1000);
    const b = edit(base, (d) => (d.prefs.timedReminders = [0, 60]), 2000);
    both('tasks', a, b, (m) => assert.deepEqual(m.prefs.timedReminders, [0, 60]));
  });

  test('записи по id сливаются как раньше вместе с настройками', () => {
    const base = finance();
    const a = edit(base, (d) => d.transactions.push({ id: 'x1', amount: 500, updatedAt: 1000 }), 1000);
    const b = edit(base, (d) => (d.prefs.mainCurrency = 'EUR'), 2000);
    both('finance', a, b, (m) => {
      assert.deepEqual(m.transactions.map((t: O) => t.id), ['x1']);
      assert.equal(m.prefs.mainCurrency, 'EUR');
    });
  });
});

describe('словари и одиночные значения', () => {
  test('цвета тегов: добавили на одном, изменили на другом, удалили — всё сошлось', () => {
    const base = tasks();
    const a = edit(base, (d) => {
      d.tagColors.дом = '#0f0';
      delete d.tagColors.старый;
    }, 1000);
    const b = edit(base, (d) => (d.tagColors.работа = '#00f'), 2000);
    both('tasks', a, b, (m) => assert.deepEqual(m.tagColors, { работа: '#00f', дом: '#0f0' }));
  });

  test('удаление позже изменения — ключ удалён; изменение позже удаления — остался', () => {
    const base = tasks();
    const del = edit(base, (d) => delete d.tagColors.работа, 3000);
    const chg = edit(base, (d) => (d.tagColors.работа = '#123'), 2000);
    both('tasks', del, chg, (m) => assert.ok(!('работа' in m.tagColors)));
    const chgLater = edit(base, (d) => (d.tagColors.работа = '#456'), 4000);
    both('tasks', del, chgLater, (m) => assert.equal(m.tagColors.работа, '#456'));
  });

  test('одиночное поле — от более поздней правки', () => {
    const base = { ...tasks(), mode: 'a' };
    const a = edit(base, (d) => (d.mode = 'b'), 5000);
    const b = edit(base, (d) => (d.mode = 'c'), 4000);
    both('tasks', a, b, (m) => assert.equal(m.mode, 'b'));
  });

  test('без отметок (данные старых версий) — как раньше: словарь этого устройства, настройки по updatedAt', () => {
    const l = { ...tasks(), tagColors: { работа: '#111' }, prefs: { notify: false, updatedAt: 5 } };
    const r = { ...tasks(), tagColors: { работа: '#222', дом: '#333' }, prefs: { notify: true, updatedAt: 9 } };
    const m = mergeValues('tasks', l, r) as O;
    assert.deepEqual(m.tagColors, { работа: '#111', дом: '#333' });
    assert.equal(m.prefs.notify, true);
  });
});

describe('запись ставит отметки честно', () => {
  test('слитое с другого устройства не получает свежую отметку при записи', () => {
    const base = finance();
    const remote = edit(base, (d) => (d.prefs.mainCurrency = 'USD'), 1000);
    // здесь в это время правили другое — запись со слиянием (как blobSync.save)
    const mine = edit(base, (d) => (d.accounts[0].name = 'Кошелёк'), 2000);
    const merged = mergeValues('finance', mine, remote) as O;
    const saved = stampAt(merged, remote, 9000);
    assert.equal(saved.gone['set:prefs.mainCurrency'], 1000);
    // третье устройство меняет валюту позже первого, но раньше этой записи — его правка побеждает
    const third = edit(base, (d) => (d.prefs.mainCurrency = 'RUB'), 5000);
    both('finance', saved, third, (m) => assert.equal(m.prefs.mainCurrency, 'RUB'));
  });

  test('отметки полей не теряются, если память обновили без них; отметки удаления — не возвращаются', () => {
    const base = finance();
    const prev = { ...edit(base, (d) => (d.prefs.mainCurrency = 'USD'), 1000), gone: { 'set:prefs.mainCurrency': 1000, x1: 500 } };
    // в памяти — то же без отметок (а «x1» сняли отменой удаления)
    const next = { ...clone(prev), gone: {} };
    const saved = stampAt(next, prev, 2000);
    assert.equal(saved.gone['set:prefs.mainCurrency'], 1000);
    assert.ok(!('x1' in saved.gone));
  });

  test('ничего не меняли — отметок нет и запись та же', () => {
    const base = finance();
    const r = stampChanged(clone(base), base);
    assert.equal(r.stamped, false);
  });
});
