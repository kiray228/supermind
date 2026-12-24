import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  TextB, TextItalic, TextStrikethrough, Image as ImageIcon, Trash, Link, X, CheckSquare, Note, Tag, Palette, MapTrifold as MapIcon, Shapes, Bell, Selection, BracketsCurly,
} from '@phosphor-icons/react';
import type { LineStyle, ShapeType, StructureType, TaskStatus, Topic } from '../types';
import { useDoc, beginBatch, endBatch, flushSave } from '../store/docStore';
import { findInSheet, findMany } from '../utils/tree';
import { safeUrl } from '../utils/url';
import { toast } from '../store/appStore';
import { MARKER_GROUPS, MARKERS, toggleMarker } from '../markers';
import { COLOR_SWATCHES, getTheme, THEMES } from '../themes';
import { StructureIcon } from './StructureIcon';
import { ColorSheet } from './ColorSheet';
import { pickImage } from './image';
import { Slider } from '../ui/kit/Slider';
import { Segmented } from '../ui/kit/Segmented';
import { Choice } from '../ui/kit/Choice';
import { Switch } from '../ui/kit/Switch';
import { Field } from '../ui/kit/Field';
import { DateField } from '../ui/kit/date/DateField';
import { t } from '../i18n/index';

export type InspectorTab = 'topic' | 'style' | 'map';

export const STRUCTURES: { id: StructureType; name: string }[] = [
  { id: 'map', name: t('Интеллект-карта') },
  { id: 'logic-right', name: t('Логическая →') },
  { id: 'logic-left', name: t('Логическая ←') },
  { id: 'org', name: t('Орг-структура') },
  { id: 'tree', name: t('Дерево') },
  { id: 'timeline', name: t('Таймлайн') },
  { id: 'fishbone', name: t('Рыбья кость') },
  { id: 'brace', name: t('Скобки') },
];

const SHAPES: { id: ShapeType; name: string }[] = [
  { id: 'rounded', name: t('Скруглённый') },
  { id: 'rect', name: t('Прямоугольник') },
  { id: 'pill', name: t('Капсула') },
  { id: 'ellipse', name: t('Эллипс') },
  { id: 'diamond', name: t('Ромб') },
  { id: 'hexagon', name: t('Шестиугольник') },
  { id: 'underline', name: t('Подчёркивание') },
  { id: 'none', name: t('Без рамки') },
];

const LINES: { id: LineStyle; name: string }[] = [
  { id: 'curve', name: t('Кривая') },
  { id: 'taper', name: t('Сужающаяся') },
  { id: 'straight', name: t('Прямая') },
  { id: 'elbow', name: t('Угловая') },
  { id: 'rounded-elbow', name: t('Скруглённый угол') },
];

function ShapePreview({ shape }: { shape: ShapeType }) {
  const c = { fill: 'var(--surface-2)', stroke: 'currentColor', strokeWidth: 1.5 };
  return (
    <svg width="34" height="20" viewBox="0 0 34 20">
      {shape === 'rounded' && <rect x="2" y="3" width="30" height="14" rx="4" {...c} />}
      {shape === 'rect' && <rect x="2" y="3" width="30" height="14" rx="1" {...c} />}
      {shape === 'pill' && <rect x="2" y="3" width="30" height="14" rx="7" {...c} />}
      {shape === 'ellipse' && <ellipse cx="17" cy="10" rx="15" ry="7.5" {...c} />}
      {shape === 'diamond' && <polygon points="17,1 33,10 17,19 1,10" {...c} />}
      {shape === 'hexagon' && <polygon points="6,3 28,3 33,10 28,17 6,17 1,10" {...c} />}
      {shape === 'underline' && <line x1="2" y1="16" x2="32" y2="16" stroke="currentColor" strokeWidth="2" />}
      {shape === 'none' && <text x="17" y="14" textAnchor="middle" fontSize="10" fill="currentColor">Aa</text>}
    </svg>
  );
}

/** Начать пакет на время касания: конец — по отпусканию где угодно (иначе незакрытый пакет глотал бы шаги отмены) */
function beginRangeBatch() {
  beginBatch();
  const end = () => {
    // после своего pointerup ползунок ещё «садится на деление» (onChange) — закрыть пакет после него
    setTimeout(endBatch, 0);
    window.removeEventListener('pointerup', end, true);
    window.removeEventListener('pointercancel', end, true);
  };
  window.addEventListener('pointerup', end, true);
  window.addEventListener('pointercancel', end, true);
}

