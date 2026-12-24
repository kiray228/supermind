/** Меню у кнопки: сторона, край экрана, вырез сверху, клавиатура, точка роста */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import './tsResolve.ts';
import { placeMenu } from '../src/ui/menu/place.ts';

// телефон 390×844: вырез 59 + 8, полоска 34
const view = { left: 8, right: 382, top: 67, bottom: 810 };
const btn = (left: number, top: number, w = 44, h = 44) => ({ left, top, right: left + w, bottom: top + h });

describe('placeMenu', () => {
  test('под кнопкой, если помещается; растёт из её середины', () => {
    const p = placeMenu(btn(330, 100), { w: 220, h: 200 }, view, { align: 'end' });
    assert.equal(p.side, 'down');
    assert.equal(p.top, 150);
    assert.equal(p.left, 374 - 220);
    assert.equal(p.ox, 352 - 154);
    assert.equal(p.oy, -24);
    assert.ok(p.fits);
  });
  test('внизу экрана — над кнопкой, рост от её верха', () => {
    const p = placeMenu(btn(20, 740), { w: 220, h: 300 }, view, { align: 'start' });
    assert.equal(p.side, 'up');
    assert.equal(p.top, 740 - 6 - 300);
    assert.equal(p.left, 20);
    assert.ok(p.oy >= 300);
  });
  test('вверх не помещается под вырез — открывается вниз', () => {
    const p = placeMenu(btn(20, 200), { w: 220, h: 300 }, view, { side: 'up' });
    assert.equal(p.side, 'down');
    assert.ok(p.top >= view.top);
  });
  test('нигде целиком — там, где места больше, с прокруткой и не выше выреза', () => {
    const p = placeMenu(btn(20, 300), { w: 220, h: 900 }, view);
    assert.equal(p.side, 'down');
    assert.equal(p.maxHeight, 810 - 344 - 6);
    assert.ok(!p.fits);
    const q = placeMenu(btn(20, 600), { w: 220, h: 900 }, view);
    assert.equal(q.side, 'up');
    assert.equal(q.top, view.top);
    assert.equal(q.maxHeight, 600 - 6 - 67);
  });
  test('правая кнопка: длинное меню — во всю высоту, а не в остатке под курсором', () => {
    const at = { left: 200, right: 200, top: 450, bottom: 450 };
    const p = placeMenu(at, { w: 220, h: 900 }, view);
    assert.equal(p.top, view.top);
    assert.equal(p.maxHeight, view.bottom - view.top);
    assert.ok(!p.fits, 'на телефоне это по-прежнему лист');
    const small = placeMenu(at, { w: 220, h: 200 }, view);
    assert.equal(small.top, 456);
  });
  test('клавиатура iPhone: меню над ней', () => {
    const kb = { ...view, bottom: 844 - 336 - 8 };
    const p = placeMenu(btn(20, 420), { w: 220, h: 200 }, kb);
    assert.equal(p.side, 'up');
    assert.ok(p.top + 200 <= 420);
  });
  test('кнопка под клавиатурой — меню всё равно над ней', () => {
    const kb = { ...view, bottom: 640 - 260 - 8 };
    const p = placeMenu(btn(16, 440, 300, 44), { w: 220, h: 300 }, kb);
    assert.ok(p.top + Math.min(300, p.maxHeight) <= kb.bottom);
    assert.ok(p.top >= kb.top);
    const q = placeMenu(btn(16, 440, 300, 44), { w: 220, h: 360 }, kb);
    assert.ok(q.top + q.maxHeight <= kb.bottom && !q.fits);
  });
  test('у кнопки не помещается ни сверху, ни снизу, а в видимой части целиком — поверх кнопки, без прокрутки', () => {
    // 360×640, клавиатура Android 300: видно 8…332; «⋯» быстрого ввода посередине
    const kb = { left: 8, right: 352, top: 8, bottom: 332 };
    const p = placeMenu(btn(300, 150), { w: 240, h: 280 }, kb, { align: 'end' });
    assert.ok(p.fits, 'не прокручивается и не становится листом');
    assert.equal(p.maxHeight, 324);
    assert.ok(p.top >= kb.top && p.top + 280 <= kb.bottom);
    // точка роста — у кнопки
    assert.ok(p.oy >= 150 - p.top && p.oy <= 194 - p.top);
    // выше всей видимой части — прокрутка (на телефоне — лист)
    assert.ok(!placeMenu(btn(300, 150), { w: 240, h: 400 }, kb).fits);
  });
  test('у края экрана не вылезает, точка роста остаётся над кнопкой', () => {
    const p = placeMenu(btn(370, 100, 12, 12), { w: 240, h: 100 }, view, { align: 'start' });
    assert.equal(p.left, 382 - 240);
    assert.equal(p.ox, 376 - 142);
    const c = placeMenu({ left: 195, right: 195, top: 700, bottom: 700 }, { w: 360, h: 200 }, view, { align: 'center', side: 'up' });
    assert.equal(c.left, 15);
    assert.equal(c.ox, 180);
  });
  test('auto: справа от середины — правым краем к кнопке', () => {
    assert.equal(placeMenu(btn(300, 100), { w: 200, h: 100 }, view).left, 344 - 200);
    assert.equal(placeMenu(btn(30, 100), { w: 200, h: 100 }, view).left, 30);
  });
});
