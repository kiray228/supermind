/** Полусвободная раскладка карты: места веток, автокоррекция, отсутствие наложений, правки */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import './fixtures/appHooks.ts';
import { FREE, makeSheet, makeTree, plainSheets, random, stubCanvas } from './fixtures/mapFixtures.ts';
import type { Sheet, Topic, TopicPos } from '../src/types.ts';
import type { LayoutResult, LNode } from '../src/layout/layout.ts';

stubCanvas();
const { layoutSheet, subtreeBounds } = await import('../src/layout/layout.ts');
const { arrangeLine, clearShift, collides, mirrorPos, readPos, snapDrop } = await import('../src/layout/tidy.ts');
const { applyDrop, detachSpot, dragBase, findGuides, hasManual, isNoop, planDrop, previewDrop } = await import('../src/layout/drop.ts');
const { navigateByPlace } = await import('../src/layout/nav.ts');
const { focusSheet } = await import('../src/editor/focus.ts');
const { findInSheet, walk } = await import('../src/utils/tree.ts');
const { useDoc, newDoc } = await import('../src/store/docStore.ts');
const { exportNative, parseNative } = await import('../src/io/index.ts');

const topic = (id: string, children: Topic[] = [], extra: Partial<Topic> = {}): Topic => ({ id, text: id, children, ...extra });
const at = (dir: TopicPos['dir'], gap: number, off: number) => ({ pos: { dir, gap, off } });
const cx = (n: LNode) => n.x + n.w / 2;
const cy = (n: LNode) => n.y + n.h / 2;
const N = (l: LayoutResult, id: string) => l.nodes.get(id)!;
const near = (a: number, b: number, msg?: string, eps = 0.5) => assert.ok(Math.abs(a - b) <= eps, `${msg ?? ''}: ${a} ≠ ${b}`);
/** все темы, накладывающиеся друг на друга */
function overlaps(l: LayoutResult): string[] {
  const out: string[] = [];
  const list = [...l.order].sort((a, b) => a.x - b.x);
  for (let i = 0; i < list.length; i++)
    for (let j = i + 1; j < list.length && list[j].x < list[i].x + list[i].w - 0.1; j++) {
      const [a, b] = [list[i], list[j]];
      if (a.y < b.y + b.h - 0.1 && b.y < a.y + a.h - 0.1) out.push(`${a.id}×${b.id}`);
    }
  return out;
}
/** план броска темы центром в точку (без точки — туда, где она стоит) */
function planAt(s: Sheet, id: string, x?: number, y?: number, focused = false) {
  const n = N(layoutSheet(s), id);
  const base = dragBase(s, n);
  return base && planDrop(base, s, n, x ?? cx(n), y ?? cy(n), focused);
}
/** то же — относительно центра родителя */
function planBy(s: Sheet, id: string, dx: number, dy: number, focused = false) {
  const l = layoutSheet(s);
  const p = N(l, N(l, id).parentId!);
  return planAt(s, id, cx(p) + dx, cy(p) + dy, focused);
}
/** бросить тему; лист меняется */
function drop(s: Sheet, id: string, dx: number, dy: number, focused = false) {
  const plan = planBy(s, id, dx, dy, focused);
  if (plan) applyDrop(s, id, plan);
  return plan;
}
/** обычная карта: шесть основных тем, по три с каждой стороны */
const sample = () =>
  makeSheet('map', topic('root', ['a', 'b', 'c', 'd', 'e', 'f'].map((x) => topic(x, [topic(x + '1'), topic(x + '2')]))));

