/**
 * Цифры года нарисованы, а не набраны: на любом телефоне они одинаковые и крупные — это лицо картинки.
 * Клетка цифры — 2 × 4 радиуса; дуги радиусом R, поэтому контур можно обвести в несколько полос.
 */
type Ctx = CanvasRenderingContext2D;
type Pt = [number, number];

const Q = Math.PI / 2;

/**
 * Контур цифры в единицах R от левого верхнего угла (центр линии). e — на сколько продлить открытые концы вниз:
 * у прямого среза низ «1», «4» и «7» должен стоять на одной линии с низом «2».
 */
const SHAPES: Record<string, (c: Ctx, x: number, y: number, r: number, e: number) => void> = {
  0: (c, x, y, r) => {
    c.moveTo(x, y + r);
    c.arc(x + r, y + r, r, 2 * Q, 4 * Q);
    c.lineTo(x + 2 * r, y + 3 * r);
    c.arc(x + r, y + 3 * r, r, 0, 2 * Q);
    c.closePath();
  },
  1: (c, x, y, r, e) => {
    c.moveTo(x + 0.2 * r, y);
    c.lineTo(x + 1.3 * r, y);
    c.lineTo(x + 1.3 * r, y + 4 * r + e);
  },
  2: (c, x, y, r) => {
    c.moveTo(x, y + r);
    c.arc(x + r, y + r, r, 2 * Q, 5 * Q);
    c.arc(x + r, y + 3 * r, r, 3 * Q, 2 * Q, true);
    c.lineTo(x, y + 4 * r);
    c.lineTo(x + 2 * r, y + 4 * r);
  },
  3: (c, x, y, r) => {
    c.moveTo(x + r, y + 2 * r);
    c.arc(x + r, y + 3 * r, r, -Q, 2 * Q);
    c.moveTo(x, y + r);
    c.arc(x + r, y + r, r, 2 * Q, 5 * Q);
  },
  4: (c, x, y, r, e) => {
    c.moveTo(x + 1.45 * r, y + 4 * r + e);
    c.lineTo(x + 1.45 * r, y);
    c.lineTo(x, y + 2.9 * r);
    c.lineTo(x + 2.1 * r, y + 2.9 * r);
  },
  5: (c, x, y, r) => {
    c.moveTo(x + 1.9 * r, y);
    c.lineTo(x, y);
    c.lineTo(x, y + 1.8 * r);
    c.lineTo(x + 0.9 * r, y + 1.8 * r);
    c.arc(x + 0.9 * r, y + 2.9 * r, 1.1 * r, -Q, Q);
    c.lineTo(x, y + 4 * r);
  },
  6: (c, x, y, r) => {
    c.moveTo(x + 2 * r, y + r);
    c.arc(x + r, y + r, r, 0, 2 * Q, true);
    c.lineTo(x, y + 3 * r);
    c.arc(x + r, y + 3 * r, r, 2 * Q, -2 * Q, true);
  },
  7: (c, x, y, r, e) => {
    // наклонная уходит ниже среза: лишнее убирает обрезка в strokeNumber
    const k = 1 + e / r;
    c.moveTo(x, y);
    c.lineTo(x + 2 * r, y);
    c.lineTo(x + (2 - 1.3 * k) * r, y + 4 * r * k);
  },
  8: (c, x, y, r) => {
    c.moveTo(x + 2 * r, y + 3 * r);
    c.arc(x + r, y + 3 * r, r, 0, 4 * Q);
    c.closePath();
    c.moveTo(x + 2 * r, y + r);
    c.arc(x + r, y + r, r, 0, 4 * Q);
    c.closePath();
  },
  9: (c, x, y, r) => {
    c.moveTo(x, y + 3 * r);
    c.arc(x + r, y + 3 * r, r, 2 * Q, 0, true);
    c.lineTo(x + 2 * r, y + r);
    c.arc(x + r, y + r, r, 0, -4 * Q, true);
  },
};

/** Ширина числа: line — толщина обводки, gap — просвет между цифрами (обе — в долях R) */
export const numberWidth = (n: number, r: number, line: number, gap: number) => String(n).length * r * (2 + line + gap) - r * gap;
/** Радиус, при котором число занимает ширину w */
export const radiusFor = (n: number, w: number, line: number, gap: number) => w / (String(n).length * (2 + line + gap) - gap);

/** Обвести число: x, y — левый верхний угол вместе с толщиной линии */
export function strokeNumber(c: Ctx, n: number, x: number, y: number, r: number, line: number, gap: number, width = line) {
  const half = (line * r) / 2;
  const flat = c.lineCap === 'butt';
  c.save();
  if (flat) {
    c.beginPath();
    c.rect(x - r, y - r, numberWidth(n, r, line, gap) + 2 * r, r * (5 + line));
    c.clip();
  }
  c.lineWidth = width * r;
  String(n)
    .split('')
    .forEach((d, i) => {
      c.beginPath();
      SHAPES[d](c, x + half + i * r * (2 + line + gap), y + half, r, flat ? half : 0);
      c.stroke();
    });
  c.restore();
}

/** Цифры-созвездия: звёзды и линии между ними (клетка 2 × 4) */
const STARS: Record<string, { p: Pt[]; closed?: boolean }> = {
  0: { p: [[0.9, 0], [1.8, 0.7], [2, 2.1], [1.6, 3.5], [0.8, 4], [0.1, 3.1], [0, 1.6], [0.25, 0.6]], closed: true },
  1: { p: [[0.3, 0.8], [1.2, 0], [1.25, 1.9], [1.15, 4]] },
  2: { p: [[0, 1], [0.65, 0.08], [1.6, 0.2], [2, 1.05], [1.35, 2.2], [0, 3.9], [1.05, 4.02], [2.05, 3.85]] },
  3: { p: [[0.1, 0.35], [1.15, 0], [1.95, 0.85], [1, 1.85], [2, 2.75], [1.3, 3.9], [0.05, 3.7]] },
  4: { p: [[1.5, 4], [1.45, 2.75], [1.5, 0], [0, 2.8], [1.45, 2.75], [2.1, 2.7]] },
  5: { p: [[1.8, 0], [0.3, 0.1], [0.15, 1.7], [1.35, 1.6], [2, 2.7], [1.35, 3.85], [0, 3.8]] },
  6: { p: [[1.8, 0.25], [0.7, 0.4], [0.05, 1.8], [0.15, 3.3], [1.1, 4], [2, 3.1], [1.3, 2], [0.05, 2.4]] },
  7: { p: [[0, 0.1], [0.95, 0.02], [2, 0], [1.35, 1.6], [0.95, 2.75], [0.65, 4]] },
  8: { p: [[1, 1.85], [0.1, 0.95], [1, 0], [1.9, 0.9], [1, 1.85], [2, 2.95], [1, 4], [0, 3], [1, 1.85]] },
  9: { p: [[1.95, 1.6], [0.75, 2], [0, 0.95], [0.9, 0], [1.85, 0.7], [1.95, 1.6], [1.75, 3], [0.6, 4]] },
};

/** Звёзды числа: ломаные в координатах картинки (x, y — левый верхний угол) */
export function starNumber(n: number, x: number, y: number, r: number, gap: number): { points: Pt[]; closed: boolean }[] {
  return String(n)
    .split('')
    .map((d, i) => ({
      points: STARS[d].p.map(([px, py]): Pt => [x + r * (px + i * (2 + gap)), y + r * py]),
      closed: !!STARS[d].closed,
    }));
}
