/** 1.64, карты: новая карта, цепочка тем, большие карты, список с папками и поиском по темам */
import './fixtures/appHooks.ts';
import assert from 'node:assert/strict';
import { beforeEach, describe, test } from 'node:test';
import type { DocMeta, Sheet, Topic } from '../src/types.ts';
import { ALL, FREE, makeSheet, makeTree, random, stubCanvas } from './fixtures/mapFixtures.ts';

stubCanvas();
const docs = await import('../src/store/docStore.ts');
const title = await import('../src/store/mapTitle.ts');
const db = await import('../src/store/db.ts');
const tpl = await import('../src/templates.ts');
const { mergeValues } = await import('../src/store/merge.ts');
const { layoutSheet } = await import('../src/layout/layout.ts');
const { clearShift } = await import('../src/layout/tidy.ts');
const cull = await import('../src/editor/cull.ts');
const { sameNode } = await import('../src/editor/render.tsx');
const groups = await import('../src/editor/groups.ts');
const list = await import('../src/views/mapList.ts');
const thumb = await import('../src/views/thumbText.ts');
const { clone, findInSheet, findMany, indexSheet, walk } = await import('../src/utils/tree.ts');
const { acceptForPlatform } = await import('../src/io/download.ts');
const { IMPORT_ACCEPT } = await import('../src/io/common.ts');

const S = () => docs.useDoc.getState();
const root = () => S().sheet()!.root;
const texts = (t: Topic): unknown => (t.children.length ? [t.text, ...t.children.map(texts)] : t.text);
const openBlank = () => {
  S().open(tpl.docFromTemplate(tpl.TEMPLATES[0]));
  S().select(root().id);
};

describe('новая карта', () => {
  beforeEach(openBlank);

  test('одна центральная тема без заготовок; остальные шаблоны — с содержимым', () => {
    assert.equal(root().children.length, 0);
    assert.ok(title.isBlankMap(S().doc!));
    for (const x of tpl.TEMPLATES.slice(1)) {
      const d = tpl.docFromTemplate(x);
      assert.ok(d.sheets[0].root.children.length > 1, x.id);
      assert.ok(!title.isBlankMap(d), x.id);
    }
  });

  test('карту называют один раз: название идёт за центральной темой и отменяется вместе с ней', () => {
    S().setText(root().id, 'Отпуск в горах\nлето');
    assert.equal(S().doc!.title, 'Отпуск в горах');
    S().setText(root().id, 'Отпуск');
    assert.equal(S().doc!.title, 'Отпуск');
    S().undo();
    assert.equal(S().doc!.title, 'Отпуск в горах');
  });

  test('своё название карты центральная тема не меняет', () => {
    S().setText(root().id, 'Отпуск');
    S().setTitle('Отпуск 2027');
    assert.equal(root().text, 'Отпуск', 'в центре уже написано — не трогаем');
    S().setText(root().id, 'Горы');
    assert.equal(S().doc!.title, 'Отпуск 2027');
  });

  test('название, набранное вверху, заполняет пустую центральную тему', () => {
    S().setTitle('Ремонт');
    assert.equal(root().text, 'Ремонт');
  });

  test('центральная тема второго листа название карты не меняет', () => {
    S().addSheet();
    S().setText(root().id, 'Второй лист');
    assert.equal(S().doc!.title, title.BLANK_TITLE);
  });

  test('длинный текст в центре — название в одну строку до 80 знаков', () => {
    assert.equal(title.titleOf('  \n  План   работ \n ещё'), 'План работ');
    assert.equal(title.titleOf('а'.repeat(200)).length, 80);
  });
});

