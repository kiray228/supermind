import { LOCALE, t, tn, nw } from '../i18n/index';
import { fmtDate as fmtDay } from '../i18n/dates';
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  Plus, Sparkles, Upload, Search, Star, Trash2, MoreHorizontal, Lock, Copy, Pencil, RotateCcw, Download, Clock, X, ArrowUpDown, LayoutTemplate, ChevronRight, Link2, Share2, Folder, FolderPlus, FolderInput, FolderX,
} from 'lucide-react';
import type { DocMeta } from '../types';
import { deleteDoc, fillPreviews, listDocs, loadDoc, saveDoc, saveLocked, updateMeta, updateMetas } from '../store/db';
import { createAndOpen, openDoc } from '../actions';
import { TEMPLATES, docFromTemplate } from '../templates';
import { StructureIcon } from '../editor/StructureIcon';
import { askText, askPassword, confirmDialog } from '../ui/dialogs';
import { Menu, MenuItem, MenuSep } from '../ui/menu/Menu';
import { closeIf, menuKey } from '../ui/menu/followUp';
import { Sheet } from '../ui/sheet/Sheet';
import { decryptDoc, encryptDoc } from '../utils/crypto';
import { toast, useApp } from '../store/appStore';
import { pickFile, downloadBlob, safeFilename } from '../io/download';
import { IMPORT_ACCEPT } from '../io/common';
import { uid } from '../utils/tree';
import { useLongPress } from '../ui/gestures';
import { MapThumb } from './MapThumb';
import { folderOf, foldersOf, pickMaps, sameFolder, searchTopics, titleMatches, type Sort, type Tab, type TopicHit } from './mapList';
import './home.css';
import { mark } from '../perf';
import { IconTile } from '../ui/icons';
import { InstallAppButton } from '../ui/InstallAppButton';
import { SharedMaps } from '../share/SharedMaps';
import { askOpenLink } from '../share/open';

const ShareDialog = lazy(() => import('../share/ShareDialog'));

// импорт/экспорт (xmind, office…) и ИИ — отдельными модулями, только когда нужны
const AICreate = lazy(() => import('./HomeAI'));
const loadIo = () => import('../io/index');

const SORTS: { id: Sort; label: string }[] = [
  { id: 'updated', label: t('Недавно изменённые') },
  { id: 'created', label: t('Недавно созданные') },
  { id: 'title', label: t('По названию') },
];
const SORT_KEY = 'sm-home-sort';

/** Открытая папка: вернулись из карты — список на том же месте */
let lastFolder = '';

/** Меню: карты (folders — выбор папки для неё), порядка или папки; anchor — кнопка «⋯» (нет — точка долгого нажатия) */
type MenuState = { kind: 'map' | 'folders' | 'sort' | 'folder'; id: string; anchor: DOMRect | null };

const topicsLabel = (n: number) => `${nw(n, 'тема', 'темы', 'тем')}`;

