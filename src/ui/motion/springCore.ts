/** Чистая физика движения (без DOM — проверяется тестами). Позиция в px, скорость в px/с, время в секундах */

export interface Spring {
  /** воспринимаемая длительность, с */
  T: number;
  w0: number;
  z: number;
}
export interface State {
  x: number;
  v: number;
}

/** duration — воспринимаемая длительность (с), bounce −1…1 — как spring(duration:bounce:) у Apple */
export function spring(duration: number, bounce = 0): Spring {
  const T = Math.max(0.05, duration);
  const b = Math.max(-0.99, Math.min(0.99, bounce));
  return { T, w0: (2 * Math.PI) / T, z: b >= 0 ? 1 - b : 1 / (1 + b) };
}

/** Отклонение от цели и скорость через t секунд; x0 = откуда − куда */
export function springAt({ w0, z }: Spring, x0: number, v0: number, t: number): State {
  if (t <= 0) return { x: x0, v: v0 };
  const a = z * w0;
  if (Math.abs(z - 1) < 1e-4) {
    const b = v0 + w0 * x0;
    const e = Math.exp(-w0 * t);
    return { x: (x0 + b * t) * e, v: (b - w0 * (x0 + b * t)) * e };
  }
  if (z < 1) {
    const wd = w0 * Math.sqrt(1 - z * z);
    const b = (v0 + a * x0) / wd;
    const e = Math.exp(-a * t);
    const c = Math.cos(wd * t);
    const s = Math.sin(wd * t);
    return { x: e * (x0 * c + b * s), v: e * ((b * wd - a * x0) * c - (x0 * wd + a * b) * s) };
  }
  const q = w0 * Math.sqrt(z * z - 1);
  const r1 = -a + q;
  const r2 = -a - q;
  const c1 = (v0 - r2 * x0) / (r1 - r2);
  const c2 = x0 - c1;
  const e1 = Math.exp(r1 * t);
  const e2 = Math.exp(r2 * t);
  return { x: c1 * e1 + c2 * e2, v: c1 * r1 * e1 + c2 * r2 * e2 };
}

/** Когда движения уже не видно: энергия x² + (v/w0)² только убывает, значит дальше |x| < eps всегда. Не больше 3 с */
export function settleTime(s: Spring, x0: number, v0: number, eps = 0.3): number {
  for (let i = 0; i < 360; i++) {
    const p = springAt(s, x0, v0, i / 120);
    if (p.x * p.x + (p.v / s.w0) ** 2 < eps * eps) return i / 120;
  }
  return 3;
}

/** Первый переход через цель — для ухода за край экрана: дальше двигать незачем */
export function crossTime(s: Spring, x0: number, v0: number, end: number): number {
  if (x0 === 0) return 0;
  for (let t = 1 / 240; t < end; t += 1 / 240) if (springAt(s, x0, v0, t).x * x0 <= 0) return t;
  return end;
}

/** Моменты ключевых кадров: часто в начале (там ускорение), реже в хвосте; последний — ровно end */
export function frameTimes(end: number): number[] {
  const out: number[] = [];
  for (let t = 0; t < end - 1e-3; t += t < 0.16 ? 1 / 120 : t < 0.48 ? 1 / 60 : 1 / 30) out.push(t);
  return [...out, end];
}

/** Уменьшить скорость, чтобы пружина не вылетела за цель дальше max */
export function capVelocity(s: Spring, x0: number, v0: number, max: number): number {
  let v = v0;
  for (let i = 0; i < 24; i++) {
    const side = Math.sign(x0) || -Math.sign(v);
    let over = 0;
    for (let t = 0; t < s.T * 2; t += 1 / 60) over = Math.max(over, -side * springAt(s, x0, v, t).x);
    if (over <= max) break;
    v *= 0.85;
  }
  return v;
}

/** Сопротивление за краем («резинка»): x — насколько палец за краем, d — высота/ширина, c = 0.55 */
export const rubber = (x: number, d: number, c = 0.55) =>
  x === 0 || d <= 0 ? 0 : Math.sign(x) * (1 - 1 / ((Math.abs(x) * c) / d + 1)) * d;

/** Обратно: сдвиг на экране → путь пальца (схватили оттянутое — не прыгает) */
export function unrubber(y: number, d: number, c = 0.55) {
  const a = Math.min(Math.abs(y), d * 0.999);
  return d <= 0 ? 0 : (Math.sign(y) * a * d) / (c * (d - a));
}

/** На сколько «прокатится» с этой скоростью (px/с): 0.998 — обычная прокрутка, 0.99 — короткая */
export const project = (v: number, rate = 0.998) => ((v / 1000) * rate) / (1 - rate);

/** Упор, ближайший к точке, куда «докатится»; рывок быстрее flick не возвращает назад против движения */
export function pickStop(pos: number, v: number, stops: number[], rate = 0.998, flick = 500): number {
  const aim = pos + project(v, rate);
  const ahead = Math.abs(v) >= flick ? stops.filter((s) => (s - pos) * v >= 0) : [];
  return (ahead.length ? ahead : stops).reduce((a, b) => (Math.abs(b - aim) < Math.abs(a - aim) ? b : a));
}

export interface Pt {
  t: number;
  p: number;
}
/** Скорость пальца, px/с: наклон прямой по последним 80 мс; задержал палец дольше 50 мс — 0 */
export function fingerVelocity(pts: Pt[], now: number): number {
  const last = pts[pts.length - 1];
  if (!last || now - last.t > 50) return 0;
  const r = pts.filter((q) => last.t - q.t <= 80);
  if (r.length < 2) return 0;
  const mt = r.reduce((a, q) => a + q.t, 0) / r.length;
  const mp = r.reduce((a, q) => a + q.p, 0) / r.length;
  let n = 0;
  let d = 0;
  for (const q of r) {
    n += (q.t - mt) * (q.p - mp);
    d += (q.t - mt) ** 2;
  }
  return d > 0 ? Math.max(-6000, Math.min(6000, (n / d) * 1000)) : 0;
}

/** linear() для CSS-токенов — только там, где свойство и так считает главный поток */
export function linearEasing(s: Spring, steps = 32): { easing: string; ms: number } {
  const end = settleTime(s, 1, 0, 0.001);
  const pts = Array.from({ length: steps + 1 }, (_, i) =>
    i === steps ? 1 : +(1 - springAt(s, 1, 0, (end * i) / steps).x).toFixed(4),
  );
  return { easing: `linear(${pts.join(', ')})`, ms: Math.round(end * 1000) };
}
