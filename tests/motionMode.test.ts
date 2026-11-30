/** Режим движения: что выбирает «Авто», ручной выбор и что он не уходит на другие устройства */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import './tsResolve.ts';

const { pickMotion, parseMotionPref } = await import('../src/ui/motionMode.ts');
const read = (p: string) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');

describe('выбор режима', () => {
  test('ручной выбор важнее всего', () => {
    assert.equal(pickMotion('full', { reduced: true, memory: 1, cores: 1, battery: { level: 0.01, charging: false } }), 'full');
    assert.equal(pickMotion('lite', { reduced: false, memory: 8, cores: 8 }), 'lite');
  });
  test('«Авто» слушается системного «Уменьшения движения»', () => {
    assert.equal(pickMotion('auto', { reduced: true, memory: 8 }), 'lite');
  });
  test('недоступное API — не повод включать лёгкий режим', () => {
    assert.equal(pickMotion('auto', { reduced: false }), 'full');
    assert.equal(pickMotion('auto', { reduced: false, battery: null }), 'full');
    assert.equal(pickMotion('auto', { reduced: false, memory: 0 }), 'full');
  });
  test('слабое устройство — по памяти; ядра без памяти не считаются (iPhone)', () => {
    assert.equal(pickMotion('auto', { reduced: false, memory: 2, cores: 8 }), 'lite');
    assert.equal(pickMotion('auto', { reduced: false, memory: 4, cores: 4 }), 'lite');
    // «4» сообщают и телефоны с 6 ГБ
    assert.equal(pickMotion('auto', { reduced: false, memory: 4, cores: 8 }), 'full');
    assert.equal(pickMotion('auto', { reduced: false, memory: 4 }), 'full');
    assert.equal(pickMotion('auto', { reduced: false, memory: 8, cores: 8 }), 'full');
    assert.equal(pickMotion('auto', { reduced: false, memory: 8, cores: 2 }), 'lite');
    assert.equal(pickMotion('auto', { reduced: false, memory: 8, cores: 4 }), 'full');
    assert.equal(pickMotion('auto', { reduced: false, cores: 2 }), 'full');
  });
  test('заряд: мало и не заряжается', () => {
    const at = (level: number, charging: boolean) => pickMotion('auto', { reduced: false, memory: 8, battery: { level, charging } });
    assert.equal(at(0.2, false), 'lite');
    assert.equal(at(0.21, false), 'full');
    assert.equal(at(0.05, true), 'full');
  });
  test('сохранённое значение: неизвестное — «Авто»', () => {
    assert.equal(parseMotionPref('lite'), 'lite');
    assert.equal(parseMotionPref('full'), 'full');
    assert.equal(parseMotionPref(null), 'auto');
    assert.equal(parseMotionPref('turbo'), 'auto');
  });
});

test('режим свой у каждого устройства: ключа нет в общих настройках', () => {
  assert.doesNotMatch(read('store/sharedPrefs.ts'), /sm-motion/);
});

test('вход раздела: на самом разделе только прозрачность', () => {
  const frames = read('app.css').match(/@keyframes sec-in \{(.+)\}/)?.[1] ?? '';
  assert.match(frames, /opacity/);
  assert.doesNotMatch(frames, /transform|translate|filter/);
});
