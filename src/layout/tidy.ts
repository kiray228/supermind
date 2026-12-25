/**
 * Полусвободная раскладка: чистая геометрия.
 * — разбор места ветки (данные могли прийти из чужой карты или файла);
 * — ровные ряды и столбцы без наложений (считаются при каждой раскладке);
 * — «притягивание» при броске ветки: оси родителя, ряды, зеркало, центры и края сестёр.
 */
import type { ID, TopicPos } from '../types';

export type Dir = TopicPos['dir'];

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const DIRS: readonly unknown[] = ['left', 'right', 'up', 'down'];
/** дальше ветка не ставится */
const MAX = 3000;
/** такое число — мусор, а не место */
const GARBAGE = 20000;
/** ветки с почти равным зазором — один ряд */
export const LINE_TOL = 6;
/** наименьший зазор между темой и поставленной вручную веткой (при плотности 1) */
export const MIN_GAP = 26;
const EPS = 0.01;

export const isSideways = (d: Dir) => d === 'left' || d === 'right';

/** Место темы, если оно записано верно; иначе null — тема стоит автоматически */
export function readPos(v: unknown): TopicPos | null {
  if (!v || typeof v !== 'object') return null;
  const { dir, gap, off } = v as Record<string, unknown>;
  if (!DIRS.includes(dir)) return null;
  if (typeof gap !== 'number' || typeof off !== 'number') return null;
  // NaN и Infinity сюда же: сравнение с ними ложно
  if (!(Math.abs(gap) <= GARBAGE) || !(Math.abs(off) <= GARBAGE)) return null;
  return { dir: dir as Dir, gap: Math.min(MAX, Math.max(0, gap)), off: Math.min(MAX, Math.max(-MAX, off)) };
}

const FLIP: Record<Dir, Dir> = { left: 'right', right: 'left', up: 'down', down: 'up' };

/**
 * Место в системе родителя ↔ на экране (преобразование обратимо само себе).
 * sx, sy = −1 — родитель растёт влево / вверх: отражаем.
 */
export function mirrorPos(p: TopicPos, sx: 1 | -1, sy: 1 | -1): TopicPos {
  const side = isSideways(p.dir);
  return {
    dir: (side ? sx : sy) < 0 ? FLIP[p.dir] : p.dir,
    gap: p.gap,
    off: p.off * (side ? sy : sx),
  };
}

// ---------- без наложений ----------

/**
 * На сколько сдвинуть mover по оси ax в сторону sg, чтобы он ни с чем не пересекался (зазор m).
 * Наименьший подходящий сдвиг ≥ 0; 0 — уже свободно.
 */
export function clearShift(mover: readonly Rect[], obs: readonly Rect[], ax: 'x' | 'y', sg: 1 | -1, m: number): number {
  const n = mover.length;
  if (!n || !obs.length) return 0;
  const onX = ax === 'x';
  // всё — вдоль движения: [p, q] — отрезок по оси сдвига (вперёд — больше), [c, d] — поперёк
  const A = new Float64Array(n * 4);
  let c0 = Infinity, c1 = -Infinity, a0 = Infinity;
  mover.forEach((r, i) => {
    const p = sg > 0 ? (onX ? r.x : r.y) : -(onX ? r.x + r.w : r.y + r.h);
    const c = onX ? r.y : r.x;
    const d = c + (onX ? r.h : r.w);
    A.set([p, p + (onX ? r.w : r.h), c, d], i * 4);
    if (c < c0) c0 = c;
    if (d > c1) c1 = d;
    if (p < a0) a0 = p;
  });
  // только то, что лежит на пути: прочие препятствия не мешают ни при каком сдвиге
  const near: { p: number; q: number; c: number; d: number }[] = [];
  for (const r of obs) {
    const c = (onX ? r.y : r.x) - m;
    const d = c + (onX ? r.h : r.w) + 2 * m;
    if (d <= c0 + EPS || c >= c1 - EPS) continue;
    const p = (sg > 0 ? (onX ? r.x : r.y) : -(onX ? r.x + r.w : r.y + r.h)) - m;
    const q = p + (onX ? r.w : r.h) + 2 * m;
    // целиком позади
    if (q <= a0 + EPS) continue;
    near.push({ p, q, c, d });
  }
  near.sort((x, y) => x.p - y.p);
  // пара запрещает сдвиги (lo, hi): попали внутрь — отходим до hi, пока хоть одна пара мешает.
  // Без списка всех пар: на карте в 1500 тем их миллионы, и на список с сортировкой уходило почти всё время раскладки
  let s = 0;
  for (let from = -1; from !== s; ) {
    from = s;
    for (const b of near) {
      // дальше этого препятствие уже не достаёт
      if (b.q - a0 <= s || b.q - a0 <= EPS) continue;
      for (let i = 0; i < A.length; i += 4) {
        const hi = b.q - A[i];
        if (hi <= s || hi <= EPS || b.p - A[i + 1] >= s - EPS || b.d <= A[i + 2] + EPS || b.c >= A[i + 3] - EPS) continue;
        s = hi;
      }
    }
  }
  return s;
}

