import { memo, useRef, useState, type CSSProperties, type PointerEvent as RPointerEvent } from 'react';
import { t } from '../../i18n/index';
import { Bell, Image as ImageIcon, Lock, Mic, MoreHorizontal, Pin, RotateCcw, SquareCheck, Trash2 } from 'lucide-react';
import type { ID } from '../../types';
import { confirmDialog } from '../../ui/dialogs';
import { Sheet } from '../../ui/sheet/Sheet';
import { type Folder, FOLDER_COLORS, FOLDER_EMOJIS, type NoteMeta, noteDate } from '../model';
import { addFolder, deleteFolder, restoreNote, trashNote, updateFolder, useNotes } from '../store';
import { childFolders, folderRows, parentOf } from '../folderTree';
import { MenuItem } from './Menu';
import { FolderInput } from 'lucide-react';
import { mergeHandlers, useSwipeActions } from '../../ui/gestures';
import { SwipeBg } from '../../ui/SwipeBg';
import { hapticSelect } from '../../ui/haptics';

/** Долгое нажатие (iOS не присылает contextmenu) */
export function useLongPress(onLong: (p: { x: number; y: number }) => void, ms = 480) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const fired = useRef(false);
  const clear = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  return {
    fired,
    handlers: {
      onPointerDown: (e: RPointerEvent) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        fired.current = false;
        start.current = { x: e.clientX, y: e.clientY };
        clear();
        timer.current = setTimeout(() => {
          fired.current = true;
          hapticSelect();
          onLong(start.current!);
        }, ms);
      },
      onPointerMove: (e: RPointerEvent) => {
        const s = start.current;
        if (s && Math.hypot(e.clientX - s.x, e.clientY - s.y) > 8) clear();
      },
      onPointerUp: clear,
      onPointerCancel: clear,
      onPointerLeave: clear,
      onContextMenu: (e: { preventDefault(): void; clientX: number; clientY: number }) => {
        e.preventDefault();
        clear();
        if (!fired.current) onLong({ x: e.clientX, y: e.clientY });
        fired.current = true;
      },
    },
  };
}

export const NoteCard = memo(function NoteCard({
  n,
  folder,
  remind,
  onOpen,
  onMenu,
}: {
  n: NoteMeta;
  folder?: Folder;
  /** когда напомнить: «Завтра, 9:00» */
  remind?: string;
  onOpen: (id: ID) => void;
  onMenu: (id: ID, anchor: HTMLElement | { x: number; y: number }) => void;
}) {
  const lp = useLongPress((p) => onMenu(n.id, p));
  // свайп влево — в корзину (с «Отменить»), в корзине вправо — восстановить; удалить навсегда — только из меню
  const swipe = useSwipeActions({ onDelete: n.trashed ? undefined : () => trashNote(n.id), onRight: n.trashed ? () => restoreNote(n.id) : undefined });
  const g = mergeHandlers(lp.handlers, swipe.bind);
  return (
    <div ref={swipe.wrap} className={`nt-swipe ${swipe.wrapClass}`}>
      <SwipeBg dx={swipe.dx} armed={swipe.armed} onDelete={swipe.confirmDelete} rightLabel={t('Вернуть')} rightIcon={<RotateCcw size={21} strokeWidth={2.4} />} />
      <div
        className={`nt-card sw-row${n.trashed ? ' is-trashed' : ''}`}
        style={swipe.style}
        role="button"
        tabIndex={0}
        {...g}
        onPointerLeave={lp.handlers.onPointerLeave}
        onClick={() => {
          if (lp.fired.current) return;
          onOpen(n.id);
        }}
        onKeyDown={(e) => e.key === 'Enter' && onOpen(n.id)}
      >
        <div className="nt-card-top">
          <div className={`nt-card-title${n.title ? '' : ' is-empty'}`}>{n.title || t('Без названия')}</div>
          {n.pinned && !n.trashed && <Pin size={14} className="nt-card-pin" />}
          <button
            className="nt-card-more"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onMenu(n.id, e.currentTarget);
            }}
            aria-label={t('Действия')}
          >
            <MoreHorizontal size={16} />
          </button>
        </div>
        {n.locked ? (
          <div className="nt-card-prev nt-card-locked">
            <Lock size={13} aria-hidden="true" /> {t('Заметка закрыта')}
          </div>
        ) : (
          n.preview && <div className="nt-card-prev">{n.preview}</div>
        )}
        <div className="nt-card-meta">
          <span>{noteDate(n.updatedAt)}</span>
          {folder && (
            <span className="nt-card-folder" style={{ '--fc': folder.color } as CSSProperties}>
              {folder.emoji ? folder.emoji + ' ' : ''}
              {folder.name}
            </span>
          )}
          {remind && !n.trashed && (
            <span className="nt-card-remind">
              <Bell size={13} aria-label={t('Напоминание')} /> {remind}
            </span>
          )}
          <span className="grow" />
          {!n.locked && n.hasAudio && <Mic size={14} aria-label={t('Есть голосовая запись')} />}
          {!n.locked && n.hasImage && <ImageIcon size={14} aria-label={t('Есть изображения')} />}
          {!n.locked && !!n.todoTotal && (
            <span className={`nt-card-todo${n.todoDone === n.todoTotal ? ' done' : ''}`}>
              <SquareCheck size={14} /> {n.todoDone ?? 0}/{n.todoTotal}
            </span>
          )}
        </div>
      </div>
    </div>
  );
});

