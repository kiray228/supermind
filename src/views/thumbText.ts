/** Подписи на миниатюрах карт: ширина — на глаз по буквам (шрифт на экране не измеряем, миниатюр в списке много). */

/** Средняя ширина знака полужирного шрифта, в долях размера */
function em(ch: string): number {
  if (/[\s.,:;!'’|()[\]il1jtfrІіј]/.test(ch)) return 0.36;
  if (/[шщжюмфыШЩЖЮМФЫWMmw@%—…]/.test(ch)) return 0.92;
  if (/\p{Extended_Pictographic}|[\u2e80-\u9fff\uac00-\ud7af\uff00-\uffef]/u.test(ch)) return 1.1;
  if (/\p{Lu}/u.test(ch)) return 0.74;
  return 0.62;
}

export function textW(s: string, size: number): number {
  let w = 0;
  for (const ch of s) w += em(ch);
  return w * size;
}

/** Обрезать строку, чтобы она поместилась в width */
export function fitText(s: string, width: number, size: number): string {
  if (textW(s, size) <= width) return s;
  let out = '';
  let w = em('…') * size;
  for (const ch of s) {
    w += em(ch) * size;
    if (w > width) break;
    out += ch;
  }
  return out.trimEnd() + '…';
}

const ROOT = 11;

/** Центральная тема: в одну строку, а не поместилась — в две по словам; w — ширина самой длинной */
export function rootLines(text: string, width: number): { lines: string[]; w: number } {
  const done = (lines: string[]) => ({ lines, w: Math.min(width, Math.max(24, ...lines.map((l) => textW(l, ROOT)))) });
  if (textW(text, ROOT) <= width) return done([text]);
  const words = text.split(' ');
  let first = '';
  while (words.length > 1 && textW(first ? `${first} ${words[0]}` : words[0], ROOT) <= width) first = first ? `${first} ${words.shift()}` : words.shift()!;
  return done(first ? [first, fitText(words.join(' '), width, ROOT)] : [fitText(text, width, ROOT)]);
}
