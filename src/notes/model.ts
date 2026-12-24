import type { ID } from '../types';
import { LOCALE, t } from '../i18n/index';
import { fmtDate } from '../i18n/dates';
import { countWords } from '../utils/words';
import { uid } from '../utils/tree';

// ---------- Типы ----------

export type BlockType = 'p' | 'h1' | 'h2' | 'h3' | 'bullet' | 'number' | 'todo' | 'quote' | 'code' | 'divider' | 'image' | 'audio' | 'callout';

export interface Block {
  id: ID;
  type: BlockType;
  text?: string;
  checked?: boolean;
  /**
   * Уровень пункта списка (подпункт): 1…MAX_LEVEL, нет — верхний уровень. Только у списков (bullet, number, todo).
   * Необязательное: старые версии приложения его не знают, но при правке текста сохраняют (блок копируется целиком)
   */
  level?: number;
  /** data URL картинки или аудио */
  src?: string;
  caption?: string;
  /** расшифровка голосовой записи */
  transcript?: string;
  /** длительность записи, сек */
  duration?: number;
}

export interface NoteBody {
  title: string;
  blocks: Block[];
  updatedAt: number;
}

export interface NoteMeta {
  id: ID;
  title: string;
  /** начало текста для карточки */
  preview: string;
  folderId?: ID;
  pinned?: boolean;
  /** заметка дня (YYYY-MM-DD) */
  day?: string;
  /** конспект темы от ИИ: пересказывает свои источники — дублем их не считается */
  digest?: boolean;
  /** ссылка на статью, из которой сделана заметка */
  source?: string;
  /** шаблон, по которому создана заметка (его общий текст в связях не участвует) */
  tpl?: ID;
  /** закрыта кодом: текст не показывается, preview в списке пуст (не шифрование — noteLock.ts) */
  locked?: boolean;
  /** в корзине с этого момента */
  trashed?: number;
  createdAt: number;
  updatedAt: number;
  hasAudio?: boolean;
  hasImage?: boolean;
  hasTodo?: boolean;
  todoDone?: number;
  todoTotal?: number;
  wordCount?: number;
  /** примерный размер тела, байт */
  size?: number;
}

export interface Folder {
  id: ID;
  name: string;
  emoji?: string;
  color: string;
  /** порядок среди папок одного уровня */
  order: number;
  /** папка внутри другой папки (нет — на верхнем уровне); дерево собирает folderTree.ts */
  parentId?: ID;
  /** тетрадь: вложенные папки — разделы-вкладки, заметки — страницы рядом со списком (notebookOf в folderTree.ts) */
  notebook?: boolean;
  createdAt: number;
  updatedAt: number;
}

/** Проверка ИИ важных слов заметки (id — id заметки) */
export interface AiTermsReview {
  id: ID;
  /** заметка на момент проверки (её updatedAt) — изменилась позже, значит, стоит проверить снова */
  at: number;
  /** ключи терминов, которые ИИ счёл неважными для темы */
  drop: string[];
  /** важные темы из текста, которые алгоритм пропустил (как написаны) */
  add: string[];
  checkedAt: number;
  updatedAt: number;
}

/** Решение по паре заметок (id — «a|b», a < b): связь верна или случайна */
export interface AiLinkReview {
  id: string;
  ok: boolean;
  /** коротко — почему */
  why?: string;
  /** кто решил: ИИ или сам человек (решение человека ИИ не меняет) */
  by: 'ai' | 'user';
  updatedAt: number;
}

export interface NotesData {
  version: 1;
  notes: NoteMeta[];
  folders: Folder[];
  /** удалённые сущности: id → когда (для синхронизации) */
  gone?: Record<string, number>;
  /** проверка связей ИИ */
  aiTerms?: AiTermsReview[];
  aiLinks?: AiLinkReview[];
  /** пары, которые человек отметил «не дубль» (id — «a|b») */
  notDup?: { id: string; updatedAt: number }[];
  /** группы синонимов: слова одной группы связи считают одним словом */
  synonyms?: SynonymGroup[];
  /** пары слов, которые человек убрал из синонимов (id — «ключ|ключ»): ИИ их больше не предлагает */
  synNo?: { id: string; updatedAt: number }[];
  /** карточки для повторения */
  cards?: StudyCard[];
}

