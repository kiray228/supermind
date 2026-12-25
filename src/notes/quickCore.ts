/**
 * Строка быстрой записи: набранный текст → название и блоки заметки.
 * Модуль чистый — тесты гоняют его в Node; поле — ui/QuickLine.tsx, черновик — quickDraft.ts.
 */
import { type Block, markdownToBlocks } from './model';

/** Длиннее — уже не название: целиком строка остаётся в тексте, в название идёт её начало */
export const QUICK_TITLE_MAX = 120;

const LIST_LINE = /^\s*(?:[-*+•]\s+|\[[ xXхХ]?\]\s+|\d{1,3}[.)]\s+)/;

/** Начало длинной строки: по слову, с многоточием */
function headOf(line: string): string {
  const cut = line.slice(0, QUICK_TITLE_MAX);
  const sp = cut.lastIndexOf(' ');
  return (sp > QUICK_TITLE_MAX * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s,.;:—-]+$/, '') + '…';
}

/**
 * Первая строка — название, остальное — текст; строки с «- » — чек-лист. Записали сразу список — название пустое
 * (первый пункт не теряется из списка). Пустой текст — null.
 */
export function quickNote(text: string): { title: string; blocks: Block[] } | null {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  while (lines.length && !lines[0].trim()) lines.shift();
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  if (!lines.length) return null;
  const first = lines[0].trim();
  const list = LIST_LINE.test(lines[0]);
  const long = !list && first.length > QUICK_TITLE_MAX;
  const title = list ? '' : long ? headOf(first) : first;
  const rest = list || long ? lines : lines.slice(1);
  const blocks = markdownToBlocks(rest.join('\n')).map((b): Block => (b.type === 'bullet' ? { ...b, type: 'todo', checked: false } : b));
  return { title, blocks };
}
