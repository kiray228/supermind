/** Физика движения: пружина, резинка, проекция, выбор упора, скорость пальца */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { capVelocity, crossTime, fingerVelocity, frameTimes, pickStop, project, rubber, settleTime, spring, springAt, unrubber } from '../src/ui/motion/springCore.ts';

const near = (a: number, b: number, eps = 1e-5) => assert.ok(Math.abs(a - b) <= eps, `${a} ≠ ${b}`);

describe('пружина', () => {
  test('перевод duration/bounce', () => {
    near(spring(0.5, 0).w0, 12.566371);
    near(spring(0.5, 0.15).z, 0.85);
    near(spring(0.5, -0.2).z, 1.25);
  });
  test('доля пути 0→1 с нулевой скоростью', () => {
    const t = [0.05, 0.1, 0.2, 0.3, 0.5, 0.8];
    const table: [number, number, number[]][] = [
      [0.5, 0, [0.131311, 0.35774, 0.715416, 0.890034, 0.986399, 0.999524]],
      [0.5, 0.15, [0.13821, 0.388102, 0.786369, 0.956447, 1.00602, 1.000155]],
      [0.5, 0.3, [0.145715, 0.423302, 0.873711, 1.03393, 1.014498, 0.998779]],
      [0.4, 0, [0.185969, 0.465584, 0.821026, 0.948684, 0.996563, 0.999953]],
      [0.35, 0, [0.226639, 0.535732, 0.873362, 0.97074, 0.998739, 0.999991]],
      [0.5, -0.2, [0.121, 0.315683, 0.622708, 0.797729, 0.942383, 0.991251]],
    ];
    for (const [d, b, want] of table) t.forEach((x, i) => near(1 - springAt(spring(d, b), 1, 0, x).x, want[i], 2e-6));
  });
  test('подхват скорости пальца: 300 px до цели, −1500 px/с', () => {
    const p = springAt(spring(0.4, 0), 300, -1500, 0.1);
    near(p.x, 129.143, 1e-3);
    near(p.v, -1360.78, 1e-2);
    const q = springAt(spring(0.5, 0.2), 300, -1500, 0.4);
    near(q.x, -4.885, 1e-3);
    near(q.v, 17.06, 1e-2);
  });
  test('прервать и продолжить той же пружиной — то же самое движение', () => {
    for (const b of [0, 0.15, -0.2]) {
      const s = spring(0.5, b);
      const p = springAt(s, 600, 0, 0.07);
      const q = springAt(s, p.x, p.v, 0.2);
      const r = springAt(s, 600, 0, 0.27);
      near(q.x, r.x, 1e-8);
      near(q.v, r.v, 1e-6);
    }
  });
  test('покой: после settleTime отклонение меньше порога', () => {
    near(settleTime(spring(0.4, 0), 800, 0), 0.6833, 0.009);
    for (const [d, b] of [[0.4, 0], [0.45, 0.3], [0.5, -0.2]]) {
      const s = spring(d, b);
      const end = settleTime(s, 800, -2000);
      for (let t = end; t < end + 1; t += 0.01) assert.ok(Math.abs(springAt(s, 800, -2000, t).x) < 0.3);
    }
    assert.equal(settleTime(spring(0.4, 0), 0, 0), 0);
  });
  test('кадры: от нуля ровно до конца, по возрастанию', () => {
    const f = frameTimes(0.6833);
    assert.equal(f[0], 0);
    assert.equal(f[f.length - 1], 0.6833);
    assert.ok(f.length < 60 && f.every((x, i) => !i || x > f[i - 1]));
  });
  test('вылет за цель ограничен, уход за край обрывается на переходе', () => {
    const s = spring(0.4, 0);
    const v = capVelocity(s, 50, -4000, 24);
    for (let t = 0; t < 1; t += 0.005) assert.ok(springAt(s, 50, v, t).x > -25);
    assert.equal(capVelocity(s, 600, -4000, 24), -4000);
    assert.ok(crossTime(s, 300, -6000, 2) < 0.24);
  });
});

describe('жест', () => {
  test('резинка и обратно', () => {
    near(rubber(100, 800), 51.462, 1e-3);
    near(rubber(400, 800), 172.549, 1e-3);
    near(rubber(-100, 800), -51.462, 1e-3);
    near(rubber(50, 390), 25.689, 1e-3);
    near(unrubber(rubber(137, 800), 800), 137, 1e-6);
    assert.equal(rubber(0, 800), 0);
  });
  test('проекция', () => {
    near(project(1000), 499, 1e-6);
    near(project(1000, 0.99), 99, 1e-6);
    near(project(-500), -249.5, 1e-6);
  });
  test('упор', () => {
    assert.equal(pickStop(60, 0, [0, 600]), 0);
    assert.equal(pickStop(60, 500, [0, 600]), 600);
    assert.equal(pickStop(350, -400, [0, 300, 600]), 300);
    assert.equal(pickStop(350, -1200, [0, 300, 600]), 0);
    assert.equal(pickStop(200, 800, [0, 300, 600]), 600);
    assert.equal(pickStop(400, -500, [0, 600]), 0);
  });
  test('скорость пальца', () => {
    const p = (a: number[][]) => a.map(([t, y]) => ({ t, p: y }));
    near(fingerVelocity(p([[0, 0], [16, 16], [32, 32]]), 40), 1000, 1e-6);
    near(fingerVelocity(p([[0, 0], [16, 10], [32, 24], [48, 44], [64, 70]]), 70), 1087.5, 1e-6);
    assert.equal(fingerVelocity(p([[0, 0], [16, 16]]), 100), 0); // задержал палец
    assert.equal(fingerVelocity([], 0), 0);
  });
});