describe('ввод цепочкой', () => {
  beforeEach(openBlank);

  test('последний Enter без текста лишней темы не оставляет', () => {
    const a = S().chain(root().id, 'sibling')!;
    S().setText(a, 'Билеты');
    const b = S().chain(a, 'sibling')!;
    assert.equal(root().children.length, 2);
    assert.equal(S().dropChained(b), true);
    assert.deepEqual(texts(root()), [title.BLANK_ROOT, 'Билеты']);
    assert.deepEqual(S().selection, [a], 'выбрана тема, на которой остановились');
    S().undo();
    assert.equal(root().children.length, 0, 'убранная заготовка не занимает шаг отмены');
  });

  test('тему, добавленную кнопкой, и тему, после которой карту меняли, не убираем', () => {
    const a = S().addChild(root().id)!;
    assert.equal(S().dropChained(a), false);
    const b = S().chain(a, 'sibling')!;
    S().updateTopic(a, { note: 'x' });
    assert.equal(S().dropChained(b), false);
    assert.equal(root().children.length, 2);
  });

  test('«Рядом», затем «Подтема» без текста — подтема у предыдущей темы, а не у пустой', () => {
    const a = S().chain(root().id, 'sibling')!;
    S().setText(a, 'Жильё');
    const b = S().chain(a, 'sibling')!;
    const c = S().chain(b, 'child')!;
    S().setText(c, 'Отель');
    assert.deepEqual(texts(root()), [title.BLANK_ROOT, ['Жильё', 'Отель']]);
  });

  test('коснулись другой темы — выделение остаётся на ней', () => {
    const a = S().chain(root().id, 'sibling')!;
    S().setText(a, 'Раз');
    const b = S().chain(a, 'sibling')!;
    S().select(root().id);
    S().dropChained(b);
    assert.deepEqual(S().selection, [root().id]);
  });

  test('на уровень выше — рядом с бывшим родителем и на той же стороне карты', () => {
    for (const x of ['1', '2', '3', '4']) S().addChild(root().id, x);
    const left = root().children[3];
    assert.equal(docs.topicSide(S().sheet()!, left.id), 'left');
    const sub = S().addChild(left.id, 'внутри')!;
    S().outdent(sub);
    assert.equal(findInSheet(S().sheet()!, sub)!.parent!.id, root().id);
    assert.equal(docs.topicSide(S().sheet()!, sub), 'left');
    assert.deepEqual(root().children.map((c) => docs.topicSide(S().sheet()!, c.id)), ['right', 'right', 'left', 'left', 'left']);
  });
});

test('«Отменить» — самая новая версия карты: синхронизация не вернёт отменённое', () => {
  openBlank();
  S().setText(root().id, 'Верно');
  S().setText(root().id, 'Ошибка');
  const edited = clone(S().doc!);
  S().undo();
  const undone = S().doc!;
  assert.ok(undone.updatedAt >= edited.updatedAt);
  const merged = mergeValues('doc:x', undone, edited) as typeof undone;
  assert.equal(merged.sheets[0].root.text, 'Верно');
  S().redo();
  assert.equal(root().text, 'Ошибка');
  assert.ok(S().doc!.updatedAt >= undone.updatedAt);
});

test('граница и итог: подписать и убрать', () => {
  openBlank();
  const a = S().addChild(root().id, 'Ветка')!;
  S().addBoundary(a);
  S().addSummary(a);
  const sh = () => S().sheet()!;
  S().updateBoundary(sh().boundaries[0].id, { label: 'Важно' });
  S().updateSummary(sh().summaries[0].id, { text: 'Вывод' });
  assert.equal(sh().boundaries[0].label, 'Важно');
  assert.equal(sh().summaries[0].text, 'Вывод');
  S().removeBoundary(sh().boundaries[0].id);
  S().removeSummary(sh().summaries[0].id);
  assert.equal(sh().boundaries.length + sh().summaries.length, 0);
});

