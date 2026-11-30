/** Карты для проверки раскладки: одинаковые при каждом запуске (свой генератор случайных чисел) */
import type { Sheet, StructureType, Topic } from '../../src/types.ts';

export const ALL: StructureType[] = ['map', 'logic-right', 'logic-left', 'org', 'tree', 'timeline', 'fishbone', 'brace'];
export const FREE: StructureType[] = ['map', 'logic-right', 'logic-left', 'org', 'tree'];

/** ширина текста без canvas: 8 px на символ */
export function stubCanvas() {
  const g = globalThis as { document?: unknown };
  g.document ??= { createElement: () => ({ getContext: () => ({ font: '', measureText: (s: string) => ({ width: s.length * 8 }) }) }) };
}

export function random(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

/** Дерево из count тем: случайная форма и длина текста */
export function makeTree(count: number, seed: number, fanout = 5): Topic {
  const rnd = random(seed);
  let n = 0;
  const topic = (): Topic => ({ id: 't' + n, text: 'Тема ' + 'слово '.repeat(Math.floor(rnd() * 4)) + n++, children: [] });
  const root = topic();
  const queue = [root];
  while (n < count) {
    const p = queue.shift()!;
    const k = Math.min(count - n, 1 + Math.floor(rnd() * fanout));
    for (let i = 0; i < k; i++) {
      const c = topic();
      if (rnd() < 0.1) c.labels = ['метка'];
      if (rnd() < 0.1) c.style = { shape: 'ellipse', fontSize: 20 };
      p.children.push(c);
      queue.push(c);
    }
  }
  return root;
}

export function makeSheet(structure: StructureType, root: Topic, extra: Partial<Sheet> = {}): Sheet {
  return { id: 's', title: 's', root, floating: [], relationships: [], boundaries: [], summaries: [], structure, themeId: 'classic', rainbow: true, ...extra };
}

/** Листы без ручных мест: все структуры, плотность, темы, свёрнутые ветки, плавающие темы */
export function plainSheets(): { name: string; sheet: Sheet }[] {
  const out: { name: string; sheet: Sheet }[] = [];
  for (const structure of ALL) {
    const small = makeTree(9, 3);
    const big = makeTree(70, 11);
    big.children[0].side = 'left';
    big.children[0].children[0].collapsed = true;
    const fl = { ...makeTree(6, 5), x: 400.5, y: -300 };
    const rename = (t: Topic) => {
      t.id = 'f' + t.id;
      t.children.forEach(rename);
    };
    rename(fl);
    out.push({ name: structure + '-small', sheet: makeSheet(structure, small) });
    out.push({ name: structure + '-big', sheet: makeSheet(structure, big, { spacing: 1.3, lineStyle: 'taper', floating: [fl], shapes: { sub: 'underline' } }) });
  }
  return out;
}