export default function Home() {
  const [docs, setDocs] = useState<DocMeta[]>([]);
  const [tab, setTab] = useState<Tab>('recent');
  const [q, setQ] = useState('');
  const [folder, setFolderState] = useState(lastFolder);
  const setFolder = (f: string) => setFolderState((lastFolder = f));
  /** найденное внутри карт: для какого запроса и где */
  const [found, setFound] = useState<{ q: string; hits: Map<string, TopicHit> } | null>(null);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [aiOpen, setAiOpen] = useState(false);
  const [tplOpen, setTplOpen] = useState(false);
  /** «Поделиться ссылкой» для карты из списка */
  const [shareDoc, setShareDoc] = useState<DocMeta | null>(null);
  const [sort, setSortState] = useState<Sort>(() => {
    try {
      const v = localStorage.getItem(SORT_KEY);
      return v === 'created' || v === 'title' ? v : 'updated';
    } catch {
      return 'updated';
    }
  });
  const setSort = (s: Sort) => {
    setSortState(s);
    try {
      localStorage.setItem(SORT_KEY, s);
    } catch {
      /* приватный режим */
    }
  };

  const docsVersion = useApp((s) => s.docsVersion);
  const refresh = () =>
    listDocs().then((d) => {
      mark('home-docs');
      setDocs(d);
      return d;
    });
  useEffect(() => {
    let alive = true;
    // у старых карт миниатюр ещё нет — построить в фоне и показать
    void refresh().then(async (d) => {
      if ((await fillPreviews(d)) && alive) await refresh();
    });
    return () => {
      alive = false;
    };
  }, [docsVersion]);

  const active = useMemo(() => docs.filter((d) => !d.trashed), [docs]);
  const folders = useMemo(() => foldersOf(docs), [docs]);
  // папку переименовали или опустошили на другом устройстве — показываем все карты
  const inFolder = tab === 'recent' && folders.some((f) => f.name === folder) ? folder : '';
  const query = q.trim();
  /** «Продолжить»: последняя изменённая карта — крупно сверху */
  const latest = useMemo(
    () => (tab === 'recent' && !query && !inFolder && active.length > 1 ? active.reduce((a, b) => (b.updatedAt > a.updatedAt ? b : a)) : null),
    [active, tab, query, inFolder],
  );
  const hits = found?.q === query ? found.hits : undefined;
  const shown = useMemo(
    () => pickMaps(docs, { tab, folder: inFolder, q: query, sort, hits }).filter((d) => d !== latest),
    [docs, tab, inFolder, query, sort, hits, latest],
  );
  // подтемы, заметки и метки — внутри самих карт: читаем их, когда перестали печатать
  const docsRef = useRef(docs);
  docsRef.current = docs;
  useEffect(() => {
    if (!query) return;
    let gone = false;
    const timer = setTimeout(() => {
      void searchTopics(docsRef.current, query, loadDoc, () => gone).then((res) => {
        if (res && !gone) setFound({ q: query, hits: res });
      });
    }, 160);
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [query, docs]);
  const trashCount = docs.length - active.length;
  const showAll = () => {
    setTab('recent');
    setFolder('');
  };

  const create = (i = 0) => void createAndOpen(docFromTemplate(TEMPLATES[i]), inFolder);

  const doImport = async (file?: File) => {
    const f = file ?? (await pickFile(IMPORT_ACCEPT));
    if (!f) return;
    try {
      const doc = await (await loadIo()).importFile(f);
      await createAndOpen(doc, inFolder);
      toast(t('Импортировано: {name}', { name: doc.title }));
    } catch (e) {
      toast(t('Не удалось импортировать: {error}', { error: e instanceof Error ? e.message : String(e) }));
    }
  };

  const openMenu = (id: string, anchor: HTMLElement | null, kind: MenuState['kind'] = 'map') => setMenu({ kind, id, anchor: anchor?.getBoundingClientRect() ?? null });

  /** Положить карту в папку ('' — вынуть) */
  const moveTo = async (m: DocMeta, name: string) => {
    const was = folderOf(m);
    if (name === was) return;
    await updateMeta(m.id, { folder: name });
    toast(name ? t('Карта в папке «{name}»', { name }) : t('Карта больше не в папке'), { label: t('Отменить'), run: () => void updateMeta(m.id, { folder: was }).then(refresh) });
    void refresh();
  };
  const newFolder = async (m: DocMeta) => {
    const name = await askText(t('Новая папка'), { placeholder: t('Например: Учёба') });
    if (name?.trim()) await moveTo(m, sameFolder(docs, name));
  };
  const folderIds = (name: string) => docs.filter((d) => folderOf(d) === name).map((d) => d.id);
  const renameFolder = async (name: string) => {
    const next = (await askText(t('Переименовать папку'), { value: name }))?.trim();
    if (!next || next === name) return;
    // сменили только регистр букв — это та же папка
    const to = next.toLowerCase() === name.toLowerCase() ? next : sameFolder(docs, next);
    await updateMetas(folderIds(name), { folder: to });
    setFolder(to);
    void refresh();
  };
  const dropFolder = async (name: string) => {
    const ids = folderIds(name);
    await updateMetas(ids, { folder: '' });
    setFolder('');
    toast(t('Папка «{name}» убрана, карты остались', { name }), { label: t('Отменить'), run: () => void updateMetas(ids, { folder: name }).then(refresh) });
    void refresh();
  };

  const act = async (id: string, action: string) => {
    const m = docs.find((d) => d.id === id)!;
    switch (action) {
      case 'open':
        return openDoc(id);
      case 'rename': {
        const name = await askText(t('Переименовать'), { value: m.title });
        if (!name) return;
        const d = await loadDoc(id);
        // новое время изменения — иначе синхронизация считает версии равными и название не доходит до других устройств
        if (d && !('locked' in d)) await saveDoc({ ...d, title: name, updatedAt: Date.now() });
        else if (d) {
          // зашифрованная карта: меняем название и внутри документа
          const p = await askPassword(t('Введите пароль карты'), t('Нужен, чтобы переименовать защищённую карту'));
          if (!p) return;
          try {
            const plain = await decryptDoc(d, p);
            await saveLocked(await encryptDoc({ ...plain, title: name, updatedAt: Date.now() }, p), name);
          } catch {
            return toast(t('Неверный пароль'));
          }
        }
        break;
      }
      case 'share':
        setShareDoc(m);
        return;
      case 'star':
        await updateMeta(id, { starred: !m.starred });
        toast(m.starred ? t('Убрано из избранного') : t('⭐ В избранном'));
        break;
      case 'dup': {
        const d = await loadDoc(id);
        if (!d || 'locked' in d) return toast(t('Сначала откройте и снимите пароль'));
        const copy = { ...structuredClone(d), id: uid(), title: t('{name} (копия)', { name: d.title }), createdAt: Date.now(), updatedAt: Date.now() };
        await saveDoc(copy);
        if (folderOf(m)) await updateMeta(copy.id, { folder: folderOf(m) });
        toast(t('Копия создана'));
        break;
      }
      case 'export': {
        const d = await loadDoc(id);
        if (!d || 'locked' in d) return toast(t('Зашифрованную карту экспортируйте из редактора'));
        await downloadBlob((await loadIo()).exportNative(d), safeFilename(d.title) + '.supermind');
        break;
      }
      case 'trash':
        await updateMeta(id, { trashed: true, starred: false });
        toast(t('«{name}» в корзине', { name: m.title || t('Без названия') }), {
          label: t('Вернуть'),
          run: () => void updateMeta(id, { trashed: false, starred: m.starred }).then(refresh),
        });
        break;
      case 'restore':
        await updateMeta(id, { trashed: false });
        toast(t('Карта восстановлена'));
        break;
      case 'delete':
        if (await confirmDialog(t('Удалить навсегда?'), t('«{name}» будет удалена без возможности восстановления.', { name: m.title }), { danger: true, okText: t('Удалить') })) await deleteDoc(id);
        break;
    }
    refresh();
  };

  const emptyTrash = async () => {
    const trashed = docs.filter((d) => d.trashed);
    if (!trashed.length) return;
    if (!(await confirmDialog(t('Очистить корзину?'), t('Будет удалено карт: {n}', { n: trashed.length }), { danger: true, okText: t('Очистить@@trash') }))) return;
    for (const d of trashed) await deleteDoc(d.id);
    refresh();
  };

  const menuDoc = menu && (menu.kind === 'map' || menu.kind === 'folders') ? docs.find((d) => d.id === menu.id) : undefined;
  type Item = { label: string; icon: ReactNode; danger?: boolean; checked?: boolean; run: () => void } | 'sep';
  const itemsOf = (mn: MenuState): Item[] => {
    if (mn.kind === 'sort') return SORTS.map((s) => ({ label: s.label, icon: null, checked: s.id === sort, run: () => setSort(s.id) }));
    if (mn.kind === 'folder')
      return [
        { label: t('Переименовать'), icon: <Pencil size={16} />, run: () => void renameFolder(mn.id) },
        { label: t('Убрать папку'), icon: <FolderX size={16} />, run: () => void dropFolder(mn.id) },
      ];
    const m = docs.find((d) => d.id === mn.id);
    if (!m) return [];
    if (mn.kind === 'folders') {
      const cur = folderOf(m);
      return [
        ...folders.map((f) => ({ label: f.name, icon: <Folder size={16} />, checked: f.name === cur, run: () => void moveTo(m, f.name) })),
        ...(folders.length ? (['sep'] as const) : []),
        { label: t('Новая папка…'), icon: <FolderPlus size={16} />, run: () => void newFolder(m) },
        ...(cur ? [{ label: t('Без папки'), icon: <FolderX size={16} />, run: () => void moveTo(m, '') }] : []),
      ];
    }
    if (m.trashed)
      return [
        { label: t('Восстановить'), icon: <RotateCcw size={16} />, run: () => act(mn.id, 'restore') },
        { label: t('Удалить навсегда'), icon: <Trash2 size={16} />, danger: true, run: () => act(mn.id, 'delete') },
      ];
    return [
      { label: t('Открыть'), icon: <ChevronRight size={16} />, run: () => act(mn.id, 'open') },
      { label: t('Поделиться ссылкой'), icon: <Share2 size={16} />, run: () => act(mn.id, 'share') },
      { label: t('Переименовать'), icon: <Pencil size={16} />, run: () => act(mn.id, 'rename') },
      { label: m.starred ? t('Убрать из избранного') : t('В избранное'), icon: <Star size={16} />, run: () => act(mn.id, 'star') },
      // папок ещё нет — сразу спросить имя первой
      { label: t('В папку…'), icon: <FolderInput size={16} />, run: () => (folders.length ? setMenu({ ...mn, kind: 'folders' }) : void newFolder(m)) },
      { label: t('Дублировать'), icon: <Copy size={16} />, run: () => act(mn.id, 'dup') },
      { label: t('Скачать .supermind'), icon: <Download size={16} />, run: () => act(mn.id, 'export') },
      { label: t('В корзину'), icon: <Trash2 size={16} />, danger: true, run: () => act(mn.id, 'trash') },
    ];
  };

  return (
    <div
      className="page home-page"
      // файл карты (Xmind, FreeMind, Markdown…) можно бросить прямо на список
      onDragOver={(e) => e.dataTransfer.types.includes('Files') && e.preventDefault()}
      onDrop={(e) => {
        const f = e.dataTransfer.files[0];
        if (!f) return;
        e.preventDefault();
        void doImport(f);
      }}
    >
      <div className="page-header">
        <IconTile section="home" size="sm" className="ph-tile" />
        <h1>{t('Мои карты')}</h1>
        <div className="grow" />
        <InstallAppButton className="btn btn-tinted" wrap={(t) => <span className="hide-xs">{t}</span>} />
        <button className="btn btn-primary" onClick={() => create()} aria-label={t('Новая карта')}><Plus size={16} /> <span className="hide-xs">{t('Новая')}</span></button>
      </div>
      <div className="page-body">
        {/* ----- создать: компактная строка вместо большой ленты шаблонов ----- */}
        <div className={`home-create${active.length === 0 && tab === 'recent' && !q ? ' is-first' : ''}`}>
          <button className="home-chip home-chip-accent" onClick={() => create()}>
            <Plus size={16} /> {t('Пустая карта')}
          </button>
          <button className="home-chip home-chip-ai" onClick={() => setAiOpen(true)}>
            <Sparkles size={16} /> {t('С ИИ')}
          </button>
          <button className="home-chip" onClick={() => setTplOpen(true)}>
            <LayoutTemplate size={16} /> {t('Шаблоны')}
          </button>
          <button className="home-chip" onClick={() => void doImport()} title={t('Импорт файла (.xmind, .mm, .md, .opml)')}>
            <Upload size={16} /> {t('Импорт')}
          </button>
          <button className="home-chip" onClick={() => void askOpenLink()} title={t('Открыть карту, которой с вами поделились')}>
            <Link2 size={16} /> {t('По ссылке')}
          </button>
        </div>

        {/* телефон: одна строка — вкладки списка и действия (вместо двух рядов кнопок и переключателя) */}
        {!(active.length === 0 && tab === 'recent' && !q) && (
          <div className="home-phone-chips" role="toolbar" aria-label={t('Карты')}>
            <button className={`home-chip${tab === 'recent' && !inFolder ? ' is-on' : ''}`} onClick={() => showAll()} aria-pressed={tab === 'recent' && !inFolder}>
              {t('Все')}
            </button>
            <button className={`home-chip${tab === 'starred' ? ' is-on' : ''}`} onClick={() => setTab('starred')} aria-pressed={tab === 'starred'}>
              <Star size={14} /> {t('Избранные')}
            </button>
            <button className="home-chip home-chip-ai" onClick={() => setAiOpen(true)}>
              <Sparkles size={15} /> {t('С ИИ')}
            </button>
            <button className="home-chip" onClick={() => setTplOpen(true)}>
              <LayoutTemplate size={15} /> {t('Шаблоны')}
            </button>
            <button className="home-chip" onClick={() => void doImport()}>
              <Upload size={15} /> {t('Импорт')}
            </button>
            <button className="home-chip" onClick={() => void askOpenLink()}>
              <Link2 size={15} /> {t('По ссылке')}
            </button>
            <button className={`home-chip${tab === 'trash' ? ' is-on' : ''}`} onClick={() => setTab('trash')} aria-pressed={tab === 'trash'}>
              <Trash2 size={14} /> {t('Корзина')}{trashCount > 0 ? ` · ${trashCount}` : ''}
            </button>
          </div>
        )}

        {active.length === 0 && tab === 'recent' && !q ? (
          <FirstMap onTemplate={create} onAi={() => setAiOpen(true)} />
        ) : (
          <>
            <div className="home-tools">
              <div className="home-search">
                <Search size={15} className="faint" />
                <input placeholder={t('Поиск по картам и темам')} value={q} onChange={(e) => setQ(e.target.value)} enterKeyHint="search" />
                {q && (
                  <button className="home-search-x" onClick={() => setQ('')} aria-label={t('Очистить поиск')}>
                    <X size={14} />
                  </button>
                )}
              </div>
              <button
                className="icon-btn home-sort"
                aria-label={t('Сортировка')}
                title={t('Сортировка')}
                onClick={(e) => openMenu('', e.currentTarget, 'sort')}
              >
                <ArrowUpDown size={18} />
              </button>
            </div>
            <div className="segmented home-tabs">
              <button className={tab === 'recent' ? 'active' : ''} onClick={showAll}><Clock size={13} /> {t('Все')}</button>
              <button className={tab === 'starred' ? 'active' : ''} onClick={() => setTab('starred')}><Star size={13} /> {t('Избранное')}</button>
              <button className={tab === 'trash' ? 'active' : ''} onClick={() => setTab('trash')}>
                <Trash2 size={13} /> {t('Корзина')}{trashCount > 0 ? ` · ${trashCount}` : ''}
              </button>
            </div>

            {tab === 'recent' && !query && folders.length > 0 && (
              <div className="home-folders" role="toolbar" aria-label={t('Папки')}>
                {folders.map((f) => (
                  <FolderChip key={f.name} name={f.name} n={f.n} on={f.name === inFolder} onPick={() => setFolder(f.name === inFolder ? '' : f.name)} onMenu={() => openMenu(f.name, null, 'folder')} />
                ))}
              </div>
            )}

            {latest && (
              <ContinueCard d={latest} onOpen={() => openDoc(latest.id)} onMenu={(el) => openMenu(latest.id, el)} />
            )}

            {tab === 'trash' && shown.length > 0 && (
              <div className="home-trash-bar">
                <span className="grow">{t('Карты в корзине можно восстановить')}</span>
                <button className="btn btn-sm btn-danger" onClick={emptyTrash}>{t('Очистить@@trash')}</button>
              </div>
            )}

            {shown.length === 0 && !latest ? (
              <div className="empty">
                <IconTile section="home" size="lg" />
                <div className="bold">{query ? (hits ? t('Ничего не найдено') : t('Ищу в темах…')) : tab === 'trash' ? t('Корзина пуста') : t('Нет избранных карт')}</div>
                {query && hits && <div className="small">{t('Искали в названиях, темах, заметках и метках карт')}</div>}
                {!query && tab === 'starred' && <div className="small">{t('Удерживайте карту → «В избранное»')}</div>}
              </div>
            ) : (
              <>
                {latest && shown.length > 0 && <h2 className="home-h2 home-all">{t('Все карты')}</h2>}
                {inFolder && !query && (
                  <div className="home-folder-head">
                    <h2 className="home-h2 ellipsis">{inFolder}</h2>
                    <button className="icon-btn" aria-label={t('Действия с папкой')} title={t('Действия с папкой')} onClick={(e) => openMenu(inFolder, e.currentTarget, 'folder')}>
                      <MoreHorizontal size={20} />
                    </button>
                  </div>
                )}
                <div className="doc-grid">
                  {shown.map((d) => {
                    // совпало не название, а тема внутри — показать её и открыть карту сразу на ней
                    const hit = query && !titleMatches(d, query) ? hits?.get(d.id) : undefined;
                    return (
                      <DocCard
                        key={d.id}
                        d={d}
                        hit={hit}
                        showFolder={!inFolder}
                        onOpen={() => (d.trashed ? openMenu(d.id, null) : openDoc(d.id, hit?.id))}
                        onMenu={(el) => openMenu(d.id, el)}
                      />
                    );
                  })}
                </div>
              </>
            )}
          </>
        )}
        {tab === 'recent' && <SharedMaps q={q} />}
      </div>

      {menu && (
        <Menu
          key={menuKey(menu)}
          anchor={menu.anchor}
          align="end"
          title={menu.kind === 'sort' ? undefined : menu.kind === 'folder' ? menu.id : menuDoc?.title || t('Без названия')}
          label={menu.kind === 'sort' ? t('Сортировка') : menu.kind === 'folders' ? t('Папка') : t('Действия')}
          onClose={() => setMenu(closeIf(menu))}
        >
          {itemsOf(menu).map((it, i) =>
            it === 'sep' ? (
              <MenuSep key={i} />
            ) : (
              <MenuItem key={it.label} icon={it.icon} danger={it.danger} checked={it.checked} onClick={it.run}>
                {it.label}
              </MenuItem>
            ),
          )}
        </Menu>
      )}

      {aiOpen && (
        <Suspense fallback={null}>
          <AICreate folder={inFolder} onClose={() => setAiOpen(false)} />
        </Suspense>
      )}
      {shareDoc && (
        <Suspense fallback={null}>
          <ShareDialog docId={shareDoc.id} title={shareDoc.title} locked={!!shareDoc.locked} onClose={() => setShareDoc(null)} />
        </Suspense>
      )}
      {tplOpen && (
        <Sheet title={t('Шаблоны')} onClose={() => setTplOpen(false)} width={760} size="tall" className="tpl-sheet">
          <div className="tpl-grid">
            {TEMPLATES.map((tp) => (
              <button
                key={tp.id}
                type="button"
                className="tpl-card"
                onClick={() => {
                  setTplOpen(false);
                  void createAndOpen(docFromTemplate(tp), inFolder);
                }}
              >
                <div className="tpl-thumb">
                  <StructureIcon id={tp.structure} size={70} />
                </div>
                <div className="bold small ellipsis">{tp.name}</div>
                <div className="tpl-desc ellipsis">{tp.desc}</div>
              </button>
            ))}
          </div>
        </Sheet>
      )}
    </div>
  );
}

/** Папка в ряду над картами: касание — открыть или закрыть, удержание или правая кнопка — меню */
function FolderChip({ name, n, on, onPick, onMenu }: { name: string; n: number; on: boolean; onPick: () => void; onMenu: () => void }) {
  const press = useLongPress(onMenu);
  return (
    <button className={`home-chip home-folder${on ? ' is-on' : ''}`} onClick={onPick} aria-pressed={on} {...press}>
      <Folder size={15} fill={on ? 'currentColor' : 'none'} /> <span className="ellipsis">{name}</span> <span className="home-folder-n">{n}</span>
    </button>
  );
}

/** Карточка карты: касание — открыть, удержание или «⋯» — меню; hit — тема, по которой карту нашли */
function DocCard({ d, hit, showFolder, onOpen, onMenu }: { d: DocMeta; hit?: TopicHit; showFolder?: boolean; onOpen: () => void; onMenu: (anchor: HTMLElement | null) => void }) {
  const press = useLongPress(() => onMenu(null));
  return (
    <div
      className={`doc-card${d.trashed ? ' trashed' : ''}`}
      onClick={onOpen}
      {...press}
      role="button"
      tabIndex={0}
      aria-label={t('Открыть карту «{name}»', { name: d.title || t('Без названия') })}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpen();
        } else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
          e.preventDefault();
          onMenu(e.currentTarget);
        }
      }}
    >
      <div className="doc-thumb" style={{ ['--acc' as string]: d.accent ?? 'var(--accent)' }}>
        {d.locked ? <MapThumb accent={d.accent ?? 'var(--accent)'} /> : <MapThumb preview={d.preview} accent={d.accent ?? 'var(--accent)'} />}
        {d.locked && <span className="doc-lock"><Lock size={13} /></span>}
        {d.starred && <span className="doc-star"><Star size={13} fill="currentColor" /></span>}
      </div>
      <div className="doc-info">
        <div className="grow" style={{ minWidth: 0 }}>
          <div className="bold doc-title">{d.title || t('Без названия')}</div>
          {hit ? (
            <div className="tiny doc-hit">
              <Search size={12} /> <span className="ellipsis">{hit.text || t('Заметка')}</span>
              {hit.more > 0 && <span className="doc-hit-more">+{hit.more}</span>}
            </div>
          ) : (
            <div className="tiny faint ellipsis">
              {fmtDate(d.updatedAt)}
              {showFolder && folderOf(d) ? ` · ${folderOf(d)}` : d.topicCount ? ` · ${topicsLabel(d.topicCount)}` : ''}
            </div>
          )}
        </div>
        <button
          className="icon-btn"
          aria-label={t('Действия с картой')}
          onClick={(e) => {
            e.stopPropagation();
            onMenu(e.currentTarget);
          }}
        >
          <MoreHorizontal size={18} />
        </button>
      </div>
    </div>
  );
}