describe('карты без ручных мест', () => {
  // снимок раскладки до появления полусвободного режима (версия 1.55)
  const SNAPSHOT: Record<string, string> = {
    'map-small': '5c2cd9ae332183b6',
    'map-big': '73a210057fea1cc0',
    'logic-right-small': 'f2217fdfc4daa8c0',
    'logic-right-big': 'b20333e72753caad',
    'logic-left-small': '458c26b188df49fe',
    'logic-left-big': '70217005353ec3c0',
    'org-small': '526f7566554c3cc1',
    'org-big': 'e8c6276f5909c05e',
    'tree-small': '8f0643242ceb7eee',
    'tree-big': '17d4d43a0663ffc8',
    'timeline-small': '1eb934d7c34edbd2',
    'timeline-big': 'bbda7cb8e8dfd080',
    'fishbone-small': '58cb117b785e5199',
    'fishbone-big': '6bd08693ad030984',
    'brace-small': 'e6b25f3510e5386f',
    'brace-big': 'db9718819ad0c840',
  };
  const sig = (l: LayoutResult) => createHash('sha1').update(JSON.stringify([l.order, l.edges, l.extras, l.bounds])).digest('hex').slice(0, 16);

  test('раскладываются байт в байт как раньше', () => {
    for (const { name, sheet } of plainSheets()) assert.equal(sig(layoutSheet(sheet)), SNAPSHOT[name], name);
  });

  test('неверные места не влияют на раскладку', () => {
    const bad: unknown[] = [null, 5, 'left', [], {}, { x: 1, y: 2 }, { dir: 'left' }, { dir: 'up', gap: NaN, off: 0 }, { dir: 'up', gap: 1, off: Infinity }, { dir: 'up', gap: 1e9, off: 0 }, { dir: 'сбоку', gap: 10, off: 10 }, { dir: 'up', gap: '5', off: 0 }];
    for (const v of bad) {
      assert.equal(readPos(v), null, JSON.stringify(v));
      const s = sample();
      const plain = layoutSheet(s).order.map((n) => [n.id, n.x, n.y]);
      (s.root.children[0] as { pos?: unknown }).pos = v;
      (s.root.children[1].children[0] as { pos?: unknown }).pos = v;
      assert.deepEqual(layoutSheet(s).order.map((n) => [n.id, n.x, n.y]), plain);
    }
    assert.deepEqual(readPos({ dir: 'up', gap: -5, off: 5000, лишнее: 1 }), { dir: 'up', gap: 0, off: 3000 });
  });

  test('строгие схемы не обращают внимания на места', () => {
    for (const st of ['timeline', 'fishbone', 'brace'] as const) {
      const s = { ...sample(), structure: st };
      const plain = JSON.stringify(layoutSheet(s).edges);
      s.root.children[0].pos = { dir: 'up', gap: 50, off: 0 };
      assert.equal(JSON.stringify(layoutSheet(s).edges), plain);
      assert.equal(hasManual(s), false);
      assert.equal(planAt(s, 'a', 0, -300), null);
    }
  });
});

describe('автоматические ветки', () => {
  test('стоят так, будто ручной ветки рядом нет (во всех структурах)', () => {
    for (const st of FREE)
      for (const seed of [1, 2, 3]) {
        const root = makeTree(60, seed);
        root.children.forEach((c, i) => (c.side = i % 2 ? 'left' : 'right'));
        const s = makeSheet(st, root);
        // лист далеко в стороне от всего: соседям незачем двигаться
        const p = root.children[root.children.length - 1];
        const leaf = topic('вручную', [], at('down', 2600, 2600));
        const plain = layoutSheet(s);
        p.children.push(leaf);
        const l = layoutSheet(s);
        assert.ok(N(l, 'вручную').manual);
        for (const n of plain.order) {
          near(N(l, n.id).x, n.x, `${st} ${n.id} x`, 1e-6);
          near(N(l, n.id).y, n.y, `${st} ${n.id} y`, 1e-6);
        }
        // и рёбра те же, что рисует обычная раскладка
        const key = (e: { from: string; to: string }) => e.from + e.to;
        const before = new Map(plain.edges.map((e) => [key(e), e.d.replace(/-?\d+(\.\d+)?/g, (v) => String(Math.round(+v)))]));
        for (const e of l.edges)
          if (e.to !== 'вручную') assert.equal(e.d.replace(/-?\d+(\.\d+)?/g, (v) => String(Math.round(+v))).length > 0 && before.has(key(e)), true);
      }
  });

  test('остаются по центру, когда одну ветку поставили вручную', () => {
    const s = sample();
    const before = layoutSheet(s);
    drop(s, 'a', 0, -160);
    const l = layoutSheet(s);
    assert.ok(N(l, 'a').manual);
    for (const x of ['d', 'e', 'f']) near(cy(N(l, x)), cy(N(before, x)), x + ' на месте');
    near(cy(N(l, 'b')) + cy(N(l, 'c')), 0, 'справа осталось по центру');
    assert.ok(N(l, 'b').side > 0 && N(l, 'c').side > 0, 'стороны не изменились');
  });

  test('расступаются, только если иначе столкнутся', () => {
    const s = makeSheet('logic-right', topic('root', [topic('a'), topic('b', [topic('b1')]), topic('c')]));
    const plain = layoutSheet(s);
    findInSheet(s, 'b1')!.topic.pos = { dir: 'up', gap: 26, off: 0 };
    const l = layoutSheet(s);
    assert.deepEqual(overlaps(l), []);
    assert.ok(cy(N(l, 'b1')) < N(l, 'b').y, 'над родителем');
    assert.ok(cy(N(l, 'b')) - cy(N(l, 'a')) > cy(N(plain, 'b')) - cy(N(plain, 'a')), 'верхняя соседка уступила место');
    near(cy(N(l, 'a')) + cy(N(l, 'c')), 0, 'столбец по центру', 1);
  });
});

