/** Заметка в PDF и Word: оформление, перенос строк, страницы, фото, ссылки, арабский и китайский */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/appHooks.ts';
import JSZip from 'jszip';

const { inlineRuns } = await import('../src/notes/inlineRuns.ts');
const { layoutNote, wrapRuns, PAGE, isRtl } = await import('../src/notes/paperCore.ts');
const { noteDocx } = await import('../src/notes/noteDocx.ts');
type Block = import('../src/notes/model.ts').Block;

/** каждый знак — полкегля */
const measure = (s: string, st: { size: number }) => [...s].length * st.size * 0.5;
const b = (type: Block['type'], text?: string, x: Partial<Block> = {}): Block => ({ id: Math.random().toString(36), type, text, ...x });
const textOf = (line: { text: string }[]) => line.map((r) => r.text).join('');
type Line = Extract<ReturnType<typeof layoutNote>[number][number], { kind: 'line' }>;
const lines = (pages: ReturnType<typeof layoutNote>) => pages.flat().filter((i): i is Line => i.kind === 'line');

describe('куски текста', () => {
  test('вложенное оформление, ссылки и [[заметки]]', () => {
    assert.deepEqual(inlineRuns('до **жирный *и курсив* да** `код` [сайт](https://a.kz) [[План|наш план]]'), [
      { text: 'до ' },
      { text: 'жирный ', bold: true },
      { text: 'и курсив', bold: true, italic: true },
      { text: ' да', bold: true },
      { text: ' ' },
      { text: 'код', code: true },
      { text: ' ' },
      { text: 'сайт', href: 'https://a.kz' },
      { text: ' ' },
      { text: 'наш план' },
    ]);
  });
  test('небезопасная ссылка остаётся текстом; 2*3*4 — не курсив', () => {
    assert.equal(textOf(inlineRuns('[x](javascript:1)')), '[x](javascript:1)');
    assert.ok(inlineRuns('[x](javascript:1)').every((r) => !r.href));
    assert.deepEqual(inlineRuns('2*3*4'), [{ text: '2*3*4' }]);
  });
});

describe('перенос строк', () => {
  const st = { size: 10 };
  test('по словам, без пробелов на стыке; длинное слово режется; иероглифы переносятся', () => {
    assert.deepEqual(wrapRuns([{ text: 'один два три' }], 45, st, measure).map(textOf), ['один два', 'три']);
    assert.deepEqual(wrapRuns([{ text: 'абвгдежз' }], 20, st, measure).map(textOf), ['абвг', 'дежз']);
    assert.deepEqual(wrapRuns([{ text: '你好世界' }], 10, st, measure).map(textOf), ['你好', '世界']);
    assert.deepEqual(wrapRuns([{ text: 'а\n\nб' }], 99, st, measure).map(textOf), ['а', '', 'б']);
  });
  test('ничего не теряется и не вылезает за край', () => {
    const src = 'Рис **девзира**, мясо и морковь — поровну; ==зира== в конце. '.repeat(12);
    const out = wrapRuns(inlineRuns(src), 180, st, measure);
    assert.equal(out.map(textOf).join(' ').replace(/\s+/g, ' ').trim(), textOf(inlineRuns(src)).replace(/\s+/g, ' ').trim());
    for (const l of out) assert.ok(measure(textOf(l), st) <= 180);
  });
});