/** «Продолжить»: последняя карта крупно — к ней возвращаются чаще всего */
function ContinueCard({ d, onOpen, onMenu }: { d: DocMeta; onOpen: () => void; onMenu: (anchor: HTMLElement | null) => void }) {
  const press = useLongPress(() => onMenu(null));
  return (
    <div
      className="home-continue"
      onClick={onOpen}
      {...press}
      role="button"
      tabIndex={0}
      aria-label={t('Продолжить: «{name}»', { name: d.title || t('Без названия') })}
      onKeyDown={(e) => {
        if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          onOpen();
        }
      }}
      style={{ ['--acc' as string]: d.accent ?? 'var(--accent)' }}
    >
      <div className="home-continue-thumb">
        {d.locked ? <MapThumb accent={d.accent ?? 'var(--accent)'} /> : <MapThumb preview={d.preview} accent={d.accent ?? 'var(--accent)'} big />}
        {d.starred && <span className="doc-star"><Star size={13} fill="currentColor" /></span>}
      </div>
      <div className="home-continue-info">
        <div className="home-continue-eyebrow">{t('Продолжить')}</div>
        <div className="home-continue-title ellipsis">{d.title || t('Без названия')}</div>
        <div className="tiny faint">{t('Изменена {ago}', { ago: fmtAgo(d.updatedAt) })}{d.topicCount ? ` · ${topicsLabel(d.topicCount)}` : ''}</div>
      </div>
      <span className="home-continue-go" aria-hidden>
        <ChevronRight size={20} />
      </span>
    </div>
  );
}

