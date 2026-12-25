/** Встроенное оформление (**жирный**, ==выделение==, ссылки…) → простые куски текста: для Word и PDF. На экране — inline.tsx */
import { INLINE_SRC, safeHref } from './inline';
import { parseWiki } from './links';

export interface InlineRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  strike?: boolean;
  mark?: boolean;
  code?: boolean;
  href?: string;
}
type Style = Omit<InlineRun, 'text'>;

export function inlineRuns(text: string, style: Style = {}, depth = 0): InlineRun[] {
  const out: InlineRun[] = [];
  const add = (s: string, x: Style = {}) => {
    if (s) out.push({ text: s, ...style, ...x });
  };
  if (depth > 4) return text ? [{ text, ...style }] : [];
  const re = new RegExp(INLINE_SRC, 'g');
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m[8] !== undefined && m.index > 0 && /\w/.test(text[m.index - 1])) continue;
    add(text.slice(last, m.index));
    last = m.index + m[0].length;
    const inner = (s: string, x: Style) => out.push(...inlineRuns(s, { ...style, ...x }, depth + 1));
    if (m[1] !== undefined) add(parseWiki(m[1]).label);
    else if (m[2] !== undefined) add(m[2], { code: true });
    else if (m[3] !== undefined) {
      const href = safeHref(m[4]);
      if (href) inner(m[3], { href });
      else add(m[0]);
    } else if (m[5] !== undefined) inner(m[5], { bold: true });
    else if (m[6] !== undefined) inner(m[6], { strike: true });
    else if (m[7] !== undefined) inner(m[7], { mark: true });
    else if (m[8] !== undefined) inner(m[8], { italic: true });
    else if (m[9] !== undefined) add(m[9], { href: m[9] });
  }
  add(text.slice(last));
  return out;
}