describe('подписи границ и итоги', () => {
  const map = (label: string, text = 'Вывод') => {
    const branch = (id: string, n: number): Topic => ({ id, text: 'Ветка ' + id, children: Array.from({ length: n }, (_, i) => ({ id: id + i, text: 'Пункт ' + i, children: [] })) });
    return makeSheet('logic-right', { id: 'r', text: 'Центр', children: [branch('a', 1), branch('b', 4), branch('c', 1)] }, { boundaries: [{ id: 'g', topicId: 'b', label }], summaries: [{ id: 's', topicId: 'b', text }] });
  };
  const cross = (a: { x: number; y: number; w: number; h: number }, b: typeof a) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

  test('подпись не прячется под соседней темой, если есть свободный угол', () => {
    const sheet = map('Важно');
    const lay = layoutSheet(sheet);
    const free = groups.boundaryBox(lay, sheet.boundaries[0])!;
    // соседняя тема ровно там, где подпись стояла всегда, — над рамкой слева
    const near = { ...lay.nodes.get('a')!, x: free.box.x, y: free.box.y - 30, w: 90, h: 28 };
    const busy = groups.boundaryBox({ ...lay, order: [...lay.order.filter((n) => n.id !== 'a'), near] }, sheet.boundaries[0])!;
    assert.deepEqual(busy.box, free.box, 'сама рамка на месте');
    assert.ok(!cross(busy.tag!, near));
    assert.equal(groups.boundaryBox(lay, { ...sheet.boundaries[0], label: '  ' })!.tag, null);
  });

  test('длинная подпись обрезается с многоточием, длинный итог переносится по строкам', () => {
    const sheet = map('Очень длинная подпись границы, которую никто не дочитает до конца на экране телефона', 'слово '.repeat(80));
    const lay = layoutSheet(sheet);
    const { tag } = groups.boundaryBox(lay, sheet.boundaries[0])!;
    assert.ok(tag!.w <= 280 && tag!.lines[0].endsWith('…'));
    const sum = groups.summaryBox(lay, sheet.summaries[0], false)!.tag;
    assert.equal(sum.lines.length, 5);
    assert.ok(sum.lines[4].endsWith('…') && sum.w <= 262);
  });

  test('«Вписать» учитывает итог и границу — они не остаются за краем', () => {
    for (const structure of ALL) {
      const sheet = { ...map('Важно'), structure };
      const lay = layoutSheet(sheet);
      const all = groups.drawnBounds(lay, sheet);
      const inside = (r: { x: number; y: number; w: number; h: number }) => r.x >= all.x - 0.01 && r.y >= all.y - 0.01 && r.x + r.w <= all.x + all.w + 0.01 && r.y + r.h <= all.y + all.h + 0.01;
      assert.ok(inside(lay.bounds), structure);
      assert.ok(inside(groups.summaryBox(lay, sheet.summaries[0], structure === 'org' || structure === 'tree')!.tag), structure);
      assert.ok(inside(groups.boundaryBox(lay, sheet.boundaries[0])!.tag!), structure);
    }
    const plain = makeSheet('map', makeTree(20, 3));
    const lay = layoutSheet(plain);
    const b = groups.drawnBounds(lay, plain);
    assert.deepEqual([b.x, b.y, b.w, b.h].map(Math.round), [lay.bounds.x, lay.bounds.y, lay.bounds.w, lay.bounds.h].map(Math.round));
  });
});

// ---------- большая карта ----------

