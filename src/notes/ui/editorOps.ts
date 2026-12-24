import type { CSSProperties } from 'react';
import { uid } from '../../utils/tree';
import { t } from '../../i18n/index';
import { type Block, type BlockType, blockLevel, isListBlock, isTextBlock, LIST_TYPES, listLevels, MAX_LEVEL, withLevel } from '../model';

/** Быстрые сокращения в начале пустого абзаца: «# », «- », «[] »… */
const SHORTCUTS: { re: RegExp; type: BlockType; checked?: boolean }[] = [
  { re: /^###\s/, type: 'h3' },
  { re: /^##\s/, type: 'h2' },
  { re: /^#\s/, type: 'h1' },
  { re: /^[-*•–]\s/, type: 'bullet' },
  { re: /^1[.)]\s/, type: 'number' },
  { re: /^\[\s?\]\s/, type: 'todo' },
  { re: /^\[[xXхХ]\]\s/, type: 'todo', checked: true },
  { re: /^>\s/, type: 'quote' },
  { re: /^!>\s/, type: 'callout' },
  { re: /^(```|‘‘‘|ʼʼʼ)/, type: 'code' },
];

/** Превратить абзац по сокращению. null — сокращения нет */
export function detectShortcut(prev: string, next: string): { type: BlockType; text: string; checked?: boolean } | null {
  if (next.length <= prev.length) return null;
  // iOS превращает «--» в «—»
  const DIV = /^(---|—-|\*\*\*|___)$/;
  if (DIV.test(next) && !DIV.test(prev)) return { type: 'divider', text: '' };
  for (const s of SHORTCUTS) {
    const m = next.match(s.re);
    if (m && !s.re.test(prev)) return { type: s.type, text: next.slice(m[0].length), ...(s.checked !== undefined ? { checked: s.checked } : {}) };
  }
  return null;
}

/** Тип нового блока после Enter */
export const nextTypeAfter = (t: BlockType): BlockType => (LIST_TYPES.includes(t) ? t : 'p');

/** Сменить тип блока с сохранением текста; подпункт, ставший другим видом списка, остаётся подпунктом */
export function convertBlock(b: Block, type: BlockType): Block {
  const next: Block = { id: b.id, type };
  if (isTextBlock({ id: '', type })) next.text = b.text ?? b.transcript ?? b.caption ?? '';
  if (type === 'todo') next.checked = b.type === 'todo' ? !!b.checked : false;
  const lv = blockLevel(b);
  if (lv && LIST_TYPES.includes(type)) next.level = lv;
  return next;
}

/**
 * Сдвинуть пункт списка на уровень вправо (dir 1) или влево (-1) вместе с его подпунктами — как в Obsidian и Notion.
 * Вправо — не глубже предыдущего пункта + 1 (первый пункт списка сдвинуть нельзя). null — сдвигать некуда
 */
export function shiftLevel(blocks: Block[], id: string, dir: 1 | -1): Block[] | null {
  const i = blocks.findIndex((b) => b.id === id);
  if (i < 0 || !isListBlock(blocks[i])) return null;
  const lv = listLevels(blocks);
  const cur = lv[i];
  const max = i > 0 && isListBlock(blocks[i - 1]) ? Math.min(MAX_LEVEL, lv[i - 1] + 1) : 0;
  const to = dir > 0 ? Math.min(cur + 1, max) : cur - 1;
  if (to < 0 || to === cur) return null;
  const out = blocks.slice();
  out[i] = withLevel(blocks[i], to);
  // подпункты этого пункта едут вместе с ним
  for (let j = i + 1; j < blocks.length && isListBlock(blocks[j]) && lv[j] > cur; j++) out[j] = withLevel(blocks[j], lv[j] + (to - cur));
  return out;
}

/** Можно ли сдвинуть пункт: [влево, вправо] */
export function canShift(blocks: Block[], id: string | null | undefined): [boolean, boolean] {
  if (!id) return [false, false];
  return [!!shiftLevel(blocks, id, -1), !!shiftLevel(blocks, id, 1)];
}

/** Обернуть выделение маркерами (**…**). Без выделения — вставить пару и поставить курсор внутрь */
export function wrapSelection(text: string, start: number, end: number, open: string, close = open): { text: string; start: number; end: number } {
  const sel = text.slice(start, end);
  // уже обёрнуто — снять
  if (sel && text.slice(start - open.length, start) === open && text.slice(end, end + close.length) === close) {
    return { text: text.slice(0, start - open.length) + sel + text.slice(end + close.length), start: start - open.length, end: end - open.length };
  }
  if (open === '[') {
    const label = sel || t('ссылка');
    const url = 'https://';
    const out = text.slice(0, start) + `[${label}](${url})` + text.slice(end);
    const p = start + label.length + 3;
    return { text: out, start: p, end: p + url.length };
  }
  const out = text.slice(0, start) + open + sel + close + text.slice(end);
  return { text: out, start: start + open.length, end: start + open.length + sel.length };
}

export function cloneBlocks(blocks: Block[]): Block[] {
  return blocks.map((b) => ({ ...b, id: uid() }));
}

/** Класс и отступ подпункта (--lvl — уровень для CSS) */
export const levelProps = (lvl: number): { cls: string; style?: CSSProperties } => (lvl > 0 ? { cls: ` nt-lvl nt-lvl-${lvl % 3}`, style: { '--lvl': lvl } as CSSProperties } : { cls: '' });
