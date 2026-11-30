/**
 * Полусвободная раскладка: дерево, в котором есть ветки, поставленные вручную (topic.pos).
 * Автоматические ветки раскладываются по тем же правилам, что и в layout.ts; ручные встают на свои места.
 * Считается снизу вверх: поддерево — жёсткий набор блоков, поэтому внутри одного дерева темы никогда
 * не накладываются. Двигается то, что поставлено вручную; автоматические соседи расступаются,
 * только если иначе ветки столкнулись бы.
 */
import type { ID, StructureType, Topic, TopicPos } from '../types';
import type { LNode } from './layout';
import { LINE_TOL, MIN_GAP, arrangeLine, clearShift, collides, isSideways, mirrorPos, readPos, type Dir, type LineItem, type Rect } from './tidy';

/** Как растёт ветка: m — в обе стороны (центр карты), h — вбок, v — рядом вверх/вниз, i — списком с отступом */
export type Grow = 'm' | 'h' | 'v' | 'i';

/** Структуры, где ветку можно поставить по-своему (остальные — строгие схемы) */
export function isFreeStructure(s: StructureType): boolean {
  return s === 'map' || s === 'logic-right' || s === 'logic-left' || s === 'org' || s === 'tree';
}

/** Обычный зазор между темой и её ветками: сбоку и сверху/снизу */
export const gapSide = (depth: number, sp: number) => (depth === 0 ? 64 : 34) * sp;
export const gapDown = (depth: number, sp: number) => (depth === 0 ? 56 : 40) * sp;

/**
 * Место темы, которое учитывает раскладка. У основной темы карты сторона (side) пишется вместе с местом:
 * разошлись — сторону сменили в старой версии приложения, место уже неверно.
 */
export function topicPos(t: Topic, mapMain: boolean): TopicPos | null {
  if (t.pos === undefined) return null;
  const p = readPos(t.pos);
  return p && mapMain && t.side && isSideways(p.dir) && p.dir !== t.side ? null : p;
}

/** Система координат родителя: куда он растёт, туда и «вправо» / «вниз» */
export const frameX = (grow: Grow, side: 1 | -1): 1 | -1 => (grow === 'h' ? side : 1);
export const frameY = (grow: Grow, vdir: 1 | -1): 1 | -1 => (grow === 'v' || grow === 'i' ? vdir : 1);

export interface FreeOptions {
  structure: StructureType;
  sp: number;
  kids(n: LNode): LNode[];
  hGap(n: LNode): number;
  vGap(n: LNode): number;
  indent: number;
  iGap: number;
  /** стороны основных тем «Интеллект-карты» */
  sides: Map<ID, 'left' | 'right'> | null;
}

interface Box {
  /** центр темы относительно центра родителя */
  rx: number;
  ry: number;
  /** сколько тема с автоматическими потомками занимает от своего центра */
  l: number;
  r: number;
  t: number;
  b: number;
  /** внутри есть ветки, поставленные вручную */
  loose: boolean;
}

const EPS = 0.01;