describe('большая карта', () => {
  /** прежний расчёт: список всех мешающих пар и сортировка */
  type R = { x: number; y: number; w: number; h: number };
  const before = (mover: R[], obs: R[], ax: 'x' | 'y', sg: 1 | -1, m: number) => {
    const [cr, al, cl] = ax === 'x' ? (['y', 'w', 'h'] as const) : (['x', 'h', 'w'] as const);
    const bad: [number, number][] = [];
    for (const b of obs)
      for (const a of mover) {
        if (b[cr] + b[cl] + m <= a[cr] + 0.01 || b[cr] - m >= a[cr] + a[cl] - 0.01) continue;
        const lo = sg > 0 ? b[ax] - m - a[ax] - a[al] : a[ax] - b[ax] - b[al] - m;
        const hi = sg > 0 ? b[ax] + b[al] + m - a[ax] : a[ax] + a[al] - b[ax] + m;
        if (hi > 0.01) bad.push([lo, hi]);
      }
    bad.sort((p, q) => p[0] - q[0]);
    let s = 0;
    for (const [lo, hi] of bad) {
      if (lo >= s - 0.01) break;
      if (hi > s) s = hi;
    }
    return s;
  };

  test('сдвиг без наложений считается быстрее, а ответ прежний', () => {
    const r = random(11);
    const some = (n: number, size: number): R[] =>
      Array.from({ length: n }, () => ({ x: Math.round(r() * size), y: Math.round(r() * size), w: 20 + Math.round(r() * 120), h: 10 + Math.round(r() * 50) }));
    let moved = 0;
    for (let k = 0; k < 4000; k++) {
      const a = some(1 + Math.floor(r() * 6), 300);
      const b = some(1 + Math.floor(r() * 25), 700);
      const ax = r() < 0.5 ? 'x' : 'y';
      const sg = r() < 0.5 ? 1 : -1;
      const m = r() * 20;
      const want = before(a, b, ax, sg, m);
      if (want) moved++;
      assert.ok(Math.abs(clearShift(a, b, ax, sg, m) - want) < 0.03, `случай ${k}`);
    }
    assert.ok(moved > 1000);
  });

  const geometry = (l: ReturnType<typeof layoutSheet>) => JSON.stringify([l.order.map((n) => [n.id, n.x, n.y, n.w, n.h, n.lines, n.content, n.toggle]), l.edges, l.extras, l.bounds]);

  test('раскладка с размерами из прошлой — та же, что с нуля (все структуры, маркеры, метки, задачи, картинки)', () => {
    for (const structure of ALL) {
      const tree = makeTree(90, 5);
      const some = [...indexSheet(makeSheet(structure, tree)).values()].map((f) => f.topic);
      some[3].markers = ['p1'];
      some[4].task = { status: 'todo', due: '2027-01-02', progress: 30 };
      some[5].image = { src: 'data:,', w: 200, h: 100 };
      some[6].note = 'заметка';
      const first = makeSheet(structure, tree);
      const was = layoutSheet(first);
      const next = clone(first);
      const t = [...indexSheet(next).values()].map((f) => f.topic);
      t[3].markers = ['p1', 'p2'];
      t[4].task!.progress = 60;
      t[5].image!.w = 120;
      t[6].note = undefined;
      t[7].labels = ['новая'];
      t[8].text = 'совсем другой текст темы';
      t[9].style = { fontSize: 30, bold: true };
      assert.equal(geometry(layoutSheet(next, was)), geometry(layoutSheet(next)), structure);
    }
  });

  test('правка одной темы: остальные считаются неизменившимися, хотя карта скопирована целиком', () => {
    const tree = makeTree(600, 7);
    const sheet = makeSheet('logic-right', tree);
    const all = [...indexSheet(sheet).values()].map((f) => f.topic);
    all[20].markers = ['p1'];
    all[21].labels = ['a'];
    all[22].task = { status: 'todo' };
    const was = layoutSheet(sheet);
    const next = clone(sheet);
    findInSheet(next, 't599')!.topic.style = { fill: '#ff0000' };
    const now = layoutSheet(next, was);
    const changed = now.order.filter((n) => !sameNode(was.nodes.get(n.id)!, n));
    assert.deepEqual(changed.map((n) => n.id), ['t599']);
  });

  test('тему перерисовываем, если изменилось то, что видно', () => {
    const base = (): Sheet => makeSheet('map', { id: 'r', text: 'Центр', children: [{ id: 'a', text: 'Тема', children: [], image: { src: 'data:1', w: 50, h: 50 }, task: { status: 'todo' } }] });
    const was = layoutSheet(base());
    const check = (fn: (t: Topic, s: Sheet) => void) => {
      const s = base();
      fn(s.root.children[0], s);
      return sameNode(was.nodes.get('a')!, layoutSheet(s, was).nodes.get('a')!);
    };
    assert.equal(check(() => {}), true);
    const changes: ((t: Topic, s: Sheet) => void)[] = [
      (t) => (t.text = 'Тоже'),
      (t) => (t.markers = ['p1']),
      (t) => (t.labels = ['x']),
      (t) => (t.note = 'x'),
      (t) => (t.link = 'https://a.b'),
      (t) => (t.task!.status = 'done'),
      (t) => (t.task!.due = '2027-01-01'),
      (t) => (t.image!.src = 'data:2'),
      (t) => (t.style = { fill: '#111111' }),
      (t) => (t.style = { textColor: '#111111' }),
      (t) => (t.style = { borderColor: '#111111' }),
      (t) => (t.style = { borderWidth: 5 }),
      (t) => (t.style = { strike: true }),
      (t) => (t.style = { lineColor: '#123456' }),
      (_t, s) => (s.themeId = 'ocean'),
    ];
    changes.forEach((fn, i) => assert.equal(check(fn), false, `правка ${i}`));
  });

  test('рисуем только видимое: всё, что на экране, нарисовано при любом сдвиге и масштабе', () => {
    const lay = layoutSheet(makeSheet('map', makeTree(900, 3)));
    const r = random(5);
    const [W, H] = [1300, 800];
    let v = { x: W / 2, y: H / 2, k: 1 };
    let box: ReturnType<typeof cull.viewBox> | null = null;
    let same = 0;
    let least = Infinity;
    for (let i = 0; i < 400; i++) {
      v = r() < 0.15 ? { ...v, k: Math.max(0.1, Math.min(4, v.k * (0.6 + r()))) } : { ...v, x: v.x + (r() - 0.5) * 300, y: v.y + (r() - 0.5) * 300 };
      const seen = cull.viewBox(v, W, H);
      const next = cull.nextCull(box, seen, r() < 0.2);
      if (next === box) same++;
      box = next;
      const on = (n: { x: number; y: number; w: number; h: number }) => n.x < seen.x1 && n.x + n.w > seen.x0 && n.y < seen.y1 && n.y + n.h > seen.y0;
      let drawn = 0;
      for (const n of lay.order) {
        if (cull.nodeIn(n, box)) drawn++;
        else assert.ok(!on(n), 'видимая тема не нарисована');
      }
      least = Math.min(least, drawn);
      for (const e of lay.edges) if (on(lay.nodes.get(e.from)!) || on(lay.nodes.get(e.to)!)) assert.ok(cull.edgeIn(e, lay, box), 'видимая линия не нарисована');
    }
    assert.ok(same > 200, `слои не должны перерисовываться на каждом кадре (${same} из 400)`);
    assert.ok(least < 200, 'лишнее не рисуется');
  });

  test('плавный переезд карты: и прежнее место, и новое остаются нарисованными', () => {
    const a = cull.viewBox({ x: 0, y: 0, k: 1 }, 400, 800);
    const b = cull.viewBox({ x: -5000, y: 0, k: 1 }, 400, 800);
    const box = cull.nextCull(cull.nextCull(null, a), b, true);
    assert.ok(box.x0 <= a.x0 && box.x1 >= b.x1);
    const after = cull.nextCull(box, b);
    assert.ok(after.x0 > a.x1, 'доехали — лишнее убрано');
  });

  test('правки сотен тем сразу: общий указатель вместо поиска каждой', () => {
    const sheet = makeSheet('map', makeTree(300, 2), { floating: [{ id: 'fl', text: 'x', children: [], x: 0, y: 0 }] });
    const ids: string[] = [];
    walk(sheet.root, (t) => void ids.push(t.id));
    ids.push('fl', 'нет такой');
    const got = findMany(sheet, ids);
    assert.equal(got.length, 301);
    for (const f of got.slice(0, 40)) assert.deepEqual(f, findInSheet(sheet, f.topic.id));
    openBlank();
    const five = ['1', '2', '3', '4', '5'].map((x) => S().addChild(root().id, x)!);
    S().updateStyle(five, { bold: true });
    assert.ok(root().children.every((c) => c.style?.bold));
  });

  test('ручные места на большой карте: раскладка не растёт как квадрат числа тем', () => {
    for (const structure of FREE) {
      const tree = makeTree(700, 7);
      const r = random(3);
      walk(tree, (t, p) => {
        if (p && r() < 0.05) t.pos = { dir: 'right', gap: 60 + r() * 100, off: r() * 200 - 100 };
      });
      const sheet = makeSheet(structure, tree);
      const lay = layoutSheet(sheet);
      let best = Infinity;
      for (let i = 0; i < 3; i++) {
        const t0 = performance.now();
        layoutSheet(sheet, lay);
        best = Math.min(best, performance.now() - t0);
      }
      // с запасом: на загруженной машине — десятки миллисекунд, раньше — сотни
      assert.ok(best < 400, `${structure}: ${best.toFixed(0)} мс`);
    }
  });
});

