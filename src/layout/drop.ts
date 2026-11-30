/**
 * Полусвободный режим карты: куда встанет ветка, которую отпустили на пустом месте, и правка листа.
 * Предпросмотр при перетаскивании и сама правка идут через applyDrop — призрак показывает ровно то, что будет.
 */
import type { ID, Sheet, Topic, TopicPos } from '../types';
import { findInSheet, sheetRoots, walk } from '../utils/tree';
import { layoutSheet, mapSides, nearestFree, subtreeBounds, type LayoutResult, type LNode } from './layout';
import { frameX, frameY, gapDown, gapSide, isFreeStructure, topicPos, type Grow } from './free';
import { LINE_TOL, MIN_GAP, mirrorPos, readPos, snapDrop, type Rect, type SnapSib } from './tidy';

export type DropPlan =
  /** в общий ряд: место среди автоматических веток (index — когда сама тема уже изъята) */
  | { kind: 'auto'; parentId: ID; index: number; side?: 'left' | 'right' }
  /** на выбранное место; соседи по ряду тоже получают новые места */
  | { kind: 'free'; parentId: ID; pos: Map<ID, TopicPos>; side?: 'left' | 'right' }
  /** утащили далеко от карты — станет плавающей темой */
  | { kind: 'detach'; x: number; y: number };

/** Ближе этого к краю столбца — ветка встаёт в столбец */
const NEAR = 28;
/** Насколько зазор может отличаться от обычного, чтобы ветка встала в столбец */
const SLOT = 60;
/** Отрыв в плавающую: так далеко от родителя и от любой другой темы */
const FAR_PARENT = 620;
const FAR_ANY = 260;

const cx = (r: Rect) => r.x + r.w / 2;
const cy = (r: Rect) => r.y + r.h / 2;
const dist = (a: Rect, b: Rect) =>
  Math.hypot(Math.max(0, b.x - a.x - a.w, a.x - b.x - b.w), Math.max(0, b.y - a.y - a.h, a.y - b.y - b.h));
const tenth = (v: number) => Math.round(v * 10) / 10 || 0;

/** Как растёт тема (в дереве без ручных веток — по структуре листа) */
export function growOf(lay: LayoutResult, sheet: Sheet, n: LNode): Grow {
  if (n.grow) return n.grow;
  const floating = lay.nodes.get(n.rootId)?.level === 'floating';
  if (sheet.structure === 'org') return 'v';
  if (sheet.structure === 'tree') return floating || n.depth === 0 ? 'v' : 'i';
  return sheet.structure === 'map' && !floating && n.depth === 0 ? 'm' : 'h';
}

/** Ветку «взяли»: раскладка остальной карты без неё — место выбирается среди того, что останется */
export function dragBase(sheet: Sheet, n: LNode, reuse?: LayoutResult): LayoutResult | null {
  if (!n.parentId || !isFreeStructure(sheet.structure)) return null;
  const next = copyBranch(sheet, n.parentId);
  const kids = findInSheet(next, n.parentId)?.topic.children;
  if (!kids) return null;
  if (n.parentId === sheet.root.id) freezeMainSides(next);
  kids.splice(kids.findIndex((c) => c.id === n.id), 1);
  return layoutSheet(next, reuse);
}

/**
 * Что будет, если отпустить тему n центром в точке (x, y) на пустом месте.
 * null — обычное поведение (плавающая тема или строгая структура). lay — раскладка без этой темы (dragBase);
 * focused — открыт фокус на ветке: отрыва нет, стороны корня вида не записываются.
 */
