/**
 * Оттенки акцента для набора: метка, главная кнопка, фон заданного значения.
 * Считаем в JS, а не color-mix: старые Android WebView его не знают, а контраст нужно проверить числом.
 */

type RGB = [number, number, number];
export type KitToken = '--mark' | '--mark-dock' | '--go' | '--on-go' | '--tint' | '--tint-2';

/** Основа темы: фон окна, текст, док (design-final §1) */
export const KIT_BASE = {
  light: { panel: [255, 255, 255] as RGB, ink: [11, 13, 18] as RGB, dock: [28, 31, 38] as RGB },
  dark: { panel: [23, 25, 31] as RGB, ink: [246, 247, 249] as RGB, dock: [5, 7, 11] as RGB },
};
const WHITE: RGB = [255, 255, 255];
const BLACK: RGB = [0, 0, 0];
/** тёмный текст на светлой кнопке — в обеих темах */
const DARK_TEXT: RGB = [11, 13, 18];

export function parseColor(s: string): RGB | null {
  const v = s.trim();
  let m = v.match(/^#([0-9a-f]{3})$/i);
  if (m) return [...m[1]].map((c) => parseInt(c + c, 16)) as RGB;
  m = v.match(/^#([0-9a-f]{6})$/i);
  if (m) return [0, 2, 4].map((i) => parseInt(m![1].slice(i, i + 2), 16)) as RGB;
  m = v.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i);
  return m ? [+m[1], +m[2], +m[3]].map(Math.round) as RGB : null;
}

/** Относительная яркость по WCAG */
export function luminance(c: RGB): number {
  const [r, g, b] = c.map((v) => {
    const x = v / 255;
    return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a: RGB, b: RGB): number {
  const x = luminance(a);
  const y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
/** p долей цвета a поверх b */
const mix = (a: RGB, b: RGB, p: number): RGB => a.map((v, i) => Math.round(v * p + b[i] * (1 - p))) as RGB;
/** Сдвигать к to шагами по 4 %, пока ok не выполнится; k — сколько пришлось сдвинуть */
function shiftTo(c: RGB, to: RGB, ok: (x: RGB) => boolean): { c: RGB; k: number } {
  for (let i = 0; i <= 25; i++) {
    const x = mix(to, c, i * 0.04);
    if (ok(x)) return { c: x, k: i * 0.04 };
  }
  return { c: to, k: 1 };
}
export const rgb = (c: RGB) => `rgb(${c[0]}, ${c[1]}, ${c[2]})`;

export function accentTokens(hex: string, dark: boolean): Record<KitToken, string> {
  const base = dark ? KIT_BASE.dark : KIT_BASE.light;
  const c = parseColor(hex) ?? [0, 122, 255];
  const tint = mix(c, base.panel, dark ? 0.26 : 0.14);
  // в тёмной 24 % слабее самого оттенка (26 %): дорожке и отрезку нужно заметнее
  const tint2 = mix(c, base.panel, dark ? 0.38 : 0.24);
  const seen = (x: RGB) => contrast(x, base.panel) >= 3 && contrast(x, tint) >= 3;

  // метка: ≥ 3:1 к окну и к оттенку. Светлые акценты (жёлтый, янтарь) в светлой теме — чернилами
  let mark: RGB;
  if (dark) mark = shiftTo(c, WHITE, seen).c;
  else if (contrast(c, WHITE) < 3) mark = base.ink;
  else mark = shiftTo(c, BLACK, seen).c;
  const markDock = shiftTo(c, WHITE, (x) => contrast(x, dark ? KIT_BASE.dark.dock : KIT_BASE.light.dock) >= 3).c;

  // главная кнопка: белый текст ≥ 4,5:1 (берём 4,7 — запас на округление экрана);
  // если для этого акцент пришлось бы сильно затемнить — тёмный текст на самом акценте
  let go = c;
  let onGo = WHITE;
  if (contrast(WHITE, c) < 4.7) {
    const d = shiftTo(c, BLACK, (x) => contrast(WHITE, x) >= 4.7);
    if (d.k > 0.2 && contrast(c, DARK_TEXT) >= 4.5) onGo = DARK_TEXT;
    else go = d.c;
  }
  return { '--mark': rgb(mark), '--mark-dock': rgb(markDock), '--go': rgb(go), '--on-go': rgb(onGo), '--tint': rgb(tint), '--tint-2': rgb(tint2) };
}

let watching = false;

/** Ставит оттенки акцента на :root по --accent-l/--accent-d и теме. Тема меняется — пересчитывает сам */
export function applyKitTokens(): void {
  const root = document.documentElement;
  const dark = root.dataset.theme === 'dark';
  const pick = (name: string) => root.style.getPropertyValue(name).trim() || getComputedStyle(root).getPropertyValue(name).trim();
  const hex = (dark ? pick('--accent-d') : '') || pick('--accent-l') || (dark ? '#0a84ff' : '#007aff');
  for (const [k, v] of Object.entries(accentTokens(hex, dark))) root.style.setProperty(k, v);
  if (watching || typeof MutationObserver === 'undefined') return;
  watching = true;
  new MutationObserver(applyKitTokens).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
}