// ---------- список карт ----------

const meta = (id: string, p: Partial<DocMeta> = {}): DocMeta => ({ id, title: id, createdAt: 1, updatedAt: 1, ...p });

describe('список карт', () => {
  test('папки: имена с числом карт, без корзины; то же имя другим регистром — та же папка', () => {
    const l = [meta('a', { folder: 'Работа' }), meta('b', { folder: ' Работа ' }), meta('c', { folder: 'Дом' }), meta('d', { folder: 'Дом', trashed: true }), meta('e', { folder: '' }), meta('f')];
    assert.deepEqual(list.foldersOf(l), [{ name: 'Дом', n: 1 }, { name: 'Работа', n: 2 }]);
    assert.equal(list.sameFolder(l, '  работа '), 'Работа');
    assert.equal(list.sameFolder(l, ' Учёба  и  курсы '), 'Учёба и курсы');
  });

  test('отбор: папка, избранное, корзина, порядок', () => {
    const l = [meta('Б 10', { updatedAt: 3, createdAt: 1 }), meta('Б 2', { updatedAt: 1, createdAt: 3, folder: 'X' }), meta('А', { updatedAt: 2, createdAt: 2, starred: true }), meta('Т', { trashed: true, folder: 'X' })];
    const ids = (q: Partial<Parameters<typeof list.pickMaps>[1]>) => list.pickMaps(l, { tab: 'recent', sort: 'updated', ...q }).map((d) => d.id);
    assert.deepEqual(ids({}), ['Б 10', 'А', 'Б 2']);
    assert.deepEqual(ids({ sort: 'created' }), ['Б 2', 'А', 'Б 10']);
    assert.deepEqual(ids({ sort: 'title' }), ['А', 'Б 2', 'Б 10']);
    assert.deepEqual(ids({ folder: 'X' }), ['Б 2']);
    assert.deepEqual(ids({ tab: 'starred', folder: 'X' }), ['А'], 'папка — только в общем списке');
    assert.deepEqual(ids({ tab: 'trash' }), ['Т']);
    assert.deepEqual(ids({ folder: 'X', q: 'а' }), ['А'], 'ищем везде, а не только в папке');
  });

  test('поиск находит подтемы, заметки и метки на всех листах; «ё» и порядок слов не важны', async () => {
    const make = (name: string, fn: (s: Sheet) => void) => {
      const d = docs.newDoc(name);
      fn(d.sheets[0]);
      return d;
    };
    const deep = make('Кафе', (s) => {
      s.root.children = [{ id: 'c1', text: 'Команда', children: [{ id: 'c2', text: 'Администратор зала', children: [] }, { id: 'c3', text: 'Бариста', note: 'и администратор по выходным', children: [] }] }];
    });
    const second = make('Поездка', () => {});
    second.sheets.push({ ...second.sheets[0], id: 's2', root: { id: 'q', text: 'Ёлка на ночь', labels: ['зима'], children: [] } });
    const all = [deep, second, make('Администратор', () => {})];
    let reads = 0;
    const load = async (id: string) => {
      reads++;
      return all.find((d) => d.id === id);
    };
    const metas = all.map((d) => db.metaFor(d));
    const hits = (await list.searchTopics(metas, 'админ', load))!;
    assert.deepEqual(hits.get(deep.id), { id: 'c2', text: 'Администратор зала', more: 1 });
    assert.equal(hits.has(second.id), false);
    assert.deepEqual(list.pickMaps(metas, { tab: 'recent', sort: 'updated', q: 'админ', hits }).map((d) => d.title), ['Администратор', 'Кафе'], 'сначала — совпавшие названием');
    assert.equal((await list.searchTopics(metas, 'ночь елка', load))!.get(second.id)?.id, 'q');
    assert.equal((await list.searchTopics(metas, 'зима', load))!.get(second.id)?.id, 'q');
    assert.equal(reads, 3, 'второй раз карты с диска не читаются');
    assert.equal((await list.searchTopics([{ ...metas[0], locked: true }], 'админ', load))!.size, 0);
    assert.equal(await list.searchTopics([{ ...metas[0], updatedAt: 9 }], 'админ', load, () => true), null, 'запрос сменился');
  });

  test('подпись на миниатюре помещается в плашку: длинная — в две строки', () => {
    const one = thumb.rootLines('Отпуск', 100);
    assert.deepEqual(one.lines, ['Отпуск']);
    const two = thumb.rootLines('Добро пожаловать в SuperMind', 100);
    assert.equal(two.lines.length, 2);
    for (const s of ['Добро пожаловать в SuperMind', 'Курсовая по маркетингу', 'Сверхдлинноесловобезпробеловсовсем', 'Цели на 2027 год', 'WWWWWWWWWWWWWWWWWWWW'])
      for (const l of thumb.rootLines(s, 100).lines) assert.ok(thumb.textW(l, 11) <= 100.01, l);
  });
});