describe('нет наложений', () => {
  const DIRS = ['left', 'right', 'up', 'down'] as const;
  const scatter = (s: Sheet, seed: number, share: number) => {
    const rnd = random(seed);
    for (const r of [s.root, ...s.floating])
      walk(r, (t, p) => {
        if (p && rnd() < share) t.pos = { dir: DIRS[Math.floor(rnd() * 4)], gap: rnd() * 220, off: (rnd() - 0.5) * 500 };
        if (p && rnd() < 0.05) t.collapsed = true;
      });
  };

  test('случайные места на любой глубине, плотность, структуры', () => {
    for (const st of FREE)
      for (let seed = 1; seed <= 14; seed++) {
        const s = makeSheet(st, makeTree(20 + seed * 5, seed), { spacing: [0.6, 1, 2][seed % 3] });
        if (seed % 2) s.root.children.forEach((c, i) => (c.side = i % 2 ? 'left' : 'right'));
        scatter(s, seed * 7, [0.08, 0.3, 0.8][seed % 3]);
        const l = layoutSheet(s);
        assert.deepEqual(overlaps(l), [], `${st} ${seed}`);
        assert.ok(l.order.every((n) => Number.isFinite(n.x) && Number.isFinite(n.y)));
        // раскладка не зависит от запуска
        assert.deepEqual(layoutSheet(s).order.map((n) => [n.x, n.y]), l.order.map((n) => [n.x, n.y]));
      }
  });

  test('правки поддерева: новые подтемы, сворачивание, длинный текст', () => {
    const s = sample();
    drop(s, 'a', 10, -160);
    drop(s, 'd', -5, 170);
    const a = findInSheet(s, 'a')!.topic;
    for (let i = 0; i < 8; i++) {
      a.children.push(topic('нов' + i, [topic('нов' + i + 'x'), topic('нов' + i + 'y')]));
      assert.deepEqual(overlaps(layoutSheet(s)), [], 'подтема ' + i);
      near(cx(N(layoutSheet(s), 'a')), 0, 'осталась на оси');
    }
    for (const id of ['b', 'root', 'a']) {
      findInSheet(s, id)!.topic.text = 'очень длинный текст темы '.repeat(5);
      assert.deepEqual(overlaps(layoutSheet(s)), [], id);
    }
    a.collapsed = true;
    const l = layoutSheet(s);
    assert.deepEqual(overlaps(l), []);
    assert.ok(N(l, 'a').toggle!.y < N(l, 'a').y, 'кнопка свёртки сверху — туда растёт ветка');
  });

  test('мелкая правка текста не перекидывает ветку', () => {
    const s = sample();
    drop(s, 'a', 0, -160);
    drop(s, 'b', 200, -165);
    let prev = layoutSheet(s);
    for (let i = 0; i < 25; i++) {
      findInSheet(s, 'b')!.topic.text += 'я';
      const l = layoutSheet(s);
      for (const n of l.order) {
        const was = N(prev, n.id);
        assert.ok(Math.hypot(cx(n) - cx(was), cy(n) - cy(was)) < 40, `${n.id}: ${cx(n) - cx(was)}, ${cy(n) - cy(was)}`);
      }
      prev = l;
    }
  });

  test('плавающая тема уступает место ветке, поставленной вручную', () => {
    const s = sample();
    s.floating.push({ ...topic('fl', [topic('fl1')]), x: 0, y: -160 });
    const before = layoutSheet(s);
    near(cy(N(before, 'fl')), -160);
    drop(s, 'a', 0, -150);
    assert.deepEqual(overlaps(layoutSheet(s)), []);
    const edges = layoutSheet(s).edges;
    assert.equal(edges.length, new Set(edges.map((e) => e.from + '>' + e.to)).size, 'рёбра не задвоились');
  });

  test('потомки плавающей темы — тоже полусвободно', () => {
    for (const st of FREE) {
      const s = makeSheet(st, topic('root', [topic('a')]), { floating: [{ ...topic('fl', [topic('x'), topic('y', [topic('y1')]), topic('z')]), x: 700, y: 600 }] });
      const plan = drop(s, 'y', 0, st === 'logic-left' || st === 'map' || st === 'logic-right' ? -140 : 260);
      assert.equal(plan?.kind, 'free', st);
      const l = layoutSheet(s);
      assert.ok(N(l, 'y').manual);
      near(cx(N(l, 'y')), cx(N(l, 'fl')), st);
      assert.deepEqual(overlaps(l), [], st);
    }
  });

  test('1500–2000 тем: быстро', () => {
    for (const st of FREE) {
      const s = makeSheet(st, makeTree(2000, 4));
      layoutSheet(s);
      let t0 = performance.now();
      layoutSheet(s);
      const plain = performance.now() - t0;
      scatter(s, 9, 0.02);
      layoutSheet(s);
      t0 = performance.now();
      const l = layoutSheet(s);
      const ms = performance.now() - t0;
      assert.deepEqual(overlaps(l), [], st);
      assert.ok(ms < 1500, `${st}: ${ms} мс (без мест — ${plain})`);
      if (process.env.BENCH) console.log(st, plain.toFixed(0), ms.toFixed(0));
    }
  });
});

