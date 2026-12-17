// Громкость голоса → сфера в окне голосовой команды: не чаще кадра, только заметная перемена, покой — сразу
import { test } from 'node:test';
import assert from 'node:assert/strict';

const { levelMeter, levelStep, stepScale, LEVEL_GROW, LEVEL_STEPS } = await import('../src/voice/level.ts');

/** подделка requestAnimationFrame: кадр наступает, когда тест скажет */
function frames() {
  const queue: (() => void)[] = [];
  return {
    frame: (fn: () => void) => void queue.push(fn),
    get pending() {
      return queue.length;
    },
    tick() {
      for (const fn of queue.splice(0)) fn();
    },
  };
}

test('громкость → шаг и масштаб: от покоя до самого громкого, мусор — покой', () => {
  assert.equal(levelStep(0), 0);
  assert.equal(levelStep(1), LEVEL_STEPS);
  assert.equal(levelStep(-3), 0);
  assert.equal(levelStep(7), LEVEL_STEPS);
  assert.equal(levelStep(Number.NaN), 0);
  assert.equal(stepScale(0), 1);
  assert.ok(Math.abs(stepScale(LEVEL_STEPS) - (1 + LEVEL_GROW)) < 1e-9);
  assert.ok(Math.abs(stepScale(levelStep(0.5)) - (1 + LEVEL_GROW / 2)) < 1e-9);
  assert.equal(String(stepScale(levelStep(1 / 3))), '1.049', 'в стиль — коротким числом');
});

test('сколько бы громкостей ни пришло за кадр, на экран попадает одна — последняя', () => {
  const f = frames();
  const out: number[] = [];
  const m = levelMeter((s) => out.push(s), f.frame);
  m.set(0.2);
  m.set(0.9);
  m.set(0.5);
  assert.equal(f.pending, 1, 'один кадр на всю пачку');
  assert.deepEqual(out, [], 'до кадра ничего не пишем');
  f.tick();
  assert.deepEqual(out, [stepScale(levelStep(0.5))]);
});

test('тишина и дрожь внутри шага ничего не пишут и кадров не просят', () => {
  const f = frames();
  const out: number[] = [];
  const m = levelMeter((s) => out.push(s), f.frame);
  m.set(0);
  m.set(0.01);
  assert.equal(f.pending, 0, 'тишина: сфера и так в покое');
  m.set(0.5);
  f.tick();
  m.set(0.51);
  m.set(0.49);
  assert.equal(f.pending, 0, 'тот же шаг — кадр не нужен');
  assert.equal(out.length, 1);
});

test('вернулись к показанному до кадра — кадр ничего не пишет', () => {
  const f = frames();
  const out: number[] = [];
  const m = levelMeter((s) => out.push(s), f.frame);
  m.set(0.5);
  f.tick();
  m.set(0.9);
  m.set(0.5);
  f.tick();
  assert.deepEqual(out, [stepScale(levelStep(0.5))]);
});

test('конец распознавания: сфера в покое сразу, запоздавший кадр её не раздувает', () => {
  const f = frames();
  const out: number[] = [];
  const m = levelMeter((s) => out.push(s), f.frame);
  m.reset();
  assert.deepEqual(out, [], 'и так в покое — писать нечего');
  m.set(0.8);
  f.tick();
  m.set(0.3);
  m.reset();
  assert.deepEqual(out, [stepScale(levelStep(0.8)), 1]);
  f.tick();
  assert.deepEqual(out, [stepScale(levelStep(0.8)), 1], 'громкость, пришедшая до конца, не показывается');
  m.set(0.6);
  f.tick();
  assert.equal(out.at(-1), stepScale(levelStep(0.6)), 'новое прослушивание снова «дышит»');
});