/** Разложить дерево: центр корня — в (cx, cy) */
export function layoutFree(root: LNode, cx: number, cy: number, o: FreeOptions): void {
  const { sp, kids, indent, iGap } = o;
  /** наименьший зазор между чужими блоками */
  const m = 8 * sp;
  const org = o.structure === 'org';
  const boxes = new Map<LNode, Box>();

  /** Все темы поддерева; (x, y) — центр темы n */
  const rects = (n: LNode, x: number, y: number, out: Rect[] = []): Rect[] => {
    out.push({ x: x - n.w / 2, y: y - n.h / 2, w: n.w, h: n.h });
    for (const c of kids(n)) {
      const b = boxes.get(c)!;
      rects(c, x + b.rx, y + b.ry, out);
    }
    return out;
  };
  const at = (c: LNode): Rect[] => {
    const b = boxes.get(c)!;
    return rects(c, b.rx, b.ry);
  };

  /** Столбец (ax = x) или ряд (ax = y) автоматических веток с одной стороны темы */
  const stack = (n: LNode, cs: LNode[], ax: 'x' | 'y', sg: 1 | -1, gap: number, sib: number, obs: Rect[], obsLoose: boolean) => {
    if (!cs.length) return;
    const near = (ax === 'x' ? n.w : n.h) / 2 + gap;
    const loose = cs.some((c) => boxes.get(c)!.loose);
    /** насколько ветка отодвинута наружу: её ручные потомки тянутся обратно к родителю */
    const extra = new Map<LNode, number>();
    for (let round = 0; ; round++) {
      let cur = 0;
      const all: Rect[] = [];
      const freeOnes: Rect[] = [];
      cs.forEach((c, i) => {
        const b = boxes.get(c)!;
        const main = sg * (near + (ax === 'x' ? c.w : c.h) / 2 + (extra.get(c) ?? 0));
        let cross = cur + (ax === 'x' ? b.t : b.l);
        const put = () => {
          if (ax === 'x') [b.rx, b.ry] = [main, cross];
          else [b.rx, b.ry] = [cross, main];
        };
        put();
        const prev = b.loose ? all : freeOnes;
        if (prev.length) {
          cross += clearShift(at(c), prev, ax === 'x' ? 'y' : 'x', 1, sib);
          put();
        }
        cur = cross + (ax === 'x' ? b.b : b.r) + sib;
        if (loose && i < cs.length - 1) {
          const rs = at(c);
          for (const q of rs) all.push(q);
          if (b.loose) for (const q of rs) freeOnes.push(q);
        }
      });
      const half = (cur - sib) / 2;
      for (const c of cs) {
        if (ax === 'x') boxes.get(c)!.ry -= half;
        else boxes.get(c)!.rx -= half;
      }
      if ((!loose && !obsLoose) || round > 3) return;
      let moved = false;
      for (const c of cs) {
        if (!boxes.get(c)!.loose && !obsLoose) continue;
        const rs = at(c);
        let s = clearShift(rs, obs, ax, sg, m);
        if (round === 3) {
          // не сошлось за несколько попыток — целиком за всеми препятствиями: там точно свободно
          let far = -Infinity;
          let edge = Infinity;
          for (const q of obs) far = Math.max(far, sg > 0 ? q[ax] + (ax === 'x' ? q.w : q.h) : -q[ax]);
          for (const q of rs) edge = Math.min(edge, sg > 0 ? q[ax] : -q[ax] - (ax === 'x' ? q.w : q.h));
          s = Math.max(0, far + m - edge);
        }
        if (s > EPS) {
          extra.set(c, (extra.get(c) ?? 0) + s);
          moved = true;
        }
      }
      if (!moved) return;
    }
  };

  /** Список с отступом над (vd = −1) или под темой; порядок чтения — всегда сверху вниз */
  const stackIndent = (n: LNode, cs: LNode[], vd: 1 | -1) => {
    const loose = cs.some((c) => boxes.get(c)!.loose);
    const obs = [{ x: -n.w / 2, y: -n.h / 2, w: n.w, h: n.h }];
    let cur = n.h / 2 + iGap;
    for (const c of vd > 0 ? cs : [...cs].reverse()) {
      const b = boxes.get(c)!;
      b.rx = -n.w / 2 + indent + c.w / 2;
      b.ry = vd * (cur + (vd > 0 ? b.t : b.b));
      if (loose) {
        const s = clearShift(at(c), obs, 'y', vd, m);
        b.ry += vd * s;
        cur += s;
        rects(c, b.rx, b.ry, obs);
      }
      cur += b.t + b.b + iGap;
    }
  };

  /** Ветки, поставленные вручную: ряд за рядом от темы наружу */
  const placeManual = (n: LNode, list: { c: LNode; p: TopicPos }[], auto: Partial<Record<Dir, LNode[]>>, obs: Rect[]) => {
    for (const dir of ['right', 'left', 'down', 'up'] as const) {
      const items = list.filter((x) => x.p.dir === dir).sort((a, b) => a.p.gap - b.p.gap);
      const side = isSideways(dir);
      const ax = side ? 'x' : 'y';
      const cr = side ? 'y' : 'x';
      const sg = dir === 'right' || dir === 'down' ? 1 : -1;
      const group = auto[dir];
      const std = side ? o.hGap(n) : gapDown(n.depth, sp);
      const sep = Math.max(m, side ? o.vGap(n) : 18 * sp);
      /** зазор до чужих блоков (не больше промежутка в ряду, иначе ряд сдвигался бы сам от себя) */
      const pad = Math.min(sep, 12 * sp);
      for (let i = 0; i < items.length; ) {
        const base = items[i].p.gap;
        let j = i;
        while (j < items.length && items[j].p.gap - base <= LINE_TOL) j++;
        const line = items.slice(i, j).sort((a, b) => a.p.off - b.p.off);
        i = j;
        const gap = Math.max(MIN_GAP, base) * sp;
        const put = (c: LNode, off: number) => {
          const b = boxes.get(c)!;
          const main = sg * ((side ? n.w + c.w : n.h + c.h) / 2 + gap);
          if (side) [b.rx, b.ry] = [main, off];
          else [b.rx, b.ry] = [off, main];
        };
        const item = ({ c, p }: { c: LNode; p: TopicPos }): LineItem => {
          const b = boxes.get(c)!;
          return { off: p.off * sp, lo: side ? b.t : b.l, hi: side ? b.b : b.r };
        };
        let core: { lo: number; hi: number } | undefined;
        if (group?.length && Math.abs(std - gap) <= LINE_TOL * sp) {
          core = { lo: Infinity, hi: -Infinity };
          for (const c of group) {
            const b = boxes.get(c)!;
            core.lo = Math.min(core.lo, side ? b.ry - b.t : b.rx - b.l);
            core.hi = Math.max(core.hi, side ? b.ry + b.b : b.rx + b.r);
          }
        }
        const place = (its: LineItem[]) => arrangeLine(its, sep, core).forEach((off, k) => put(line[k].c, off));
        place(line.map(item));
        const solid = !core && line.length > 1;
        if (solid && line.some(({ c }) => boxes.get(c)!.loose)) {
          // ручные потомки соседей столкнулись — раздвинуть ряд по полной ширине веток
          const sets = line.map(({ c }) => at(c));
          if (sets.some((s, k) => k > 0 && sets.slice(0, k).some((q) => collides(s, q, m))))
            place(
              line.map((x, k) => {
                const b = boxes.get(x.c)!;
                const mid = side ? b.ry : b.rx;
                const size = side ? 'h' : 'w';
                return {
                  off: x.p.off * sp,
                  lo: mid - Math.min(...sets[k].map((q) => q[cr])),
                  hi: Math.max(...sets[k].map((q) => q[cr] + q[size])) - mid,
                };
              }),
            );
        }
        // ряд двигается целиком и только наружу (остаётся ровным); одиночная ветка — куда ближе:
        // наружу или вдоль, прочь от оси
        const units = solid ? [line] : line.map((x) => [x]).sort((a, b) => Math.abs(a[0].p.off) - Math.abs(b[0].p.off));
        for (const unit of units) {
          const mover = unit.flatMap(({ c }) => at(c));
          const out = clearShift(mover, obs, ax, sg, pad);
          let dx = side ? sg * out : 0;
          let dy = side ? 0 : sg * out;
          if (out > EPS && unit.length === 1) {
            const b = boxes.get(unit[0].c)!;
            const off = side ? b.ry : b.rx;
            if (Math.abs(off) > EPS) {
              const away = off > 0 ? 1 : -1;
              const s = clearShift(mover, obs, cr, away, pad);
              if (s < out) [dx, dy] = side ? [0, away * s] : [away * s, 0];
            }
          }
          for (const { c } of unit) {
            const b = boxes.get(c)!;
            b.rx += dx;
            b.ry += dy;
          }
          for (const q of mover) obs.push(dx || dy ? { ...q, x: q.x + dx, y: q.y + dy } : q);
        }
      }
    }
  };

  const place = (n: LNode, grow: Grow, side: 1 | -1, vdir: 1 | -1): Box => {
    n.grow = grow;
    n.side = side;
    n.vdir = vdir;
    const box: Box = { rx: 0, ry: 0, l: n.w / 2, r: n.w / 2, t: n.h / 2, b: n.h / 2, loose: false };
    boxes.set(n, box);
    const all = kids(n);
    if (!all.length) return box;

    const auto: LNode[] = [];
    const manual: { c: LNode; p: TopicPos }[] = [];
    for (const c of all) {
      const p = topicPos(c.topic, grow === 'm');
      if (p) manual.push({ c, p: mirrorPos(p, frameX(grow, side), frameY(grow, vdir)) });
      else auto.push(c);
    }

    // автоматические
    const groups: Partial<Record<Dir, LNode[]>> = {};
    const self: Rect = { x: -n.w / 2, y: -n.h / 2, w: n.w, h: n.h };
    const child: Grow = grow === 'm' ? 'h' : grow === 'v' && !org ? 'i' : grow;
    for (const c of auto) {
      const s = grow === 'm' ? (o.sides?.get(c.id) === 'left' ? -1 : 1) : side;
      c.att = grow === 'm' ? 'h' : grow;
      c.ad = c.att === 'h' ? s : vdir;
      place(c, child, s, grow === 'i' ? 1 : vdir);
      if (grow !== 'i') (groups[c.att === 'h' ? (s > 0 ? 'right' : 'left') : vdir > 0 ? 'down' : 'up'] ??= []).push(c);
    }
    if (grow === 'm' || grow === 'h') {
      const right = groups.right ?? [];
      const left = groups.left ?? [];
      stack(n, right, 'x', 1, o.hGap(n), o.vGap(n), [self], false);
      const rightLoose = right.some((c) => boxes.get(c)!.loose);
      const obs = [self];
      if (left.length && (rightLoose || left.some((c) => boxes.get(c)!.loose))) for (const c of right) for (const q of at(c)) obs.push(q);
      stack(n, left, 'x', -1, o.hGap(n), o.vGap(n), obs, rightLoose);
    } else if (grow === 'v') {
      // ряд списков — шире промежуток (как в структуре «Дерево»)
      stack(n, auto, 'y', vdir, gapDown(n.depth, sp), org ? 18 * sp : (n.depth === 0 ? 36 : 24) * sp, [self], false);
    } else stackIndent(n, auto, vdir);
    for (const c of auto) {
      const b = boxes.get(c)!;
      box.l = Math.max(box.l, b.l - b.rx);
      box.r = Math.max(box.r, b.rx + b.r);
      box.t = Math.max(box.t, b.t - b.ry);
      box.b = Math.max(box.b, b.ry + b.b);
      box.loose ||= b.loose;
    }

    // поставленные вручную
    if (manual.length) {
      box.loose = true;
      for (const { c, p } of manual) {
        const s = p.dir === 'left' || p.dir === 'up' ? -1 : 1;
        c.manual = true;
        c.att = isSideways(p.dir) ? 'h' : 'v';
        c.ad = s;
        if (c.att === 'h') place(c, 'h', s, 1);
        else place(c, 'v', 1, s);
      }
      const obs = [self];
      for (const c of auto) for (const q of at(c)) obs.push(q);
      placeManual(n, manual, groups, obs);
    }
    return box;
  };

  const assign = (n: LNode, x: number, y: number) => {
    n.x = x - n.w / 2;
    n.y = y - n.h / 2;
    for (const c of kids(n)) {
      const b = boxes.get(c)!;
      assign(c, x + b.rx, y + b.ry);
    }
  };

  const side = o.structure === 'logic-left' ? -1 : 1;
  place(root, org || o.structure === 'tree' ? 'v' : o.structure === 'map' ? 'm' : 'h', side, 1);
  assign(root, cx, cy);
}
