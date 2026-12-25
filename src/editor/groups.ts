/**
 * Где стоят граница и итог ветки и их подписи — один расчёт для рисунка и для «Вписать»:
 * раньше масштаб подбирали только по темам, и итог крайней ветки оставался за краем экрана.
 */
import type { Boundary, Sheet, Summary } from '../types';
import { subtreeBounds, type LayoutResult } from '../layout/layout';
import { fontString, textWidth, wrapText } from '../layout/measure';
import { t } from '../i18n/index';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Tag extends Rect {
  lines: string[];
}

const PAD = 10;
const LABEL_FONT = fontString(12.5, true);
const SUMMARY_FONT = fontString(13.5, true);
/** Самая длинная подпись границы и ширина строки итога */
const LABEL_MAX = 260;
const SUMMARY_MAX = 236;
const SUMMARY_LINES = 5;
export const SUMMARY_LINE = 18;

/** Строка не шире max: лишнее — «…» */
function clip(text: string, font: string, max: number): string {
  if (textWidth(text, font) <= max) return text;
  let n = text.length;
  while (n > 1 && textWidth(text.slice(0, n) + '…', font) > max) n--;
  return text.slice(0, n).trimEnd() + '…';
}

const overlap = (a: Rect, b: Rect) => {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
};

/** Рамка границы и её подпись: над рамкой слева, а если там соседняя тема — на другом углу или под рамкой */
export function boundaryBox(lay: LayoutResult, b: Boundary): { box: Rect; tag: Tag | null } | null {
  const bb = subtreeBounds(lay, b.topicId);
  if (!bb) return null;
  const box = { x: bb.x - PAD, y: bb.y - PAD, w: bb.w + PAD * 2, h: bb.h + PAD * 2 };
  const text = b.label?.replace(/\s+/g, ' ').trim();
  if (!text) return { box, tag: null };
  const line = clip(text, LABEL_FONT, LABEL_MAX);
  const w = Math.ceil(textWidth(line, LABEL_FONT)) + 18;
  const h = 22;
  const right = box.x + box.w - w;
  const above = box.y - h - 2;
  const below = box.y + box.h + 2;
  let best: Rect | null = null;
  let least = Infinity;
  for (const [x, y] of [[box.x, above], [box.x, below], [right, above], [right, below]]) {
    const r = { x, y, w, h };
    let sum = 0;
    for (const n of lay.order) sum += overlap(r, n);
    if (sum < least) {
      least = sum;
      best = r;
    }
    if (!sum) break;
  }
  return { box, tag: { ...best!, lines: [line] } };
}

/** Итог ветки: скобка (d — её начало рисует SummaryView) и карточка с текстом до пяти строк */
export function summaryBox(lay: LayoutResult, s: Summary, vertical: boolean): { bb: Rect; tag: Tag; along: 'x' | 'y'; dir: 1 | -1 } | null {
  const bb = subtreeBounds(lay, s.topicId);
  const n = lay.nodes.get(s.topicId);
  if (!bb || !n) return null;
  let lines = wrapText(s.text.trim() || t('Итог'), SUMMARY_FONT, SUMMARY_MAX);
  if (lines.length > SUMMARY_LINES) {
    lines = lines.slice(0, SUMMARY_LINES);
    lines[SUMMARY_LINES - 1] = clip(lines[SUMMARY_LINES - 1] + ' …', SUMMARY_FONT, SUMMARY_MAX);
  }
  const w = Math.ceil(Math.max(...lines.map((l) => textWidth(l, SUMMARY_FONT)))) + 24;
  const h = 28 + (lines.length - 1) * SUMMARY_LINE;
  // ветки стоят по-своему — итог с той стороны, куда растёт эта ветка
  if (n.grow ? n.grow === 'v' || n.grow === 'i' : vertical) {
    const dir = n.grow && n.vdir < 0 ? -1 : 1;
    return { bb, along: 'x', dir, tag: { x: bb.x + bb.w / 2 - w / 2, y: dir > 0 ? bb.y + bb.h + 36 : bb.y - 36 - h, w, h, lines } };
  }
  const dir = n.side > 0 ? 1 : -1;
  return { bb, along: 'y', dir, tag: { x: dir > 0 ? bb.x + bb.w + 30 : bb.x - 30 - w, y: bb.y + bb.h / 2 - h / 2, w, h, lines } };
}

/** Всё, что видно на карте: темы вместе с границами, их подписями и итогами */
export function drawnBounds(lay: LayoutResult, sheet: Sheet): Rect {
  const vertical = sheet.structure === 'org' || sheet.structure === 'tree';
  let { x: x0, y: y0 } = lay.bounds;
  let x1 = x0 + lay.bounds.w;
  let y1 = y0 + lay.bounds.h;
  const add = (r?: Rect | null) => {
    if (!r) return;
    x0 = Math.min(x0, r.x);
    y0 = Math.min(y0, r.y);
    x1 = Math.max(x1, r.x + r.w);
    y1 = Math.max(y1, r.y + r.h);
  };
  for (const b of sheet.boundaries) {
    const g = boundaryBox(lay, b);
    add(g?.box);
    add(g?.tag);
  }
  for (const s of sheet.summaries) add(summaryBox(lay, s, vertical)?.tag);
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