describe('страницы', () => {
  test('длинная заметка — несколько страниц, всё внутри полей и по порядку', () => {
    const pages = layoutNote('План', Array.from({ length: 120 }, (_, i) => b('p', `абзац ${i}`)), {}, measure);
    assert.ok(pages.length > 2);
    for (const p of pages) for (const i of p) assert.ok(i.y >= PAGE.m && i.y + i.h <= PAGE.h - PAGE.m);
    assert.deepEqual(lines(pages).slice(1).map((l) => textOf(l.pieces.map((x) => x.run))), Array.from({ length: 120 }, (_, i) => `абзац ${i}`));
  });
  test('заголовок не остаётся внизу страницы один', () => {
    for (let n = 25; n < 45; n++) {
      const pages = layoutNote('', [...Array.from({ length: n }, () => b('p', 'x')), b('h1', 'Раздел'), b('p', 'текст раздела')], {}, measure);
      const at = pages.findIndex((p) => p.some((i) => i.kind === 'line' && i.pieces[0]?.run.text === 'Раздел'));
      assert.ok(pages[at].some((i) => i.kind === 'line' && i.pieces[0]?.run.text === 'текст раздела'), String(n));
    }
  });
  test('большое фото вписывается в страницу, пропавшее — подписью; номера и галочки на месте', () => {
    const img = b('image', undefined, { caption: 'Вид' });
    const pages = layoutNote('', [b('number', 'раз'), b('number', 'два'), b('todo', 'купить', { checked: true }), img, b('image', undefined, { caption: 'Нет' })], { [img.id]: { w: 3000, h: 9000 } }, measure);
    const im = pages.flat().find((i) => i.kind === 'image')!;
    assert.ok(im.kind === 'image' && im.h <= PAGE.h - 2 * PAGE.m && Math.abs(im.w / im.h - 1 / 3) < 0.01);
    const all = lines(pages).map((l) => textOf(l.pieces.map((x) => x.run)));
    assert.deepEqual(all.slice(0, 3), ['1.раз', '2.два', '☑купить']);
    assert.ok(all.some((x) => x.includes('Нет')));
  });
  test('арабский абзац прижат вправо', () => {
    assert.equal(isRtl('12 — مرحبا'), true);
    const l = lines(layoutNote('', [b('p', 'مرحبا')], {}, measure))[0];
    assert.equal(l.rtl, true);
    assert.equal(l.pieces[0].x + l.pieces[0].w, PAGE.w - PAGE.m);
  });
});

describe('Word', () => {
  test('арабский абзац — справа налево, соседний — нет', async () => {
    const zip = await JSZip.loadAsync(await (await noteDocx('', [b('bullet', 'مرحبا **بكم**'), b('p', 'текст')], new Map())).arrayBuffer());
    const [ar, ru] = (await zip.file('word/document.xml')!.async('string')).split('</w:p>');
    assert.match(ar, /<w:bidi\/><w:spacing/);
    assert.equal(ar.match(/<w:rtl\/>/g)?.length, 3);
    assert.ok(ar.includes('<w:rPr><w:b/><w:rtl/></w:rPr>'));
    assert.ok(!/bidi|rtl/.test(ru));
  });

  test('заголовки, списки, ссылка, фото; лишние знаки не ломают файл', async () => {
    const img = b('image', undefined, { caption: 'Подпись <1>' });
    const blob = await noteDocx('Смета & план', [b('h2', 'Раздел'), b('p', 'сайт [тут](https://a.kz/?a=1&b=2) \u0001**да**'), b('bullet', 'пункт'), b('bullet', 'подпункт', { level: 1 }), b('todo', 'сделано', { checked: true }), img, b('audio', undefined, { transcript: 'слова', duration: 65 })], new Map([[img.id, { data: new Uint8Array([1, 2, 3]), ext: 'png', w: 4000, h: 1000 }]]));
    const zip = await JSZip.loadAsync(await blob.arrayBuffer());
    const xml = await zip.file('word/document.xml')!.async('string');
    const rels = await zip.file('word/_rels/document.xml.rels')!.async('string');
    for (const s of ['w:val="Title"', 'Смета &amp; план', 'w:val="Heading2"', '◦', '☑', '<w:strike/>', '<w:b/>', 'descr="Подпись &lt;1&gt;"', '1:05', 'слова']) assert.ok(xml.includes(s), s);
    assert.ok(!xml.includes('\u0001'));
    const ids = [...rels.matchAll(/Id="(rId\d+)"/g)].map((m) => m[1]);
    assert.equal(new Set(ids).size, ids.length);
    for (const m of xml.matchAll(/r:(?:id|embed)="(rId\d+)"/g)) assert.ok(ids.includes(m[1]));
    assert.ok(rels.includes('Target="media/image1.png"') && rels.includes('a=1&amp;b=2'));
    assert.deepEqual([...(await zip.file('word/media/image1.png')!.async('uint8array'))], [1, 2, 3]);
    assert.ok((await zip.file('[Content_Types].xml')!.async('string')).includes('Extension="png"'));
  });
});