/** Ползунок набора с подписью и значением: всё перетаскивание — один шаг отмены */
function Range({ label, value, min, max, step, onChange, format = String }: { label: string; value: number; min: number; max: number; step: number; onChange(v: number): void; format?(v: number): string }) {
  return (
    <div className="ins-range" onPointerDownCapture={beginRangeBatch}>
      <div className="ins-range-top">
        <span>{label}</span>
        <b>{format(value)}</b>
      </div>
      <Slider label={label} value={value} min={min} max={max} step={step} onChange={onChange} format={format} />
    </div>
  );
}

/** Переключатель строкой: подпись слева, переключатель справа */
function SwitchLine({ label, checked, onChange }: { label: string; checked: boolean; onChange(v: boolean): void }) {
  return (
    <label className="ins-switch">
      <span className="grow">{label}</span>
      <Switch checked={checked} onChange={onChange} />
    </label>
  );
}

/** Исполнитель: правка пишется в карту, когда поле отпустили — одна правка, один шаг отмены */
function Assignee({ value, onCommit }: { value: string; onCommit(v: string): void }) {
  const [v, setV] = useState(value);
  return <Field label={t('Исполнитель')} placeholder={t('Имя')} value={v} onChange={setV} onBlur={() => v.trim() !== value && onCommit(v.trim())} autoComplete="off" />;
}

const fmtNum = (v: number) => String(+v.toFixed(2)).replace('.', ',');

function Swatches({ value, onChange, allowNone = true, colors = COLOR_SWATCHES }: { value?: string; onChange(v: string | undefined): void; allowNone?: boolean; colors?: readonly string[] }) {
  const [own, setOwn] = useState(false);
  const custom = !!value && value.startsWith('#') && !colors.includes(value);
  return (
    <div className="swatches">
      {allowNone && (
        <button className={`swatch auto ${value === undefined ? 'active' : ''}`} title={t('Авто (по теме)')} onClick={() => onChange(undefined)}>
          A
        </button>
      )}
      {colors.map((c) => (
        <button
          key={c}
          className={`swatch ${value === c ? 'active' : ''} ${c === 'transparent' ? 'none' : ''}`}
          style={{ background: c === 'transparent' ? undefined : c }}
          title={c === 'transparent' ? t('Нет') : c}
          onClick={() => onChange(c)}
        />
      ))}
      <button
        type="button"
        className={`swatch custom ${custom ? 'active' : ''}`}
        style={custom ? { background: value } : undefined}
        title={t('Свой цвет')}
        aria-label={t('Свой цвет')}
        onClick={() => setOwn(true)}
      />
      {own && <ColorSheet value={value} onPick={onChange} onClose={() => setOwn(false)} />}
    </div>
  );
}

export function Inspector({ tab, setTab, onClose }: { tab: InspectorTab; setTab(tp: InspectorTab): void; onClose(): void }) {
  const sheet = useDoc((s) => s.sheet());
  const selection = useDoc((s) => s.selection);
  const selectedRel = useDoc((s) => s.selectedRel);
  if (!sheet) return null;
  const topics = findMany(sheet, selection).map((f) => f.topic);
  const tp = topics[topics.length - 1];
  const rel = selectedRel ? sheet.relationships.find((r) => r.id === selectedRel) : null;

  return (
    <aside className="inspector">
      <div className="inspector-head">
        <Segmented<InspectorTab>
          label={t('Формат')}
          value={tab}
          onChange={setTab}
          options={[
            { value: 'topic', label: <span className="ins-tab"><Note size={15} weight={tab === 'topic' ? 'fill' : 'regular'} aria-hidden="true" /> {t('Тема')}</span>, title: t('Тема') },
            { value: 'style', label: <span className="ins-tab"><Palette size={15} weight={tab === 'style' ? 'fill' : 'regular'} aria-hidden="true" /> {t('Стиль')}</span>, title: t('Стиль') },
            { value: 'map', label: <span className="ins-tab"><MapIcon size={15} weight={tab === 'map' ? 'fill' : 'regular'} aria-hidden="true" /> {t('Карта@@view')}</span>, title: t('Карта@@view') },
          ]}
        />
        <button className="icon-btn" onClick={onClose} title={t('Закрыть')} aria-label={t('Закрыть')}>
          <X weight="bold" />
        </button>
      </div>
      <div className="inspector-body scroll">
        {rel ? (
          <RelationshipPanel id={rel.id} />
        ) : tab === 'map' ? (
          <MapPanel />
        ) : !tp ? (
          <div className="empty">
            <Shapes size={34} weight="duotone" />
            {t('Выберите тему на карте')}
          </div>
        ) : tab === 'topic' ? (
          <TopicPanel key={tp.id} tp={tp} ids={topics.map((x) => x.id)} />
        ) : (
          <StylePanel tp={tp} ids={topics.map((x) => x.id)} />
        )}
      </div>
    </aside>
  );
}

