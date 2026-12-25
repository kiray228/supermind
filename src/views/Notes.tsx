import { LOCALE, t } from '../i18n/index';
import { fmtDate } from '../i18n/dates';
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, Bell, BellOff, BookOpen, Check, ChevronDown, ChevronRight, ChevronsDown, ChevronsLeft, ChevronsRight, ChevronsUp, Copy, Download, Newspaper, NotebookPen, FolderInput, FolderPlus, FolderTree, LayoutTemplate, Lock, LockOpen, MoreHorizontal, PanelLeftClose, PanelLeftOpen, Pencil, Pin, PinOff, Plus, RotateCcw, ScanText, Search, StickyNote, Trash2, Upload, X } from 'lucide-react';
import type { ID } from '../types';
import { askText, confirmDialog, onBack } from '../ui/dialogs';
import { toast } from '../store/appStore';
import { isBodyEmpty, type Folder, type NoteMeta, type NotesSort } from '../notes/model';
import {
  addFolder,
  createNote,
  duplicateNote,
  emptyNotesTrash,
  ensureNotes,
  flushNotes,
  moveFolder,
  moveNote,
  nestFolder,
  openNote,
  purgeNote,
  restoreNote,
  searchNotes,
  setNotebook,
  togglePin,
  trashNote,
  useNotes,
} from '../notes/store';
import { NoteEditor } from '../notes/ui/NoteEditor';
import { setCol, setZen, useNotesLayout } from '../notes/ui/notesLayout';
import { TemplatesLayer } from '../notes/ui/TemplatesSheet';
import { isTemplateNote, listTemplates, openTemplates, templateFolderIds } from '../notes/templates';
import { FolderDialog, FolderPickItems, NoteCard } from '../notes/ui/ListParts';
import { childFolders, folderPath, folderRows, notebookOf, parentOf, subtreeIds } from '../notes/folderTree';
import { Sheet } from '../ui/sheet/Sheet';
import { MenuItem, MenuLabel, MenuSep, NtMenu, type MenuAnchor } from '../notes/ui/Menu';
import { QuickLine } from '../notes/ui/QuickLine';
import { useReminderLabels } from '../notes/ui/useReminders';
import { saveQuickDraft } from '../notes/quickDraft';
import './notes.css';
import { IconTile } from '../ui/icons';
import { CaretLeft } from '../ui/dirIcons';
import { NOTES_NAV, type NotesNav } from '../nav/catalog';
import { useSectionNav } from '../nav/store';
import { useWide } from '../nav/useWide';

type Sel = { k: 'all' } | { k: 'daily' } | { k: 'pinned' } | { k: 'trash' } | { k: 'folder'; id: ID };
type MenuState = { kind: 'note' | 'move'; id: ID; anchor: MenuAnchor } | { kind: 'page' | 'sections'; anchor: MenuAnchor } | { kind: 'folder' | 'nest'; id: ID; anchor: MenuAnchor } | null;

const TRASH_DAYS = 30;
const SORTS: [NotesSort, string][] = [
  ['updated', t('По изменению')],
  ['created', t('По созданию')],
  ['title', t('По названию')],
];

function readLS<T>(key: string, def: T): T {
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : def;
  } catch {
    return def;
  }
}
function writeLS(key: string, v: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* хранилище недоступно */
  }
}

function sortNotes(list: NoteMeta[], by: NotesSort): NoteMeta[] {
  const s = [...list];
  if (by === 'title') s.sort((a, b) => (a.title || '￿').localeCompare(b.title || '￿', LOCALE));
  else if (by === 'created') s.sort((a, b) => b.createdAt - a.createdAt);
  else s.sort((a, b) => b.updatedAt - a.updatedAt);
  return s;
}

/** Страницы тетради: закреплённые сверху, дальше — в порядке создания, как листы в тетради (или по названию, если выбрано) */
function bookPages(list: NoteMeta[], by: NotesSort): NoteMeta[] {
  if (by === 'title') return sortNotes(list, 'title');
  return [...list].sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || a.createdAt - b.createdAt);
}

/** Широкий экран (компьютер, планшет): колонки сворачиваются только на нём, на телефоне раскладка своя */
const isWide = () => typeof window.matchMedia === 'function' && window.matchMedia('(min-width: 761px)').matches;

/** Импорт из Obsidian: выбрать архив или файлы .md */
async function importObsidianFiles() {
  const { pickFiles } = await import('../io/download');
  const files = await pickFiles('.zip,.md,text/markdown,image/*');
  if (!files.length) return;
  toast('Импортирую заметки…');
  try {
    const m = await import('../notes/obsidianImportRun');
    const r = await m.importObsidian(files);
    const parts = [`Добавлено заметок: ${r.created}`];
    if (r.folders) parts.push(`папок: ${r.folders}`);
    if (r.images) parts.push(`картинок: ${r.images}`);
    if (r.skipped) parts.push(`уже были: ${r.skipped}`);
    toast(parts.join(', '));
  } catch (e) {
    toast(e instanceof Error && e.name === 'ImportError' ? e.message : 'Не удалось импортировать заметки');
  }
}

/** Заметка дня: открыть (создав по шаблону) */
const openDaily = () =>
  import('../notes/daily')
    .then((m) => m.openDailyNote())
    .catch(() => toast(t('Не удалось открыть заметку дня')));

