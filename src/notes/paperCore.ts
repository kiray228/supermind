/**
 * Заметка → страницы A4: перенос строк, отступы, разрывы. Ширину текста даёт measure (холст браузера), поэтому раскладка —
 * чистая функция, и её проверяют тесты. Рисует страницы и собирает PDF notePdf.ts.
 */
import { t } from '../i18n/index';
import { type Block, bulletGlyph, fmtDuration, listLabel, listLevels, listNumbers } from './model';
import { inlineRuns, type InlineRun } from './inlineRuns';

/** A4 при 96 точках на дюйм */
export const PAGE = { w: 794, h: 1123, m: 60 };

export interface TextStyle {
  size: number;
  bold?: boolean;
  italic?: boolean;
  mono?: boolean;
}
export type Measure = (text: string, s: TextStyle) => number;
export interface Piece {
  /** от левого края страницы */
  x: number;
  w: number;
  run: InlineRun;
}
export type Item =
  | { kind: 'line'; y: number; h: number; style: TextStyle; rtl: boolean; faint?: boolean; pieces: Piece[]; bg?: { x: number; w: number }; bar?: number }
  | { kind: 'image'; y: number; h: number; x: number; w: number; id: string }
  | { kind: 'rule'; y: number; h: number };
export type PaperPage = Item[];
export type ImageSizes = Record<string, { w: number; h: number }>;

const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/;
const LETTER = /\p{L}/u;
/** направление абзаца — по первой букве */
export const isRtl = (s: string) => RTL.test([...s].find((c) => LETTER.test(c)) ?? '');

/** Слова, пробелы и переводы строк; иероглифы — по одному: между ними можно переносить */
const TOKENS = /\n|[^\S\n]+|[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\uff00-\uffef]|[^\s\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\uff00-\uffef]+/g;

const same = (a: InlineRun, b: InlineRun) => a.bold === b.bold && a.italic === b.italic && a.strike === b.strike && a.mark === b.mark && a.code === b.code && a.href === b.href;
const styleOf = (r: InlineRun, s: TextStyle): TextStyle => ({ ...s, bold: s.bold || r.bold, italic: s.italic || r.italic, mono: s.mono || r.code });

/** Разбить текст на строки шириной width; пробел на стыке строк пропадает, слово шире строки режется */
export function wrapRuns(runs: InlineRun[], width: number, style: TextStyle, measure: Measure): InlineRun[][] {
  const lines: InlineRun[][] = [[]];
  let x = 0;
  const put = (run: InlineRun, w: number) => {
    const line = lines[lines.length - 1];
    const prev = line[line.length - 1];
    if (prev && same(prev, run)) prev.text += run.text;
    else line.push({ ...run });
    x += w;
  };
  const next = () => {
    const line = lines[lines.length - 1];
    const tail = line[line.length - 1];
    if (tail) {
      tail.text = tail.text.replace(/\s+$/, '');
      if (!tail.text) line.pop();
    }
    lines.push([]);
    x = 0;
  };
  for (const run of runs) {
    const st = styleOf(run, style);
    for (const tok of run.text.match(TOKENS) ?? []) {
      if (tok === '\n') {
        next();
        continue;
      }
      const w = measure(tok, st);
      if (/^\s/.test(tok)) {
        if (x > 0) put({ ...run, text: tok }, w);
        continue;
      }
      if (x > 0 && x + w > width) next();
      if (w <= width) {
        put({ ...run, text: tok }, w);
        continue;
      }
      for (const ch of tok) {
        const cw = measure(ch, st);
        if (x > 0 && x + cw > width) next();
        put({ ...run, text: ch }, cw);
      }
    }
  }
  return lines;
}

