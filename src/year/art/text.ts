/**
 * Текст на картинке: переносы, подбор размера, направление письма. Без canvas: ширину меряет переданная функция,
 * поэтому правила проверяются тестами.
 * — короткие слова (предлоги, союзы) и числа с единицей не отрываются от соседа, тире не начинает строку;
 * — в японском, китайском и тайском пробелов нет: строка рвётся между словами, которые знает Intl.Segmenter
 *   (в японском частица остаётся со своим словом, составное слово из иероглифов — целым);
 * — строки выравниваются по длине: последнее слово не висит одно.
 */
export type Measure = (s: string, size: number) => number;

/** Письмо без пробелов между словами: японское, китайское, тайское */
const DENSE = /[\u0e00-\u0e7f\u3005-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;
/** Знаки, с которых строка не начинается */
const NO_START = /^[\s.,:;!?…)\]}»”’%‰°、。，．・：；！？）」』】〉》ーぁぃぅぇぉっゃゅょァィゥェォッャュョ々ๆฯ—–-]/;
/** Знаки, которыми строка не кончается */
const NO_END = /[([{«„“‘「『【〈《（]$/;
const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/;
const LETTER = /\p{L}/u;

/** Направление строки — по первой букве: «Run 10 км» в арабском интерфейсе читается слева направо */
export function isRtlText(s: string): boolean {
  for (const ch of s) if (LETTER.test(ch)) return RTL.test(ch);
  return false;
}

/** Высота строки: письму с надстрочными и подстрочными знаками нужно больше места */
export function leading(s: string): number {
  if (/[\u0900-\u097f\u0e00-\u0e7f]/.test(s)) return 1.42;
  if (RTL.test(s)) return 1.4;
  if (/[\u1e00-\u1eff]/.test(s)) return 1.26;
  if (/[\u3000-\u9fff\uac00-\ud7af]/.test(s)) return 1.3;
  return 1.14;
}

function split(word: string, locale: string, granularity: 'word' | 'grapheme'): string[] {
  try {
    return [...new Intl.Segmenter(locale, { granularity }).segment(word)].map((x) => x.segment);
  } catch {
    return [...word];
  }
}

const HAN = /\p{Script=Han}/u;
/** Японский: частица или окончание («を», «する») — к слову перед ней, иероглифы одного слова («生活» + «費») — вместе */
function clings(prev: string, s: string): boolean {
  if (/^[\u3041-\u309f]{1,2}$/.test(s)) return true;
  const last = [...prev].pop() ?? '';
  return HAN.test(last) && HAN.test(s[0]) && [...prev].length < 5;
}

interface Piece {
  s: string;
  /** перед куском был пробел */
  gap: boolean;
}

/** Куски, между которыми можно перенести строку */
function pieces(text: string, locale: string): Piece[] {
  const out: Piece[] = [];
  for (const word of text.replace(/\s+/g, ' ').trim().split(' ')) {
    if (!word) continue;
    let gap = true;
    for (const s of DENSE.test(word) ? split(word, locale, 'word') : [word]) {
      const last = out[out.length - 1];
      if (last && !gap && (NO_START.test(s) || NO_END.test(last.s) || (locale.startsWith('ja') && clings(last.s, s)))) last.s += s;
      else out.push({ s, gap: gap && out.length > 0 });
      gap = false;
    }
  }
  return out;
}

const isShort = (s: string) => /^\p{L}{1,2}$/u.test(s) && !DENSE.test(s);

/** Не отрывать от следующего: предлог, «10 км», «№ 5»; и от предыдущего — тире */
function glued(a: Piece, b: Piece): boolean {
  if (!b.gap) return false;
  if (/^[—–-]+$/.test(b.s)) return true;
  return isShort(a.s) || (/^\d[\d.,]*$/.test(a.s) && [...b.s].length <= 4) || a.s === '№';
}

const join = (list: Piece[]) => list.map((p, i) => (i && p.gap ? ' ' : '') + p.s).join('');

/** Разбить на строки. broken — слово не поместилось целиком и разрезано */
export function wrap(text: string, size: number, width: number, measure: Measure, locale = 'ru'): { lines: string[]; broken: boolean } {
  const list = pieces(text, locale);
  const lines: string[] = [];
  let line: Piece[] = [];
  let broken = false;
  const fits = (p: Piece[]) => measure(join(p), size) <= width;
  const flush = () => {
    if (line.length) lines.push(join(line));
    line = [];
  };
  for (let i = 0; i < list.length; ) {
    // слитная группа: переносится только целиком
    let n = 1;
    while (i + n < list.length && glued(list[i + n - 1], list[i + n])) n++;
    let group = list.slice(i, i + n);
    if (!fits(group)) group = [list[i]];
    if (fits([...line, ...group])) {
      line.push(...group);
      i += group.length;
      continue;
    }
    if (line.length) {
      flush();
      continue;
    }
    // длинное слово не входит и в пустую строку — режем по буквам
    broken = true;
    const letters = split(group[0].s, locale, 'grapheme');
    const dash = DENSE.test(group[0].s) || RTL.test(group[0].s) ? '' : '-';
    let head = '';
    let k = 0;
    while (k < letters.length && (!k || measure(head + letters[k] + dash, size) <= width)) head += letters[k++];
    if (k >= letters.length) {
      line = [group[0]];
      i++;
      continue;
    }
    lines.push(head + dash);
    list[i] = { s: letters.slice(k).join(''), gap: false };
  }
  flush();
  return { lines, broken };
}

/** Те же строки, но ровнее: наименьшая ширина, при которой их не становится больше */
export function balance(text: string, size: number, width: number, measure: Measure, locale = 'ru'): string[] {
  const first = wrap(text, size, width, measure, locale);
  if (first.lines.length < 2 || first.broken) return first.lines;
  let lo = width * 0.4;
  let hi = width;
  let best = first.lines;
  for (let i = 0; i < 9; i++) {
    const mid = (lo + hi) / 2;
    const r = wrap(text, size, mid, measure, locale);
    if (r.lines.length <= first.lines.length && !r.broken) {
      best = r.lines;
      hi = mid;
    } else lo = mid;
  }
  return best;
}

export interface Fitted {
  size: number;
  lines: string[];
  /** высота строки, px */
  lh: number;
  height: number;
}

/** Самый крупный размер, при котором текст входит в ширину и число строк; не вошёл и в мелкий — многоточие */
export function fit(text: string, o: { width: number; max: number; min: number; lines: number; measure: Measure; locale?: string }): Fitted {
  const { width, max, min, lines, measure, locale } = o;
  const done = (size: number, list: string[]): Fitted => {
    const lh = size * leading(text);
    return { size, lines: list, lh, height: lh * list.length };
  };
  for (let size = max; size > min; size -= Math.max(1, Math.round(size * 0.04))) {
    const r = wrap(text, size, width, measure, locale);
    if (r.lines.length <= lines && !r.broken) return done(size, balance(text, size, width, measure, locale));
  }
  const r = wrap(text, min, width, measure, locale);
  if (r.lines.length <= lines) return done(min, r.broken ? r.lines : balance(text, min, width, measure, locale));
  const cut = r.lines.slice(0, lines);
  let end = split(cut[lines - 1].replace(/[\s.,;:!?—–-]+$/, ''), locale ?? 'ru', 'grapheme');
  while (end.length > 1 && measure(end.join('') + '…', min) > width) end = end.slice(0, -1);
  cut[lines - 1] = end.join('').replace(/[\s.,;:!?—–-]+$/, '') + '…';
  return done(min, cut);
}

/**
 * Несколько текстов в общую высоту: размер уменьшается у всех вместе, пока блок не войдёт.
 * gap — просвет между текстами в долях размера.
 */
export function fitAll(texts: string[], o: { width: number; height: number; max: number; min: number; lines: number; gap: number; measure: Measure; locale?: string; same?: boolean }): Fitted[] {
  let top = o.max;
  for (;;) {
    let list = texts.map((s) => fit(s, { ...o, max: top }));
    // один размер на всех: иначе короткая цель кричит, а длинная шепчет
    if (o.same) {
      const size = Math.min(...list.map((x) => x.size));
      list = texts.map((s) => fit(s, { ...o, max: size, min: Math.min(o.min, size) }));
    }
    const h = list.reduce((s, x) => s + x.height, 0) + list.slice(1).reduce((s, x) => s + x.size * o.gap, 0);
    if (h <= o.height || top <= o.min) return list;
    top = Math.max(o.min, Math.floor(top * 0.94));
  }
}

/**
 * Афиша: у каждого текста свой размер, строки занимают ширину целиком. Для каждого пробуем 1…lines строк и берём
 * сочетание, где текст крупнее всего и всё входит в высоту. gap — просвет между текстами, px.
 */
export function fitPoster(texts: string[], o: { width: number; height: number; max: number; min: number; lines: number; gap: number; measure: Measure; locale?: string }): Fitted[] {
  const options = texts.map((s) => {
    const out: Fitted[] = [];
    for (let n = 1; n <= o.lines; n++) {
      const f = fit(s, { ...o, lines: n });
      // мелко и с многоточием — не вариант, если есть другие
      if (f.size > o.min && f.lines.length === n) out.push(f);
    }
    return out.length ? out : [fit(s, o)];
  });
  let best: { list: Fitted[]; score: number } | null = null;
  const go = (i: number, list: Fitted[], height: number) => {
    if (height > o.height) return;
    if (i === options.length) {
      // крупно, но без одиноких слов: строки, заполненные наполовину, весят меньше
      const full = (f: Fitted) => f.lines.reduce((s, l) => s + o.measure(l, f.size), 0) / f.lines.length / o.width;
      const score = list.reduce((s, f, k) => s + f.size ** 2 * texts[k].length * full(f), 0) * Math.min(1, ...list.map((f) => f.size / 60));
      if (!best || score > best.score) best = { list, score };
      return;
    }
    for (const f of options[i]) go(i + 1, [...list, f], height + f.height + (i ? o.gap : 0));
  };
  go(0, [], 0);
  const found = best as { list: Fitted[] } | null;
  return found ? found.list : fitAll(texts, { ...o, gap: 0.3 });
}