describe('геометрия', () => {
  const r = (x: number, y: number, w = 10, h = 10) => ({ x, y, w, h });

  test('наименьший сдвиг до свободного места', () => {
    assert.equal(clearShift([r(0, 0)], [r(50, 0)], 'x', 1, 0), 0);
    assert.equal(clearShift([r(0, 0)], [r(5, 5)], 'x', 1, 0), 15);
    assert.equal(clearShift([r(0, 0)], [r(5, 5)], 'y', -1, 2), 7);
    // второй блок сразу за первым — не хватает места между ними
    assert.equal(clearShift([r(0, 0)], [r(5, 0), r(20, 0)], 'x', 1, 0), 30);
    // а здесь — помещается
    assert.equal(clearShift([r(0, 0)], [r(5, 0), r(26, 0)], 'x', 1, 0), 15);
    assert.equal(collides([r(0, 0)], [r(10, 0)], 0), false);
    assert.equal(collides([r(0, 0)], [r(10, 0)], 1), true);
  });

  test('ряд: симметрия, равные промежутки, минимальные сдвиги', () => {
    const it = (off: number, half = 50) => ({ off, lo: half, hi: half });
    assert.deepEqual(arrangeLine([it(30)], 10), [30]);
    assert.deepEqual(arrangeLine([it(-200), it(200)], 10), [-200, 200], 'свободно — как поставили');
    assert.deepEqual(arrangeLine([it(-10), it(10)], 10), [-55, 55], 'тесно — раздвинулись поровну');
    const row = arrangeLine([it(-150, 20), it(10, 80), it(150, 40)], 10);
    const g1 = row[1] - 80 - (row[0] + 20);
    const g2 = row[2] - 40 - (row[1] + 80);
    near(g1, g2, 'равные промежутки');
    near(row[0] - 20 + (row[2] + 40), 0, 'ряд по оси');
    // не по центру — каждая на своём месте
    assert.deepEqual(arrangeLine([it(100), it(300)], 10), [100, 300]);
    assert.deepEqual(arrangeLine([it(100), it(150)], 10), [70, 180]);
    // рядом с автоматическими: они неподвижны
    assert.deepEqual(arrangeLine([it(-120), it(-20), it(40)], 10, { lo: -60, hi: 60 }), [-230, -120, 120]);
  });

  test('зеркало места обратимо', () => {
    const p = { dir: 'left' as const, gap: 5, off: 7 };
    assert.deepEqual(mirrorPos(p, -1, 1), { dir: 'right', gap: 5, off: 7 });
    assert.deepEqual(mirrorPos(p, 1, -1), { dir: 'left', gap: 5, off: -7 });
    assert.deepEqual(mirrorPos(mirrorPos(p, -1, -1), -1, -1), p);
  });

  test('притяжение: ось, сетка, зеркало, ряд, наименьший зазор', () => {
    const q = { parent: { w: 120, h: 50 }, item: { w: 80, h: 30 }, sibs: [], std: { x: 64, y: 56 }, minGap: 26, vertical: false };
    const go = (x: number, y: number, sibs: Parameters<typeof snapDrop>[0]['sibs'] = []) => {
      const { row, ...p } = snapDrop({ ...q, x, y, sibs });
      return { ...p, row: Object.fromEntries(row) };
    };
    assert.deepEqual(go(20, -130), { dir: 'up', gap: 88, off: 0, row: {} });
    assert.deepEqual(go(-12, 100), { dir: 'down', gap: 56, off: 0, row: {} }, 'обычный зазор');
    assert.deepEqual(go(0, 42), { dir: 'down', gap: 26, off: 0, row: {} }, 'не ближе наименьшего');
    assert.deepEqual(go(-300, -101), { dir: 'left', gap: 200, off: -104, row: {} });
    const sib = (id: string, dir: TopicPos['dir'], x: number, y: number, want: number | null) => ({ id, dir, x, y, w: 80, h: 30, want });
    // зеркально ветке справа сверху
    assert.deepEqual(go(-296, -95, [sib('r', 'right', 300, -110, 200)]), { dir: 'left', gap: 200, off: -110, row: {} });
    // вторая сверху — ряд по центру
    assert.deepEqual(go(150, -125, [sib('u', 'up', 0, -120, 80)]), { dir: 'up', gap: 80, off: 75, row: { u: -75 } });
    // далеко вбок — ряд не сдвигается, но высота общая
    assert.deepEqual(go(500, -820, [sib('u', 'up', 0, -810, 770)]).row, { u: 0 });
    // равный шаг
    assert.equal(go(505, -820, [sib('u', 'up', 100, -810, 770), sib('v', 'up', 300, -810, 770)]).off, 500);
    // край в край с сестрой снизу (ширины разные)
    assert.equal(go(210, -250, [{ ...sib('d', 'down', 180, 250, 100), w: 150 }]).off, 215);
  });
});