export function planDrop(lay: LayoutResult, sheet: Sheet, n: LNode, x: number, y: number, focused: boolean): DropPlan | null {
  const p = n.parentId ? lay.nodes.get(n.parentId) : undefined;
  if (!p || !isFreeStructure(sheet.structure)) return null;
  const at: Rect = { x: x - n.w / 2, y: y - n.h / 2, w: n.w, h: n.h };
  if (!focused && dist(at, p) > FAR_PARENT && lay.order.every((q) => dist(at, q) > FAR_ANY)) return { kind: 'detach', x, y };

  const sp = sheet.spacing ?? 1;
  const grow = growOf(lay, sheet, p);
  const main = p.id === sheet.root.id && sheet.structure === 'map';
  const kids = p.topic.children;
  const sibs = kids.flatMap((c) => {
    const s = lay.nodes.get(c.id);
    return s ? [s] : [];
  });
  const autos = sibs.filter((s) => !s.manual);
  const sideOf = (dir: 1 | -1) => (main && !focused ? (dir < 0 ? ('left' as const) : ('right' as const)) : undefined);

  /** Встать в столбец (ряд) автоматических веток: порядок — по положению */
  const slot = (list: LNode[], c: (r: Rect) => number, dir: 1 | -1): DropPlan => {
    const v = c(at);
    const next = list.find((s) => c(s) > v);
    const last = list[list.length - 1];
    const index = next ? kids.indexOf(next.topic) : last ? kids.indexOf(last.topic) + 1 : kids.length;
    return { kind: 'auto', parentId: p.id, index, side: sideOf(dir) };
  };
  const within = (list: LNode[], ax: 'x' | 'y', size: 'w' | 'h') => {
    const a = subtreeBounds(lay, list[0].id)!;
    const b = subtreeBounds(lay, list[list.length - 1].id)!;
    const v = at[ax] + at[size] / 2;
    const m = NEAR + at[size] / 2;
    return v >= Math.min(a[ax], list[0][ax]) - m && v <= b[ax] + b[size] + m;
  };

  if (grow === 'i') {
    // список с отступом
    const down = p.vdir > 0;
    const gap = down ? at.y - p.y - p.h : p.y - at.y - at.h;
    if (Math.abs(at.x - p.x - 28 * sp) <= 40 && (autos.length ? within(autos, 'y', 'h') : gap > -at.h / 2 && gap <= NEAR)) return slot(autos, cy, 1);
  } else {
    const side = grow !== 'v';
    const dirs: (1 | -1)[] = grow === 'm' ? [1, -1] : [side ? p.side : p.vdir];
    const std = side ? gapSide(p.depth, sp) : gapDown(p.depth, sp);
    for (const dir of dirs) {
      const list = grow === 'm' ? autos.filter((s) => s.side === dir) : autos;
      const gap = side ? dir * (x - cx(p)) - (p.w + n.w) / 2 : dir * (y - cy(p)) - (p.h + n.h) / 2;
      // над и под родителем ближе обычного — это уже «сверху» или «снизу», а не столбец
      const beside = side ? Math.abs(y - cy(p)) < (p.h + n.h) / 2 + 8 : Math.abs(x - cx(p)) < (p.w + n.w) / 2 + 8;
      if (gap < (beside ? -10 : std * 0.4) || gap > std + SLOT) continue;
      const ok = list.length ? within(list, side ? 'y' : 'x', side ? 'h' : 'w') : Math.abs(side ? y - cy(p) : x - cx(p)) <= NEAR;
      if (ok) return slot(list, side ? cy : cx, dir);
    }
  }

  const want = new Map<ID, TopicPos>();
  const list = sibs.map((s): SnapSib => {
    const pos = s.manual ? topicPos(s.topic, grow === 'm') : null;
    if (pos) want.set(s.id, pos);
    const att = s.att ?? (grow === 'm' ? 'h' : grow);
    const ad = s.ad ?? (att === 'h' ? s.side : 1);
    return {
      id: s.id, x: cx(s) - cx(p), y: cy(s) - cy(p), w: s.w, h: s.h,
      dir: att === 'h' ? (ad < 0 ? 'left' : 'right') : ad < 0 ? 'up' : 'down',
      want: pos ? Math.max(MIN_GAP, pos.gap) * sp : null,
    };
  });
  const snap = snapDrop({
    parent: p, item: n, x: x - cx(p), y: y - cy(p), sibs: list,
    std: { x: gapSide(p.depth, sp), y: gapDown(p.depth, sp) },
    minGap: MIN_GAP * sp,
    vertical: grow === 'v' || grow === 'i',
  });
  // в фокусе на ветке «слева» и «справа» — только вид: в полной карте ветка растёт в одну сторону
  if (focused && grow === 'm' && snap.dir === 'left') return slot(autos.filter((s) => s.side < 0), cy, -1);
  const fx = frameX(grow, p.side);
  const fy = frameY(grow, p.vdir);
  const save = (pos: TopicPos): TopicPos => mirrorPos({ dir: pos.dir, gap: tenth(pos.gap), off: tenth(pos.off) }, fx, fy);
  const pos = new Map<ID, TopicPos>([[n.id, save({ dir: snap.dir, gap: snap.gap / sp, off: snap.off / sp })]]);
  for (const [sid, off] of snap.row) pos.set(sid, save({ dir: snap.dir, gap: want.get(sid)!.gap, off: off / sp }));
  return {
    kind: 'free', parentId: p.id, pos,
    side: snap.dir === 'left' ? sideOf(-1) : snap.dir === 'right' ? sideOf(1) : undefined,
  };
}

/** Зафиксировать текущие стороны основных тем, чтобы при ручном выборе стороны остальные не «перескакивали» */
export function freezeMainSides(s: Sheet) {
  if (s.structure !== 'map') return;
  const m = mapSides(s.root);
  for (const c of s.root.children) if (!c.side) c.side = m.get(c.id);
}

