import { memo, useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent, type KeyboardEvent } from 'react';
import { t } from '../../i18n/index';
import { CalendarCheck, FileText, Lightbulb, Mic, MoreHorizontal } from 'lucide-react';
import type { ID } from '../../types';
import { type Block, type BlockType, fmtDuration } from '../model';
import { hasMarkup, renderInline } from '../inline';
import { useNotes } from '../store';
import { parseEmbed } from '../embedCore';
import { AudioPlayer } from './AudioPlayer';
import { ListMark } from './ListMark';
import { levelProps } from './editorOps';
import { NoteEmbed } from './NoteEmbed';
import { findByTitle, openWiki } from './wikiNav';

/** Обработчики редактора (стабильный объект) */
export interface BlockCtx {
  register(id: ID, el: HTMLTextAreaElement | null): void;
  onFocus(id: ID): void;
  onText(id: ID, value: string, el: HTMLTextAreaElement): void;
  onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>, b: Block, el: HTMLTextAreaElement): void;
  onPaste(e: ClipboardEvent<HTMLTextAreaElement>, b: Block, el: HTMLTextAreaElement): void;
  toggle(id: ID): void;
  patch(id: ID, p: Partial<Block>, kind?: 'struct' | 'type'): void;
  menu(id: ID, anchor: HTMLElement): void;
  select(id: ID): void;
  transcriptToText(id: ID): void;
  viewImage(src: string): void;
  /** открыть задачу, сделанную из этого пункта */
  openTask(id: ID): void;
}

const PH: Partial<Record<BlockType, string>> = {
  p: t('Текст или «/» для команд'),
  h1: t('Заголовок 1'),
  h2: t('Заголовок 2'),
  h3: t('Заголовок 3'),
  bullet: t('Пункт списка'),
  number: t('Пункт списка'),
  todo: t('Что сделать?'),
  quote: t('Цитата'),
  code: t('Код'),
  callout: t('Важная мысль'),
};

export const FIELD_SIZING = typeof CSS !== 'undefined' && !!CSS.supports?.('field-sizing', 'content');

export function autosize(el: HTMLTextAreaElement | null) {
  if (!el || FIELD_SIZING) return;
  if (el.classList.contains('is-ghost')) {
    el.style.height = '';
    return;
  }
  el.style.height = 'auto';
  el.style.height = el.scrollHeight + 'px';
}

function Handle({ id, ctx }: { id: ID; ctx: BlockCtx }) {
  return (
    <button className="nt-handle" onPointerDown={(e) => e.preventDefault()} onClick={(e) => ctx.menu(id, e.currentTarget)} aria-label={t('Действия с блоком')}>
      <MoreHorizontal size={16} />
    </button>
  );
}

// ---------- Ссылки в тексте ----------

const INLINE_BASE = {
  onWiki: openWiki,
  wikiExists: (title: string) => !!findByTitle(title),
};

const TextBlock = memo(function TextBlock({ b, num, lvl, sole, task, ctx }: { b: Block; num: number; lvl: number; sole: boolean; task?: string; ctx: BlockCtx }) {
  const [editing, setEditing] = useState(false);
  const ta = useRef<HTMLTextAreaElement | null>(null);
  const text = b.text ?? '';
  const noteId = useNotes((st) => st.openId);
  // «![[Заметка]]» целым абзацем — встроенная заметка
  const embed = useMemo(() => (b.type === 'p' ? parseEmbed(text) : null), [b.type, text]);
  const ghost = !editing && b.type !== 'code' && (!!embed || hasMarkup(text));

  useLayoutEffect(() => autosize(ta.current), [text, ghost, b.type]);

  const placeholder = sole ? t('Начните писать…') : editing && lvl > 0 ? t('Подпункт') : editing || /^h[123]$/.test(b.type) ? PH[b.type] : '';
  const lp = levelProps(lvl);

  return (
    <div className={`nt-b nt-b-${b.type}${b.checked ? ' is-checked' : ''}${lp.cls}`} style={lp.style} data-id={b.id}>
      <Handle id={b.id} ctx={ctx} />
      <ListMark b={b} num={num} lvl={lvl} onToggle={() => ctx.toggle(b.id)} />
      {b.type === 'callout' && (
        <span className="nt-mark nt-callout-ic">
          <Lightbulb size={18} />
        </span>
      )}
      <div className="nt-tb">
        {ghost &&
          (embed ? (
            <NoteEmbed target={embed} selfId={noteId} onEdit={() => ta.current?.focus()} />
          ) : (
            <div className="nt-tb-view">{renderInline(text, 0, INLINE_BASE)}</div>
          ))}
        <textarea
          ref={(el) => {
            ta.current = el;
            ctx.register(b.id, el);
          }}
          className={`nt-ta${ghost ? ' is-ghost' : ''}`}
          value={text}
          rows={1}
          placeholder={placeholder}
          spellCheck={b.type !== 'code'}
          autoCapitalize={b.type === 'code' ? 'off' : 'sentences'}
          autoCorrect={b.type === 'code' ? 'off' : 'on'}
          enterKeyHint={b.type === 'code' ? 'enter' : 'next'}
          onFocus={() => {
            setEditing(true);
            ctx.onFocus(b.id);
          }}
          onBlur={() => setEditing(false)}
          onChange={(e) => ctx.onText(b.id, e.target.value, e.target)}
          onKeyDown={(e) => ctx.onKeyDown(e, b, e.currentTarget)}
          onPaste={(e) => ctx.onPaste(e, b, e.currentTarget)}
        />
      </div>
      {task !== undefined && (
        <button type="button" className="nt-b-task" onPointerDown={(e) => e.preventDefault()} onClick={() => ctx.openTask(b.id)} aria-label={t('Открыть задачу') + (task ? ': ' + task : '')} title={t('Открыть задачу')}>
          <CalendarCheck size={14} aria-hidden="true" />
          {task || t('Задача')}
        </button>
      )}
    </div>
  );
});