/** Пока нет ни одной карты: крупные шаблоны и ИИ */
function FirstMap({ onTemplate, onAi }: { onTemplate: (i: number) => void; onAi: () => void }) {
  return (
    <section className="home-first">
      <IconTile section="home" size="lg" />
      <h2>{t('Создайте первую карту')}</h2>
      <p>{t('Выберите раскладку — или опишите тему, и ИИ соберёт карту за вас.')}</p>
      <button className="btn ai-grad home-first-ai" onClick={onAi}><Sparkles size={16} /> {t('Создать с ИИ')}</button>
      <div className="tpl-grid">
        {TEMPLATES.slice(0, 6).map((t, i) => (
          <button key={t.id} className="tpl-card" onClick={() => onTemplate(i)}>
            <div className="tpl-thumb"><StructureIcon id={t.structure} size={70} /></div>
            <div className="bold small ellipsis">{t.name}</div>
          </button>
        ))}
      </div>
    </section>
  );
}

function fmtDate(ts: number) {
  const d = new Date(ts);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return t('Сегодня, {time}', { time: d.toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit' }) });
  return fmtDay(d, { day: 'numeric', month: 'short', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
}

function fmtAgo(ts: number) {
  const min = Math.round((Date.now() - ts) / 60000);
  if (min < 1) return t('только что');
  if (min < 60) return t('{n} мин назад', { n: min });
  const h = Math.round(min / 60);
  if (h < 24) return t('{n} {hours} назад', { n: h, hours: tn(h, 'час', 'часа', 'часов') });
  return fmtDate(ts).toLowerCase();
}