// ---------- Свойства темы ----------

function TopicPanel({ tp, ids }: { tp: Topic; ids: string[] }) {
  const st = useDoc.getState();
  const [note, setNote] = useState(tp.note ?? '');
  const [link, setLink] = useState(tp.link ?? '');
  const [label, setLabel] = useState('');
  // заметку и ссылку поменяли не здесь («Отменить», версия с другого устройства) — показать новые,
  // если в поле нет своих несохранённых правок (иначе следующая буква вернула бы старый текст)
  const [noteDirty, setNoteDirty] = useState(false);
  const [linkFocus, setLinkFocus] = useState(false);
  const [seen, setSeen] = useState({ note: tp.note ?? '', link: tp.link ?? '' });
  if ((tp.note ?? '') !== seen.note || (tp.link ?? '') !== seen.link) {
    setSeen({ note: tp.note ?? '', link: tp.link ?? '' });
    if ((tp.note ?? '') !== seen.note && !noteDirty) setNote(tp.note ?? '');
    if ((tp.link ?? '') !== seen.link && !linkFocus) setLink(tp.link ?? '');
  }
  const noteTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const pendingNote = useRef<string | null>(null);
  // при переключении темы/закрытии панели — дописать заметку, а не терять её
  useEffect(
    () => () => {
      if (noteTimer.current) clearTimeout(noteTimer.current);
      if (pendingNote.current !== null) {
        const v = pendingNote.current;
        const sh = useDoc.getState().sheet();
        if (sh && findInSheet(sh, tp.id)) useDoc.getState().updateTopic(tp.id, { note: v || undefined });
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const saveNote = (v: string) => {
    setNote(v);
    setNoteDirty(true);
    pendingNote.current = v;
    if (noteTimer.current) clearTimeout(noteTimer.current);
    noteTimer.current = setTimeout(() => {
      pendingNote.current = null;
      st.updateTopic(tp.id, { note: v || undefined });
      setNoteDirty(false);
    }, 400);
  };
  /** Записать набранное сразу (уход из поля, выход из карты, сворачивание приложения) */
  const flushNote = () => {
    if (noteTimer.current) clearTimeout(noteTimer.current);
    noteTimer.current = null;
    const v = pendingNote.current;
    if (v === null) return;
    pendingNote.current = null;
    setNoteDirty(false);
    const sh = useDoc.getState().sheet();
    if (sh && findInSheet(sh, tp.id)) useDoc.getState().updateTopic(tp.id, { note: v || undefined });
  };
  const flushRef = useRef(flushNote);
  flushRef.current = flushNote;
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState !== 'hidden' || pendingNote.current === null) return;
      flushRef.current();
      void flushSave();
    };
    document.addEventListener('visibilitychange', onHide);
    return () => document.removeEventListener('visibilitychange', onHide);
  }, []);

  const task = tp.task;
  const setTask = (patch: Partial<NonNullable<Topic['task']>> | null) => {
    if (patch === null) st.updateTopics(ids, (x) => void delete x.task);
    else st.updateTopics(ids, (x) => void (x.task = { status: 'todo', ...x.task, ...patch }));
  };

  return (
    <div className="col" style={{ gap: 2 }}>
      {(!task || !tp.image) && (
        <div className="ins-quick">
          {!task && (
            <button className="btn btn-sm" onClick={() => setTask({ status: 'todo' })}>
              <CheckSquare size={16} /> {t('Сделать задачей')}
            </button>
          )}
          {!tp.image && (
            <button className="btn btn-sm" onClick={() => void pickImage(tp.id)}>
              <ImageIcon size={16} /> {t('Картинка')}
            </button>
          )}
        </div>
      )}
      <GroupFields topicId={tp.id} />
      {task && (
        <>
        <label className="label"><CheckSquare size={12} /> {t('Задача')}</label>
        <div className="card-lite col">
          <Choice<TaskStatus>
            label={t('Статус')}
            value={task.status}
            onChange={(s) => setTask({ status: s, progress: s === 'done' ? 100 : task.progress })}
            options={(['todo', 'doing', 'done'] as TaskStatus[]).map((s) => ({ value: s, label: s === 'todo' ? t('К выполнению') : s === 'doing' ? t('В работе') : t('Готово') }))}
          />
          <Choice<'0' | '1' | '2' | '3'>
            label={t('Приоритет')}
            value={String(task.priority ?? 0) as '0' | '1' | '2' | '3'}
            onChange={(v) => setTask({ priority: Number(v) || undefined })}
            options={[
              { value: '0', label: t('Нет') },
              { value: '1', label: t('Высокий') },
              { value: '2', label: t('Средний') },
              { value: '3', label: t('Низкий') },
            ]}
          />
          <DateField label={t('Начало')} value={task.start} onChange={(v) => setTask({ start: v })} optional max={task.due} />
          <DateField label={t('Срок')} value={task.due} onChange={(v) => setTask({ due: v })} optional min={task.start} />
          <Assignee key={tp.id} value={task.assignee ?? ''} onCommit={(v) => setTask({ assignee: v || undefined })} />
          <Range label={t('Прогресс')} min={0} max={100} step={5} value={task.progress ?? 0} onChange={(v) => setTask({ progress: v })} format={(v) => `${v}%`} />
          <button className="btn btn-sm" onClick={() => void remindTopic(tp, task.due, task.priority)}>
            <Bell size={14} /> {t('Напоминание, время и календарь')}
          </button>
          <button className="btn btn-sm btn-ghost btn-danger" onClick={() => setTask(null)}>
            {t('Убрать задачу')}
          </button>
        </div>
        </>
      )}
      {tp.image && (
        <>
          <label className="label"><ImageIcon size={12} /> {t('Изображение')}</label>
          <div className="col">
            <img src={tp.image.src} alt="" className="ins-image" />
            <div className="ins-quick">
              <button className="btn btn-sm" onClick={() => void pickImage(tp.id)}>
                <ImageIcon size={14} /> {t('Заменить')}
              </button>
              <button className="btn btn-sm btn-ghost btn-danger" onClick={() => st.updateTopic(tp.id, { image: undefined })}>
                <Trash size={14} /> {t('Удалить изображение')}
              </button>
            </div>
          </div>
        </>
      )}

      <label className="label"><Note size={12} /> {t('Заметка')}</label>
      <textarea className="textarea" rows={5} placeholder={t('Подробности, мысли, ссылки…')} value={note} onChange={(e) => saveNote(e.target.value)} onBlur={flushNote} />

      <label className="label"><Link size={12} /> {t('Ссылка')}</label>
      <div className="row">
        <input
          className="input"
          placeholder="https://…"
          value={link}
          onChange={(e) => setLink(e.target.value)}
          onFocus={() => setLinkFocus(true)}
          onBlur={() => {
            setLinkFocus(false);
            const v = link.trim() ? (safeUrl(link) ?? undefined) : undefined;
            if (link.trim() && !v) {
              toast(t('Такую ссылку открыть нельзя — нужен адрес сайта, почта или телефон'));
              setLink(tp.link ?? '');
              return;
            }
            if (v !== tp.link) {
              st.updateTopic(tp.id, { link: v });
              if (v) setLink(v);
            }
          }}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        />
        {tp.link && safeUrl(tp.link) && (
          <a className="icon-btn" href={safeUrl(tp.link)!} target="_blank" rel="noreferrer" title={t('Открыть')}>
            <Link size={18} />
          </a>
        )}
      </div>

      <label className="label"><Tag size={12} /> {t('Метки')}</label>
      <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
        {(tp.labels ?? []).map((l) => (
          <span key={l} className="chip active">
            {l}
            <X size={12} style={{ cursor: 'pointer' }} onClick={() => st.updateTopic(tp.id, { labels: tp.labels!.filter((x) => x !== l) })} />
          </span>
        ))}
      </div>
      <input
        className="input"
        placeholder={t('Новая метка + Enter')}
        value={label}
        onChange={(e) => setLabel(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && label.trim()) {
            const v = label.trim();
            st.updateTopics(ids, (x) => void (x.labels = [...new Set([...(x.labels ?? []), v])]));
            setLabel('');
          }
        }}
      />

      <label className="label">{t('Маркеры')}</label>
      {MARKER_GROUPS.map((g) => (
        <div key={g.id} className="marker-row">
          {MARKERS.filter((m) => m.group === g.id).map((m) => (
            <button
              key={m.id}
              className={`marker-btn ${tp.markers?.includes(m.id) ? 'active' : ''}`}
              title={m.title}
              onClick={() => st.updateTopics(ids, (x) => void (x.markers = toggleMarker(x.markers, m.id)))}
            >
              {m.kind === 'priority' ? (
                <span className="mk-prio" style={{ background: m.color }}>{m.value}</span>
              ) : m.kind === 'progress' ? (
                <span className="mk-prog" style={{ background: `conic-gradient(#16a34a ${Number(m.value) * 25}%, transparent 0)` }} />
              ) : (
                m.value
              )}
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}

/** Подписи границы и итога этой темы — и кнопка убрать */
function GroupFields({ topicId }: { topicId: string }) {
  const sheet = useDoc((s) => s.sheet())!;
  const st = useDoc.getState();
  const b = sheet.boundaries.find((x) => x.topicId === topicId);
  const s = sheet.summaries.find((x) => x.topicId === topicId);
  return (
    <>
      {b && (
        <GroupField
          key={b.id + (b.label ?? '')}
          icon={<Selection size={12} />}
          title={t('Граница')}
          value={b.label ?? ''}
          placeholder={t('Подпись границы')}
          onSave={(label) => st.updateBoundary(b.id, { label })}
          onRemove={() => st.removeBoundary(b.id)}
        />
      )}
      {s && (
        <GroupField
          key={s.id + s.text}
          icon={<BracketsCurly size={12} />}
          title={t('Итог')}
          value={s.text}
          placeholder={t('Что в итоге')}
          onSave={(text) => st.updateSummary(s.id, { text })}
          onRemove={() => st.removeSummary(s.id)}
        />
      )}
    </>
  );
}

function GroupField({ icon, title, value, placeholder, onSave, onRemove }: { icon: ReactNode; title: string; value: string; placeholder: string; onSave(v: string): void; onRemove(): void }) {
  const [v, setV] = useState(value);
  // панель закрыли, не уходя из поля (телефон), — дописать набранное
  const last = useRef(value);
  const save = useRef(() => {});
  save.current = () => {
    if (v.trim() === last.current) return;
    last.current = v.trim();
    onSave(last.current);
  };
  useEffect(() => () => save.current(), []);
  return (
    <>
      <label className="label">{icon} {title}</label>
      <div className="row">
        <input className="input" value={v} placeholder={placeholder} aria-label={placeholder} onChange={(e) => setV(e.target.value)} onBlur={() => save.current()} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
        <button
          className="icon-btn"
          onClick={() => {
            last.current = v.trim();
            onRemove();
          }}
          title={t('Убрать')}
          aria-label={t('Убрать')}
        >
          <Trash size={18} />
        </button>
      </div>
    </>
  );
}

// ---------- Стиль ----------

function StylePanel({ tp, ids }: { tp: Topic; ids: string[] }) {
  const st = useDoc.getState();
  const s = tp.style ?? {};
  const set = (p: Parameters<typeof st.updateStyle>[1]) => st.updateStyle(ids, p);
  const themeId = useDoc((x) => x.sheet()?.themeId);
  const palette = [...new Set(getTheme(themeId ?? '').palette)];
  return (
    <div className="col" style={{ gap: 2 }}>
      {/* раскрасить ветку — самое частое: линии, рамки и подтемы сразу; цвета — из темы оформления */}
      <label className="label">{t('Цвет ветки')}</label>
      <Swatches value={s.lineColor} onChange={(v) => set({ lineColor: v })} colors={palette} />
      <label className="label">{t('Форма')}</label>
      <div className="grid-4">
        {SHAPES.map((sh) => (
          <button key={sh.id} className={`tile ${s.shape === sh.id ? 'active' : ''}`} title={sh.name} onClick={() => set({ shape: s.shape === sh.id ? undefined : sh.id })}>
            <ShapePreview shape={sh.id} />
          </button>
        ))}
      </div>
      <label className="label">{t('Текст')}</label>
      <Choice
        label={t('Размер')}
        value={String(s.fontSize ?? '')}
        onChange={(v) => set({ fontSize: v ? Number(v) : undefined })}
        options={[{ value: '', label: t('Авто') }, ...[10, 12, 13, 14, 16, 18, 20, 24, 28, 32, 40, 48].map((n) => ({ value: String(n), label: String(n) }))]}
      />
      <div className="row ins-text-btns">
        <button className={`icon-btn ${s.bold ? 'active' : ''}`} onClick={() => set({ bold: s.bold ? undefined : true })} title={t('Жирный')}><TextB /></button>
        <button className={`icon-btn ${s.italic ? 'active' : ''}`} onClick={() => set({ italic: s.italic ? undefined : true })} title={t('Курсив')}><TextItalic /></button>
        <button className={`icon-btn ${s.strike ? 'active' : ''}`} onClick={() => set({ strike: s.strike ? undefined : true })} title={t('Зачёркнутый')}><TextStrikethrough /></button>
      </div>
      <label className="label">{t('Цвет текста')}</label>
      <Swatches value={s.textColor} onChange={(v) => set({ textColor: v })} />
      <label className="label">{t('Заливка')}</label>
      <Swatches value={s.fill} onChange={(v) => set({ fill: v })} />
      <label className="label">{t('Рамка')}</label>
      <Swatches value={s.borderColor} onChange={(v) => set({ borderColor: v, borderWidth: v && v !== 'transparent' ? s.borderWidth ?? 2 : s.borderWidth })} />
      <Range label={t('Толщина')} min={0} max={6} step={0.5} value={s.borderWidth ?? 0} onChange={(v) => set({ borderWidth: v })} format={fmtNum} />
      <label className="label">{t('Линия ветви')}</label>
      <Choice<LineStyle | ''>
        label={t('Вид линии')}
        value={s.lineStyle ?? ''}
        onChange={(v) => set({ lineStyle: v || undefined })}
        options={[{ value: '', label: t('Как у карты') }, ...LINES.map((l) => ({ value: l.id, label: l.name }))]}
      />
      <Range label={t('Толщина')} min={0.5} max={8} step={0.5} value={s.lineWidth ?? 2} onChange={(v) => set({ lineWidth: v })} format={fmtNum} />
      <button className="btn btn-sm btn-ghost" style={{ marginTop: 12 }} onClick={() => st.updateTopics(ids, (x) => void delete x.style)}>
        {t('Сбросить стиль')}
      </button>
    </div>
  );
}

// ---------- Карта ----------

function MapPanel() {
  const sheet = useDoc((s) => s.sheet())!;
  const st = useDoc.getState();
  return (
    <div className="col" style={{ gap: 2 }}>
      <label className="label">{t('Структура')}</label>
      <div className="grid-2">
        {STRUCTURES.map((s) => (
          <button key={s.id} className={`tile tile-lg ${sheet.structure === s.id ? 'active' : ''}`} onClick={() => st.setSheetProps({ structure: s.id })}>
            <StructureIcon id={s.id} />
            <span className="tiny">{s.name}</span>
          </button>
        ))}
      </div>
      <label className="label">{t('Тема оформления')}</label>
      <div className="grid-3">
        {THEMES.map((th) => (
          <button key={th.id} className={`theme-tile ${sheet.themeId === th.id ? 'active' : ''}`} onClick={() => st.setSheetProps({ themeId: th.id, background: undefined })} style={{ background: th.background }}>
            <span className="tt-central" style={{ background: th.central.fill, color: th.central.textColor, borderColor: th.central.borderColor }} />
            <span className="tt-row">
              {th.palette.slice(0, 4).map((c) => (
                <i key={c} style={{ background: c }} />
              ))}
            </span>
            <span className="tt-name" style={{ color: th.dark ? '#fff' : '#111' }}>{th.name}</span>
          </button>
        ))}
      </div>
      {(['main', 'sub'] as const).map((lvl) => (
        <div key={lvl}>
          <label className="label">{lvl === 'main' ? t('Форма основных тем') : t('Форма подтем')}</label>
          <div className="grid-4">
            <button className={`tile ${!sheet.shapes?.[lvl] ? 'active' : ''}`} title={t('Как в теме оформления')} onClick={() => st.setSheetProps({ shapes: { ...sheet.shapes, [lvl]: undefined } })}>
              <span className="tiny bold">{t('Авто')}</span>
            </button>
            {SHAPES.filter((x) => x.id !== 'diamond').map((sh) => (
              <button key={sh.id} className={`tile ${sheet.shapes?.[lvl] === sh.id ? 'active' : ''}`} title={sh.name} onClick={() => st.setSheetProps({ shapes: { ...sheet.shapes, [lvl]: sh.id } })}>
                <ShapePreview shape={sh.id} />
              </button>
            ))}
          </div>
        </div>
      ))}
      <SwitchLine label={t('Радужные ветви')} checked={!!sheet.rainbow} onChange={(v) => st.setSheetProps({ rainbow: v })} />
      <Choice<LineStyle | ''>
        label={t('Линии')}
        value={sheet.lineStyle ?? ''}
        onChange={(v) => st.setSheetProps({ lineStyle: v || undefined })}
        options={[{ value: '', label: t('Как в теме') }, ...LINES.map((l) => ({ value: l.id, label: l.name }))]}
      />
      <Range label={t('Плотность')} min={0.6} max={2} step={0.1} value={sheet.spacing ?? 1} onChange={(v) => st.setSheetProps({ spacing: v })} format={fmtNum} />
      <label className="label">{t('Фон')}</label>
      <Swatches value={sheet.background} onChange={(v) => st.setSheetProps({ background: v === 'transparent' ? undefined : v })} />
      <div className="divider" />
      <div className="row" style={{ flexWrap: 'wrap' }}>
        <button className="btn btn-sm" onClick={() => st.collapseAll(true, 1)}>{t('Свернуть всё')}</button>
        <button className="btn btn-sm" onClick={() => st.collapseAll(false)}>{t('Развернуть всё')}</button>
      </div>
    </div>
  );
}

function RelationshipPanel({ id }: { id: string }) {
  const sheet = useDoc((s) => s.sheet())!;
  const r = sheet.relationships.find((x) => x.id === id)!;
  const st = useDoc.getState();
  return (
    <div className="col" style={{ gap: 2 }}>
      <h3 style={{ margin: '4px 0' }}>{t('Связь')}</h3>
      <label className="label">{t('Подпись@@link')}</label>
      <input className="input" defaultValue={r.label} key={r.id} placeholder={t('Например: влияет на')} onBlur={(e) => st.updateRelationship(id, { label: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
      <label className="label">{t('Цвет')}</label>
      <Swatches value={r.color} onChange={(v) => st.updateRelationship(id, { color: v })} />
      <SwitchLine label={t('Пунктир')} checked={r.dashed !== false} onChange={(v) => st.updateRelationship(id, { dashed: v })} />
      <Range label={t('Изгиб')} min={-250} max={250} step={5} value={r.bend ?? 0} onChange={(v) => st.updateRelationship(id, { bend: v })} />
      <button className="btn btn-sm btn-danger" style={{ marginTop: 14 }} onClick={() => st.removeRelationship(id)}>
        <Trash size={14} /> {t('Удалить связь')}
      </button>
    </div>
  );
}

/** Задача с напоминанием для темы карты (в разделе «Задачи»; выполнение отмечается и в карте) */
async function remindTopic(tp: Topic, due?: string, priority?: number) {
  const { ensureTasks, addTask, openTask } = await import('../tasks/store');
  const d = await ensureTasks();
  const doc = useDoc.getState().doc;
  if (!doc) return;
  const found = d.tasks.find((x) => !x.deleted && x.source?.docId === doc.id && x.source.topicId === tp.id);
  if (found) return openTask(found.id);
  const created = addTask({
    title: tp.text || t('Задача из карты'),
    date: due,
    priority: (priority ?? 0) as 0 | 1 | 2 | 3,
    source: { docId: doc.id, topicId: tp.id, docTitle: doc.title },
  });
  if (created) openTask(created.id);
}
