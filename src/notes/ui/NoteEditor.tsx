import { Fragment, lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { t } from '../../i18n/index';
import {
  AudioLines,
  Bell,
  BellOff,
  Bold,
  ChevronDown,
  Code,
  FileCode,
  FileText,
  FileType,
  Highlighter,
  History,
  Lock,
  LockOpen,
  IndentDecrease,
  IndentIncrease,
  Italic,
  Link,
  List,
  ListOrdered,
  Minus,
  Redo2,
  Strikethrough,
  ChevronLeft,
  Copy,
  Download,
  FolderInput,
  FolderPlus,
  Hash,
  LayoutTemplate,
  Image as ImageIcon,
  Link2,
  Loader2,
  Maximize2,
  Mic,
  Minimize2,
  MoreHorizontal,
  PanelTop,
  Pin,
  PinOff,
  Plus,
  ScanText,
  Share2,
  Sparkles,
  Square,
  SquareCheck,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import type { ID } from '../../types';
import { toast, useApp } from '../../store/appStore';
import { AIError } from '../../ai/claude';
import { pickFile, isIOS } from '../../io/download';
import { askText, onBack } from '../../ui/dialogs';
import { ensureTasks, openTask, useTasks } from '../../tasks/store';
import { whenLabel } from '../../tasks/model';
import { askNoteReminder, clearNoteReminder, settleOpen, taskFromBlock } from '../taskLink';
import { tasksByBlock } from '../taskLinkCore';
import { keepVersion } from '../history';
import { blocksWithJournal } from '../dayJournal';
import { resultsHeading } from '../dailyCore';
import type { NoteFile } from '../exportFile';
import { useReminderLabels } from './useReminders';
import { type Block, BLOCK_LABELS, type BlockType, type NoteBody, fmtDuration, isBodyEmpty, isListBlock, isTextBlock, LIST_TYPES, listLevels, listNumbers, markdownToBlocks, MAX_AUDIO_SEC, newBlock, noteDate, noteToMarkdown } from '../model';
import { addFolder, appendBlocksToNote, backInTrail, duplicateNote, editOpenBody, hasNoteTrail, loadNoteBody, moveNote, openNote, redoOpenBody, togglePin, trashNote, undoOpenBody, useNotes } from '../store';
import { imageFileToDataUrl, type Recognizer, type Recording, recordingSupported, speechSupported, startRecognition, startRecording } from '../media';
import { applyNoteAI, NOTE_AI_LABELS, type NoteAIKind, runNoteAI } from '../ai';
import { autosize, BlockView, type BlockCtx } from './BlockView';
import { DayJournal } from './DayJournal';
import { askLockNote, askUnlockNote, LockedPlace, UnlockNoteSheet } from './NoteLock';
import { closeNotes } from '../noteLock';
import { canShift, cloneBlocks, convertBlock, detectShortcut, nextTypeAfter, shiftLevel, wrapSelection } from './editorOps';
import { BLOCK_ICONS, BlockMenuItems, FORMAT_MARKS, FormatMenuItems, type FormatKind, TypeMenuItems } from './EditorMenus';
import { FolderPickItems } from './ListParts';
import { folderPath } from '../folderTree';
import { MenuItem, MenuLabel, MenuSep, NtMenu, type MenuAnchor } from './Menu';
import { KIND_ICON } from './kindIcons';
import { setZen, toggleZenTools, useNotesLayout } from './notesLayout';
import { KIND_LABEL } from '../brainDocs';
import { normTitle } from '../links';
import { brainItems } from '../related';
import { headingsOf, sectionBlocks } from '../embedCore';
import { takeSection } from './wikiNav';
import { createFromTemplate, isTemplateNote, openTemplates, templateFolderIds } from '../templates';
import { TEMPLATE_VARS } from '../templatesCore';

const NoteHistory = lazy(() => import('./NoteHistory'));

type MenuState = { kind: 'type' | 'format' | 'block' | 'note' | 'folder' | 'style' | 'remind' | 'export'; anchor: MenuAnchor; blockId?: ID; replace?: boolean } | null;
/** noteId — заметка, в которой начали запись (запись идёт туда, даже если открыли другую) */
type RecState = { r: Recording; noteId: ID; after: ID | null; final: string; recog: Recognizer | null; ended?: () => void };

/** Сохранить незаконченную запись в её заметку (ушли из заметки во время записи — не терять минуты голоса) */
async function saveRecordingTo(st: RecState) {
  try {
    st.recog?.abort();
    const { src, duration } = await st.r.stop();
    await appendBlocksToNote(st.noteId, [newBlock('audio', { src, duration, ...(st.final.trim() ? { transcript: st.final.trim() } : {}) })]);
    toast(t('Голосовая запись сохранена в заметку, где её начали'));
  } catch {
    /* запись не удалась — сохранять нечего */
  }
}
type FocusReq = { id: ID; start: number | 'end'; end?: number };
type WikiState = { blockId: ID; from: number; query: string; anchor: HTMLElement; sel: number };
type WikiOption = { title: string; kind: keyof typeof KIND_LABEL; create?: boolean; section?: string };

/** Набранное после «[[» до курсора — подсказка ссылки открыта */
const WIKI_OPEN = /\[\[([^[\]\n|]{0,60})$/;
const WIKI_MAX = 8;

/** Заголовки заметок для подсказки «[[Заметка#…»: id → заголовки на момент updatedAt */
const headCache = new Map<ID, { at: number; heads: string[] }>();
const headLoading = new Set<ID>();

/** «[[Заметка#раз…» — подсказать разделы этой заметки (заголовки подгружаются; загрузились — onLoaded) */
function sectionOptions(query: string, onLoaded: () => void): WikiOption[] | null {
  const hash = query.indexOf('#');
  if (hash < 1) return null;
  const k = normTitle(query.slice(0, hash));
  const sec = normTitle(query.slice(hash + 1));
  const n = useNotes.getState().data?.notes.find((x) => !x.trashed && normTitle(x.title) === k);
  if (!n || n.locked) return null;
  const c = headCache.get(n.id);
  if ((!c || c.at !== n.updatedAt) && !headLoading.has(n.id)) {
    headLoading.add(n.id);
    void loadNoteBody(n.id)
      .then((b) => {
        headCache.set(n.id, { at: n.updatedAt, heads: headingsOf(b.blocks) });
        onLoaded();
      })
      .catch(() => undefined)
      .finally(() => headLoading.delete(n.id));
  }
  return (c?.heads ?? [])
    .filter((h) => normTitle(h).includes(sec))
    .slice(0, WIKI_MAX)
    .map((h) => ({ title: `${n.title}#${h}`, kind: 'note' as const, section: h }));
}

/** Варианты для [[ссылки]]: сначала начинающиеся с набранного, заметки — первыми; в конце — «Создать» */
function wikiOptions(query: string, selfId: ID | null, onLoaded: () => void = () => undefined): WikiOption[] {
  const secs = sectionOptions(query, onLoaded);
  if (secs) return secs;
  const q = normTitle(query);
  const seen = new Set<string>();
  const ranked: { o: WikiOption; r: number }[] = [];
  const kindRank = { note: 0, map: 1, goal: 2, task: 3 } as const;
  const add = (title: string, kind: WikiOption['kind'], id: string) => {
    const k = normTitle(title);
    if (!k || id === selfId || seen.has(k)) return;
    const at = q ? k.indexOf(q) : 0;
    if (at < 0) return;
    seen.add(k);
    ranked.push({ o: { title, kind }, r: (at === 0 ? 0 : 10) + kindRank[kind] });
  };
  for (const it of brainItems()) add(it.title, it.kind, it.id);
  // индекс ещё не собран — хотя бы заметки
  for (const n of useNotes.getState().data?.notes ?? []) if (!n.trashed) add(n.title, 'note', n.id);
  ranked.sort((a, b) => a.r - b.r || a.o.title.localeCompare(b.o.title, 'ru'));
  const out = ranked.slice(0, WIKI_MAX).map((x) => x.o);
  if (query.trim() && !seen.has(q)) out.push({ title: query.trim(), kind: 'note', create: true });
  return out;
}

const blocksNow = () => useNotes.getState().openBody?.blocks ?? [];
const indexOf = (id: ID) => blocksNow().findIndex((b) => b.id === id);
const countNl = (s: string) => s.split('\n').length - 1;
const isMedia = (b: Block) => b.type === 'image' || b.type === 'audio' || b.type === 'divider';

const PAGE_VIEW_KEY = 'sm-notes-page';
function readPageView(): boolean {
  try {
    return localStorage.getItem(PAGE_VIEW_KEY) === '1';
  } catch {
    return false;
  }
}

/** Стили абзаца в панели оформления (компьютер): как «Обычный текст / Заголовок 1…» в текстовых редакторах */
const STYLE_TYPES: BlockType[] = ['p', 'h1', 'h2', 'h3', 'quote', 'callout', 'code'];
/** Горячие клавиши стиля абзаца: Ctrl+Alt+0…3 (как в Word и Google Документах) */
const STYLE_KEYS: Record<string, BlockType> = { Digit0: 'p', Digit1: 'h1', Digit2: 'h2', Digit3: 'h3', Numpad0: 'p', Numpad1: 'h1', Numpad2: 'h2', Numpad3: 'h3' };
/** Ctrl+Shift+7/8/9 — нумерованный, маркированный список, чек-лист (как в Google Документах) */
const LIST_KEYS: Record<string, BlockType> = { Digit7: 'number', Digit8: 'bullet', Digit9: 'todo' };
/** подписи клавиш: на Mac — ⌘ и ⌥ */
const MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/.test(navigator.userAgent);
const MOD = MAC ? '⌘' : 'Ctrl+';
const ALT = MAC ? '⌥' : 'Alt+';
const SHIFT = MAC ? '⇧' : 'Shift+';
const STYLE_HINTS: Partial<Record<BlockType, string>> = { p: MOD + ALT + '0', h1: MOD + ALT + '1', h2: MOD + ALT + '2', h3: MOD + ALT + '3' };

export function NoteEditor({ onClose }: { onClose: () => void }) {
  const openId = useNotes((s) => s.openId);
  const body = useNotes((s) => s.openBody);
  const canUndo = useNotes((s) => s.canUndo);
  const canRedo = useNotes((s) => !!s.canRedo);
  const missing = useNotes((s) => !!s.openMissing);
  /** закрыта кодом — ждём код */
  const shut = useNotes((s) => !!s.openLocked);
  const meta = useNotes((s) => s.data?.notes.find((n) => n.id === s.openId));
  const data = useNotes((s) => s.data);
  const folder = data?.folders.find((f) => f.id === meta?.folderId);
  const tasks = useTasks((s) => s.data?.tasks);
  /** задачи, сделанные из пунктов этой заметки */
  const linked = useMemo(() => (openId ? tasksByBlock(tasks, openId) : new Map<ID, never>()), [tasks, openId]);
  const remind = useReminderLabels().get(openId ?? '');
  // задачи нужны и там, где раздел «Задачи» ещё не открывали; отметки пунктов и задач — к общему виду
  const ready = !!body && !!tasks;
  useEffect(() => void ensureTasks().catch(() => undefined), []);
  useEffect(() => {
    if (ready) settleOpen();
  }, [ready, openId]);

  const [menu, setMenu] = useState<MenuState>(null);
  const [history, setHistory] = useState(false);
  /** «весь экран»: только лист (выход — Esc, кнопка, «назад» на Android) */
  const zen = useNotesLayout((s) => s.zen);
  const zenTools = useNotesLayout((s) => s.zenTools);
  const [focusId, setFocusId] = useState<ID | null>(null);
  const [selId, setSelId] = useState<ID | null>(null);
  const [kb, setKb] = useState(false);
  const [rec, setRec] = useState<{ sec: number; text: string; saving?: boolean } | null>(null);
  const [dict, setDict] = useState<{ interim: string } | null>(null);
  const [ai, setAi] = useState<{ kind: NoteAIKind; chars: number } | null>(null);
  const [viewer, setViewer] = useState<string | null>(null);
  /** «Вид листа» (компьютер и планшет): заметка — страницей документа на сером фоне */
  const [page, setPage] = useState(() => readPageView());
  const togglePage = () => {
    setPage(!page);
    try {
      localStorage.setItem(PAGE_VIEW_KEY, page ? '0' : '1');
    } catch {
      /* хранилище недоступно */
    }
  };
  /** подсказка [[ссылки]]: где началась и что уже набрано */
  const [wiki, setWiki] = useState<WikiState | null>(null);
  /** подгрузились разделы заметки — перерисовать подсказку */
  const refreshWiki = () => setWiki((w) => (w ? { ...w } : w));

  const tas = useRef(new Map<ID, HTMLTextAreaElement>());
  const titleRef = useRef<HTMLTextAreaElement>(null);
  const focusReq = useRef<FocusReq | null>(null);
  const lastFocus = useRef<ID | null>(null);
  const recRef = useRef<RecState | null>(null);
  const dictRef = useRef<{ id: ID; base: string; recog: Recognizer | null; dead?: boolean } | null>(null);
  const aiAbort = useRef<AbortController | null>(null);

  // ---------- Фокус ----------

  const applyFocus = (req: FocusReq) => {
    const el = tas.current.get(req.id);
    if (!el) return false;
    if (document.activeElement !== el) el.focus();
    const s = req.start === 'end' ? el.value.length : Math.min(req.start, el.value.length);
    try {
      el.setSelectionRange(s, req.end ?? s);
    } catch {
      /* поле скрыто */
    }
    return true;
  };
  /** after — фокус после перерисовки (блок только что изменён) */
  const focusBlock = (id: ID, start: number | 'end' = 'end', end?: number, after = true) => {
    const req = { id, start, end };
    if (after) focusReq.current = req;
    else applyFocus(req);
  };
  useLayoutEffect(() => {
    const req = focusReq.current;
    if (req) {
      focusReq.current = null;
      applyFocus(req);
    }
  });

  // ---------- Окружение ----------

  // «назад» в режиме «весь экран» — сначала выйти из него
  useEffect(() =>
    onBack(() => {
      if (useNotesLayout.getState().zen) setZen(false);
      else void close();
      return true;
    }),
  );
  // Ctrl+Shift+F (как «компактный режим» в Google Документах) — весь экран и обратно; Esc — выйти.
  // Esc, который забрало открытое меню или подсказка в поле, сюда не доходит (окна слушают раньше, на document)
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.isComposing) return;
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && e.code === 'KeyF') {
        e.preventDefault();
        setZen();
      } else if (e.key === 'Escape' && !e.defaultPrevented && useNotesLayout.getState().zen) {
        e.preventDefault();
        setZen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const f = () => setKb(window.innerHeight - vv.height > 140);
    vv.addEventListener('resize', f);
    f();
    return () => vv.removeEventListener('resize', f);
  }, []);
  useEffect(() => {
    const f = () => tas.current.forEach((el) => autosize(el));
    window.addEventListener('resize', f);
    return () => window.removeEventListener('resize', f);
  }, []);
  useLayoutEffect(() => autosize(titleRef.current), [body?.title]);
  // при уходе со страницы — остановить запись и диктовку
  useEffect(
    () => () => {
      // запись не выбрасываем: сохраняется в свою заметку
      if (recRef.current) void saveRecordingTo(recRef.current);
      recRef.current = null;
      dictRef.current?.recog?.abort();
      aiAbort.current?.abort();
    },
    [],
  );
  // новая заметка — курсор в заголовок
  const autoFocused = useRef<ID | null>(null);
  useEffect(() => {
    if (!body || !openId || autoFocused.current === openId) return;
    autoFocused.current = openId;
    if (isBodyEmpty(body) && window.matchMedia('(hover: hover)').matches) titleRef.current?.focus();
  }, [body, openId]);

  // пришли по [[ссылке#разделу]] — прокрутить к заголовку и подсветить его
  useEffect(() => {
    if (!body || !openId) return;
    const sec = takeSection(openId);
    if (!sec) return;
    const id = sectionBlocks(body.blocks, sec)?.[0]?.id;
    if (!id) return void toast(t('Раздела «{section}» в заметке нет', { section: sec }));
    requestAnimationFrame(() => {
      const el = document.querySelector<HTMLElement>(`.nt-b[data-id="${id}"]`);
      if (!el) return;
      el.scrollIntoView({ block: 'start', behavior: 'smooth' });
      el.classList.add('is-flash');
      setTimeout(() => el.classList.remove('is-flash'), 1700);
    });
  }, [body, openId]);

  async function close() {
    if (recRef.current) await stopRec();
    dictRef.current?.recog?.stop();
    // пришли сюда по связи — «назад» возвращает к предыдущей заметке
    if (!backInTrail()) onClose();
  }

  // ---------- Операции с блоками ----------

  const patch = (id: ID, p: Partial<Block>, kind: 'struct' | 'type' = 'struct') =>
    editOpenBody((bd) => {
      const i = bd.blocks.findIndex((b) => b.id === id);
      if (i >= 0) bd.blocks[i] = { ...bd.blocks[i], ...p };
    }, kind);

  /** Вставить блоки после after (null — в конец). Пустой абзац на месте вставки заменяется */
  const insertBlocks = (after: ID | null, list: Block[], focusLast = false) => {
    if (!list.length) return;
    editOpenBody((bd) => {
      let i = after ? bd.blocks.findIndex((b) => b.id === after) : bd.blocks.length - 1;
      if (i < 0) i = bd.blocks.length - 1;
      const cur = bd.blocks[i];
      if (cur && cur.type === 'p' && !cur.text?.trim()) bd.blocks.splice(i, 1, ...list);
      else bd.blocks.splice(i + 1, 0, ...list);
      const lastIns = list[list.length - 1];
      const pos = bd.blocks.indexOf(lastIns);
      let tail: Block | null = null;
      if (isMedia(lastIns) && !bd.blocks[pos + 1]) {
        tail = newBlock('p');
        bd.blocks.push(tail);
      }
      if (focusLast) {
        if (isTextBlock(lastIns)) focusBlock(lastIns.id, 'end');
        else if (tail) focusBlock(tail.id, 0);
      }
    });
  };

  const anchorId = () => selId ?? lastFocus.current;

  function split(id: ID, text: string, pos: number) {
    // Enter на пустом подпункте — подняться на уровень выше (как в текстовых редакторах)
    const blocks0 = blocksNow();
    const cur = blocks0.find((b) => b.id === id);
    if (cur && isListBlock(cur) && !text.trim() && shiftLevel(blocks0, id, -1)) {
      shiftBlock(id, -1, true);
      return;
    }
    editOpenBody((bd) => {
      const i = bd.blocks.findIndex((b) => b.id === id);
      if (i < 0) return;
      const b = bd.blocks[i];
      if (LIST_TYPES.includes(b.type) && !text.trim()) {
        bd.blocks[i] = convertBlock({ ...b, text: '' }, 'p');
        focusBlock(id, 0);
        return;
      }
      // новый пункт — того же уровня, что и текущий
      const lv = isListBlock(b) ? listLevels(bd.blocks)[i] : 0;
      const lvl = lv ? { level: lv } : {};
      if (pos === 0 && text) {
        bd.blocks[i] = { ...b, text };
        bd.blocks.splice(i, 0, newBlock(LIST_TYPES.includes(b.type) ? b.type : 'p', LIST_TYPES.includes(b.type) ? lvl : {}));
        focusBlock(id, 0);
        return;
      }
      bd.blocks[i] = { ...b, text: text.slice(0, pos) };
      const nt = nextTypeAfter(b.type);
      const nb = newBlock(nt, { text: text.slice(pos), ...(LIST_TYPES.includes(nt) ? lvl : {}) });
      bd.blocks.splice(i + 1, 0, nb);
      focusBlock(nb.id, 0);
    });
  }

  function mergeBack(id: ID) {
    const blocks = blocksNow();
    const i = blocks.findIndex((b) => b.id === id);
    if (i < 0) return;
    const b = blocks[i];
    const prev = blocks[i - 1];
    // Backspace в начале подпункта — сначала на уровень выше, потом уже обычный текст
    if (isListBlock(b) && shiftLevel(blocks, id, -1)) {
      shiftBlock(id, -1, true);
      return;
    }
    if (b.type !== 'p') {
      editOpenBody((bd) => void (bd.blocks[i] = convertBlock(b, 'p')));
      focusBlock(id, 0);
      return;
    }
    if (!prev) return;
    if (isTextBlock(prev)) {
      const pl = prev.text?.length ?? 0;
      editOpenBody((bd) => {
        bd.blocks[i - 1] = { ...prev, text: (prev.text ?? '') + (b.text ?? '') };
        bd.blocks.splice(i, 1);
      });
      focusBlock(prev.id, pl);
    } else if (prev.type === 'divider') {
      editOpenBody((bd) => void bd.blocks.splice(i - 1, 1));
      focusBlock(id, 0);
    } else if (!b.text) {
      editOpenBody((bd) => void bd.blocks.splice(i, 1));
      tas.current.get(id)?.blur();
      setSelId(prev.id);
    }
  }

  function removeBlock(id: ID) {
    editOpenBody((bd) => {
      bd.blocks = bd.blocks.filter((b) => b.id !== id);
      if (!bd.blocks.length) bd.blocks.push(newBlock('p'));
    });
    if (selId === id) setSelId(null);
  }

  function moveBlock(id: ID, dir: -1 | 1) {
    editOpenBody((bd) => {
      const i = bd.blocks.findIndex((b) => b.id === id);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= bd.blocks.length) return;
      [bd.blocks[i], bd.blocks[j]] = [bd.blocks[j], bd.blocks[i]];
    });
  }

  /**
   * Подпункт: сдвинуть пункт списка вправо или влево (вместе с его подпунктами). Курсор остаётся, где был.
   * Нельзя — подсказка (quiet — без неё: Enter и Backspace тогда делают своё обычное)
   */
  function shiftBlock(id: ID, dir: 1 | -1, quiet = false): boolean {
    const blocks = blocksNow();
    const b = blocks.find((x) => x.id === id);
    const next = shiftLevel(blocks, id, dir);
    if (!next) {
      if (!quiet) toast(!b || !isListBlock(b) ? t('Отступ — у пунктов списка') : dir > 0 ? t('Сначала нужен пункт выше — подпункт идёт под ним') : t('Пункт уже на верхнем уровне'));
      return false;
    }
    const el = tas.current.get(id);
    const had = !!el && document.activeElement === el;
    const sel = el ? [el.selectionStart, el.selectionEnd] : null;
    editOpenBody((bd) => void (bd.blocks = next));
    if (had && sel) focusBlock(id, sel[0], sel[1]);
    return true;
  }

  function convert(id: ID, type: BlockType) {
    const b = blocksNow().find((x) => x.id === id);
    if (!b) return;
    if (type === 'image') return pickImage(id);
    if (type === 'audio') return void startRec(id);
    if (type === 'divider') {
      const p = newBlock('p');
      editOpenBody((bd) => {
        const i = bd.blocks.findIndex((x) => x.id === id);
        if (isTextBlock(b) && !b.text?.trim()) bd.blocks.splice(i, 1, newBlock('divider'), p);
        else bd.blocks.splice(i + 1, 0, newBlock('divider'), p);
      });
      focusBlock(p.id, 0);
      return;
    }
    if (isTextBlock(b)) {
      editOpenBody((bd) => {
        const i = bd.blocks.findIndex((x) => x.id === id);
        if (i >= 0) bd.blocks[i] = convertBlock(b, type);
      });
      focusBlock(id, 'end');
    } else insertBlocks(id, [newBlock(type)], true);
  }

  /** Меню «+»: пустой текстовый блок меняет тип, иначе — новый блок после текущего */
  /** «Встроить заметку»: абзац «![[» — откроется подсказка названий */
  function startEmbed(blockId: ID | undefined, replace?: boolean) {
    const id = blockId ?? anchorId();
    const cur = id ? blocksNow().find((x) => x.id === id) : undefined;
    const reuse = cur && cur.type === 'p' && (!cur.text?.trim() || (replace && cur.text === '/'));
    const b = reuse ? cur : newBlock('p');
    if (reuse) patch(b.id, { text: '![[' });
    else insertBlocks(id ?? null, [{ ...b, text: '![[' }]);
    focusBlock(b.id, 3);
    // подсказка — когда поле появится
    setTimeout(() => {
      const el = tas.current.get(b.id);
      if (el) setWiki({ blockId: b.id, from: 1, query: '', anchor: el, sel: 0 });
    }, 60);
  }

  /** «Вставить шаблон»: выбрать шаблон — его блоки встанут после текущего (пустой абзац заменят) */
  function pickTemplate(blockId: ID | undefined, replace?: boolean) {
    const id = blockId ?? anchorId();
    if (replace && id && blocksNow().find((x) => x.id === id)?.text === '/') patch(id, { text: '' });
    openTemplates({ insert: (list) => insertBlocks(id ?? null, list, true) });
  }

  function pickType(t: BlockType, blockId: ID | undefined, replace?: boolean) {
    const id = blockId ?? anchorId();
    // «/» из пустого блока убираем
    if (replace && id && blocksNow().find((x) => x.id === id)?.text === '/') patch(id, { text: '' });
    const b = id ? blocksNow().find((x) => x.id === id) : undefined;
    if (b && (replace || (isTextBlock(b) && !b.text?.trim()))) return convert(b.id, t);
    if (t === 'image') return pickImage(id ?? null);
    if (t === 'audio') return void startRec(id ?? null);
    if (t === 'divider') return insertBlocks(id ?? null, [newBlock('divider'), newBlock('p')], true);
    insertBlocks(id ?? null, [newBlock(t)], true);
  }

  /** Список или чек-лист: у текущего абзаца включить, повторно — снова обычный текст; курсора в тексте нет — новый пункт */
  function toggleType(type: BlockType) {
    const id = anchorId();
    const b = id ? blocksNow().find((x) => x.id === id) : undefined;
    if (b && isTextBlock(b)) convert(b.id, b.type === type ? 'p' : type);
    else insertBlocks(id, [newBlock(type)], true);
  }
  const toggleTodo = () => toggleType('todo');

  /** Стиль абзаца (обычный текст, заголовки, цитата…) из панели оформления */
  function setStyle(type: BlockType) {
    const id = anchorId();
    const b = id ? blocksNow().find((x) => x.id === id) : undefined;
    if (b && isTextBlock(b)) convert(b.id, type);
    else insertBlocks(id, [newBlock(type)], true);
  }

  function format(k: FormatKind) {
    const id = lastFocus.current;
    const el = id ? tas.current.get(id) : undefined;
    if (!id || !el) return toast(t('Поставьте курсор в текст'));
    const [open, closeM] = FORMAT_MARKS[k];
    const r = wrapSelection(el.value, el.selectionStart, el.selectionEnd, open, closeM);
    patch(id, { text: r.text });
    focusBlock(id, r.start, r.end);
  }

  /** Картинка готова (сжатие занимает время): в заметку, где её добавили, даже если открыли другую */
  function placeImage(noteId: ID | null, after: ID | null, src: string) {
    const img = newBlock('image', { src });
    if (noteId && useNotes.getState().openId !== noteId) void appendBlocksToNote(noteId, [img]);
    else insertBlocks(after, [img]);
  }

  function pickImage(after: ID | null) {
    const noteId = openId;
    void pickFile('image/*').then(async (f) => {
      if (!f) return;
      try {
        placeImage(noteId, after, await imageFileToDataUrl(f));
      } catch (e) {
        toast(e instanceof Error ? e.message : 'Не удалось добавить изображение');
      }
    });
  }

  /** «Вставить текст с фото»: распознанный текст — после блока, где стоял курсор (или в конец, если заметку сменили) */
  function photoText(after: ID | null) {
    const noteId = openId;
    void import('../photoText').then((m) =>
      m.openPhotoText({
        onInsert: (list) => {
          if (noteId && useNotes.getState().openId !== noteId) void appendBlocksToNote(noteId, list);
          else insertBlocks(after, list);
        },
      }),
    );
  }

  function transcriptToText(id: ID) {
    const b = blocksNow().find((x) => x.id === id);
    const tr = b?.transcript?.trim();
    if (!tr) return;
    const paras = (tr.match(/[^.!?…\n]+[.!?…]*/g) ?? [tr]).map((s) => s.trim()).filter(Boolean);
    // по 2–3 предложения в абзаце
    const out: Block[] = [];
    for (let i = 0; i < paras.length; i += 3) out.push(newBlock('p', { text: paras.slice(i, i + 3).join(' ') }));
    insertBlocks(id, out);
    toast(t('Расшифровка добавлена текстом'));
  }

  async function makeTask(id: ID) {
    const b = blocksNow().find((x) => x.id === id);
    if (!b?.text?.trim() || !openId) return toast(t('Пункт пустой'));
    const have = linked.get(id);
    if (have) return openTask(have.id);
    const task = await taskFromBlock(openId, b);
    if (task) toast(t('Задача создана во «Входящих»'), { label: t('Открыть'), run: () => openTask(task.id) });
    else toast(t('Не удалось создать задачу'));
  }

  // ---------- Ввод текста ----------

  function onText(id: ID, value: string, el: HTMLTextAreaElement) {
    const i = indexOf(id);
    if (i < 0) return;
    const b = blocksNow()[i];
    const old = b.text ?? '';
    const d = dictRef.current;
    if (d && d.id === id) {
      // ручной ввод останавливает диктовку
      d.dead = true;
      d.recog?.stop();
    }
    if (value === '/' && old === '') {
      patch(id, { text: value }, 'type');
      setMenu({ kind: 'type', anchor: el, blockId: id, replace: true });
      return;
    }
    if (b.type === 'p') {
      const sc = detectShortcut(old, value);
      if (sc) {
        if (sc.type === 'divider') {
          const p = newBlock('p');
          editOpenBody((bd) => void bd.blocks.splice(i, 1, newBlock('divider'), p));
          focusBlock(p.id, 0);
          return;
        }
        const caret = Math.max(0, el.selectionStart - (value.length - sc.text.length));
        editOpenBody((bd) => void (bd.blocks[i] = { id, type: sc.type, text: sc.text, ...(sc.type === 'todo' ? { checked: !!sc.checked } : {}) }));
        focusBlock(id, caret);
        return;
      }
    }
    // перевод строки с экранной клавиатуры (Android) — разбить блок
    if (b.type !== 'code' && countNl(value) > countNl(old)) {
      const caret = el.selectionStart;
      const nl = value.lastIndexOf('\n', caret - 1);
      if (nl >= 0) return split(id, value.slice(0, nl) + value.slice(nl + 1), nl);
    }
    patch(id, { text: value }, 'type');
    // «[[» — подсказка ссылки на заметку, карту или цель
    const m = WIKI_OPEN.exec(value.slice(0, el.selectionStart));
    if (m) setWiki((w) => ({ blockId: id, from: el.selectionStart - m[0].length, query: m[1], anchor: el, sel: w && w.blockId === id ? Math.min(w.sel, WIKI_MAX) : 0 }));
    else if (wiki) setWiki(null);
  }

  /** Вставить [[Название]] вместо набранного «[[…» */
  function chooseWiki(title: string) {
    const w = wiki;
    setWiki(null);
    if (!w) return;
    const el = tas.current.get(w.blockId);
    const b = blocksNow().find((x) => x.id === w.blockId);
    if (!el || !b) return;
    const text = b.text ?? '';
    const caret = Math.max(w.from, Math.min(el.selectionStart, text.length));
    // уже закрытые «]]» сразу после курсора не дублируем
    const tail = text.slice(caret).startsWith(']]') ? text.slice(caret + 2) : text.slice(caret);
    const link = `[[${title}]]`;
    patch(w.blockId, { text: text.slice(0, w.from) + link + tail });
    focusBlock(w.blockId, w.from + link.length);
  }

  /** Кнопка «Ссылка»: вставить «[[» у курсора — откроется подсказка */
  function startWiki() {
    const id = lastFocus.current;
    const el = id ? tas.current.get(id) : undefined;
    if (!id || !el) return toast(t('Поставьте курсор в текст'));
    const v = el.value;
    const s0 = el.selectionStart;
    const s1 = el.selectionEnd;
    // выделенный текст становится ссылкой
    if (s1 > s0) {
      const r = wrapSelection(v, s0, s1, '[[', ']]');
      patch(id, { text: r.text });
      return focusBlock(id, r.end + 2);
    }
    const text = v.slice(0, s0) + '[[' + v.slice(s0);
    patch(id, { text });
    focusBlock(id, s0 + 2);
    setWiki({ blockId: id, from: s0, query: '', anchor: el, sel: 0 });
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>, b: Block, el: HTMLTextAreaElement) {
    const mod = e.metaKey || e.ctrlKey;
    const key = e.key.toLowerCase();
    if (mod && (key === 'z' || key === 'я') && !e.shiftKey) {
      e.preventDefault();
      undoOpenBody();
      return;
    }
    if (mod && (((key === 'z' || key === 'я') && e.shiftKey) || key === 'y' || key === 'н')) {
      e.preventDefault();
      redoOpenBody();
      return;
    }
    if (mod && (key === 'b' || key === 'и')) {
      e.preventDefault();
      return format('bold');
    }
    if (mod && (key === 'i' || key === 'ш')) {
      e.preventDefault();
      return format('italic');
    }
    if (mod && (key === 'k' || key === 'л')) {
      e.preventDefault();
      return format('link');
    }
    // как в текстовых редакторах: по коду клавиши, чтобы работало и в русской раскладке
    if (mod && e.shiftKey && !e.altKey) {
      if (e.code === 'KeyX') {
        e.preventDefault();
        return format('strike');
      }
      if (e.code === 'KeyH') {
        e.preventDefault();
        return format('mark');
      }
      const list = LIST_KEYS[e.code];
      if (list) {
        e.preventDefault();
        return toggleType(list);
      }
    }
    if (mod && !e.shiftKey && !e.altKey && e.code === 'KeyE') {
      e.preventDefault();
      return format('code');
    }
    if (mod && e.altKey && !e.shiftKey && STYLE_KEYS[e.code]) {
      e.preventDefault();
      return convert(b.id, STYLE_KEYS[e.code]);
    }
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    // подсказка [[ссылки]]: стрелки — выбор, Enter/Tab — вставить, Esc — закрыть
    if (wiki && wiki.blockId === b.id) {
      const opts = wikiOptions(wiki.query, meta?.id ?? null, refreshWiki);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const n = opts.length;
        if (n) setWiki({ ...wiki, sel: (wiki.sel + (e.key === 'ArrowDown' ? 1 : n - 1)) % n });
        return;
      }
      if ((e.key === 'Enter' || e.key === 'Tab') && opts.length) {
        e.preventDefault();
        return chooseWiki(opts[Math.min(wiki.sel, opts.length - 1)].title);
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        return setWiki(null);
      }
    }
    // Tab / Shift+Tab в пункте списка — подпункт и обратно
    if (e.key === 'Tab' && !mod && !e.altKey && isListBlock(b)) {
      e.preventDefault();
      shiftBlock(b.id, e.shiftKey ? -1 : 1, true);
      return;
    }
    const s = el.selectionStart;
    const en = el.selectionEnd;
    const v = el.value;
    if (e.key === 'Enter') {
      if (b.type === 'code') {
        // Enter на пустой последней строке — выход из блока кода
        if (!e.shiftKey && s === en && s === v.length && v.endsWith('\n')) {
          e.preventDefault();
          split(b.id, v.slice(0, -1), v.length - 1);
        }
        return;
      }
      e.preventDefault();
      if (e.shiftKey && (b.type === 'p' || b.type === 'quote' || b.type === 'callout')) {
        patch(b.id, { text: v.slice(0, s) + '\n' + v.slice(en) }, 'type');
        focusBlock(b.id, s + 1);
        return;
      }
      split(b.id, v.slice(0, s) + v.slice(en), s);
      return;
    }
    if (e.key === 'Backspace' && s === 0 && en === 0) {
      e.preventDefault();
      mergeBack(b.id);
      return;
    }
    if ((e.key === 'ArrowUp' && s === 0 && en === 0) || (e.key === 'ArrowDown' && s === v.length)) {
      const blocks = blocksNow();
      const i = blocks.findIndex((x) => x.id === b.id);
      const step = e.key === 'ArrowUp' ? -1 : 1;
      for (let j = i + step; j >= 0 && j < blocks.length; j += step) {
        if (isTextBlock(blocks[j])) {
          e.preventDefault();
          focusBlock(blocks[j].id, step < 0 ? 'end' : 0, undefined, false);
          return;
        }
      }
      if (step < 0) {
        e.preventDefault();
        titleRef.current?.focus();
      }
    }
  }

  function onPaste(e: ClipboardEvent<HTMLTextAreaElement>, b: Block, el: HTMLTextAreaElement) {
    const text = e.clipboardData?.getData('text/plain') ?? '';
    // картинка — только если текста нет: Excel и OneNote кладут в буфер и текст, и картинку ячеек
    const file = text.trim() ? undefined : Array.from(e.clipboardData?.files ?? []).find((f) => f.type.startsWith('image/'));
    if (file) {
      e.preventDefault();
      const noteId = openId;
      void imageFileToDataUrl(file)
        .then((src) => placeImage(noteId, b.id, src))
        .catch(() => toast(t('Не удалось вставить изображение')));
      return;
    }
    if (b.type === 'code' || !text.includes('\n')) return;
    const parsed = markdownToBlocks(text);
    // один многострочный блок (код, цитата) — тоже разбираем сами: иначе браузер вставит текст как есть,
    // и быстрые сочетания разберут его неверно (лишние ```, «> » внутри цитаты)
    if (!parsed.length) return;
    e.preventDefault();
    const s = el.selectionStart;
    const before = el.value.slice(0, s);
    const after = el.value.slice(el.selectionEnd);
    const replaceHead = !before && b.type === 'p';
    // первый вставленный блок — не текст (разделитель): к тексту он не приклеивается, а идёт следом
    // один блок другого вида (код, цитата) в середину текста — отдельным блоком, а не приклеенным текстом
    const single = parsed.length === 1;
    const glue = replaceHead || (isTextBlock(parsed[0]) && !(single && parsed[0].type !== 'p'));
    const first = glue ? parsed[0] : newBlock('p');
    const rest = glue ? parsed.slice(1) : parsed;
    const last = rest[rest.length - 1];
    editOpenBody((bd) => {
      const i = bd.blocks.findIndex((x) => x.id === b.id);
      if (i < 0) return;
      // всё уместилось в первый блок — хвост строки остаётся в нём же
      const restEmpty = !rest.length;
      const head: Block = replaceHead
        ? { ...first, id: b.id, ...(restEmpty && after ? { text: (first.text ?? '') + after } : {}) }
        : { ...b, text: before + (first.text ?? '') + (restEmpty ? after : '') };
      const tail = restEmpty
        ? []
        : last && isTextBlock(last)
          ? [...rest.slice(0, -1), { ...last, text: (last.text ?? '') + after }]
          : after
            ? [...rest, newBlock('p', { text: after })]
            : rest;
      bd.blocks.splice(i, 1, head, ...tail);
      const lt = tail.length ? tail[tail.length - 1] : head;
      if (lt && isTextBlock(lt)) focusBlock(lt.id, Math.max(0, (lt.text ?? '').length - after.length));
    });
  }

  // ---------- Голос ----------

  function toggleDictation() {
    const cur = dictRef.current;
    if (cur) {
      cur.recog?.stop();
      return;
    }
    if (!speechSupported()) return toast(t('Диктовка не поддерживается в этом браузере. Попробуйте Safari или Chrome.'));
    if (recRef.current) return;
    let id = lastFocus.current;
    let b = id ? blocksNow().find((x) => x.id === id) : undefined;
    if (!b || !isTextBlock(b) || b.type === 'code') {
      const nb = newBlock('p');
      insertBlocks(anchorId(), [nb]);
      id = nb.id;
      b = nb;
    }
    const st: { id: ID; base: string; recog: Recognizer | null; dead?: boolean } = { id: id!, base: b.text ?? '', recog: null };
    dictRef.current = st;
    setDict({ interim: '' });
    st.recog = startRecognition({
      onText: (fin, interim) => {
        if (st.dead) return;
        setDict({ interim });
        if (!fin) return;
        const sep = st.base && !/\s$/.test(st.base) ? ' ' : '';
        const text = st.base + sep + (st.base.trim() ? fin : fin.charAt(0).toUpperCase() + fin.slice(1));
        if (indexOf(st.id) >= 0) patch(st.id, { text }, 'type');
      },
      onEnd: () => {
        if (dictRef.current === st) dictRef.current = null;
        setDict(null);
      },
      onError: (msg) => toast(msg),
    });
    if (!st.recog) {
      dictRef.current = null;
      setDict(null);
      toast(t('Не удалось запустить диктовку'));
    }
  }

  async function startRec(after: ID | null = anchorId()) {
    if (recRef.current) return;
    if (!recordingSupported()) return toast(t('Запись голоса не поддерживается в этом браузере'));
    dictRef.current?.recog?.stop();
    tas.current.forEach((el) => el.blur());
    try {
      const r = await startRecording({
        onTick: (sec) => setRec((x) => (x ? { ...x, sec } : x)),
        onLimit: () => {
          toast(t('Запись остановлена: максимум {n} минут', { n: MAX_AUDIO_SEC / 60 }));
          void stopRec();
        },
      });
      const st: RecState = { r, noteId: openId!, after, final: '', recog: null };
      recRef.current = st;
      setRec({ sec: 0, text: '' });
      // на iPhone распознавание во время записи может заглушить микрофон — там только запись
      if (speechSupported() && !isIOS()) {
        st.recog = startRecognition({
          onText: (fin, interim) => {
            st.final = fin;
            setRec((x) => (x ? { ...x, text: (fin + ' ' + interim).trim() } : x));
          },
          onEnd: () => st.ended?.(),
        });
      }
    } catch (e) {
      toast(e instanceof Error ? e.message : t('Не удалось начать запись'));
    }
  }

  async function stopRec() {
    const st = recRef.current;
    if (!st) return;
    recRef.current = null;
    setRec((x) => (x ? { ...x, saving: true } : x));
    const waitText = st.recog
      ? new Promise<void>((res) => {
          st.ended = res;
          st.recog!.stop();
          setTimeout(res, 1800);
        })
      : Promise.resolve();
    try {
      const [{ src, duration }] = await Promise.all([st.r.stop(), waitText]);
      const audio = newBlock('audio', { src, duration, ...(st.final.trim() ? { transcript: st.final.trim() } : {}) });
      // пока сохранялось, открыли другую заметку — запись в свою, а не в открытую
      if (useNotes.getState().openId === st.noteId && useNotes.getState().openBody) insertBlocks(st.after, [audio]);
      else await appendBlocksToNote(st.noteId, [audio]);
    } catch (e) {
      toast(e instanceof Error ? e.message : t('Не удалось сохранить запись'));
    } finally {
      setRec(null);
    }
  }

  function cancelRec() {
    const st = recRef.current;
    recRef.current = null;
    st?.r.cancel();
    st?.recog?.abort();
    setRec(null);
  }

  // ---------- ИИ ----------

  async function runAI(kind: NoteAIKind) {
    const b = useNotes.getState().openBody;
    const id = openId;
    if (!b || !id) return;
    if (isBodyEmpty(b)) return toast(t('Заметка пустая'));
    const ac = new AbortController();
    aiAbort.current = ac;
    setAi({ kind, chars: 0 });
    try {
      const res = await runNoteAI(kind, b, (s) => setAi((x) => (x ? { ...x, chars: s.length } : x)), ac.signal);
      if (useNotes.getState().openId !== id) return;
      // «улучшить» заменяет текст ответом по тексту на момент запроса: что набрали за это время — пропало бы
      const now = useNotes.getState().openBody;
      const textOf = (x: NoteBody) => JSON.stringify(x.blocks.filter((k) => k.type !== 'image' && k.type !== 'audio').map((k) => [k.type, k.text ?? '']));
      if (kind === 'improve' && now && textOf(now) !== textOf(b)) {
        toast(t('Заметку изменили, пока ИИ работал, — улучшение не применено. Запустите ещё раз'));
        return;
      }
      if (now) void keepVersion(id, now);
      editOpenBody((bd) => void (bd.blocks = applyNoteAI(kind, bd.blocks, res)));
      toast(kind === 'improve' ? t('Текст улучшен') : t('Готово'), { label: t('Отменить'), run: undoOpenBody });
    } catch (e) {
      if (e instanceof AIError) {
        // текст ошибки — из ../ai/claude: русский или уже переведённый
        if (e.message === 'Остановлено' || e.message === t('Остановлено')) return;
        // не вошли в аккаунт — кнопка туда, где входят
        const signIn = e.message === t('Войдите в аккаунт, чтобы пользоваться ИИ.');
        toast(e.message, signIn ? { label: t('Настройки'), run: () => useApp.getState().go('settings') } : undefined);
      } else toast(t('Ошибка ИИ: {error}', { error: e instanceof Error ? e.message : String(e) }));
    } finally {
      if (aiAbort.current === ac) aiAbort.current = null;
      setAi(null);
    }
  }

  // ---------- Заметка целиком ----------

  /** Текст целиком: у заметки дня — вместе с общей записью дня */
  async function whole(): Promise<NoteBody | null> {
    const b = useNotes.getState().openBody;
    return b && meta?.day ? { ...b, blocks: await blocksWithJournal(b.blocks, meta.day) } : b;
  }

  async function share() {
    const b = await whole();
    if (!b) return;
    const text = noteToMarkdown(b);
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: b.title || t('Заметка'), text });
        return;
      } catch (e) {
        if (e instanceof DOMException && e.name === 'AbortError') return;
      }
    }
    await copyText();
  }

  async function copyText() {
    const b = await whole();
    if (!b) return;
    try {
      await navigator.clipboard.writeText(noteToMarkdown(b));
      toast(t('Текст заметки скопирован'));
    } catch {
      toast(t('Не удалось скопировать'));
    }
  }

  async function exportAs(kind: NoteFile) {
    const b = useNotes.getState().openBody;
    if (!b) return;
    try {
      await (await import('../exportFile')).exportNote(kind, b, meta?.day);
    } catch {
      toast(t('Не удалось сохранить файл'));
    }
  }

  async function newFolderAndMove() {
    if (!openId) return;
    const name = (await askText(t('Новая папка'), { placeholder: t('Название') }))?.trim();
    if (!name) return;
    const f = addFolder(name);
    if (f) moveNote(openId, f.id);
  }

  // ---------- Обработчики блоков (стабильный объект) ----------

  const api = useRef<BlockCtx>(null as unknown as BlockCtx);
  api.current = {
    register: (id, el) => {
      if (el) tas.current.set(id, el);
      else if (tas.current.get(id)?.isConnected === false) tas.current.delete(id);
    },
    onFocus: (id) => {
      lastFocus.current = id;
      setFocusId(id);
      setSelId(null);
    },
    onText,
    onKeyDown,
    onPaste,
    toggle: (id) => {
      const b = blocksNow().find((x) => x.id === id);
      if (b) patch(id, { checked: !b.checked });
    },
    patch,
    menu: (id, anchor) => setMenu({ kind: 'block', anchor, blockId: id }),
    select: (id) => {
      setSelId(id);
      lastFocus.current = null;
    },
    transcriptToText,
    viewImage: (src) => setViewer(src),
    openTask: (id) => {
      const x = linked.get(id);
      if (x) openTask(x.id);
    },
  };
  const ctx = useMemo<BlockCtx>(
    () => ({
      register: (id, el) => api.current.register(id, el),
      onFocus: (id) => api.current.onFocus(id),
      onText: (id, v, el) => api.current.onText(id, v, el),
      onKeyDown: (e, b, el) => api.current.onKeyDown(e, b, el),
      onPaste: (e, b, el) => api.current.onPaste(e, b, el),
      toggle: (id) => api.current.toggle(id),
      patch: (id, p, k) => api.current.patch(id, p, k),
      menu: (id, a) => api.current.menu(id, a),
      select: (id) => api.current.select(id),
      transcriptToText: (id) => api.current.transcriptToText(id),
      viewImage: (src) => api.current.viewImage(src),
      openTask: (id) => api.current.openTask(id),
    }),
    [],
  );

  if (!openId) return null;
  if (shut && meta) {
    return (
      <div className="nt-editor">
        <LockedPlace title={meta.title} />
        <UnlockNoteSheet onClose={onClose} />
      </div>
    );
  }
  if (missing && meta) {
    return (
      <div className="nt-editor">
        <div className="nt-missing">
          <h3>{meta.title || t('Заметка')}</h3>
          <p className="muted">
            {t('Текст этой заметки ещё не пришёл на это устройство. Он появится после синхронизации — проверьте связь. Очень большие заметки (с крупными фото) хранятся только на устройстве, где их создали.')}
          </p>
          <div className="row nt-missing-acts">
            <button className="btn" onClick={onClose}>
              {t('Закрыть')}
            </button>
            <button className="btn btn-primary" onClick={() => void openNote(openId, true)}>
              {t('Проверить снова')}
            </button>
          </div>
        </div>
      </div>
    );
  }
  if (!body || !meta) {
    return (
      <div className="nt-editor">
        <div className="loading">
          <div className="spinner" />
        </div>
      </div>
    );
  }

  const levels = listLevels(body.blocks);
  const nums = listNumbers(body.blocks, levels);
  /** под каким блоком общая запись дня: «Итоги дня», а если раздел убрали — в конце */
  const journalAt = meta.day ? resultsHeading(body.blocks) : -1;
  const isTpl = isTemplateNote(meta, templateFolderIds(data));
  const menuBlock = menu?.blockId ? body.blocks.find((b) => b.id === menu.blockId) : undefined;
  const menuBlockIdx = menuBlock ? body.blocks.indexOf(menuBlock) : -1;
  const focusedBlock = focusId ? body.blocks.find((b) => b.id === focusId) : undefined;
  const curType = focusedBlock && isTextBlock(focusedBlock) ? focusedBlock.type : undefined;
  // отступ пункта списка: можно ли влево и вправо
  const [canOut, canIn] = canShift(body.blocks, focusId);
  const inList = !!focusedBlock && isListBlock(focusedBlock);
  const keep = (e: { preventDefault(): void }) => e.preventDefault();
  const tb = (label: string, icon: ReactNode, onClick: (el: HTMLElement) => void, opts: { active?: boolean; disabled?: boolean; cls?: string } = {}) => (
    <button
      className={`nt-tool${opts.active ? ' active' : ''}${opts.cls ? ' ' + opts.cls : ''}`}
      onPointerDown={keep}
      onMouseDown={keep}
      onClick={(e) => onClick(e.currentTarget)}
      disabled={opts.disabled}
      aria-label={label}
      title={label}
    >
      {icon}
    </button>
  );

  return (
    <div
      className={`nt-editor${kb ? ' kb-open' : ''}${page ? ' as-page' : ''}${zen ? ' is-zen' : ''}${zen && zenTools ? ' zen-tools' : ''}`}
      // картинку перетащили в заметку — вставить (иначе браузер открыл бы файл и ушёл со страницы)
      onDragOver={(e) => {
        if (e.dataTransfer?.types?.includes('Files')) e.preventDefault();
      }}
      onDrop={(e) => {
        const files = Array.from(e.dataTransfer?.files ?? []).filter((f) => f.type.startsWith('image/'));
        if (!files.length) return;
        e.preventDefault();
        const noteId = openId;
        const after = focusId ?? body.blocks[body.blocks.length - 1]?.id ?? null;
        for (const f of files.slice(0, 10))
          void imageFileToDataUrl(f)
            .then((src) => placeImage(noteId, after, src))
            .catch(() => toast(t('Не удалось вставить изображение')));
      }}
    >
      <div className="nt-ed-head">
        <button className="icon-btn nt-back" onClick={() => void close()} aria-label={hasNoteTrail() ? t('Назад к предыдущей заметке') : t('Назад к заметкам')}>
          <ChevronLeft />
          <span className="nt-back-text">{hasNoteTrail() ? t('Назад') : t('Заметки')}</span>
        </button>
        <button className="nt-folder-chip" onClick={(e) => setMenu({ kind: 'folder', anchor: e.currentTarget })} style={folder ? ({ '--fc': folder.color } as CSSProperties) : undefined}>
          {folder ? (folder.emoji ? folder.emoji + ' ' : '') + (data ? folderPath(data.folders, folder.id).map((f) => f.name).join(' › ') : folder.name) : t('Без папки')}
          <ChevronDown size={14} />
        </button>
        <div className="grow" />
        {/* «весь экран» — в шапке, а не в конце панели оформления: на планшете панель прокручивается и кнопку не видно */}
        <button className="icon-btn nt-desk-only" onClick={() => setZen(true)} title={t('На весь экран') + ' · ' + MOD + SHIFT + 'F'} aria-label={t('На весь экран')}>
          <Maximize2 />
        </button>
        <button className={`icon-btn${meta.pinned ? ' active' : ''}`} onClick={() => togglePin(meta.id)} aria-label={meta.pinned ? t('Открепить') : t('Закрепить')}>
          {meta.pinned ? <PinOff /> : <Pin />}
        </button>
        <button className="icon-btn" onClick={(e) => setMenu({ kind: 'note', anchor: e.currentTarget })} aria-label={t('Ещё')}>
          <MoreHorizontal />
        </button>
      </div>

      {/* панель оформления (компьютер и планшет): всё под рукой, как в текстовом редакторе; на телефоне — нижняя панель */}
      <div className="nt-ribbon" role="toolbar" aria-label={t('Оформление текста')}>
        <button className="nt-style-btn" onPointerDown={keep} onMouseDown={keep} onClick={(e) => setMenu({ kind: 'style', anchor: e.currentTarget })} title={t('Стиль абзаца')} aria-label={t('Стиль абзаца')}>
          <span className="ellipsis">{BLOCK_LABELS[curType && STYLE_TYPES.includes(curType) ? curType : 'p']}</span>
          <ChevronDown size={14} />
        </button>
        <span className="nt-rb-sep" />
        {tb(t('Жирный') + ' · ' + MOD + 'B', <Bold />, () => format('bold'))}
        {tb(t('Курсив') + ' · ' + MOD + 'I', <Italic />, () => format('italic'))}
        {tb(t('Зачёркнутый') + ' · ' + MOD + SHIFT + 'X', <Strikethrough />, () => format('strike'))}
        {tb(t('Выделение цветом') + ' · ' + MOD + SHIFT + 'H', <Highlighter />, () => format('mark'))}
        {tb(t('Код') + ' · ' + MOD + 'E', <Code />, () => format('code'))}
        {tb(t('Ссылка') + ' · ' + MOD + 'K', <Link />, () => format('link'))}
        <span className="nt-rb-sep" />
        {tb(BLOCK_LABELS.bullet + ' · ' + MOD + SHIFT + '8', <List />, () => toggleType('bullet'), { active: curType === 'bullet' })}
        {tb(BLOCK_LABELS.number + ' · ' + MOD + SHIFT + '7', <ListOrdered />, () => toggleType('number'), { active: curType === 'number' })}
        {tb(BLOCK_LABELS.todo + ' · ' + MOD + SHIFT + '9', <SquareCheck />, () => toggleType('todo'), { active: curType === 'todo' })}
        {tb(t('Уменьшить отступ') + ' · ' + SHIFT + 'Tab', <IndentDecrease />, () => focusId && shiftBlock(focusId, -1), { disabled: !canOut })}
        {tb(t('Увеличить отступ') + ' · Tab', <IndentIncrease />, () => focusId && shiftBlock(focusId, 1), { disabled: !canIn })}
        <span className="nt-rb-sep" />
        {tb(t('Вставить'), <Plus />, (el) => setMenu({ kind: 'type', anchor: el }))}
        {tb(t('Фото'), <ImageIcon />, () => pickImage(anchorId()))}
        {tb(BLOCK_LABELS.divider, <Minus />, () => pickType('divider', undefined))}
        {tb(t('Ссылка на заметку'), <Link2 />, startWiki)}
        <span className="nt-rb-sep" />
        {tb(t('Диктовка'), <Mic />, toggleDictation, { active: !!dict })}
        {tb(t('Голосовая запись'), <AudioLines />, () => void startRec(), { disabled: !!rec })}
        {tb(t('Действия с блоком'), <MoreHorizontal />, (el) => {
          const id = anchorId();
          if (id && blocksNow().some((b) => b.id === id)) setMenu({ kind: 'block', anchor: el, blockId: id });
          else toast(t('Выберите блок'));
        })}
        <span className="grow" />
        {tb(t('Отменить') + ' · ' + MOD + 'Z', <Undo2 />, undoOpenBody, { disabled: !canUndo })}
        {tb(t('Повторить') + ' · ' + MOD + 'Y', <Redo2 />, redoOpenBody, { disabled: !canRedo })}
        <span className="nt-rb-sep" />
        {tb(page ? t('Обычный вид') : t('Вид листа'), <FileText />, togglePage, { active: page })}
        {/* панель видна и во «весь экран» — оттуда же и выход (угловых кнопок тогда нет) */}
        {zen && tb(t('Скрыть панель оформления'), <PanelTop />, toggleZenTools, { active: true })}
        {zen && tb(t('Выйти из полноэкранного режима') + ' · Esc', <Minimize2 />, () => setZen(false), { active: true })}
      </div>

      {/* «весь экран»: панели нет — свои кнопки в углу листа */}
      {zen && (
        <div className="nt-zen-bar">
          <button className="icon-btn nt-desk-only" onClick={toggleZenTools} title={t('Панель оформления')} aria-label={t('Панель оформления')}>
            <PanelTop />
          </button>
          <button className="icon-btn" onClick={() => setZen(false)} title={t('Выйти из полноэкранного режима') + ' · Esc'} aria-label={t('Выйти из полноэкранного режима')}>
            <Minimize2 />
          </button>
        </div>
      )}

      <div className="nt-scroll">
        <div className="nt-doc">
          <textarea
            ref={titleRef}
            className="nt-title"
            rows={1}
            value={body.title}
            placeholder={t('Заголовок')}
            enterKeyHint="next"
            onChange={(e) => editOpenBody((bd) => void (bd.title = e.target.value.replace(/\n/g, ' ')), 'type')}
            onFocus={() => setFocusId(null)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' && e.key !== 'ArrowDown') return;
              e.preventDefault();
              const first = body.blocks[0];
              if (first && isTextBlock(first)) focusBlock(first.id, 0, undefined, false);
              else {
                const p = newBlock('p');
                editOpenBody((bd) => void bd.blocks.unshift(p));
                focusBlock(p.id, 0);
              }
            }}
          />
          {isTpl && (
            <div className="nt-tpl-banner">
              <LayoutTemplate size={16} />
              <span className="grow">
                <b>{t('Это шаблон.')}</b>{' '}
                {t('{vars} и другие подстановки заполнятся в новой заметке.', { vars: [0, 1, 4].map((i) => `{{${TEMPLATE_VARS[i].name}}}`).join(', ') })}
              </span>
              <button className="nt-ai-btn" onClick={() => void createFromTemplate(meta.id)}>
                <Plus size={14} /> {t('Заметка по шаблону')}
              </button>
            </div>
          )}
          <div className="nt-info faint tiny">
            {noteDate(meta.updatedAt)}
            {!!meta.wordCount && ` · ${t('{n} сл.', { n: meta.wordCount })}`}
            {!!meta.todoTotal && ` · ✓ ${meta.todoDone ?? 0}/${meta.todoTotal}`}
            {remind && (
              <button type="button" className="nt-remind" onClick={(e) => setMenu({ kind: 'remind', anchor: e.currentTarget })} aria-label={t('Напоминание') + ': ' + remind}>
                <Bell size={13} aria-hidden="true" /> {remind}
              </button>
            )}
          </div>
          <div className="nt-blocks">
            {body.blocks.map((b, i) => (
              <Fragment key={b.id}>
                <BlockView b={b} num={nums[i]} lvl={levels[i]} sole={body.blocks.length === 1 && b.type === 'p'} selected={selId === b.id} task={linked.has(b.id) ? whenLabel(linked.get(b.id)!) : undefined} ctx={ctx} />
                {i === journalAt && <DayJournal key={meta.day} ymd={meta.day!} />}
              </Fragment>
            ))}
            {!!meta.day && journalAt < 0 && <DayJournal key={meta.day} ymd={meta.day} />}
          </div>
          <div
            className="nt-tail"
            onClick={() => {
              const last = body.blocks[body.blocks.length - 1];
              if (last && isTextBlock(last) && !last.text) return focusBlock(last.id, 0, undefined, false);
              const p = newBlock('p');
              editOpenBody((bd) => void bd.blocks.push(p));
              focusBlock(p.id, 0);
            }}
          />
        </div>
      </div>

      {(dict || ai) && (
        <div className="nt-status">
          {dict && (
            <>
              <span className="nt-rec-dot" />
              <span className="grow ellipsis">{dict.interim || t('Говорите…')}</span>
              <button className="btn btn-sm" onPointerDown={keep} onClick={toggleDictation}>
                {t('Готово')}
              </button>
            </>
          )}
          {ai && (
            <>
              <Loader2 size={16} className="spin" />
              <span className="grow ellipsis">
                {NOTE_AI_LABELS[ai.kind]}… {ai.chars ? t('{n} симв.', { n: ai.chars }) : ''}
              </span>
              <button className="btn btn-sm" onClick={() => aiAbort.current?.abort()}>
                {t('Стоп')}
              </button>
            </>
          )}
        </div>
      )}

      {rec ? (
        <div className="nt-toolbar nt-recbar">
          <button className="icon-btn" onClick={cancelRec} disabled={rec.saving} aria-label={t('Отменить запись')}>
            <X />
          </button>
          <span className="nt-rec-dot" />
          <span className="nt-rec-time">
            {fmtDuration(rec.sec)} <span className="faint">/ {fmtDuration(MAX_AUDIO_SEC)}</span>
          </span>
          <span className="grow ellipsis small muted">{rec.saving ? t('Сохраняю…') : rec.text || t('Идёт запись')}</span>
          <button className="nt-rec-stop" onClick={() => void stopRec()} disabled={rec.saving} aria-label={t('Остановить и сохранить')}>
            <Square size={16} fill="currentColor" />
          </button>
        </div>
      ) : (
        <div className="nt-toolbar">
          <div className="nt-tools">
            {tb(t('Добавить блок'), <Plus />, (el) => setMenu({ kind: 'type', anchor: el }))}
            {tb(t('Чек-лист'), <SquareCheck />, toggleTodo, { active: focusedBlock?.type === 'todo' })}
            {/* в пункте списка — сразу и отступ: подпункт одним касанием */}
            {inList && tb(t('Уменьшить отступ'), <IndentDecrease />, () => focusId && shiftBlock(focusId, -1), { disabled: !canOut })}
            {inList && tb(t('Увеличить отступ'), <IndentIncrease />, () => focusId && shiftBlock(focusId, 1), { disabled: !canIn })}
            {tb(t('Оформление@@text'), <Bold />, (el) => setMenu({ kind: 'format', anchor: el }))}
            {tb(t('Ссылка на заметку'), <Link2 />, startWiki)}
            {tb(t('Фото'), <ImageIcon />, () => pickImage(anchorId()))}
            {tb(t('Диктовка'), <Mic />, toggleDictation, { active: !!dict })}
            {tb(t('Голосовая запись'), <AudioLines />, () => void startRec())}
            {tb(t('Отменить'), <Undo2 />, undoOpenBody, { disabled: !canUndo })}
            {tb(t('Действия с блоком'), <MoreHorizontal />, (el) => {
              const id = anchorId();
              if (id && blocksNow().some((b) => b.id === id)) setMenu({ kind: 'block', anchor: el, blockId: id });
              else toast(t('Выберите блок'));
            })}
          </div>
          {kb && tb(t('Скрыть клавиатуру'), <ChevronDown />, () => (document.activeElement as HTMLElement | null)?.blur(), { cls: 'nt-tool-kb' })}
        </div>
      )}

      {wiki &&
        (() => {
          const opts = wikiOptions(wiki.query, meta.id, refreshWiki);
          if (!opts.length) return null;
          return (
            <NtMenu anchor={wiki.anchor} onClose={() => setWiki(null)} keepFocus className="nt-wiki-menu">
              <MenuLabel>{t('Ссылка на…')}</MenuLabel>
              {opts.map((o, i) => {
                const Icon = KIND_ICON[o.kind];
                return (
                  <MenuItem
                    key={o.kind + o.title + (o.create ? '+' : '')}
                    icon={o.create ? <Plus size={17} /> : o.section ? <Hash size={17} /> : <Icon size={17} />}
                    label={o.create ? t('Создать «{title}»', { title: o.title }) : (o.section ?? o.title)}
                    hint={o.create ? undefined : o.section ? t('Раздел') : KIND_LABEL[o.kind]}
                    active={i === Math.min(wiki.sel, opts.length - 1)}
                    onClick={() => chooseWiki(o.title)}
                  />
                );
              })}
            </NtMenu>
          );
        })()}

      {menu?.kind === 'type' && (
        <NtMenu anchor={menu.anchor} onClose={() => setMenu(null)} keepFocus>
          <TypeMenuItems
            current={menu.replace ? undefined : focusedBlock?.type}
            withMedia
            onPick={(t) => pickType(t, menu.blockId, menu.replace)}
            onEmbed={() => startEmbed(menu.blockId, menu.replace)}
            onTemplate={() => pickTemplate(menu.blockId, menu.replace)}
            onPhotoText={() => photoText(menu.blockId ?? anchorId() ?? null)}
          />
        </NtMenu>
      )}
      {menu?.kind === 'format' && (
        <NtMenu anchor={menu.anchor} onClose={() => setMenu(null)} keepFocus>
          <FormatMenuItems onPick={format} />
        </NtMenu>
      )}
      {menu?.kind === 'style' && (
        <NtMenu anchor={menu.anchor} onClose={() => setMenu(null)} keepFocus>
          <MenuLabel>{t('Стиль абзаца')}</MenuLabel>
          {STYLE_TYPES.map((st) => (
            <MenuItem key={st} icon={BLOCK_ICONS[st]} label={BLOCK_LABELS[st]} hint={STYLE_HINTS[st]} active={(curType ?? 'p') === st} onClick={() => setStyle(st)} />
          ))}
        </NtMenu>
      )}
      {menu?.kind === 'block' && menuBlock && (
        <NtMenu anchor={menu.anchor} onClose={() => setMenu(null)} keepFocus>
          <BlockMenuItems
            b={menuBlock}
            first={menuBlockIdx === 0}
            last={menuBlockIdx === body.blocks.length - 1}
            shift={canShift(body.blocks, menuBlock.id)}
            hasTask={linked.has(menuBlock.id)}
            a={{
              indent: (dir) => shiftBlock(menuBlock.id, dir),
              convert: (t) => convert(menuBlock.id, t),
              move: (dir) => moveBlock(menuBlock.id, dir),
              duplicate: () => insertBlocks(menuBlock.id, cloneBlocks([menuBlock])),
              remove: () => removeBlock(menuBlock.id),
              makeTask: () => void makeTask(menuBlock.id),
              toText: () => transcriptToText(menuBlock.id),
              view: () => menuBlock.src && setViewer(menuBlock.src),
            }}
          />
        </NtMenu>
      )}
      {menu?.kind === 'folder' && data && (
        <NtMenu anchor={menu.anchor} onClose={() => setMenu(null)}>
          <MenuLabel>{t('Папка')}</MenuLabel>
          <FolderPickItems folders={data.folders} current={meta.folderId} onPick={(id) => moveNote(meta.id, id)} />
          <MenuSep />
          <MenuItem icon={<FolderPlus size={17} />} label={t('Новая папка…')} onClick={() => void newFolderAndMove()} />
        </NtMenu>
      )}
      {menu?.kind === 'remind' && (
        <NtMenu anchor={menu.anchor} onClose={() => setMenu(null)}>
          <MenuItem icon={<Bell size={17} />} label={t('Изменить напоминание')} onClick={() => void askNoteReminder(meta.id)} />
          <MenuItem icon={<BellOff size={17} />} label={t('Убрать напоминание')} onClick={() => clearNoteReminder(meta.id)} />
        </NtMenu>
      )}
      {menu?.kind === 'export' && (
        <NtMenu anchor={menu.anchor} onClose={() => setMenu(null)}>
          <MenuLabel>{t('Сохранить файлом')}</MenuLabel>
          <MenuItem icon={<FileText size={17} />} label="PDF" onClick={() => void exportAs('pdf')} />
          <MenuItem icon={<FileType size={17} />} label="Word" onClick={() => void exportAs('docx')} />
          <MenuItem icon={<FileCode size={17} />} label="Markdown" onClick={() => void exportAs('md')} />
        </NtMenu>
      )}
      {menu?.kind === 'note' && (
        <NtMenu anchor={menu.anchor} onClose={() => setMenu(null)}>
          <MenuItem icon={<Bell size={17} />} label={remind ? t('Изменить напоминание') : t('Напомнить')} onClick={() => void askNoteReminder(meta.id)} />
          {remind && <MenuItem icon={<BellOff size={17} />} label={t('Убрать напоминание')} onClick={() => clearNoteReminder(meta.id)} />}
          <MenuItem icon={meta.pinned ? <PinOff size={17} /> : <Pin size={17} />} label={meta.pinned ? t('Открепить') : t('Закрепить')} onClick={() => togglePin(meta.id)} />
          <MenuItem icon={<FolderInput size={17} />} label={t('Переместить в папку')} onClick={() => setTimeout(() => setMenu({ kind: 'folder', anchor: menu.anchor }), 0)} />
          <MenuItem icon={zen ? <Minimize2 size={17} /> : <Maximize2 size={17} />} label={zen ? t('Выйти из полноэкранного режима') : t('На весь экран')} onClick={() => setZen()} />
          <MenuItem icon={<Share2 size={17} />} label={t('Поделиться')} onClick={() => void share()} />
          <MenuItem icon={<Copy size={17} />} label={t('Копировать текст')} onClick={() => void copyText()} />
          <MenuItem icon={<Download size={17} />} label={t('Сохранить файлом')} onClick={() => setTimeout(() => setMenu({ kind: 'export', anchor: menu.anchor }), 0)} />
          <MenuItem icon={<History size={17} />} label={t('История версий')} onClick={() => setHistory(true)} />
          {meta.locked ? (
            <>
              <MenuItem icon={<Lock size={17} />} label={t('Закрыть сейчас')} onClick={() => void openNote(null).then(closeNotes)} />
              <MenuItem icon={<LockOpen size={17} />} label={t('Снять замок')} onClick={() => void askUnlockNote(meta.id)} />
            </>
          ) : (
            <MenuItem icon={<Lock size={17} />} label={t('Закрыть кодом')} onClick={() => void askLockNote(meta.id)} />
          )}
          <MenuItem icon={<ScanText size={17} />} label={t('Вставить текст с фото')} onClick={() => photoText(anchorId() ?? null)} />
          <MenuSep />
          {(Object.keys(NOTE_AI_LABELS) as NoteAIKind[]).map((k) => (
            <MenuItem key={k} icon={<Sparkles size={17} />} label={NOTE_AI_LABELS[k]} onClick={() => void runAI(k)} />
          ))}
          <MenuSep />
          <MenuItem
            icon={<Copy size={17} />}
            label={t('Дублировать')}
            onClick={() =>
              void duplicateNote(meta.id).then((m) => {
                if (m) void openNote(m.id);
              })
            }
          />
          <MenuItem icon={<Trash2 size={17} />} label={t('Удалить')} danger onClick={() => trashNote(meta.id)} />
        </NtMenu>
      )}

      {history && (
        <Suspense fallback={null}>
          <NoteHistory noteId={meta.id} onClose={() => setHistory(false)} />
        </Suspense>
      )}

      {viewer && (
        <div className="modal-backdrop nt-viewer" onPointerDown={(e) => e.target === e.currentTarget && setViewer(null)}>
          <img src={viewer} alt="" onClick={() => setViewer(null)} />
          <button className="icon-btn nt-viewer-close" onClick={() => setViewer(null)} aria-label={t('Закрыть')}>
            <X />
          </button>
        </div>
      )}
    </div>
  );
}
