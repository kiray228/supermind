/** Картинка «Плана на год»: переносы, размеры и цифры — без холста, ширина буквы считается условно */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/srcHooks.ts';

const tx = await import('../src/year/art/text.ts');
const { numberWidth, radiusFor } = await import('../src/year/art/digits.ts');
/** каждая буква — 0,6 кегля */
const measure = (s: string, size: number) => [...s].length * size * 0.6;
const LONG = 'Научиться спокойно говорить по-английски с коллегами, смотреть фильмы без субтитров и сдать экзамен на B2 до конца года';

describe('переносы', () => {
  test('строки не шире места, ничего не теряется', () => {
    const f = tx.fit(LONG, { width: 700, max: 76, min: 30, lines: 6, measure });
    assert.ok(f.lines.length <= 6);
    for (const l of f.lines) assert.ok(measure(l, f.size) <= 700.5, l);
    assert.equal(f.lines.join(' ').replace(/\u00a0/g, ' '), LONG);
  });
  test('не помещается и мелко — многоточие, а не за край', () => {
    const f = tx.fit(LONG.repeat(3), { width: 400, max: 60, min: 34, lines: 3, measure });
    assert.equal(f.lines.length, 3);
    assert.ok(f.lines[2].endsWith('…'));
    for (const l of f.lines) assert.ok(measure(l, f.size) <= 400.5, l);
  });
  test('слово длиннее строки переносится, а не вылезает', () => {
    const f = tx.fit('Donaudampfschifffahrtsgesellschaftskapitän', { width: 300, max: 60, min: 30, lines: 4, measure });
    for (const l of f.lines) assert.ok(measure(l, f.size) <= 300.5, l);
  });
  test('общая высота нескольких целей соблюдается, размер у всех один', () => {
    const o = { width: 700, height: 420, max: 76, min: 24, lines: 4, gap: 0.8, same: true, measure };
    const list = tx.fitAll([LONG, 'Бег', LONG], o);
    const h = list.reduce((s, x) => s + x.height, 0) + list.slice(1).reduce((s, x) => s + x.size * o.gap, 0);
    assert.ok(h <= 420, String(h));
    assert.equal(new Set(list.map((x) => x.size)).size, 1);
  });
  test('письмо справа налево узнаётся по первой букве', () => {
    assert.equal(tx.isRtlText('10 كيلومترات'), true);
    assert.equal(tx.isRtlText('Бег 10 км'), false);
  });
});

test('цифры любого года помещаются в заданную ширину', () => {
  for (let y = 2026; y <= 2099; y++) {
    const r = radiusFor(y, 640, 0.13, 0.62);
    assert.ok(r > 0 && numberWidth(y, r, 0.13, 0.62) <= 640.5, String(y));
  }
});