const MediaBlock = memo(function MediaBlock({ b, selected, ctx }: { b: Block; selected: boolean; ctx: BlockCtx }) {
  const [showTr, setShowTr] = useState(false);
  if (b.type === 'divider') {
    return (
      <div className={`nt-b nt-b-divider${selected ? ' is-sel' : ''}`} data-id={b.id} onClick={() => ctx.select(b.id)}>
        <Handle id={b.id} ctx={ctx} />
        <hr />
      </div>
    );
  }
  if (b.type === 'image') {
    return (
      <figure className={`nt-b nt-b-image${selected ? ' is-sel' : ''}`} data-id={b.id}>
        <Handle id={b.id} ctx={ctx} />
        {b.src && (
          <img
            src={b.src}
            alt={b.caption ?? ''}
            loading="lazy"
            onClick={() => {
              ctx.select(b.id);
              ctx.viewImage(b.src!);
            }}
          />
        )}
        <input className="nt-caption" value={b.caption ?? ''} placeholder={t('Подпись')} onFocus={() => ctx.select(b.id)} onChange={(e) => ctx.patch(b.id, { caption: e.target.value }, 'type')} />
      </figure>
    );
  }
  // голосовая запись
  return (
    <div className={`nt-b nt-b-audio${selected ? ' is-sel' : ''}`} data-id={b.id} onClick={() => ctx.select(b.id)}>
      <Handle id={b.id} ctx={ctx} />
      <div className="nt-audio-head">
        <Mic size={15} />
        <span className="grow">{t('Голосовая запись')}</span>
        <span className="faint tiny">{fmtDuration(b.duration ?? 0)}</span>
      </div>
      {b.src ? <AudioPlayer src={b.src} duration={b.duration} /> : <div className="faint small">{t('Запись недоступна')}</div>}
      {!!b.transcript?.trim() && (
        <div className="nt-transcript">
          <button className="nt-tr-toggle" onClick={() => setShowTr(!showTr)}>
            <FileText size={14} /> {showTr ? t('Скрыть расшифровку') : t('Расшифровка')}
          </button>
          <button className="nt-tr-toggle" onClick={() => ctx.transcriptToText(b.id)}>
            {t('В текст')}
          </button>
          {showTr && <p>{b.transcript}</p>}
        </div>
      )}
    </div>
  );
});

/** lvl — уровень подпункта для показа (listLevels); task — из пункта сделана задача: её срок ('' — без срока) */
export function BlockView({ b, num, lvl, sole, selected, task, ctx }: { b: Block; num: number; lvl: number; sole: boolean; selected: boolean; task?: string; ctx: BlockCtx }) {
  if (b.type === 'divider' || b.type === 'image' || b.type === 'audio') return <MediaBlock b={b} selected={selected} ctx={ctx} />;
  return <TextBlock b={b} num={num} lvl={lvl} sole={sole} task={task} ctx={ctx} />;
}