/** Пересекаются ли наборы прямоугольников (зазор m) */
export function collides(a: readonly Rect[], b: readonly Rect[], m: number): boolean {
  return a.some((p) =>
    b.some((q) => p.x < q.x + q.w + m - EPS && q.x < p.x + p.w + m - EPS && p.y < q.y + q.h + m - EPS && q.y < p.y + p.h + m - EPS),
  );
}

// ---------- ряд ----------

export interface LineItem {
  /** куда хочет встать центр темы (0 — ось родителя) */
  off: number;
  /** сколько ветка занимает до центра темы и после него */
  lo: number;
  hi: number;
}

/**
 * Ряд (или столбец) веток, поставленных вручную, по возрастанию off:
 * — рядом с автоматическими ветками (core) — до и после них, автоматические не сдвигаются;
 * — крайние стоят симметрично оси — весь ряд по центру с равными промежутками;
 * — иначе каждая на своём месте, тесные раздвигаются поровну.
 * Решение зависит только от пожеланий, а не от размеров: правка текста не перекидывает ветки.
 */
export function arrangeLine(items: readonly LineItem[], sep: number, core?: { lo: number; hi: number }): number[] {
  const n = items.length;
  const out = items.map((i) => i.off);
  if (core) {
    let bound = core.lo - sep;
    for (let i = n - 1; i >= 0; i--) {
      if (items[i].off >= 0) continue;
      out[i] = Math.min(out[i], bound - items[i].hi);
      bound = out[i] - items[i].lo - sep;
    }
    bound = core.hi + sep;
    for (let i = 0; i < n; i++) {
      if (items[i].off < 0) continue;
      out[i] = Math.max(out[i], bound + items[i].lo);
      bound = out[i] + items[i].hi + sep;
    }
    return out;
  }
  if (n < 2) return out;
  const first = items[0];
  const last = items[n - 1];
  let inner = 0;
  for (let i = 1; i < n; i++) inner += items[i - 1].hi + items[i].lo;
  if (Math.abs(first.off + last.off) <= 2) {
    const gap = Math.max(sep, (last.off - first.off - inner) / (n - 1));
    let at = -(first.lo + inner + gap * (n - 1) + last.hi) / 2 + first.lo;
    for (let i = 0; i < n; i++) {
      if (i) at += items[i - 1].hi + gap + items[i].lo;
      out[i] = at;
    }
    return out;
  }
  // изотонная регрессия: наименьшие сдвиги (в сумме квадратов) при заданных промежутках
  const base = [0];
  for (let i = 1; i < n; i++) base[i] = base[i - 1] + items[i - 1].hi + sep + items[i].lo;
  const blocks: { sum: number; n: number }[] = [];
  for (let i = 0; i < n; i++) {
    let cur = { sum: items[i].off - base[i], n: 1 };
    for (let top = blocks[blocks.length - 1]; top && top.sum / top.n > cur.sum / cur.n; top = blocks[blocks.length - 1]) {
      blocks.pop();
      cur = { sum: top.sum + cur.sum, n: top.n + cur.n };
    }
    blocks.push(cur);
  }
  let i = 0;
  for (const b of blocks) for (let k = 0; k < b.n; k++, i++) out[i] = b.sum / b.n + base[i];
  return out;
}

// ---------- притягивание при броске ----------

/** сестра: центр — относительно центра родителя */
export interface SnapSib extends Rect {
  id: ID;
  /** с какой стороны стоит (на экране) */
  dir: Dir;
  /** поставлена вручную: записанный зазор; null — автоматическая */
  want: number | null;
}

export interface SnapInput {
  /** размеры родителя и переносимой темы */
  parent: { w: number; h: number };
  item: { w: number; h: number };
  /** куда бросили: центр темы относительно центра родителя */
  x: number;
  y: number;
  sibs: readonly SnapSib[];
  /** обычный зазор раскладки сбоку и сверху/снизу */
  std: { x: number; y: number };
  minGap: number;
  /** родитель растёт вверх/вниз — по диагонали ставим сверху/снизу, иначе сбоку */
  vertical: boolean;
}

export interface Snap extends TopicPos {
  /** соседи по ряду: новые сдвиги, чтобы ряд остался ровным */
  row: Map<ID, number>;
}

/** притяжение к линиям */
const SNAP = 20;
const SNAP_AXIS = 28;
const SNAP_ROW = 30;
/** как далеко от соседки по ряду ветка ещё встаёт в этот ряд */
const JOIN = 160;
/** насколько ряд может сдвинуться, чтобы встать по оси родителя */
export const CENTER = 120;
/** без притяжения — по сетке */
const GRID = 8;
const grid = (v: number) => Math.round(v / GRID) * GRID || 0;