/** Карточка для повторения: вопрос и ответ по заметке, интервальное повторение (как в Anki) */
export interface StudyCard {
  id: ID;
  /** заметка-источник */
  noteId: ID;
  q: string;
  a: string;
  /** когда показать (YYYY-MM-DD) */
  due: string;
  /** текущий интервал, дней (0 — новая или забытая) */
  interval: number;
  /** лёгкость: 1.3…3, во сколько раз растёт интервал */
  ease: number;
  /** сколько раз подряд вспомнил */
  reps: number;
  /** сколько раз забывал */
  lapses: number;
  by: 'ai' | 'user';
  createdAt: number;
  updatedAt: number;
}

export interface SynonymGroup {
  id: ID;
  /** слова, как написаны («бег», «пробежка») — ключи считаются при сборке индекса */
  words: string[];
  by: 'ai' | 'user';
  updatedAt: number;
}

export type NotesSort = 'updated' | 'created' | 'title';

// ---------- Константы ----------

export const FOLDER_COLORS = ['#ff4a2b', '#f59e0b', '#22c55e', '#14b8a6', '#3b82f6', '#8b5cf6', '#ec4899', '#64748b'];
export const FOLDER_EMOJIS = ['📁', '💡', '📚', '💼', '🏠', '❤️', '✈️', '🎯', '🧠', '📝', '🎨', '🛒', '💰', '🏋️', '🍳', '🎵'];

export const TEXT_TYPES: BlockType[] = ['p', 'h1', 'h2', 'h3', 'bullet', 'number', 'todo', 'quote', 'code', 'callout'];
export const LIST_TYPES: BlockType[] = ['bullet', 'number', 'todo'];
export const isTextBlock = (b: Block) => TEXT_TYPES.includes(b.type);
export const isListBlock = (b: Block) => LIST_TYPES.includes(b.type);

// ---------- Подпункты ----------

/** Самый глубокий подпункт: 0 — верхний уровень, всего четыре уровня */
export const MAX_LEVEL = 3;

/** Уровень, записанный в блоке (0…MAX_LEVEL); не у списка — 0 */
export function blockLevel(b: Block): number {
  if (!isListBlock(b)) return 0;
  const n = Math.floor(Number(b.level) || 0);
  return n <= 0 ? 0 : Math.min(MAX_LEVEL, n);
}

/** Блок с другим уровнем; 0 — поле убирается (так данные не меняются у тех, кто подпунктами не пользуется) */
export function withLevel(b: Block, level: number): Block {
  const out: Block = { ...b };
  delete out.level;
  const n = Math.max(0, Math.min(MAX_LEVEL, Math.floor(level)));
  if (n > 0 && isListBlock(b)) out.level = n;
  return out;
}

/**
 * Уровни для показа и экспорта: подпункт не глубже предыдущего пункта + 1, первый пункт списка — верхний.
 * Так список всегда «правильный», даже если пункт-родитель удалили или блоки переставили
 */
export function listLevels(blocks: Block[]): number[] {
  const out: number[] = [];
  let prev = -1;
  for (const b of blocks) {
    if (!isListBlock(b)) {
      out.push(0);
      prev = -1;
      continue;
    }
    const lv = Math.min(blockLevel(b), prev + 1);
    out.push(lv);
    prev = lv;
  }
  return out;
}

/**
 * Номера пунктов нумерованных списков с учётом подпунктов: у каждого уровня свой счёт,
 * подпункты не сбивают счёт родителя, новый родитель начинает счёт подпунктов заново. 0 — не нумерованный пункт
 */
