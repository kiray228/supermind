/**
 * «Колокол» дока (design-final §5, §10): над активной кнопкой — окно рисок, к середине они длиннее, и метка с узлом
 * (ветвь логотипа). Риски стоят на месте, едет только окно: одно число x ведёт окно, обратный сдвиг рисок и метку.
 * Здесь только геометрия и толчок наклона — без DOM, проверяется тестом.
 */
import { capVelocity, spring, springAt, type Spring } from '../../motion/springCore.ts';

export const BELL = {
  /** шаг рисок и их толщина, px */
  step: 7,
  tick: 1.5,
  /** окно «колокола»: ширина, высота в середине и у краёв */
  w: 98,
  h: 15,
  edge: 5,
  /** наибольший наклон метки, градусы */
  tilt: 16,
} as const;

/** Пружина наклона: быстрая, с лёгким покачиванием (как в образце) */
export const TILT_SPRING: Spring = spring(0.34, 0.25);

/** Контур окна для clip-path: по краям риски короткие (edge), к середине — во всю высоту, плавным «колоколом» */
export function bellPath(w: number = BELL.w, h: number = BELL.h, edge: number = BELL.edge): string {
  const r = (v: number) => Math.round(v * 100) / 100;
  const c = r(w / 2);
  // опорные точки кривой из образца (98 px: 70/64 и 34/28)
  const a = r((w * 28) / 98);
  const b = r((w * 34) / 98);
  return `M0 0H${w}V${edge}C${r(w - a)} ${edge} ${r(w - b)} ${h} ${c} ${h}C${b} ${h} ${a} ${edge} 0 ${edge}Z`;
}

/** Где встать метке: центр кнопки, подогнанный к середине ближайшей риски (риски с 0 через step) */
export function snapToTick(center: number, step: number = BELL.step, tick: number = BELL.tick): number {
  return Math.round((center - tick / 2) / step) * step + tick / 2;
}

/** Толчок наклона при переезде метки на dx px, градусы в секунду: против движения, дальний путь — сильнее */
export function tiltKick(dx: number): number {
  if (!dx) return 0;
  return Math.sign(dx) * Math.min(700, Math.abs(dx) * 4);
}

/** Наибольший наклон, который даст толчок с потолком maxOver (как track.go с maxOver) — для проверки */
export function peakTilt(dx: number, s: Spring = TILT_SPRING, max: number = BELL.tilt): number {
  const v = capVelocity(s, 0, tiltKick(dx), max);
  let peak = 0;
  for (let t = 0; t < s.T * 2; t += 1 / 240) peak = Math.max(peak, Math.abs(springAt(s, 0, v, t).x));
  return peak;
}
