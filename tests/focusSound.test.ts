// Фоновые звуки фокуса: каждый звук считается, громкость ровная, стык петли без щелчка, сигналы конца этапа
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { END_SOUNDS, endTones, isEndSound, isSoundKind, levels, loopSeconds, makeSound, SOUND_KINDS, TARGET_RMS } from '../src/focus/soundGen.ts';

const SR = 16000;

test('каждый звук: два канала нужной длины, без NaN, громкость выровнена, пик не выше 0.95', () => {
  for (const k of SOUND_KINDS) {
    const [l, r] = makeSound(k, SR, 7);
    assert.equal(l.length, SR * loopSeconds(k), k);
    assert.equal(r.length, l.length, k);
    assert.ok(l.every(Number.isFinite) && r.every(Number.isFinite), `${k}: NaN`);
    const { rms, peak } = levels([l, r]);
    assert.ok(peak <= 0.951, `${k}: пик ${peak}`);
    // звуки с редкими громкими событиями (часы) упираются в пик раньше — они тише, но не беззвучны
    assert.ok(rms > 0.02 && rms <= TARGET_RMS + 1e-6, `${k}: rms ${rms}`);
    if (k !== 'clock') assert.ok(rms > TARGET_RMS * 0.6, `${k}: слишком тихо (${rms})`);
  }
});

test('стык петли: скачок между концом и началом не больше обычного шага внутри звука', () => {
  for (const k of SOUND_KINDS) {
    const [l] = makeSound(k, SR, 3);
    let maxStep = 0;
    for (let i = 1; i < l.length; i++) maxStep = Math.max(maxStep, Math.abs(l[i] - l[i - 1]));
    const seam = Math.abs(l[0] - l[l.length - 1]);
    assert.ok(seam <= maxStep + 1e-6, `${k}: стык ${seam} > ${maxStep}`);
  }
});

test('альфа-ритм: в ушах разные тоны (200 и 210 Гц)', () => {
  const [l, r] = makeSound('alpha', SR, 1);
  let diff = 0;
  for (let i = 0; i < SR; i++) diff += Math.abs(l[i] - r[i]);
  assert.ok(diff / SR > 0.02);
});

test('один seed — один и тот же звук (тесты повторяемы), разные — разный', () => {
  const a = makeSound('rain', SR, 5)[0];
  const b = makeSound('rain', SR, 5)[0];
  const c = makeSound('rain', SR, 6)[0];
  assert.deepEqual(a.slice(0, 500), b.slice(0, 500));
  assert.notDeepEqual(a.slice(0, 500), c.slice(0, 500));
});

test('сигналы конца этапа: у каждого, кроме «Без звука», есть ноты с разумной громкостью', () => {
  for (const k of END_SOUNDS) {
    const tones = endTones(k);
    if (k === 'none') assert.equal(tones.length, 0);
    else {
      assert.ok(tones.length > 0, k);
      for (const t of tones) assert.ok(t.amp > 0 && t.amp <= 0.4 && t.decay > 0.5 && t.f > 50, k);
    }
  }
});

test('проверка значений из хранилища: неизвестный звук — не звук', () => {
  assert.ok(isSoundKind('rain') && isSoundKind('forest'));
  assert.ok(!isSoundKind('none') && !isSoundKind('jazz') && !isSoundKind(undefined));
  assert.ok(isEndSound('gong') && !isEndSound('drum'));
});