/** Правка листа по плану (кроме отрыва в плавающую — это делает detach) */
export function applyDrop(sh: Sheet, id: ID, plan: DropPlan): void {
  const f = findInSheet(sh, id);
  if (plan.kind === 'detach' || !f?.parent || f.parent.id !== plan.parentId) return;
  const kids = f.parent.children;
  const main = f.parent.id === sh.root.id && sh.structure === 'map';
  // остальные основные темы остаются на своих сторонах
  if (main && (plan.side || plan.kind === 'free')) freezeMainSides(sh);
  if (plan.kind === 'auto') {
    leaveLine(kids, id);
    kids.splice(f.index, 1);
    delete f.topic.pos;
    kids.splice(Math.max(0, Math.min(plan.index, kids.length)), 0, f.topic);
  } else {
    // ушла в другой ряд — прежний снова симметричен
    const old = readPos(f.topic.pos);
    const next = plan.pos.get(id);
    if (old && next && (old.dir !== next.dir || Math.abs(old.gap - next.gap) > LINE_TOL)) leaveLine(kids, id);
    for (const c of kids) {
      const p = plan.pos.get(c.id);
      if (p) c.pos = { ...p };
    }
  }
  if (main && plan.side) f.topic.side = plan.side;
}

/** Копия листа: новые объекты — только путь до родителя и его ветки (большая карта не копируется целиком) */
function copyBranch(sheet: Sheet, parentId: ID): Sheet {
  const copy = (t: Topic): Topic | null => {
    if (t.id === parentId) return { ...t, children: t.children.map((c) => ({ ...c })) };
    for (let i = 0; i < t.children.length; i++) {
      const c = copy(t.children[i]);
      if (c) return { ...t, children: t.children.map((x, k) => (k === i ? c : x)) };
    }
    return null;
  };
  const root = copy(sheet.root);
  return root ? { ...sheet, root } : { ...sheet, floating: sheet.floating.map((fl) => ({ ...fl, ...copy(fl) })) };
}

/** Лист после броска — для предпросмотра (сам лист не меняется) */
export function previewDrop(sheet: Sheet, id: ID, plan: DropPlan): Sheet {
  if (plan.kind === 'detach') return sheet;
  const next = copyBranch(sheet, plan.parentId);
  applyDrop(next, id, plan);
  return next;
}

/** План ничего не меняет (тему отпустили там же) */
export function isNoop(sheet: Sheet, id: ID, plan: DropPlan): boolean {
  if (plan.kind === 'detach') return false;
  const before = findInSheet(sheet, id);
  const after = findInSheet(previewDrop(sheet, id, plan), id);
  if (!before?.parent || !after?.parent) return true;
  const key = (t: Topic) => JSON.stringify(t.children.map((c) => [c.id, c.pos ?? null]));
  const side = before.parent.id === sheet.root.id && plan.side ? mapSides(sheet.root).get(id) === plan.side : true;
  return side && key(before.parent) === key(after.parent);
}

/** Куда поставить ветку, отсоединённую через меню: ближайшее к ней свободное место */
export function detachSpot(sheet: Sheet, n: LNode): { x: number; y: number } {
  const at = { x: cx(n), y: cy(n) };
  if (!n.parentId) return at;
  const next = copyBranch(sheet, n.parentId);
  const kids = findInSheet(next, n.parentId)?.topic.children;
  const i = kids?.findIndex((c) => c.id === n.id) ?? -1;
  if (!kids || i < 0) return at;
  const [topic] = kids.splice(i, 1);
  next.floating = [...next.floating, { ...topic, ...at }];
  const lay = layoutSheet(next);
  const list = lay.order;
  // раскладка могла уже отодвинуть её от веток, поставленных вручную, — считаем оттуда
  const now = lay.nodes.get(n.id)!;
  const [dx, dy] = nearestFree(list.filter((q) => q.rootId === n.id), list.filter((q) => q.rootId !== n.id), 30 * (sheet.spacing ?? 1));
  return { x: cx(now) + dx, y: cy(now) + dy };
}

// ---------- ряды: добавили соседа, убрали ветку ----------

/** Ветки одного ряда (та же сторона и зазор) по порядку */
function lineOf(kids: readonly Topic[], own: TopicPos): { t: Topic; p: TopicPos }[] {
  return kids
    .flatMap((t) => {
      const p = readPos(t.pos);
      return p && p.dir === own.dir && Math.abs(p.gap - own.gap) <= LINE_TOL ? [{ t, p }] : [];
    })
    .sort((a, b) => a.p.off - b.p.off);
}

const middle = (line: { p: TopicPos }[]) => (line.length ? (line[0].p.off + line[line.length - 1].p.off) / 2 : 0);

function center(line: { t: Topic; p: TopicPos }[]) {
  const mid = middle(line);
  if (mid) for (const x of line) x.t.pos = { ...x.p, off: tenth(x.p.off - mid) };
}