describe('куда встаёт ветка', () => {
  test('сверху, снизу, сбоку, по диагонали — примерно туда, куда положили', () => {
    for (const st of FREE) {
      for (const [dx, dy] of [[0, -200], [10, 420], [-420, -230], [430, 260], [-480, 0], [60, -260]]) {
        const s = { ...sample(), structure: st };
        s.root.children.length = 3;
        const plan = drop(s, 'b', dx, dy);
        const l = layoutSheet(s);
        assert.deepEqual(overlaps(l), []);
        assert.equal(N(l, 'b').parentId, 'root', 'связана с родителем');
        if (plan?.kind !== 'free') continue;
        const d = Math.hypot(cx(N(l, 'b')) - dx, cy(N(l, 'b')) - dy);
        assert.ok(d < 130, `${st} ${dx},${dy} → ${cx(N(l, 'b'))},${cy(N(l, 'b'))}`);
      }
    }
    const s = sample();
    assert.equal(drop(s, 'b', 0, -200)?.kind, 'free');
    near(cx(N(layoutSheet(s), 'b')), 0, 'ровно над центром');
  });

  test('подтема: над, под и по другую сторону родителя', () => {
    for (const [dx, dy, dir] of [[0, -60, 'up'], [5, 70, 'down'], [-170, 0, 'left']] as const) {
      const s = sample();
      const plan = drop(s, 'b1', dx, dy);
      assert.equal(plan?.kind, 'free');
      assert.equal(findInSheet(s, 'b1')!.topic.pos!.dir, dir);
      const l = layoutSheet(s);
      assert.deepEqual(overlaps(l), []);
      if (dir !== 'left') near(cx(N(l, 'b1')), cx(N(l, 'b')), dir);
      else near(cy(N(l, 'b1')), cy(N(l, 'b')), dir);
    }
  });

  test('повторный бросок туда же ничего не меняет', () => {
    for (const st of FREE) {
      const s = { ...sample(), structure: st };
      for (const [id, dx, dy] of [['a', 20, -190], ['b', 160, -190], ['c', -380, -240], ['e1', 6, 90]] as const) drop(s, id, dx, dy);
      const l = layoutSheet(s);
      for (const n of l.order.filter((q) => q.manual)) {
        const plan = planAt(s, n.id)!;
        const l2 = layoutSheet(previewDrop(s, n.id, plan));
        for (const m of l.order) {
          near(cx(N(l2, m.id)), cx(m), `${st}: бросили ${n.id}, сдвинулась ${m.id} по x`, 4.5);
          near(cy(N(l2, m.id)), cy(m), `${st}: бросили ${n.id}, сдвинулась ${m.id} по y`, 4.5);
        }
      }
    }
  });

  test('несколько веток сверху — ровный симметричный ряд; ушла одна — ряд снова по центру', () => {
    const s = sample();
    drop(s, 'a', 0, -160);
    drop(s, 'b', 170, -150);
    drop(s, 'd', -260, -175);
    let l = layoutSheet(s);
    const row = ['d', 'a', 'b'].map((id) => ({ n: N(l, id), b: subtreeBounds(l, id)! }));
    for (const x of row) near(x.n.y + x.n.h, row[0].n.y + row[0].n.h, 'низ по одной линии');
    near(row[0].b.x + row[2].b.x + row[2].b.w, 0, 'ряд по оси', 1);
    near(row[1].b.x - row[0].b.x - row[0].b.w, row[2].b.x - row[1].b.x - row[1].b.w, 'равные промежутки', 1);
    assert.ok(findGuides(l, 'b').some((g) => g.kind === 'line'));
    assert.ok(findGuides(l, 'b').some((g) => g.kind === 'axis'));
    drop(s, 'd', 0, 190);
    l = layoutSheet(s);
    near(cx(N(l, 'a')) + cx(N(l, 'b')), 0, 'пара по центру', 1);
    near(cx(N(l, 'd')), 0, 'снизу по центру');
  });

  test('зеркальная симметрия слева и справа', () => {
    const s = makeSheet('map', topic('root', ['a', 'b', 'c', 'd'].map((x) => topic(x))));
    drop(s, 'a', 330, -200);
    drop(s, 'c', -322, -188);
    const l = layoutSheet(s);
    near(cy(N(l, 'a')), cy(N(l, 'c')), 'на одной высоте');
    near(cx(N(l, 'a')), -cx(N(l, 'c')), 'на одном расстоянии');
    assert.ok(findGuides(l, 'c').some((g) => g.kind === 'mirror'));
    assert.equal(findInSheet(s, 'c')!.topic.side, 'left', 'сторона — для старых версий и миниатюры');
  });

  test('рядом со столбцом — встаёт в столбец (перестановка и сторона), без места', () => {
    const s = sample();
    const l = layoutSheet(s);
    const plan = drop(s, 'a', cx(N(l, 'd')) + 10, (cy(N(l, 'd')) + cy(N(l, 'e'))) / 2);
    assert.equal(plan?.kind, 'auto');
    const a = findInSheet(s, 'a')!;
    assert.equal(a.topic.side, 'left');
    assert.equal(a.topic.pos, undefined);
    assert.deepEqual(s.root.children.map((c) => c.id), ['b', 'c', 'd', 'a', 'e', 'f']);
    assert.ok(N(layoutSheet(s), 'b').side > 0 && N(layoutSheet(s), 'c').side > 0);
    // вернули туда же — правки нет
    const l2 = layoutSheet(s);
    const again = planAt(s, 'a', cx(N(l2, 'a')) + 5, cy(N(l2, 'a')) + 3)!;
    assert.equal(isNoop(s, 'a', again), true);
  });

  test('далеко от карты — отрыв в плавающую; внутри фокуса — нет', () => {
    const s = sample();
    assert.equal(drop(s, 'a', 0, -900)?.kind, 'detach');
    assert.notEqual(drop(s, 'a', 0, -900, true)?.kind, 'detach');
    assert.equal(drop(s, 'b', 0, -400)?.kind, 'free');
  });

  test('«Отсоединить» из меню: ветка встаёт точно в найденное свободное место', () => {
    for (const st of FREE)
      for (let seed = 1; seed <= 12; seed++) {
        const rnd = random(seed * 31);
        const s = makeSheet(st, makeTree(30, seed));
        walk(s.root, (t) => {
          if (t !== s.root && rnd() < 0.15) t.pos = { dir: (['left', 'right', 'up', 'down'] as const)[Math.floor(rnd() * 4)], gap: 30 + rnd() * 200, off: (rnd() - 0.5) * 500 };
        });
        const l = layoutSheet(s);
        for (const n of l.order.filter((q) => q.parentId)) {
          const spot = detachSpot(s, n);
          const next = structuredClone(s);
          const f = findInSheet(next, n.id)!;
          f.parent!.children.splice(f.index, 1);
          delete f.topic.pos;
          next.floating.push({ ...f.topic, ...spot });
          const a = layoutSheet(next);
          near(cx(N(a, n.id)), spot.x, `${st} ${seed} ${n.id} x`);
          near(cy(N(a, n.id)), spot.y, `${st} ${seed} ${n.id} y`);
          assert.deepEqual(overlaps(a), [], `${st} ${seed} ${n.id}`);
        }
      }
  });

  test('предпросмотр не трогает лист и совпадает с правкой', () => {
    const s = sample();
    drop(s, 'a', 0, -160);
    const before = JSON.stringify(s);
    const plan = planAt(s, 'b', 150, -170)!;
    const ghost = layoutSheet(previewDrop(s, 'b', plan), layoutSheet(s));
    assert.deepEqual(ghost.order, layoutSheet(previewDrop(s, 'b', plan)).order, 'размеры из прошлой раскладки те же');
    assert.equal(JSON.stringify(s), before);
    applyDrop(s, 'b', plan);
    assert.deepEqual(layoutSheet(s).order.map((n) => [n.id, n.x, n.y]), ghost.order.map((n) => [n.id, n.x, n.y]));
  });
});

