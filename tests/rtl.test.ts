// Письмо справа налево: стороны в стилях → логические (rtl.ts), при dir="ltr" — то же самое
import { test } from 'node:test';
import assert from 'node:assert/strict';
import postcss from 'postcss';
import { logical, mirrorRadius, mirrorShift, mirrorWidth, parts, rtl } from '../rtl.ts';

const run = (css: string) => postcss([rtl()]).process(css, { from: undefined }).css.replace(/\s+/g, ' ');

test('стороны, короткие записи и углы', () => {
  assert.deepEqual(parts('0 calc(1px + 2px) 0 4px'), ['0', 'calc(1px + 2px)', '0', '4px']);
  assert.deepEqual(logical('margin-left', '4px'), [['margin-inline-start', '4px']]);
  assert.deepEqual(logical('right', '12px'), [['inset-inline-end', '12px']]);
  assert.deepEqual(logical('text-align', 'left'), [['text-align', 'start']]);
  assert.equal(logical('padding', '4px 8px'), null);
  assert.equal(logical('padding', '4px 8px 2px 8px'), null);
  assert.deepEqual(logical('padding', '4px 8px 2px 6px'), [['padding-top', '4px'], ['padding-inline-end', '8px'], ['padding-bottom', '2px'], ['padding-inline-start', '6px']]);
  assert.deepEqual(logical('inset', '0 auto 0 0'), [['top', '0'], ['inset-inline-end', 'auto'], ['bottom', '0'], ['inset-inline-start', '0']]);
  assert.equal(mirrorRadius('12px 12px 0 0'), null, 'верх и низ симметричны');
  assert.equal(mirrorRadius('12px 0 0 12px'), '0 12px 12px 0');
  assert.equal(mirrorWidth('0 0 2px 2px'), '0 2px 2px 0');
  assert.equal(mirrorRadius('19px 19px 6px 19px'), '19px 19px 19px 6px');
  assert.equal(run('.m { border-radius: 9px 9px 2px 9px }'), ".m { border-radius: 9px 9px 2px 9px }[dir='rtl'] .m { border-radius: 9px 9px 9px 2px }", 'исходное правило не меняется');
});

test('центр «left: 50%», кадры анимации и сдвиги', () => {
  assert.equal(run('.a { left: 50%; margin-left: -6px; transform: translateX(-50%) }'), '.a { left: 50%; margin-left: -6px; transform: translateX(-50%) }');
  assert.match(run('@keyframes k { from { left: 0 } }'), /from \{ left: 0 \}/);
  assert.match(run('.b { left: calc(50% - 25px) }'), /inset-inline-start: calc\(50% - 25px\)/);
  assert.equal(mirrorShift('translateX(20px)'), 'translateX(-20px)');
  assert.equal(mirrorShift('translate(0, 0)'), null);
  assert.match(run('.sw:checked { transform: translateX(20px) }'), /\[dir='rtl'\] \.sw:checked \{ transform: translateX\(-20px\) \}/);
  assert.match(run('.c { margin-right: 3px !important }'), /margin-inline-end: 3px !important/);
});