export function listNumbers(blocks: Block[], levels: number[] = listLevels(blocks)): number[] {
  const out: number[] = [];
  let cnt: number[] = [];
  blocks.forEach((b, i) => {
    if (!isListBlock(b)) {
      cnt = [];
      out.push(0);
      return;
    }
    const lv = levels[i] ?? 0;
    cnt = cnt.slice(0, lv + 1);
    while (cnt.length <= lv) cnt.push(0);
    if (b.type === 'number') cnt[lv]++;
    else cnt[lv] = 0;
    out.push(b.type === 'number' ? cnt[lv] : 0);
  });
  return out;
}

const ROMAN: [number, string][] = [
  [1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i'],
];
const roman = (n: number) => {
  let s = '';
  for (const [v, r] of ROMAN)
    while (n >= v) {
      s += r;
      n -= v;
    }
  return s;
};
/** a…z, aa, ab… */
const letters = (n: number) => {
  let s = '';
  for (let x = n; x > 0; x = Math.floor((x - 1) / 26)) s = String.fromCharCode(97 + ((x - 1) % 26)) + s;
  return s;
};

/** Номер пункта по уровню, как в текстовых редакторах: 1. → a. → i. → 1. */
export function listLabel(n: number, level: number): string {
  const k = level % 3;
  return (k === 1 ? letters(n) : k === 2 ? roman(n) : String(n)) + '.';
}

/** Маркер пункта по уровню: • → ◦ → ▪ → • */
export const BULLET_GLYPHS = ['•', '◦', '▪'] as const;
export const bulletGlyph = (level: number) => BULLET_GLYPHS[level % 3];

export const BLOCK_LABELS: Record<BlockType, string> = {
  p: t('Текст'),
  h1: t('Заголовок 1'),
  h2: t('Заголовок 2'),
  h3: t('Заголовок 3'),
  bullet: t('Маркированный список'),
  number: t('Нумерованный список'),
  todo: t('Чек-лист'),
  quote: t('Цитата'),
  code: t('Код'),
  callout: t('Выноска'),
  divider: t('Разделитель'),
  image: t('Изображение'),
  audio: t('Голосовая запись'),
};

export const MAX_AUDIO_SEC = 300;
export const BODY_WARN_BYTES = 6 * 1024 * 1024;

// ---------- Создание ----------

export function emptyNotesData(): NotesData {
  return { version: 1, notes: [], folders: [], gone: {} };
}

export function newBlock(type: BlockType = 'p', p: Partial<Block> = {}): Block {
  const b: Block = { id: uid(), type, ...p };
  if (TEXT_TYPES.includes(type) && b.text === undefined) b.text = '';
  if (type === 'todo' && b.checked === undefined) b.checked = false;
  return b;
}

export function emptyBody(): NoteBody {
  return { title: '', blocks: [newBlock('p')], updatedAt: Date.now() };
}

export function normalizeBody(raw: Partial<NoteBody> | undefined | null): NoteBody {
  // заголовок и текст блоков — строки (число из повреждённых данных уронило бы открытие заметки и поиск)
  const blocks = Array.isArray(raw?.blocks)
    ? raw!.blocks
        .filter((b) => b && typeof b.id === 'string' && typeof b.type === 'string')
        .map((b) => (b.text !== undefined && typeof b.text !== 'string' ? { ...b, text: String(b.text ?? '') } : b))
    : [];
  const title = typeof raw?.title === 'string' ? raw.title : raw?.title == null ? '' : String(raw.title);
  return { title, blocks: blocks.length ? blocks : [newBlock('p')], updatedAt: Number(raw?.updatedAt) || 0 };
}

// ---------- Текст ----------

/** Убрать Markdown-разметку из строки */
export function stripInline(s: string): string {
  return s
    .replace(/!?\[\[([^[\]\n|]+)(?:\|([^[\]\n]+))?\]\]/g, (_, title: string, label?: string) => (label ?? title.replace(/^(.*?\S)#(?=\S)/, '$1 › ')).trim())
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '$1')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/~~(.+?)~~/g, '$1')
    .replace(/==(.+?)==/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/(^|[^*])\*([^*\s][^*]*?)\*/g, '$1$2');
}

/** Простой текст заметки (для поиска и ИИ) */
export function bodyPlainText(body: NoteBody): string {
  const out: string[] = [];
  for (const b of body.blocks) {
    if (b.text) out.push(stripInline(b.text));
    if (b.caption) out.push(b.caption);
    if (b.transcript) out.push(b.transcript);
  }
  return out.join('\n');
}

/** Поля метаданных, вычисляемые из тела */
export function metaFromBody(body: NoteBody, size: number): Partial<NoteMeta> {
  let hasAudio = false;
  let hasImage = false;
  let todoDone = 0;
  let todoTotal = 0;
  const parts: string[] = [];
  let words = 0;
  for (const b of body.blocks) {
    if (b.type === 'audio') hasAudio = true;
    if (b.type === 'image') hasImage = true;
    if (b.type === 'todo') {
      todoTotal++;
      if (b.checked) todoDone++;
    }
    const t = b.text ? stripInline(b.text).trim() : b.type === 'audio' ? (b.transcript ?? '').trim() : '';
    if (t) {
      words += countWords(t);
      if (parts.join(' ').length < 220) parts.push(b.type === 'todo' ? (b.checked ? '☑ ' : '☐ ') + t : t);
    }
  }
  return {
    title: body.title.trim(),
    preview: parts.join(' · ').replace(/\s+/g, ' ').slice(0, 220),
    hasAudio,
    hasImage,
    hasTodo: todoTotal > 0,
    todoDone,
    todoTotal,
    wordCount: words,
    size,
  };
}

export function isBodyEmpty(body: NoteBody): boolean {
  return !body.title.trim() && body.blocks.every((b) => isTextBlock(b) && !b.text?.trim());
}

export const fmtDuration = (sec: number) => {
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** «Сегодня, 14:05», «Вчера», «12 окт.», «12 окт. 2024» */
export function noteDate(ms: number): string {
  const d = new Date(ms);
  const now = new Date();
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 86400000);
  const time = d.toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit' });
  if (diff === 0) return time;
  if (diff === 1) return t('Вчера');
  if (diff > 1 && diff < 7) return fmtDate(d, { weekday: 'long' });
  return fmtDate(d, d.getFullYear() === now.getFullYear() ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' });
}

// ---------- Markdown ----------

/** noTitle — без заголовка заметки, уровни заголовков как есть (для ИИ) */
export function noteToMarkdown(body: NoteBody, opts: { media?: boolean; noTitle?: boolean } = {}): string {
  const out: string[] = [];
  if (body.title.trim() && !opts.noTitle) out.push(`# ${body.title.trim()}`, '');
  const h = opts.noTitle ? '' : '#';
  const levels = listLevels(body.blocks);
  const nums = listNumbers(body.blocks, levels);
  let prevList = false;
  body.blocks.forEach((b, i) => {
    const txt = b.text ?? '';
    const isList = LIST_TYPES.includes(b.type);
    if (prevList && !isList) out.push('');
    // подпункт — табуляцией на уровень, как пишет Obsidian (и понимает любой Markdown)
    const ind = isList ? '\t'.repeat(levels[i]) : '';
    switch (b.type) {
      case 'h1':
        out.push(`${h}# ${txt}`, '');
        break;
      case 'h2':
        out.push(`${h}## ${txt}`, '');
        break;
      case 'h3':
        out.push(`${h}### ${txt}`, '');
        break;
      case 'bullet':
        out.push(`${ind}- ${txt}`);
        break;
      case 'number':
        out.push(`${ind}${nums[i]}. ${txt}`);
        break;
      case 'todo':
        out.push(`${ind}- [${b.checked ? 'x' : ' '}] ${txt}`);
        break;
      case 'quote':
        out.push(...txt.split('\n').map((l) => `> ${l}`), '');
        break;
      case 'callout':
        out.push(...txt.split('\n').map((l, i) => `> ${i ? '' : '💡 '}${l}`), '');
        break;
      case 'code':
        out.push('```', txt, '```', '');
        break;
      case 'divider':
        out.push('---', '');
        break;
      case 'image':
        out.push(opts.media && b.src ? `![${b.caption ?? ''}](${b.src})` : b.caption ? t('*[Изображение: {name}]*', { name: b.caption }) : t('*[Изображение]*'), '');
        break;
      case 'audio':
        out.push(t('*[Голосовая запись {duration}]*', { duration: fmtDuration(b.duration ?? 0) }));
        if (b.transcript?.trim()) out.push(`> ${b.transcript.trim()}`);
        out.push('');
        break;
      default:
        out.push(txt, '');
    }
    prevList = isList;
  });
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

/** Markdown/простой текст → блоки (для вставки и ответов ИИ) */
export function markdownToBlocks(md: string): Block[] {
  const lines = md.replace(/\r\n?/g, '\n').split('\n');
  const out: Block[] = [];
  let code: string[] | null = null;
  // отступы открытых уровней списка (в столбцах): по ним подпункт получает уровень
  let indents: number[] = [];
  /** пункт списка: уровень по отступу строки (табуляция — 4 столбца, как в Markdown) */
  const item = (type: BlockType, raw: string, p: Partial<Block>) => {
    const w = (raw.match(/^[ \t]*/)?.[0] ?? '').replace(/\t/g, '    ').length;
    const prev = out[out.length - 1];
    if (!prev || !LIST_TYPES.includes(prev.type)) indents = [w];
    else {
      while (indents.length > 1 && w < indents[indents.length - 1]) indents.pop();
      if (w > indents[indents.length - 1]) indents.push(w);
      else if (indents.length === 1 && w < indents[0]) indents = [w];
    }
    const lv = Math.min(MAX_LEVEL, indents.length - 1);
    out.push(newBlock(type, lv > 0 ? { ...p, level: lv } : p));
  };
  for (const raw of lines) {
    if (code) {
      if (/^\s*```/.test(raw)) {
        out.push(newBlock('code', { text: code.join('\n') }));
        code = null;
      } else code.push(raw);
      continue;
    }
    const line = raw.replace(/\s+$/, '');
    const s = line.trim();
    if (!s) continue;
    let m: RegExpMatchArray | null;
    if (/^```/.test(s)) code = [];
    else if (/^(-{3,}|\*{3,}|_{3,})$/.test(s)) out.push(newBlock('divider'));
    else if ((m = s.match(/^(#{1,6})\s+(.*)$/))) out.push(newBlock(m[1].length === 1 ? 'h1' : m[1].length === 2 ? 'h2' : 'h3', { text: m[2] }));
    else if ((m = s.match(/^[-*+]\s+\[( |x|X)\]\s*(.*)$/))) item('todo', raw, { text: m[2], checked: m[1] !== ' ' });
    else if ((m = s.match(/^\[( |x|X)?\]\s+(.*)$/))) item('todo', raw, { text: m[2], checked: !!m[1] && m[1] !== ' ' });
    else if ((m = s.match(/^[-*+•◦▪]\s+(.*)$/))) item('bullet', raw, { text: m[1] });
    // не больше трёх цифр: «2024. Год был…» — абзац, а не пункт списка
    else if ((m = s.match(/^\d{1,3}[.)]\s+(.*)$/))) item('number', raw, { text: m[1] });
    else if ((m = s.match(/^>\s?(.*)$/))) {
      const prev = out[out.length - 1];
      // выноска экспортируется как «> 💡 текст»
      const c = m[1].match(/^💡\s?(.*)$/u);
      if (c) out.push(newBlock('callout', { text: c[1] }));
      else if (prev?.type === 'quote' || prev?.type === 'callout') prev.text += '\n' + m[1];
      else out.push(newBlock('quote', { text: m[1] }));
    } else out.push(newBlock('p', { text: s }));
  }
  if (code) out.push(newBlock('code', { text: code.join('\n') }));
  return out;
}