/** Ветка id уходит из ряда, стоявшего по оси, — остальные снова встают симметрично (вызывать до изъятия) */
export function leaveLine(kids: readonly Topic[], id: ID): void {
  const own = readPos(kids.find((c) => c.id === id)?.pos);
  if (!own) return;
  const line = lineOf(kids, own);
  if (line.length > 1 && Math.abs(middle(line)) <= 1) center(line.filter((x) => x.t.id !== id));
}

/** Новая тема рядом с веткой, поставленной вручную, — в тот же ряд (next ещё не среди kids) */
export function joinLine(kids: readonly Topic[], ref: Topic, next: Topic, before: boolean): void {
  const own = readPos(ref.pos);
  if (!own) return;
  const line = lineOf(kids, own);
  const i = line.findIndex((x) => x.t === ref);
  const near = line[i + (before ? -1 : 1)];
  const step = Math.min(80, near ? Math.abs(near.p.off - own.off) / 2 : 80);
  const p = { ...own, off: own.off + (before ? -step : step) };
  const even = Math.abs(middle(line)) <= 1;
  next.pos = p;
  if (even) center([...line, { t: next, p }].sort((a, b) => a.p.off - b.p.off));
}

/** Есть ли на листе (или в ветке from) места, выбранные вручную */
export function hasManual(sheet: Sheet, from?: ID | null): boolean {
  if (!isFreeStructure(sheet.structure)) return false;
  let found = false;
  for (const r of rootsOf(sheet, from))
    walk(r, (t, parent) => {
      if (found) return false;
      found = !!parent && !!topicPos(t, parent === sheet.root && sheet.structure === 'map');
    });
  return found;
}

const rootsOf = (sheet: Sheet, from?: ID | null): Topic[] => {
  if (!from) return sheetRoots(sheet);
  const top = findInSheet(sheet, from)?.topic;
  return top ? [top] : [];
};

/** Сбросить места на листе (или внутри ветки from): всё раскладывается автоматически */
export function clearManual(sheet: Sheet, from?: ID | null): void {
  for (const r of rootsOf(sheet, from))
    walk(r, (t) => {
      if (!from || t !== r) delete t.pos;
    });
}

// ---------- направляющие ----------

export interface Guide {
  kind: 'axis' | 'line' | 'mirror' | 'center';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/** По чему выровнялась ветка, поставленная вручную (по готовой раскладке) */
export function findGuides(lay: LayoutResult, id: ID): Guide[] {
  const n = lay.nodes.get(id);
  const p = n?.parentId ? lay.nodes.get(n.parentId) : undefined;
  if (!n?.manual || !p) return [];
  const up = n.att === 'v';
  const eq = (a: number, b: number) => Math.abs(a - b) < 0.6;
  /** поперёк направления и вдоль него */
  const across = up ? cx : cy;
  const along = up ? cy : cx;
  const near = (s: LNode) => (up ? (s.ad! > 0 ? s.y : s.y + s.h) : s.ad! > 0 ? s.x : s.x + s.w);
  const seg = (kind: Guide['kind'], fixed: number, from: number, to: number, alongLine: boolean): Guide =>
    // alongLine — линия идёт от родителя наружу, иначе — поперёк
    alongLine === up ? { kind, x1: fixed, y1: from, x2: fixed, y2: to } : { kind, x1: from, y1: fixed, x2: to, y2: fixed };
  const sibs = p.topic.children.flatMap((c) => {
    const s = c.id === id ? undefined : lay.nodes.get(c.id);
    return s ? [s] : [];
  });
  const out: Guide[] = [];
  const row = [n, ...sibs.filter((s) => s.att === n.att && s.ad === n.ad && eq(near(s), near(n)))].sort((a, b) => across(a) - across(b));
  const ends = [subtreeBounds(lay, row[0].id)!, subtreeBounds(lay, row[row.length - 1].id)!];
  const mid = up ? (ends[0].x + ends[1].x + ends[1].w) / 2 : (ends[0].y + ends[1].y + ends[1].h) / 2;
  const centered = eq(across(n), across(p)) || (row.length > 1 && eq(mid, across(p)));
  if (centered) out.push(seg('axis', across(p), along(p), n.ad! > 0 ? Math.max(along(n), along(p)) : Math.min(along(n), along(p)), true));
  if (row.length > 1) out.push(seg('line', near(n), across(row[0]), across(row[row.length - 1]), false));
  const twin = sibs.find((s) => s.att === n.att && s.ad !== n.ad && eq(across(s), across(n)));
  if (twin && !eq(across(n), across(p))) out.push(seg('mirror', across(n), along(twin), along(n), true));
  if (!centered && !twin) {
    const same = sibs.find((s) => eq(across(s), across(n)));
    if (same) out.push(seg('center', across(n), along(same), along(n), true));
  }
  return out;
}