export default function Notes() {
  const data = useNotes((s) => s.data);
  const openId = useNotes((s) => s.openId);
  const reminds = useReminderLabels();
  const [sel, setSelState] = useState<Sel>(() => readLS<Sel>('sm-notes-sel', { k: 'all' }));
  const [sort, setSortState] = useState<NotesSort>(() => readLS<NotesSort>('sm-notes-sort', 'updated'));
  const [query, setQuery] = useState<string | null>(null);
  const [found, setFound] = useState<Set<ID> | null>(null);
  /** открыты «Папки»: на телефоне — страница раздела, на компьютере (когда колонка скрыта) — окно */
  const [drawer, setDrawer] = useState(false);
  const wide = useWide();
  const browsing = drawer && !wide;
  const [menu, setMenu] = useState<MenuState>(null);
  const [folderDlg, setFolderDlg] = useState<{ id?: ID } | null>(null);
  // свёрнутые папки (их вложенные не видны в списке папок)
  const [folds, setFoldsState] = useState<Set<ID>>(() => new Set(readLS<ID[]>('sm-notes-folds', [])));
  const setFolds = (next: Set<ID>) => {
    setFoldsState(next);
    writeLS('sm-notes-folds', [...next]);
  };
  // свёрнутые колонки (запоминаются на устройстве)
  const hideFolders = useNotesLayout((s) => s.folders);
  const hideSections = useNotesLayout((s) => s.sections);
  const railPages = useNotesLayout((s) => s.pages);
  const toggleFold = (id: ID) => {
    const next = new Set(folds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setFolds(next);
  };

  // страницу закрыли — «весь экран» больше не нужен; ушли из заметок — тоже
  useEffect(() => {
    if (!openId) setZen(false);
  }, [openId]);
  useEffect(() => () => setZen(false), []);

  useEffect(() => {
    void ensureNotes().then((d) => {
      // корзина очищается сама через 30 дней
      const old = Date.now() - TRASH_DAYS * 86400000;
      for (const n of d.notes) if (n.trashed && n.trashed < old) purgeNote(n.id);
    });
    return () => {
      // пустая заметка не остаётся, если ушли в другой раздел
      const o = useNotes.getState().openBody;
      if (o && isBodyEmpty(o)) void openNote(null);
      void flushNotes();
    };
  }, []);

  const setSel = (s: Sel) => {
    setSelState(s);
    writeLS('sm-notes-sel', s);
    setDrawer(false);
    setQuery(null);
    // открыли вложенную папку — её родители в списке раскрываются
    const fs = useNotes.getState().data?.folders;
    if (s.k === 'folder' && fs) {
      const up = folderPath(fs, s.id).slice(0, -1).filter((f) => folds.has(f.id));
      if (up.length) setFolds(new Set([...folds].filter((id) => !up.some((f) => f.id === id))));
    }
  };
  /** Новая папка из листа «Папки»: имя вопросом, без второго листа поверх (цвет — по порядку, значок — потом в «Изменить») */
  const askNewFolder = async (parentId?: ID) => {
    const parent = parentId ? useNotes.getState().data?.folders.find((f) => f.id === parentId) : undefined;
    const name = (await askText(parent ? t('Новая папка в «{name}»', { name: parent.name }) : t('Новая папка'), { placeholder: t('Например, Идеи'), okText: t('Создать') }))?.trim();
    if (!name) return;
    const f = addFolder(name, undefined, undefined, parent?.id);
    if (f) setSel({ k: 'folder', id: f.id });
  };
  const setSort = (s: NotesSort) => (setSortState(s), writeLS('sm-notes-sort', s));
  // папку удалили — назад ко всем заметкам
  useEffect(() => {
    if (data && sel.k === 'folder' && !data.folders.some((f) => f.id === sel.id)) {
      setSelState({ k: 'all' });
      writeLS('sm-notes-sel', { k: 'all' });
    }
  }, [data, sel]);

  // поиск с задержкой (тела заметок читаются лениво)
  const q = query?.trim() ?? '';
  useEffect(() => {
    if (!q || !data) {
      setFound(null);
      return;
    }
    let alive = true;
    const t = setTimeout(() => {
      void searchNotes(
        q,
        data.notes.filter((n) => !n.trashed),
        () => alive,
      ).then((r) => alive && setFound(r));
    }, 250);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [q, data]);

  // тетрадь на широком экране: открыли раздел — сразу его первая страница (как в OneNote)
  const selFolder = sel.k === 'folder' ? sel.id : undefined;
  const inBook = !!(data && selFolder && notebookOf(data.folders, selFolder));
  useEffect(() => {
    if (!inBook || !selFolder || typeof window.matchMedia !== 'function' || !window.matchMedia('(min-width: 761px)').matches) return;
    const st = useNotes.getState();
    const cur = st.openId ? st.data?.notes.find((n) => n.id === st.openId) : undefined;
    if (cur && cur.folderId === selFolder) return;
    const first = bookPages(st.data?.notes.filter((n) => !n.trashed && n.folderId === selFolder) ?? [], sort)[0];
    // закрытую кодом сами не открываем: окно кода — только по нажатию
    if (first && !first.locked) void openNote(first.id);
    else if (st.openId) void openNote(null);
  }, [inBook, selFolder, sort]);

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: 0, pinned: 0, trash: 0 };
    const tpl = templateFolderIds(data);
    for (const n of data?.notes ?? []) {
      if (n.trashed) {
        c.trash++;
        continue;
      }
      // шаблоны — в своей папке, не во «Всех заметках»
      if (!isTemplateNote(n, tpl)) c.all++;
      if (n.pinned) c.pinned++;
      if (n.folderId) c['f:' + n.folderId] = (c['f:' + n.folderId] ?? 0) + 1;
    }
    return c;
  }, [data]);

  // папка (закреплённые, корзина), открытая на телефоне со страницы «Папки», — «назад» возвращает туда
  const inFolder = !wide && !browsing && (sel.k === 'folder' || sel.k === 'pinned' || sel.k === 'trash');
  const toFolders = () => (setQuery(null), setDrawer(true));
  useEffect(() => {
    if (!inFolder || openId) return;
    return onBack(() => (toFolders(), true));
  }, [inFolder, openId]);
  const newNote = () => {
    if (sel.k === 'daily') return void openDaily();
    const place = { folderId: sel.k === 'folder' && !browsing ? sel.id : undefined, pinned: sel.k === 'pinned' && !browsing };
    // в строке быстрой записи уже есть текст — «+» продолжает его в редакторе; у тетради и на странице «Папки» этой строки нет
    const quick = !browsing && sel.k !== 'trash' && !(data && notebookOf(data.folders, place.folderId));
    const m = (quick && saveQuickDraft(place)) || createNote(place);
    if (sel.k === 'trash') setSel({ k: 'all' });
    setQuery(null);
    if (m) void openNote(m.id);
  };
  useSectionNav<NotesNav>('notes', {
    tabs: NOTES_NAV,
    active: browsing || inFolder ? 'folders' : sel.k === 'daily' ? 'daily' : 'all',
    deep: inFolder || query !== null,
    onSelect: (id) => (id === 'folders' ? toFolders() : setSel({ k: id })),
    action: { label: sel.k === 'daily' ? t('Заметка дня') : t('Новая заметка'), run: newNote },
    hidden: !!openId,
  });

  const open = useCallback((id: ID) => {
    const n = useNotes.getState().data?.notes.find((x) => x.id === id);
    if (!n) return;
    if (n.trashed) {
      const el = document.querySelector<HTMLElement>(`[data-note="${id}"] .nt-card-more`);
      setMenu({ kind: 'note', id, anchor: el ?? { x: window.innerWidth / 2, y: window.innerHeight / 2 } });
      return;
    }
    void openNote(id);
  }, []);
  const onCardMenu = useCallback((id: ID, anchor: MenuAnchor) => setMenu({ kind: 'note', id, anchor }), []);

  if (!data) {
    return (
      <div className="page">
        <div className="page-header">
          <IconTile section="notes" size="sm" className="ph-tile" />
          <h1>{t('Заметки')}</h1>
        </div>
        <div className="loading">
          <div className="spinner" />
        </div>
      </div>
    );
  }

  const rows = folderRows(data.folders, folds);
  // есть ли вложенные папки вообще: нет — список папок как раньше, без места под стрелки
  const tree = rows.some((r) => r.hasKids);
  const curFolder = sel.k === 'folder' ? data.folders.find((f) => f.id === sel.id) : undefined;
  // открытая папка: путь к ней и её вложенные папки (плитками над заметками)
  const curPath = curFolder ? folderPath(data.folders, curFolder.id) : [];
  const subs = curFolder ? childFolders(data.folders, curFolder.id) : [];
  const isTrash = sel.k === 'trash' && !q;
  // тетрадь: открытая папка — её раздел (или она сама), вкладки — разделы
  const nb = q ? undefined : notebookOf(data.folders, curFolder?.id);
  const titleFolder = nb?.book ?? curFolder;
  const title = q ? t('Поиск') : browsing ? t('Папки') : sel.k === 'daily' ? t('Дневник') : sel.k === 'pinned' ? t('Закреплённые') : sel.k === 'trash' ? t('Корзина') : titleFolder ? (titleFolder.emoji ? titleFolder.emoji + ' ' : '') + titleFolder.name : t('Заметки');

  const tplFolders = templateFolderIds(data);
  const inSel = (n: NoteMeta) => {
    if (sel.k === 'trash') return !!n.trashed;
    if (n.trashed) return false;
    if (sel.k === 'all' && isTemplateNote(n, tplFolders)) return false;
    if (sel.k === 'daily') return !!n.day;
    if (sel.k === 'pinned') return !!n.pinned;
    if (sel.k === 'folder') return n.folderId === sel.id;
    return true;
  };
  const list = sortNotes(
    data.notes.filter((n) => (q ? !n.trashed && !!found?.has(n.id) : inSel(n))),
    sort,
  );
  // дневник — по дням, новые сверху
  if (sel.k === 'daily' && !q) list.sort((a, b) => (b.day ?? '').localeCompare(a.day ?? ''));
  const groupPinned = !q && (sel.k === 'all' || sel.k === 'folder');
  const pinned = groupPinned ? list.filter((n) => n.pinned) : [];
  const rest = groupPinned ? list.filter((n) => !n.pinned) : list;
  const folderOf = (n: NoteMeta) => (sel.k === 'folder' && !q ? undefined : data.folders.find((f) => f.id === n.folderId));

  const hasTemplates = listTemplates(data).length > 0;
  const fromTemplate = () => {
    if (sel.k === 'trash') setSel({ k: 'all' });
    setQuery(null);
    openTemplates({ folderId: sel.k === 'folder' ? sel.id : undefined });
  };

  const navItem = (key: string, s: Sel, icon: ReactNode, name: string, count: number, color?: string, extra?: ReactNode) => {
    const on = !q && JSON.stringify(s) === JSON.stringify(sel);
    return (
      <div key={key} className={`nt-nav-item${on ? ' active' : ''}`} style={color ? ({ '--nc': color } as CSSProperties) : undefined}>
        <button className="nt-nav-btn" onClick={() => setSel(s)}>
          <span className="nt-nav-ico">{icon}</span>
          <span className="grow ellipsis">{name}</span>
          {!!count && <span className="nt-nav-count">{count}</span>}
        </button>
        {extra}
      </div>
    );
  };

  const nav = (
    <div className="nt-nav-inner">
      {!browsing && navItem('all', { k: 'all' }, <StickyNote size={18} />, t('Все заметки'), counts.all, 'var(--accent)')}
      {navItem('pinned', { k: 'pinned' }, <Pin size={18} />, t('Закреплённые'), counts.pinned, '#f59e0b')}
      <div className="nt-nav-sec">
        <span>{t('Папки')}</span>
        <button className="icon-btn" onClick={() => (drawer && wide ? void askNewFolder() : setFolderDlg({}))} aria-label={t('Новая папка')}>
          <Plus />
        </button>
      </div>
      {rows.length === 0 && <div className="nt-nav-hint tiny faint">{t('Раскладывайте заметки по папкам: идеи, учёба, работа…')}</div>}
      {rows.map(({ folder: f, depth, hasKids }) => {
        const on = !q && sel.k === 'folder' && sel.id === f.id;
        const shut = folds.has(f.id);
        return (
          <div key={'f:' + f.id} className={`nt-nav-item nt-nav-folder${on ? ' active' : ''}`} style={{ '--nc': f.color, '--depth': depth } as CSSProperties}>
            {!tree ? null : hasKids ? (
              <button className={`nt-nav-fold${shut ? '' : ' open'}`} onClick={() => toggleFold(f.id)} aria-expanded={!shut} aria-label={shut ? t('Показать вложенные папки') : t('Скрыть вложенные папки')}>
                <ChevronRight size={14} />
              </button>
            ) : (
              <span className="nt-nav-fold" aria-hidden="true" />
            )}
            <button className="nt-nav-btn" onClick={() => setSel({ k: 'folder', id: f.id })}>
              <span className="nt-nav-ico">{f.emoji ? <span className="nt-emoji-ic">{f.emoji}</span> : f.notebook ? <BookOpen size={17} style={{ color: f.color }} /> : <i className="nt-fdot" style={{ background: f.color }} />}</span>
              <span className="grow ellipsis">{f.name}</span>
              {!!counts['f:' + f.id] && <span className="nt-nav-count">{counts['f:' + f.id]}</span>}
            </button>
            <button className="nt-nav-more" onClick={(e) => setMenu({ kind: 'folder', id: f.id, anchor: e.currentTarget })} aria-label={t('Действия с папкой')}>
              <MoreHorizontal size={16} />
            </button>
          </div>
        );
      })}
      <div className="nt-nav-sep" />
      {navItem('trash', { k: 'trash' }, <Trash2 size={18} />, t('Корзина'), counts.trash, '#94a3b8')}
    </div>
  );

  // group — свой ключ у «Закреплённых» и остальных: оба списка стоят рядом, а ключ ещё и сбрасывает подгрузку при смене папки, поиска, сортировки
  const cards = (ns: NoteMeta[], group: 'pinned' | 'rest') => (
    <GrowList key={group + '|' + JSON.stringify(sel) + '|' + (q ?? '') + '|' + sort} items={ns} className="nt-grid">
      {(n) => (
        <div key={n.id} data-note={n.id} className="nt-cell">
          <NoteCard n={n} folder={folderOf(n)} remind={reminds.get(n.id)} onOpen={open} onMenu={onCardMenu} />
        </div>
      )}
    </GrowList>
  );

  const menuNote = menu && (menu.kind === 'note' || menu.kind === 'move') ? data.notes.find((n) => n.id === menu.id) : undefined;
  const menuFolder = menu?.kind === 'folder' ? data.folders.find((f) => f.id === menu.id) : undefined;
  const menuSibs = menuFolder ? childFolders(data.folders, parentOf(data.folders, menuFolder.id)) : [];
  const nestFolderItem = menu?.kind === 'nest' ? data.folders.find((f) => f.id === menu.id) : undefined;
  const toggleNotebook = (f: Folder) => {
    setNotebook(f.id, !f.notebook);
    if (f.notebook) return;
    setSel({ k: 'folder', id: f.id });
    toast(t('«{name}» — теперь тетрадь: вложенные папки стали разделами, заметки — страницами', { name: f.name }));
  };

  // «Общее» (страницы самой тетради) — вкладкой, если там есть страницы, нет разделов или оно открыто
  const showGeneral = !!nb && ((counts['f:' + nb.book.id] ?? 0) > 0 || !nb.sections.length || nb.section.id === nb.book.id);
  const sectionName = nb ? (nb.section.id === nb.book.id ? t('Общее') : nb.section.name) : '';
  const openSections = (anchor: MenuAnchor) => setMenu({ kind: 'sections', anchor });

  // тетрадь: вкладки разделов, слева страницы раздела, справа открытая страница
  const book = nb && (() => {
    const pages = bookPages(list, sort);
    const tab = (f: Folder, label?: string) => {
      const on = nb.section.id === f.id;
      return (
        <button
          key={f.id}
          role="tab"
          aria-selected={on}
          className={`nt-tab${on ? ' active' : ''}`}
          style={{ '--fc': f.color } as CSSProperties}
          onClick={() => setSel({ k: 'folder', id: f.id })}
          onContextMenu={(e) => {
            e.preventDefault();
            setMenu({ kind: 'folder', id: f.id, anchor: { x: e.clientX, y: e.clientY } });
          }}
        >
          {f.emoji && <span aria-hidden="true">{f.emoji}</span>}
          <span className="ellipsis">{label ?? f.name}</span>
          {!!counts['f:' + f.id] && <span className="nt-tab-count">{counts['f:' + f.id]}</span>}
        </button>
      );
    };
    const deeper = curFolder && curFolder.id !== nb.section.id ? curPath.slice(curPath.findIndex((p) => p.id === nb.section.id)) : [];
    // вложенные папки раздела (у самой тетради вложенные — это вкладки)
    const kids = curFolder && curFolder.id !== nb.book.id ? childFolders(data.folders, curFolder.id) : [];
    return (
      <>
        <div className="nt-tabs" role="tablist" aria-label={t('Разделы тетради')}>
          {showGeneral && tab(nb.book, t('Общее'))}
          {nb.sections.map((f) => tab(f))}
          <button className="nt-tab nt-tab-add" onClick={() => void askNewFolder(nb.book.id)} title={t('Новый раздел')}>
            <Plus size={15} />
            <span>{t('Раздел')}</span>
          </button>
          {/* больше места для письма: вкладки прячутся, раздел выбирается из меню над страницами */}
          <button className="icon-btn nt-tabs-fold nt-desk-only" onClick={() => setCol('sections', true)} title={t('Скрыть разделы')} aria-label={t('Скрыть разделы')}>
            <ChevronsUp size={17} />
          </button>
        </div>
        <div className="nt-book-body">
          <div className="page-body nt-list nt-pages" style={{ '--fc': (curFolder ?? nb.book).color } as CSSProperties}>
            {/* свёрнутый список страниц — узкая полоска: развернуть, новая страница, раздел */}
            <div className="nt-pages-rail">
              <button className="icon-btn" onClick={() => setCol('pages', false)} title={t('Развернуть список страниц')} aria-label={t('Развернуть список страниц')}>
                <ChevronsRight size={18} />
              </button>
              <button className="icon-btn" onClick={newNote} title={t('Новая страница')} aria-label={t('Новая страница')}>
                <Plus size={18} />
              </button>
              {hideSections && (
                <button className="icon-btn nt-rail-sec" onClick={(e) => openSections(e.currentTarget)} title={sectionName} aria-label={t('Разделы тетради') + ': ' + sectionName}>
                  <i className="nt-fdot" style={{ background: nb.section.color }} />
                </button>
              )}
            </div>
            <div className="nt-pages-head nt-desk-only">
              {hideSections ? (
                <button className="nt-sec-pick" onClick={(e) => openSections(e.currentTarget)} title={t('Разделы тетради')}>
                  <i className="nt-fdot" style={{ background: nb.section.color }} />
                  <span className="ellipsis">{sectionName}</span>
                  <ChevronDown size={14} />
                </button>
              ) : (
                <span className="grow" />
              )}
              <button className="icon-btn nt-pages-fold" onClick={() => setCol('pages', true)} title={t('Свернуть список страниц')} aria-label={t('Свернуть список страниц')}>
                <ChevronsLeft size={18} />
              </button>
            </div>
            {deeper.length > 1 && (
              <nav className="nt-crumbs small" aria-label={t('Путь к папке')}>
                {deeper.slice(0, -1).map((p) => (
                  <span key={p.id} className="nt-crumb">
                    <button onClick={() => setSel({ k: 'folder', id: p.id })}>{(p.emoji ? p.emoji + ' ' : '') + p.name}</button>
                    <ChevronRight size={13} aria-hidden="true" />
                  </span>
                ))}
                <span className="nt-crumb-cur">{deeper[deeper.length - 1].name}</span>
              </nav>
            )}
            {kids.length > 0 && (
              <div className="nt-book-kids">
                {kids.map((f) => (
                  <button key={f.id} className="nt-subfolder" style={{ '--fc': f.color } as CSSProperties} onClick={() => setSel({ k: 'folder', id: f.id })}>
                    <span className="nt-fdot" style={{ background: f.color }}>
                      {f.emoji}
                    </span>
                    <span className="grow ellipsis">{f.name}</span>
                    {!!counts['f:' + f.id] && <span className="nt-nav-count">{counts['f:' + f.id]}</span>}
                  </button>
                ))}
              </div>
            )}
            <button className="nt-page-add" onClick={newNote}>
              <Plus size={16} /> {t('Страница')}
            </button>
            {pages.length === 0 && <div className="nt-pages-empty small faint">{t('В разделе пока нет страниц')}</div>}
            {pages.map((n) => (
              <button
                key={n.id}
                data-note={n.id}
                className={`nt-page-item${n.id === openId ? ' active' : ''}`}
                onClick={() => open(n.id)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  onCardMenu(n.id, { x: e.clientX, y: e.clientY });
                }}
              >
                <span className="nt-page-title ellipsis">
                  {n.pinned && <Pin size={12} aria-hidden="true" />} {n.title || t('Без названия')}
                </span>
                <span className="nt-page-date tiny faint">{fmtDate(new Date(n.createdAt), { day: 'numeric', month: 'short' })}</span>
              </button>
            ))}
          </div>
          {openId ? (
            <NoteEditor key={openId} onClose={() => void openNote(null)} />
          ) : (
            <div className="nt-book-empty nt-desk-only">
              <BookOpen size={40} />
              <div>{pages.length ? t('Выберите страницу слева или начните новую') : t('Начните первую страницу раздела')}</div>
              <button className="btn btn-primary" onClick={newNote}>
                <Plus size={16} /> {t('Новая страница')}
              </button>
            </div>
          )}
        </div>
      </>
    );
  })();

  return (
    <div className={`page nt-page${hideFolders ? ' no-folders' : ''}${book && hideSections ? ' no-sections' : ''}${book && railPages ? ' no-pages' : ''}`}>
      <div className="page-header nt-header">
        {/* список папок слева: скрыть — больше места для письма; папки тогда открываются из названия, как на телефоне */}
        <button
          className="icon-btn nt-desk-only nt-folders-btn"
          onClick={() => setCol('folders')}
          aria-label={hideFolders ? t('Показать папки') : t('Скрыть папки')}
          title={hideFolders ? t('Показать папки') : t('Скрыть папки')}
          aria-expanded={!hideFolders}
        >
          {hideFolders ? <PanelLeftOpen /> : <PanelLeftClose />}
        </button>
        <IconTile section="notes" size="sm" className="ph-tile" />
        <button className="nt-title-btn" onClick={() => (wide || inFolder) && toFolders()} aria-label={inFolder ? t('{name}: назад, {to}', { name: title, to: t('Папки') }) : undefined}>
          {inFolder && <CaretLeft size={22} weight="bold" className="tk-title-back" aria-hidden="true" />}
          <h1 className="ellipsis">{title}</h1>
          <ChevronDown size={18} className={`nt-title-more${hideFolders ? ' nt-title-chev' : ''}`} />
        </button>
        <div className="grow" />
        <button className="icon-btn nt-desk-only" onClick={() => void openDaily()} aria-label={t('Заметка дня')} title={t('Заметка дня')}>
          <NotebookPen />
        </button>
        {query !== null ? (
          <div className="nt-search">
            <Search size={16} />
            <input autoFocus value={query} placeholder={t('Поиск по заметкам')} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setQuery(null)} />
            <button className="icon-btn" onClick={() => setQuery(null)} aria-label={t('Закрыть поиск')}>
              <X />
            </button>
          </div>
        ) : (
          <button className="icon-btn" onClick={() => setQuery('')} aria-label={t('Поиск')}>
            <Search />
          </button>
        )}
        <button className="icon-btn" onClick={(e) => setMenu({ kind: 'page', anchor: e.currentTarget })} aria-label={t('Ещё')}>
          <MoreHorizontal />
        </button>
      </div>

      <div className="nt-layout">
        <aside className="nt-nav">{nav}</aside>
        <div className={`nt-main${openId ? ' has-editor' : ''}${book && !browsing ? ' nt-book' : ''}`}>
          {browsing ? (
            <div className="page-body nt-list nt-browse">{nav}</div>
          ) : book || (
          <>
          <div className="page-body nt-list">
            {/* в «Дневнике» только записи дней — обычная заметка здесь сразу бы пропала из виду */}
            {!isTrash && sel.k !== 'daily' && !q && query === null && <QuickLine folderId={sel.k === 'folder' ? sel.id : undefined} pinned={sel.k === 'pinned'} />}
            {curFolder && !q && (curPath.length > 1 || subs.length > 0) && (
              <div className="nt-subs">
                {curPath.length > 1 && (
                  <nav className="nt-crumbs small" aria-label={t('Путь к папке')}>
                    {curPath.slice(0, -1).map((p) => (
                      <span key={p.id} className="nt-crumb">
                        <button onClick={() => setSel({ k: 'folder', id: p.id })}>{(p.emoji ? p.emoji + ' ' : '') + p.name}</button>
                        <ChevronRight size={13} aria-hidden="true" />
                      </span>
                    ))}
                    <span className="nt-crumb-cur">{curFolder.name}</span>
                  </nav>
                )}
                {subs.length > 0 && (
                  <div className="nt-subfolders">
                    {subs.map((f) => (
                      <button key={f.id} className="nt-subfolder" style={{ '--fc': f.color } as CSSProperties} onClick={() => setSel({ k: 'folder', id: f.id })}>
                        <span className="nt-fdot" style={{ background: f.color }}>
                          {f.emoji}
                        </span>
                        <span className="grow ellipsis">{f.name}</span>
                        {!!counts['f:' + f.id] && <span className="nt-nav-count">{counts['f:' + f.id]}</span>}
                      </button>
                    ))}
                    <button className="nt-subfolder nt-subfolder-add" onClick={() => void askNewFolder(curFolder.id)}>
                      <FolderPlus size={16} />
                      <span>{t('Папка')}</span>
                    </button>
                  </div>
                )}
              </div>
            )}
            {isTrash && list.length > 0 && <div className="nt-trash-hint small faint">{t('Заметки в корзине удаляются навсегда через {n} дней.', { n: TRASH_DAYS })}</div>}
            {list.length === 0 ? (
              <div className="empty">
                {isTrash ? <Trash2 size={40} /> : q ? <Search size={40} /> : <IconTile section="notes" size="lg" />}
                <div>{isTrash ? t('Корзина пуста') : q ? (found ? t('Ничего не найдено') : t('Ищу…')) : sel.k === 'daily' ? t('Заметка дня — задачи, цели и мысли одного дня. Здесь соберутся все') : sel.k === 'pinned' ? t('Закрепите важные заметки — они будут здесь') : t('Здесь пока нет заметок. Нажмите «+», чтобы создать первую')}</div>
                {!isTrash && !q && (
                  <button className="btn btn-primary" onClick={newNote}>
                    <Plus size={16} /> {sel.k === 'daily' ? t('Заметка дня') : t('Новая заметка')}
                  </button>
                )}
              </div>
            ) : pinned.length ? (
              <>
                <div className="nt-sec-title">{t('Закреплённые')}</div>
                {cards(pinned, 'pinned')}
                {rest.length > 0 && <div className="nt-sec-title">{t('Заметки')}</div>}
                {cards(rest, 'rest')}
              </>
            ) : (
              cards(rest, 'rest')
            )}
          </div>
          {openId && <NoteEditor key={openId} onClose={() => void openNote(null)} />}
          </>
          )}
        </div>
      </div>

      {!openId && (
        <button className={`nt-fab${book ? ' nt-book-fab' : ''}`} onClick={newNote} aria-label={book ? t('Новая страница') : t('Новая заметка')}>
          <Plus size={26} />
        </button>
      )}
      {!openId && !isTrash && !book && hasTemplates && (
        <button className="nt-fab nt-fab-mini nt-desk-only" onClick={fromTemplate} aria-label={t('Новая заметка по шаблону')} title={t('Новая заметка по шаблону')}>
          <LayoutTemplate size={20} />
        </button>
      )}

      {drawer && wide && (
        <Sheet title={t('Папки')} onClose={() => setDrawer(false)} width={420} className="nt-drawer">
          {nav}
        </Sheet>
      )}

      <TemplatesLayer />

      {folderDlg && (
        <FolderDialog
          folder={folderDlg.id ? data.folders.find((f) => f.id === folderDlg.id) : undefined}
          count={folderDlg.id ? counts['f:' + folderDlg.id] : 0}
          onClose={() => setFolderDlg(null)}
          onSaved={(id) => !folderDlg.id && setSel({ k: 'folder', id })}
        />
      )}

      {menu?.kind === 'page' && (
        <NtMenu anchor={menu.anchor} onClose={() => setMenu(null)}>
          <MenuLabel>{t('Сортировка')}</MenuLabel>
          {SORTS.map(([k, l]) => (
            <MenuItem key={k} icon={sort === k ? <Check size={17} /> : null} label={l} active={sort === k} onClick={() => setSort(k)} />
          ))}
          {isWide() && (
            <>
              <MenuSep />
              <MenuLabel>{t('Вид')}</MenuLabel>
              <MenuItem icon={hideFolders ? null : <Check size={17} />} label={t('Папки слева')} onClick={() => setCol('folders')} />
              {nb && <MenuItem icon={hideSections ? null : <Check size={17} />} label={t('Вкладки разделов')} onClick={() => setCol('sections')} />}
              {nb && <MenuItem icon={railPages ? null : <Check size={17} />} label={t('Список страниц')} onClick={() => setCol('pages')} />}
            </>
          )}
          <MenuSep />
          <MenuItem icon={<FolderPlus size={17} />} label={t('Новая папка')} onClick={() => setFolderDlg({})} />
          <MenuItem icon={<LayoutTemplate size={17} />} label={t('Шаблоны заметок')} onClick={fromTemplate} />
          <MenuItem icon={<NotebookPen size={17} />} label={t('Заметка дня')} onClick={() => void openDaily()} />
          <MenuItem icon={<Newspaper size={17} />} label={t('Статья по ссылке')} onClick={() => void import('../notes/article').then((m) => m.askArticle())} />
          <MenuItem icon={<ScanText size={17} />} label={t('Текст с фото')} onClick={() => void import('../notes/photoText').then((m) => m.openPhotoText({ folderId: sel.k === 'folder' ? sel.id : undefined }))} />
          <MenuItem
            icon={<Download size={17} />}
            label={t('Экспорт для Obsidian')}
            onClick={() => {
              toast(t('Готовлю архив заметок…'));
              void import('../notes/obsidianExport')
                .then((m) => m.exportObsidianVault())
                .then((n) => toast(t('Сохранено заметок: {n}. Распакуйте архив и откройте папку в Obsidian как хранилище', { n })))
                .catch(() => toast(t('Не удалось сохранить архив')));
            }}
          />
          <MenuItem
            icon={<Upload size={17} />}
            label={t('Импорт из Obsidian')}
            onClick={() => void importObsidianFiles()}
          />
          {curFolder && <MenuItem icon={<FolderPlus size={17} />} label={t('Новая папка внутри')} onClick={() => void askNewFolder(curFolder.id)} />}
          {curFolder && <MenuItem icon={<Pencil size={17} />} label={t('Изменить папку')} onClick={() => setFolderDlg({ id: curFolder.id })} />}
          {curFolder && <MenuItem icon={<BookOpen size={17} />} label={nb ? t('Тетрадь → обычная папка') : t('Сделать тетрадью')} onClick={() => toggleNotebook(nb ? nb.book : curFolder)} />}
          {sel.k === 'trash' && counts.trash > 0 && (
            <MenuItem
              icon={<Trash2 size={17} />}
              label={t('Очистить корзину')}
              danger
              onClick={async () => {
                if (await confirmDialog(t('Очистить корзину?'), t('Заметки будут удалены навсегда.'), { danger: true, okText: t('Очистить@@trash') })) emptyNotesTrash();
              }}
            />
          )}
        </NtMenu>
      )}

      {menu?.kind === 'sections' && nb && (
        <NtMenu anchor={menu.anchor} onClose={() => setMenu(null)}>
          <MenuLabel>{t('Разделы тетради')}</MenuLabel>
          {showGeneral && <MenuItem icon={<i className="nt-fdot" style={{ background: nb.book.color }} />} label={t('Общее')} active={nb.section.id === nb.book.id} onClick={() => setSel({ k: 'folder', id: nb.book.id })} />}
          {nb.sections.map((f) => (
            <MenuItem key={f.id} icon={f.emoji ? <span className="nt-emoji-ic">{f.emoji}</span> : <i className="nt-fdot" style={{ background: f.color }} />} label={f.name} active={nb.section.id === f.id} onClick={() => setSel({ k: 'folder', id: f.id })} />
          ))}
          <MenuSep />
          <MenuItem icon={<Plus size={17} />} label={t('Новый раздел')} onClick={() => void askNewFolder(nb.book.id)} />
          <MenuItem icon={<ChevronsDown size={17} />} label={t('Показать разделы вкладками')} onClick={() => setCol('sections', false)} />
        </NtMenu>
      )}

      {menu?.kind === 'folder' && menuFolder && (
        <NtMenu anchor={menu.anchor} onClose={() => setMenu(null)}>
          <MenuItem icon={<Pencil size={17} />} label={t('Изменить')} onClick={() => setFolderDlg({ id: menuFolder.id })} />
          <MenuItem icon={<FolderPlus size={17} />} label={t('Новая папка внутри')} onClick={() => void askNewFolder(menuFolder.id)} />
          <MenuItem icon={<FolderTree size={17} />} label={t('Переместить в папку')} onClick={() => setTimeout(() => setMenu({ kind: 'nest', id: menuFolder.id, anchor: menu.anchor }), 0)} />
          <MenuItem icon={<BookOpen size={17} />} label={menuFolder.notebook ? t('Тетрадь → обычная папка') : t('Сделать тетрадью')} onClick={() => toggleNotebook(menuFolder)} />
          {menuSibs[0]?.id !== menuFolder.id && <MenuItem icon={<ArrowUp size={17} />} label={t('Выше')} onClick={() => moveFolder(menuFolder.id, -1)} />}
          {menuSibs[menuSibs.length - 1]?.id !== menuFolder.id && <MenuItem icon={<ArrowDown size={17} />} label={t('Ниже')} onClick={() => moveFolder(menuFolder.id, 1)} />}
        </NtMenu>
      )}

      {menu?.kind === 'nest' && nestFolderItem && (
        <NtMenu anchor={menu.anchor} onClose={() => setMenu(null)}>
          <MenuLabel>{t('Переместить «{name}» в…', { name: nestFolderItem.name })}</MenuLabel>
          <FolderPickItems
            folders={data.folders}
            current={parentOf(data.folders, nestFolderItem.id)}
            noneLabel={t('Верхний уровень')}
            exclude={subtreeIds(data.folders, nestFolderItem.id)}
            onPick={(to) => {
              if (nestFolder(nestFolderItem.id, to)) {
                if (to && folds.has(to)) toggleFold(to);
              } else toast(t('Папку нельзя положить в саму себя'));
            }}
          />
        </NtMenu>
      )}

      {menu?.kind === 'note' && menuNote && (
        <NtMenu anchor={menu.anchor} onClose={() => setMenu(null)}>
          {menuNote.trashed ? (
            <>
              <MenuItem icon={<RotateCcw size={17} />} label={t('Восстановить')} onClick={() => restoreNote(menuNote.id)} />
              <MenuItem
                icon={<Trash2 size={17} />}
                label={t('Удалить навсегда')}
                danger
                onClick={async () => {
                  if (await confirmDialog(t('Удалить заметку навсегда?'), t('Это действие нельзя отменить.'), { danger: true, okText: t('Удалить') })) purgeNote(menuNote.id);
                }}
              />
            </>
          ) : (
            <>
              <MenuItem icon={menuNote.pinned ? <PinOff size={17} /> : <Pin size={17} />} label={menuNote.pinned ? t('Открепить') : t('Закрепить')} onClick={() => togglePin(menuNote.id)} />
              <MenuItem icon={<Bell size={17} />} label={reminds.has(menuNote.id) ? t('Изменить напоминание') : t('Напомнить')} onClick={() => void import('../notes/taskLink').then((m) => m.askNoteReminder(menuNote.id))} />
              {reminds.has(menuNote.id) && <MenuItem icon={<BellOff size={17} />} label={t('Убрать напоминание')} onClick={() => void import('../notes/taskLink').then((m) => m.clearNoteReminder(menuNote.id))} />}
              <MenuItem icon={<FolderInput size={17} />} label={t('Переместить в папку')} onClick={() => setTimeout(() => setMenu({ kind: 'move', id: menuNote.id, anchor: menu.anchor }), 0)} />
              <MenuItem
                icon={menuNote.locked ? <LockOpen size={17} /> : <Lock size={17} />}
                label={menuNote.locked ? t('Снять замок') : t('Закрыть кодом')}
                onClick={() => void import('../notes/ui/NoteLock').then((m) => (menuNote.locked ? m.askUnlockNote(menuNote.id) : m.askLockNote(menuNote.id)))}
              />
              <MenuItem icon={<Copy size={17} />} label={t('Дублировать')} onClick={() => void duplicateNote(menuNote.id)} />
              <MenuItem icon={<Trash2 size={17} />} label={t('Удалить')} danger onClick={() => trashNote(menuNote.id)} />
            </>
          )}
        </NtMenu>
      )}

      {menu?.kind === 'move' && menuNote && (
        <NtMenu anchor={menu.anchor} onClose={() => setMenu(null)}>
          <MenuLabel>{t('Переместить в папку')}</MenuLabel>
          <FolderPickItems folders={data.folders} current={menuNote.folderId} onPick={(id) => moveNote(menuNote.id, id)} />
          <MenuSep />
          <MenuItem icon={<FolderPlus size={17} />} label={t('Новая папка…')} onClick={() => setFolderDlg({})} />
        </NtMenu>
      )}
    </div>
  );
}

/**
 * Длинный список по частям: сначала 120 элементов, следующие — когда до конца списка докрутили
 * (тысячи карточек сразу — секунды на слабом телефоне).
 */
const STEP = 120;
function GrowList<T>({ items, className, children }: { items: T[]; className: string; children: (x: T) => ReactNode }) {
  const [cap, setCap] = useState(STEP);
  const end = useRef<HTMLDivElement>(null);
  const more = items.length > cap;
  useEffect(() => {
    const el = end.current;
    if (!el || !more || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && setCap((c) => c + STEP), { rootMargin: '600px' });
    io.observe(el);
    return () => io.disconnect();
  }, [more, cap]);
  return (
    <>
      <div className={className}>{items.slice(0, cap).map(children)}</div>
      {more && (
        <div ref={end} className="nt-grow">
          <button className="btn btn-sm" onClick={() => setCap((c) => c + STEP)}>
            {t('Показать ещё')}
          </button>
        </div>
      )}
    </>
  );
}
