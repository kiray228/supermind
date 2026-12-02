/** Док: «колокол» рисок и метка — контур окна, место метки на риске, наклон не больше 16° */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BELL, bellPath, peakTilt, snapToTick, tiltKick } from '../src/ui/kit/dock/bell.ts';

test('контур окна — как в образце: края 5, середина 15', () => {
  assert.equal(bellPath(), 'M0 0H98V5C70 5 64 15 49 15C34 15 28 5 0 5Z');
  assert.match(bellPath(70, 12, 4), /^M0 0H70V4C50 4 45\.71 12 35 12C24\.29 12 20 4 0 4Z$/);
});

test('метка встаёт на середину ближайшей риски', () => {
  // риски: 0…1,5; 7…8,5; середины 0,75 + 7k
  assert.equal(snapToTick(0), 0.75);
  assert.equal(snapToTick(30), 28.75);
  assert.equal(snapToTick(32.4), 35.75);
  for (const c of [12.3, 59.4, 88.1, 147.5, 205, 263.9]) {
    const x = snapToTick(c);
    assert.ok(Math.abs(x - c) <= BELL.step / 2 + 1e-9, `${c} → ${x}`);
    assert.equal(((x - BELL.tick / 2) / BELL.step) % 1, 0);
  }
});

test('наклон против движения, дальше — сильнее, но не больше 16°', () => {
  assert.equal(tiltKick(0), 0);
  assert.ok(tiltKick(60) > 0 && tiltKick(-60) < 0);
  assert.ok(Math.abs(tiltKick(120)) > Math.abs(tiltKick(60)));
  let prev = 0;
  for (const dx of [7, 30, 60, 120, 180, 240, 400]) {
    const p = peakTilt(dx);
    assert.ok(p <= BELL.tilt + 0.3, `${dx} px → ${p.toFixed(2)}°`);
    assert.ok(p >= prev - 1e-6, 'дальний путь качает не меньше');
    prev = p;
  }
  // соседняя кнопка (≈ 60 px) — заметно, но не до упора
  assert.ok(peakTilt(60) > 3 && peakTilt(60) < BELL.tilt);
});
