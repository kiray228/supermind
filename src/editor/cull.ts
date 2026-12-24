/**
 * Большая карта рисуется не целиком: в страницу попадают только темы и линии рядом с видимой частью.
 * Запас вокруг экрана — чтобы сдвиг и масштаб не показывали пустых мест и не перерисовывали карту каждый кадр.
 */
import type { LayoutResult, LEdge, LNode } from '../layout/layout';

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
export interface ViewLike {
  x: number;
  y: number;
  k: number;
}

/** С какого числа тем рисуем только видимое (меньшие карты — целиком, как раньше) */
export const CULL_FROM = 160;
/** Запас с каждой стороны, в долях экрана */
const MARGIN = 0.6;
/** Во сколько раз нарисованное может быть больше нужного (по площади): дальше — убрать лишнее */
const SLACK = 3;

/** Что видно на экране w×h, в координатах карты */
export const viewBox = (v: ViewLike, w: number, h: number): Box => ({ x0: -v.x / v.k, y0: -v.y / v.k, x1: (w - v.x) / v.k, y1: (h - v.y) / v.k });

export const withMargin = (b: Box, m = MARGIN): Box => {
  const dx = (b.x1 - b.x0) * m;
  const dy = (b.y1 - b.y0) * m;
  return { x0: b.x0 - dx, y0: b.y0 - dy, x1: b.x1 + dx, y1: b.y1 + dy };
};

export const union = (a: Box, b: Box): Box => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) });
const contains = (a: Box, b: Box) => a.x0 <= b.x0 && a.y0 <= b.y0 && a.x1 >= b.x1 && a.y1 >= b.y1;
const area = (b: Box) => (b.x1 - b.x0) * (b.y1 - b.y0);

/**
 * Какую часть карты держать нарисованной: прежнюю, пока видимое в ней помещается (тот же объект — слои карты
 * не перерисовываются), иначе новую вокруг видимого. hold — карта плавно едет: лишнее не убирать, оно ещё на экране.
 */
export function nextCull(prev: Box | null, seen: Box, hold = false): Box {
  if (prev && contains(prev, seen)) {
    const want = withMargin(seen);
    if (hold || area(prev) <= area(want) * SLACK) return prev;
    return want;
  }
  return prev && hold ? union(prev, withMargin(seen)) : withMargin(seen);
}

/** Тема рядом с экраном (с запасом на рамку выделения и кнопку свёртки) */
export const nodeIn = (n: LNode, c: Box) => n.x - 24 < c.x1 && n.x + n.w + 24 > c.x0 && n.y - 24 < c.y1 && n.y + n.h + 24 > c.y0;

/** Линия между темами: видна, если рядом с экраном прямоугольник, охватывающий обе */
export function edgeIn(e: LEdge, lay: LayoutResult, c: Box): boolean {
  const a = lay.nodes.get(e.from);
  const b = lay.nodes.get(e.to);
  if (!a || !b) return true;
  return (
    Math.min(a.x, b.x) - 24 < c.x1 && Math.max(a.x + a.w, b.x + b.w) + 24 > c.x0 && Math.min(a.y, b.y) - 24 < c.y1 && Math.max(a.y + a.h, b.y + b.h) + 24 > c.y0
  );
}