/** Создание и изменение папки */
export function FolderDialog({ folder, count, onClose, onSaved }: { folder?: Folder; count?: number; onClose: () => void; onSaved?: (id: ID) => void }) {
  const [name, setName] = useState(folder?.name ?? '');
  const [emoji, setEmoji] = useState(folder?.emoji ?? '');
  const [color, setColor] = useState(folder?.color ?? FOLDER_COLORS[0]);

  const save = () => {
    const n = name.trim();
    if (!n) return;
    if (folder) {
      updateFolder(folder.id, { name: n, emoji, color });
      onSaved?.(folder.id);
    } else {
      const f = addFolder(n, emoji || undefined, color);
      if (f) onSaved?.(f.id);
    }
    onClose();
  };

  const dirty = name.trim() !== (folder?.name ?? '') || emoji !== (folder?.emoji ?? '') || color !== (folder?.color ?? FOLDER_COLORS[0]);
  const folders = useNotes((s) => s.data?.folders);
  const remove = async () => {
    if (!folder) return;
    // заметки и вложенные папки — на уровень выше: в родительскую папку или во «Все заметки»
    const up = folders && parentOf(folders, folder.id);
    const upName = up ? folders?.find((f) => f.id === up)?.name : undefined;
    const kids = folders ? childFolders(folders, folder.id).length : 0;
    const what = [
      count ? (upName ? t('Заметки ({n}) перейдут в папку «{name}».', { n: count, name: upName }) : t('Заметки ({n}) останутся во «Всех заметках».', { n: count })) : '',
      kids ? (upName ? t('Вложенные папки тоже перейдут в «{name}».', { name: upName }) : t('Вложенные папки станут папками верхнего уровня.')) : '',
    ]
      .filter(Boolean)
      .join(' ');
    const ok = await confirmDialog(t('Удалить папку «{name}»?', { name: folder.name }), what || undefined, { danger: true, okText: t('Удалить') });
    if (!ok) return;
    deleteFolder(folder.id);
    onClose();
  };

  return (
    <Sheet
      title={folder ? t('Папка') : t('Новая папка')}
      onClose={onClose}
      width={440}
      className="nt-folder-modal"
      dirty={dirty && !!name.trim()}
      onSave={save}
      trail={
        folder && (
          <button type="button" className="icon-btn nt-head-btn nt-folder-del" onClick={() => void remove()} aria-label={t('Удалить папку')} title={t('Удалить папку')}>
            <Trash2 size={19} />
          </button>
        )
      }
      primary={{ label: folder ? t('Сохранить') : t('Создать'), onClick: save, disabled: !name.trim() }}
    >
      <label className="label" htmlFor="nt-folder-name">
        {t('Название')}
      </label>
      <div className="nt-folder-name">
        <span className="nt-fdot big" style={{ background: color }}>
          {emoji}
        </span>
        <input
          id="nt-folder-name"
          className="input"
          autoFocus={!folder}
          value={name}
          placeholder={t('Например, Идеи')}
          enterKeyHint="done"
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && save()}
        />
      </div>
      <div className="label">{t('Значок')}</div>
      <div className="nt-emojis" role="radiogroup" aria-label={t('Значок')}>
        <button type="button" role="radio" aria-checked={!emoji} className={`nt-emoji${!emoji ? ' active' : ''}`} onClick={() => setEmoji('')} aria-label={t('Без значка')}>
          <span className="nt-fdot" style={{ background: color }} />
        </button>
        {FOLDER_EMOJIS.map((em) => (
          <button key={em} type="button" role="radio" aria-checked={emoji === em} className={`nt-emoji${emoji === em ? ' active' : ''}`} onClick={() => setEmoji(em)}>
            {em}
          </button>
        ))}
      </div>
      <div className="label">{t('Цвет')}</div>
      <div className="nt-colors" role="radiogroup" aria-label={t('Цвет')}>
        {FOLDER_COLORS.map((c) => (
          <button key={c} type="button" role="radio" aria-checked={color === c} className={`nt-swatch${color === c ? ' active' : ''}`} style={{ background: c }} onClick={() => setColor(c)} aria-label={c} />
        ))}
      </div>
    </Sheet>
  );
}

/**
 * Пункты меню «в какую папку»: «Без папки» и все папки деревом (вложенные — с отступом).
 * exclude — папки, куда класть нельзя (сама папка и её вложенные, когда перекладываем папку).
 */
export function FolderPickItems({ folders, current, onPick, noneLabel = t('Без папки'), exclude }: { folders: Folder[]; current: ID | undefined; onPick: (id: ID | undefined) => void; noneLabel?: string; exclude?: Set<ID> }) {
  return (
    <>
      <MenuItem icon={<FolderInput size={17} />} label={noneLabel} active={!current} onClick={() => onPick(undefined)} />
      {folderRows(folders)
        .filter((r) => !exclude?.has(r.folder.id))
        .map(({ folder: f, depth }) => (
          <MenuItem
            key={f.id}
            indent={depth}
            icon={f.emoji ? <span className="nt-emoji-ic">{f.emoji}</span> : <i className="nt-fdot" style={{ background: f.color }} />}
            label={f.name}
            active={current === f.id}
            onClick={() => onPick(f.id)}
          />
        ))}
    </>
  );
}
