/** Колесо над картой: мышь — масштаб, тачпад — движение */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { clampZoom, looksLikeMouse, wheelPixels, wheelZoomFactor } from '../src/editor/wheel.ts';

describe('карта: колесо мыши или тачпад', () => {
  test('щелчок колеса в Chrome/Edge на Windows — мышь', () => {
    assert.equal(looksLikeMouse({ deltaX: 0, deltaY: 100, deltaMode: 0, wheelDeltaY: -120 }), true);
    assert.equal(looksLikeMouse({ deltaX: 0, deltaY: -125, deltaMode: 0, wheelDeltaY: 120 }), true);
  });
  test('Firefox: колесо шлёт строки', () => {
    assert.equal(looksLikeMouse({ deltaX: 0, deltaY: 3, deltaMode: 1 }), true);
  });
  test('тачпад: −3·deltaY, движение вбок, дробные шаги', () => {
    assert.equal(looksLikeMouse({ deltaX: 0, deltaY: 4, deltaMode: 0, wheelDeltaY: -12 }), false);
    assert.equal(looksLikeMouse({ deltaX: 2, deltaY: 100, deltaMode: 0, wheelDeltaY: -120 }), false);
    assert.equal(looksLikeMouse({ deltaX: 0, deltaY: 7.5, deltaMode: 0 }), false);
    assert.equal(looksLikeMouse({ deltaX: 0, deltaY: 12, deltaMode: 0 }), false);
  });
  test('без устаревшего поля — крупный целый шаг считается колесом', () => {
    assert.equal(looksLikeMouse({ deltaX: 0, deltaY: 100, deltaMode: 0 }), true);
  });
  test('шаг и масштаб', () => {
    assert.equal(wheelPixels({ deltaY: 3, deltaMode: 1 }), 99);
    assert.equal(wheelPixels({ deltaY: 2000, deltaMode: 0 }), 240);
    const up = wheelZoomFactor(-100);
    assert.ok(up > 1.19 && up < 1.21);
    assert.ok(Math.abs(wheelZoomFactor(100) * up - 1) < 1e-9, 'туда и обратно — тот же масштаб');
    assert.equal(clampZoom(10), 4);
    assert.equal(clampZoom(0.01), 0.08);
  });
});