describe('список карт: хранение', () => {
  test('карта в папке: правка карты, запись нескольких сразу и отсутствие изменений', async () => {
    const d = docs.newDoc('Папочная');
    await db.saveDoc(d);
    await db.updateMeta(d.id, { folder: 'Работа' });
    await db.saveDoc({ ...d, title: 'Новое имя', updatedAt: d.updatedAt + 5 });
    const get = async () => (await db.listDocs()).find((m) => m.id === d.id)!;
    assert.equal((await get()).folder, 'Работа');
    assert.equal((await get()).title, 'Новое имя');
    await db.updateMetas([d.id, 'нет такой'], { folder: 'Дом' });
    assert.equal((await get()).folder, 'Дом');
  });

  test('автосохранение карты одновременно с переносом в папку ничего не теряет', async () => {
    const d = docs.newDoc('Одновременно');
    const other = docs.newDoc('Соседняя');
    await db.saveDoc(d);
    await Promise.all([db.saveDoc({ ...d, title: 'Правка', updatedAt: d.updatedAt + 1 }), db.updateMeta(d.id, { folder: 'Работа' }), db.saveDoc(other), db.updateMeta(d.id, { starred: true })]);
    const l = await db.listDocs();
    const m = l.find((x) => x.id === d.id)!;
    assert.deepEqual([m.title, m.folder, m.starred], ['Правка', 'Работа', true]);
    assert.ok(l.some((x) => x.id === other.id));
  });

  test('слияние: папку и звёздочку сменили там, карту правили здесь — остаётся и то и другое', () => {
    const base = meta('m', { title: 'Старое', updatedAt: 10, metaAt: 5, folder: 'А', starred: false });
    const here = { ...base, title: 'Новое', updatedAt: 30 };
    const there = { ...base, folder: 'Б', starred: true, metaAt: 20 };
    for (const [l, r] of [[here, there], [there, here]]) {
      const [m] = mergeValues('docs:index', [l], [r]) as DocMeta[];
      assert.equal(m.title, 'Новое');
      assert.equal(m.folder, 'Б');
      assert.equal(m.starred, true);
      assert.equal(m.metaAt, 20);
    }
    // вынули из папки — папка не возвращается
    const out = { ...base, folder: '', metaAt: 40 };
    assert.equal((mergeValues('docs:index', [here], [out]) as DocMeta[])[0].folder, '');
    // старая версия приложения о папках не знает — запись без поля папку не стирает, пока её не меняли позже
    const old = meta('m', { title: 'Правка', updatedAt: 50 });
    assert.equal((mergeValues('docs:index', [there], [old]) as DocMeta[])[0].folder, 'Б');
    assert.equal((mergeValues('docs:index', [there], [old]) as DocMeta[])[0].title, 'Правка');
  });
});