describe('направление роста и линии', () => {
  test('ветка сверху растёт вверх, снизу — вниз, слева — влево; линии — к нужным сторонам (все стили)', () => {
    for (const lineStyle of ['curve', 'straight', 'elbow', 'rounded-elbow', 'taper'] as const) {
      const s = { ...sample(), lineStyle };
      Object.assign(findInSheet(s, 'a')!.topic, at('up', 60, 0));
      Object.assign(findInSheet(s, 'b')!.topic, at('down', 60, 0));
      Object.assign(findInSheet(s, 'c')!.topic, at('left', 80, -300));
      findInSheet(s, 'a1')!.topic.children.push(topic('a11'), topic('a12'));
      const l = layoutSheet(s);
      assert.deepEqual(overlaps(l), []);
      assert.ok(N(l, 'a1').y + N(l, 'a1').h < N(l, 'a').y && N(l, 'a11').y + N(l, 'a11').h < N(l, 'a1').y);
      assert.ok(N(l, 'a11').y < N(l, 'a12').y, 'список читается сверху вниз');
      assert.ok(N(l, 'b1').y > N(l, 'b').y + N(l, 'b').h);
      assert.ok(N(l, 'c1').x + N(l, 'c1').w < N(l, 'c').x);
      assert.equal(l.edges.length, l.order.length - 1);
      for (const [to, x, y] of [
        ['a', cx(N(l, 'a')), N(l, 'a').y + N(l, 'a').h],
        ['a1', cx(N(l, 'a1')), N(l, 'a1').y + N(l, 'a1').h],
        ['b', cx(N(l, 'b')), N(l, 'b').y],
        ['c', N(l, 'c').x + N(l, 'c').w, cy(N(l, 'c'))],
      ] as const) {
        const d = l.edges.find((e) => e.to === to)!.d;
        const nums = d.match(/-?\d+(\.\d+)?/g)!.map(Number);
        const touches = nums.some((v) => Math.abs(v - x) < 2) && nums.some((v) => Math.abs(v - y) < 2);
        assert.ok(touches, `${lineStyle} ${to}: ${d}`);
      }
      assert.ok(N(l, 'a').toggle!.y < N(l, 'a').y);
      assert.ok(N(l, 'b').toggle!.y > N(l, 'b').y + N(l, 'b').h);
      assert.ok(N(l, 'c').toggle!.x < N(l, 'c').x);
    }
  });

  test('сменили сторону ветви — места внутри неё отразились', () => {
    const s = makeSheet('map', topic('root', [topic('a', [topic('a1', [], at('right', 120, -60)), topic('a2')], { side: 'right' }), topic('b', [], { side: 'left' })]));
    const r = layoutSheet(s);
    findInSheet(s, 'a')!.topic.side = 'left';
    const l = layoutSheet(s);
    near(cx(N(r, 'a1')) - cx(N(r, 'a')), cx(N(l, 'a')) - cx(N(l, 'a1')));
    near(cy(N(r, 'a1')) - cy(N(r, 'a')), cy(N(l, 'a1')) - cy(N(l, 'a')));
  });

  test('сторону сменили в старой версии — место не учитывается', () => {
    const s = sample();
    Object.assign(s.root.children[0], at('left', 200, -200), { side: 'right' });
    assert.equal(hasManual(s), false);
    assert.ok(N(layoutSheet(s), 'a').side > 0);
  });

  test('стрелки ведут туда, где темы стоят на экране', () => {
    const s = sample();
    drop(s, 'a', 0, -160);
    drop(s, 'd', 0, 180);
    const l = layoutSheet(s);
    const go = (id: string, dir: 'up' | 'down' | 'left' | 'right') => navigateByPlace(l, id, dir);
    assert.equal(go('root', 'up'), 'a');
    assert.equal(go('root', 'down'), 'd');
    assert.equal(go('a', 'down'), 'root');
    assert.equal(go('d', 'up'), 'root');
    assert.ok(['a1', 'a2'].includes(go('a', 'up')!));
    assert.equal(go('a1', 'down'), 'a');
    assert.equal(go('a1', 'right'), 'a2');
    assert.equal(N(l, go('root', 'right')!).side, 1);
    assert.equal(go('b', 'left'), 'root');
    assert.equal(go('b', 'down'), 'c');
    assert.equal(go('e', 'right'), 'root');
  });

  test('кнопка свёртки не перескакивает, когда ветку сворачивают', () => {
    for (const dir of ['up', 'down', 'left', 'right'] as const)
      for (const id of ['a', 'f']) {
        const s = sample();
        const t = findInSheet(s, id)!.topic;
        t.children.forEach((c, i) => (c.pos = { dir, gap: 60, off: i * 200 }));
        const open = N(layoutSheet(s), id);
        t.collapsed = true;
        const shut = N(layoutSheet(s), id);
        near(shut.toggle!.x - shut.x, open.toggle!.x - open.x, `${dir} ${id}`);
        near(shut.toggle!.y - shut.y, open.toggle!.y - open.y, `${dir} ${id}`);
      }
  });

  test('фокус на ветке: место корня вида не учитывается, места внутри — да', () => {
    const s = sample();
    drop(s, 'a', 0, -160);
    drop(s, 'a1', 0, 90);
    const v = focusSheet(s, 'a')!;
    assert.equal(v.root.pos, undefined);
    assert.ok(findInSheet(s, 'a')!.topic.pos);
    const l = layoutSheet(v);
    near(cx(N(l, 'a')), 0);
    near(cy(N(l, 'a')), 0);
    assert.deepEqual(overlaps(l), []);
    // «слева» в фокусе — только вид, место не пишется
    const plan = planAt(v, 'a2', -400, 0, true)!;
    assert.equal(plan.kind, 'auto');
  });
});