export function layoutNote(title: string, blocks: Block[], images: ImageSizes, measure: Measure): PaperPage[] {
  const pages: PaperPage[] = [[]];
  const bottom = PAGE.h - PAGE.m;
  let y = PAGE.m;
  const turn = () => {
    pages.push([]);
    y = PAGE.m;
  };
  const gap = (n: number) => {
    if (y > PAGE.m) y += n;
  };
  const text = (runs: InlineRun[], style: TextStyle, o: { left?: number; sign?: string; before?: number; after?: number; bg?: boolean; bar?: boolean; faint?: boolean; keep?: number } = {}) => {
    const lh = Math.round(style.size * 1.45);
    gap(o.before ?? 0);
    // заголовок не остаётся внизу страницы один
    if (o.keep && y > PAGE.m && y + lh + o.keep > bottom) turn();
    const pad = o.bg ? 12 : o.bar ? 14 : 0;
    const signW = o.sign ? Math.max(22, measure(o.sign, style) + 8) : 0;
    const start = PAGE.m + (o.left ?? 0) + pad + signW;
    const end = PAGE.w - PAGE.m - (o.bg ? pad : 0);
    const rtl = isRtl(runs.map((r) => r.text).join(''));
    wrapRuns(runs, end - start, style, measure).forEach((line, i) => {
      if (y + lh > bottom) turn();
      const pieces: Piece[] = [];
      let x = rtl ? end - signW - (o.left ?? 0) : start;
      const place = (run: InlineRun) => {
        const w = measure(run.text, styleOf(run, style));
        pieces.push({ x: rtl ? x - w : x, w, run });
        x += rtl ? -w : w;
      };
      if (o.sign && i === 0) {
        const w = measure(o.sign, style);
        pieces.push({ x: rtl ? end - w : start - signW, w, run: { text: o.sign } });
      }
      line.forEach(place);
      pages[pages.length - 1].push({ kind: 'line', y, h: lh, style, rtl, pieces, ...(o.faint ? { faint: true } : {}), ...(o.bg ? { bg: { x: PAGE.m, w: PAGE.w - 2 * PAGE.m } } : {}), ...(o.bar ? { bar: rtl ? PAGE.w - PAGE.m - 3 : PAGE.m } : {}) });
      y += lh;
    });
    y += o.after ?? 0;
  };

  const P = 15;
  if (title.trim()) text([{ text: title.trim() }], { size: 27, bold: true }, { after: 10 });
  const levels = listLevels(blocks);
  const nums = listNumbers(blocks, levels);
  blocks.forEach((b, i) => {
    const runs = inlineRuns(b.text ?? '');
    const left = levels[i] * 24;
    switch (b.type) {
      case 'h1':
        return text(runs, { size: 22, bold: true }, { before: 14, after: 6, keep: 60 });
      case 'h2':
        return text(runs, { size: 19, bold: true }, { before: 12, after: 5, keep: 60 });
      case 'h3':
        return text(runs, { size: 16, bold: true }, { before: 10, after: 4, keep: 60 });
      case 'bullet':
        return text(runs, { size: P }, { left, sign: bulletGlyph(levels[i]), after: 3 });
      case 'number':
        return text(runs, { size: P }, { left, sign: listLabel(nums[i], levels[i]), after: 3 });
      case 'todo':
        return text(b.checked ? runs.map((r) => ({ ...r, strike: true })) : runs, { size: P }, { left, sign: b.checked ? '☑' : '☐', after: 3, faint: b.checked });
      case 'quote':
        return text(runs, { size: P, italic: true }, { bar: true, before: 4, after: 8 });
      case 'callout':
        return text([{ text: '💡 ' }, ...runs], { size: P }, { bg: true, before: 4, after: 10 });
      case 'code':
        return text([{ text: b.text ?? '' }], { size: 13, mono: true }, { bg: true, before: 4, after: 10 });
      case 'divider':
        if (y + 25 > bottom) turn();
        pages[pages.length - 1].push({ kind: 'rule', y: y + 12, h: 1 });
        y += 25;
        return;
      case 'image': {
        const s = images[b.id];
        if (!s) return text([{ text: b.caption ? t('*[Изображение: {name}]*', { name: b.caption }).replace(/\*/g, '') : t('*[Изображение]*').replace(/\*/g, '') }], { size: P, italic: true }, { after: 8, faint: true });
        const maxW = PAGE.w - 2 * PAGE.m;
        const k = Math.min(1, maxW / s.w, (bottom - PAGE.m - 30) / s.h);
        const [w, h] = [Math.round(s.w * k), Math.round(s.h * k)];
        gap(6);
        if (y + h > bottom) turn();
        pages[pages.length - 1].push({ kind: 'image', y, h, x: PAGE.m, w, id: b.id });
        y += h + 6;
        if (b.caption?.trim()) text([{ text: b.caption.trim() }], { size: 13 }, { faint: true, after: 8 });
        return;
      }
      case 'audio':
        text([{ text: `🎤 ${t('Голосовая запись')}${b.duration ? ' · ' + fmtDuration(b.duration) : ''}`, bold: true }], { size: P }, { before: 4, after: 2 });
        if (b.transcript?.trim()) text([{ text: b.transcript.trim() }], { size: P }, { after: 8 });
        return;
      default:
        if (!b.text?.trim()) return gap(10);
        return text(runs, { size: P }, { after: 8 });
    }
  });
  if (pages.length > 1 && !pages[pages.length - 1].length) pages.pop();
  return pages;
}