test('тяжёлые фото из файла Xmind ужимаются, лёгкие и анимация остаются как были', async () => {
  const { lighter } = await import('../src/io/shrink.ts');
  const photo = new Uint8Array(2_000_000);
  let calls = 0;
  const make = async () => {
    calls++;
    return { src: 'data:image/jpeg;base64,AAAA', w: 1000, h: 750 };
  };
  assert.equal(await lighter(photo, 'image/jpeg', make), 'data:image/jpeg;base64,AAAA');
  assert.equal(await lighter(photo.subarray(0, 50_000), 'image/jpeg', make), null);
  assert.equal(await lighter(photo, 'image/gif', make), null);
  assert.equal(await lighter(photo, 'image/svg+xml', make), null);
  assert.equal(calls, 1);
  assert.equal(await lighter(photo, 'image/png', async () => ({ src: 'x'.repeat(3_000_000), w: 1, h: 1 })), null, 'легче не стало');
  assert.equal(await lighter(photo, 'image/heic', () => Promise.reject(new Error('image'))), null, 'не открылась — как было');
});

test('выбор файла карты: на Android и iPhone чужие расширения не делают файлы недоступными', () => {
  const nav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const as = (userAgent: string) => Object.defineProperty(globalThis, 'navigator', { value: { userAgent, maxTouchPoints: 5 }, configurable: true });
  try {
    as('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/130 Mobile Safari/537.36');
    assert.equal(acceptForPlatform(IMPORT_ACCEPT), '');
    assert.equal(acceptForPlatform('image/*'), 'image/*');
    as('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)');
    assert.equal(acceptForPlatform(IMPORT_ACCEPT), '');
    as('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130');
    assert.equal(acceptForPlatform(IMPORT_ACCEPT), IMPORT_ACCEPT);
  } finally {
    if (nav) Object.defineProperty(globalThis, 'navigator', nav);
  }
});