describe('правки карты', () => {
  const S = () => useDoc.getState();
  const open = () => {
    S().open({ ...newDoc('К'), ...{} });
    S().mutate((s) => {
      s.root = sample().root;
    });
    return S().sheet()!;
  };
  const pos = (id: string) => findInSheet(S().sheet()!, id)!.topic.pos;
  const put = (id: string, dx: number, dy: number) => {
    S().place(id, planBy(S().sheet()!, id, dx, dy)!);
  };

  test('поставить, отменить, вернуть на место, выровнять карту', () => {
    open();
    const steps = S().past.length;
    put('a', 0, -160);
    assert.equal(pos('a')?.dir, 'up');
    assert.equal(S().past.length, steps + 1, 'один шаг отмены');
    S().undo();
    assert.equal(pos('a'), undefined);
    S().redo();
    put('b1', 0, -60);
    S().resetPos(['a']);
    assert.equal(pos('a'), undefined);
    assert.ok(pos('b1'));
    S().undo();
    S().tidyMap();
    assert.equal(hasManual(S().sheet()!), false);
    S().undo();
    assert.ok(pos('a') && pos('b1'));
    // в фокусе — только внутри ветки
    S().setFocus('b');
    S().tidyMap();
    assert.ok(pos('a') && !pos('b1'));
    S().setFocus(null);
  });

  test('стрелки в обычном дереве работают как раньше, даже если место есть в свёрнутой или плавающей ветке', () => {
    for (const where of ['свёрнутая', 'плавающая']) {
      open();
      S().mutate((s) => {
        const hidden = topic('h', [topic('h1', [topic('h2', [], at('up', 60, 0))], { collapsed: true })]);
        if (where === 'плавающая') s.floating.push({ ...topic('fl', [topic('fl1', [], at('up', 60, 0))]), x: 900, y: 900 });
        else s.root.children[0].children.push(hidden);
      });
      assert.ok(hasManual(S().sheet()!));
      const left = S().sheet()!.root.children.find((c) => N(layoutSheet(S().sheet()!), c.id).side < 0)!;
      S().select(left.id);
      S().navigate('left');
      assert.equal(S().selection[0], left.children[0].id, where);
      S().navigate('right');
      assert.equal(S().selection[0], left.id, where);
      S().navigate('right');
      assert.equal(S().selection[0], 'root', where);
    }
  });

  test('перенос, отрыв, смена стороны и структуры сбрасывают место', () => {
    open();
    put('a', 0, -160);
    S().move('a', 'root', 3);
    assert.equal(pos('a'), undefined);
    S().undo();
    S().move('a', 'b', 0);
    assert.equal(pos('a'), undefined);
    S().undo();
    S().setSide('a', 'left');
    assert.equal(pos('a'), undefined);
    S().undo();
    S().detach('a', 500, 500);
    assert.equal(S().sheet()!.floating[0].pos, undefined);
    S().undo();
    const before = JSON.stringify(S().sheet());
    S().setSheetProps({ structure: 'org' });
    assert.equal(pos('a'), undefined);
    S().undo();
    assert.equal(JSON.stringify(S().sheet()), before, 'структура и места вернулись одним шагом');
    S().setSheetProps({ spacing: 1.4 });
    assert.ok(pos('a'), 'плотность мест не сбрасывает');
  });

  test('копия, дублирование, тема рядом, родительская тема', () => {
    open();
    put('a', 0, -160);
    put('a1', 0, 70);
    S().select('a');
    S().copy();
    S().paste('b');
    const pasted = findInSheet(S().sheet()!, 'b')!.topic.children.at(-1)!;
    assert.equal(pasted.pos, undefined, 'у нового родителя — автоматически');
    assert.ok(pasted.children[0].pos, 'внутри ветки места те же');

    S().duplicate('a');
    const copy = S().selection[0];
    let l = layoutSheet(S().sheet()!);
    near(N(l, copy).y, N(l, 'a').y, 'копия в том же ряду');
    assert.deepEqual(overlaps(l), []);
    assert.equal(pos('a')!.off, -pos(copy)!.off, 'пара по центру');
    S().deleteTopics([copy]);
    assert.equal(pos('a')!.off, 0, 'одна — снова на оси');

    const sib = S().addSibling('a')!;
    S().setEditing(null);
    l = layoutSheet(S().sheet()!);
    assert.ok(N(l, sib).manual && cx(N(l, sib)) > cx(N(l, 'a')));
    S().undo();

    const p = S().addParent('a')!;
    S().setEditing(null);
    assert.equal(pos(p)?.dir, 'up');
    assert.equal(pos('a'), undefined);
  });

  test('файл карты: верное место сохраняется, кривое отбрасывается', async () => {
    open();
    put('a', 0, -160);
    const json = JSON.parse(await exportNative(S().doc!).text());
    const a = json.sheets[0].root.children[0];
    json.sheets[0].root.children[1].pos = { dir: 'up', gap: 'много', off: null };
    const doc = parseNative(JSON.stringify(json));
    assert.deepEqual(doc.sheets[0].root.children[0].pos, a.pos);
    assert.equal('pos' in doc.sheets[0].root.children[1], false);
  });

  test('дублированный лист сохраняет места', () => {
    const s = open();
    put('a', 0, -160);
    S().duplicateSheet(s.id);
    const copy = S().sheet()!;
    assert.notEqual(copy.id, s.id);
    assert.equal(copy.root.children[0].pos?.dir, 'up');
  });
});