const nearest = (v: number, list: readonly number[], tol: number): number | null => {
  let best: number | null = null;
  for (const c of list) if (Math.abs(c - v) <= tol && (best === null || Math.abs(c - v) < Math.abs(best - v))) best = c;
  return best;
};

/** Куда встанет брошенная ветка после автокоррекции (наложения разрешает сама раскладка) */
export function snapDrop(q: SnapInput): Snap {
  const { parent, item, sibs } = q;
  const cx = Math.abs(q.x) - (parent.w + item.w) / 2;
  const cy = Math.abs(q.y) - (parent.h + item.h) / 2;
  /** рядом уже есть ряд (столбец) с этой стороны, на той же высоте — встаём в него */
  const joins = (dir: Dir, gap: number) =>
    sibs.some((s) => {
      if (s.want === null || s.dir !== dir) return false;
      const up = !isSideways(dir);
      const off = up ? Math.abs(s.x - q.x) - (s.w + item.w) / 2 : Math.abs(s.y - q.y) - (s.h + item.h) / 2;
      return off <= JOIN && Math.abs((up ? Math.abs(s.y) - (parent.h + s.h) / 2 : Math.abs(s.x) - (parent.w + s.w) / 2) - gap) <= SNAP_ROW;
    });
  const inRow = cy >= 8 && joins(q.y < 0 ? 'up' : 'down', cy);
  const inCol = cx >= 8 && joins(q.x < 0 ? 'left' : 'right', cx);
  const vert = inRow !== inCol ? inRow : cx < 8 || cy < 8 ? cy > cx : cy > cx * (q.vertical ? 0.5 : 1.5);
  const dir: Dir = vert ? (q.y < 0 ? 'up' : 'down') : q.x < 0 ? 'left' : 'right';
  const std = vert ? q.std.y : q.std.x;
  const cross = vert ? 'x' : 'y';
  const cl = vert ? 'w' : 'h';
  const gapOf = (s: SnapSib) => (vert ? Math.abs(s.y) - (parent.h + s.h) / 2 : Math.abs(s.x) - (parent.w + s.w) / 2);

  // расстояние до родителя: ряд сестёр → зеркальный ряд → обычный зазор → сетка
  const raw = Math.max(q.minGap, vert ? cy : cx);
  const manual = sibs.filter((s) => s.want !== null);
  let gap: number | null = null;
  let best = SNAP_ROW;
  for (const s of manual) {
    const d = Math.abs(gapOf(s) - raw);
    if (s.dir === dir && d <= best) {
      best = d;
      gap = s.want;
    }
  }
  gap ??= nearest(raw, manual.filter((s) => s.dir === FLIP[dir]).map(gapOf), SNAP) ?? nearest(raw, [std], SNAP) ?? grid(raw);
  gap = Math.max(q.minGap, gap);

  const off = vert ? q.x : q.y;
  const row = new Map<ID, number>();
  const core = sibs.some((s) => s.want === null && s.dir === dir && Math.abs(gapOf(s) - gap) <= LINE_TOL);
  const line = core ? [] : manual.filter((s) => s.dir === dir && Math.abs(s.want! - gap) <= LINE_TOL);
  if (line.length) {
    // ряд: соседи остаются, где стоят сейчас; почти по центру — весь ряд симметрично оси
    const all = [off, ...line.map((s) => s[cross])];
    const mid = (Math.min(...all) + Math.max(...all)) / 2;
    const shift = Math.abs(mid) <= CENTER ? mid : 0;
    for (const s of line) row.set(s.id, s[cross] - shift);
    if (shift || !mid) return { dir, gap, off: off - shift, row };
  }

  // поперёк: ось родителя → зеркало → центры сестёр → края → равный шаг → сетка
  if (!core && !line.length && Math.abs(off) <= SNAP_AXIS) return { dir, gap, off: 0, row };
  const same = manual.filter((s) => s.dir === dir);
  const at = same.map((s) => s[cross]).sort((a, b) => a - b);
  const steps = at.slice(1).flatMap((b, i) => [2 * b - at[i], 2 * at[i] - b]);
  const edges = manual.flatMap((s) => [s[cross] + (item[cl] - s[cl]) / 2, s[cross] - (item[cl] - s[cl]) / 2]);
  const snapped =
    nearest(off, manual.filter((s) => s.dir === FLIP[dir]).map((s) => s[cross]), SNAP) ??
    nearest(off, at.map((v) => -v), SNAP) ??
    nearest(off, sibs.map((s) => s[cross]), SNAP * 0.7) ??
    nearest(off, edges, SNAP * 0.7) ??
    nearest(off, steps, SNAP * 0.7) ??
    grid(off);
  return { dir, gap, off: snapped, row };
}
