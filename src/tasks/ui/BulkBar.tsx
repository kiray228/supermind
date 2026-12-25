import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { CalendarDays, Check, CheckCheck, Flag, Folder, Hash, Trash2, X } from 'lucide-react';
import { addDaysYmd, PRIORITY_META, todayYmd } from '../../utils/mapTasks';
import { onBack } from '../../ui/dialogs';
import { toast } from '../../store/appStore';
import { sectionsOf } from '../sections';
import { allTags, useTasks } from '../store';
import { bulkComplete, bulkTag, bulkTrash, bulkUpdate, bulkWhen, endSelect, selectAll, useBulk } from '../bulk';
import { commonWhen } from '../bulkWhen';
import type { When } from '../when';
import { bulkChange } from './when/whenChange';
import { WhenSheet } from './when/WhenSheet';
import { Popover } from './Popover';
import { MenuItem, MenuLabel, MenuSep } from '../../ui/menu/Menu';
import { fmtDate } from '../../i18n/dates';
import { t } from '../../i18n/index';

type Pop = 'date' | 'list' | 'prio' | 'tag' | null;

/** Ближайший понедельник после сегодня */
const nextMonday = (today: string) => {
  const d = new Date(today + 'T00:00:00');
  return addDaysYmd(today, ((8 - d.getDay()) % 7) || 7);
};

/** Подсказка справа в меню: «чт, 26 нояб» */
const dayHint = (d: string) => fmtDate(new Date(`${d}T12:00:00`), { weekday: 'short', day: 'numeric', month: 'short' }).replace(/\.(?=\s|$)/g, '');

/** Общее «когда» выбранных (пустые и разные — не заданы) и поля, в которых задачи расходятся */
function sharedWhen(list: Parameters<typeof commonWhen>[0]): { value: Partial<When>; mixed: (keyof When)[] } {
  const c = commonWhen(list);
  const keys = ['date', 'time', 'duration', 'repeat'] as const;
  return {
    value: { date: c.date ?? undefined, time: c.time ?? undefined, duration: c.duration ?? undefined, repeat: c.repeat ?? undefined, reminders: [] },
    mixed: keys.filter((k) => c[k] === undefined),
  };
}

/** Панель действий над выбранными задачами (внизу экрана) */
export function BulkBar({ visible }: { visible: string[] }) {
  const ids = useBulk((s) => s.ids) ?? [];
  const data = useTasks((s) => s.data);
  const [pop, setPop] = useState<Pop>(null);
  const [picking, setPicking] = useState(false);
  const [tag, setTag] = useState('');
  const dateBtn = useRef<HTMLButtonElement>(null);
  const listBtn = useRef<HTMLButtonElement>(null);
  const prioBtn = useRef<HTMLButtonElement>(null);
  const tagBtn = useRef<HTMLButtonElement>(null);
  const today = todayYmd();

  // «Назад» на Android и Esc — выйти из выбора
  useEffect(() => onBack(() => (endSelect(), true)), []);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && !pop && !picking && endSelect();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [pop, picking]);

  const n = ids.length;
  const none = () => toast(t('Выберите задачи'));
  /** выполнить действие и выйти из выбора */
  const run = (fn: () => number) => {
    setPop(null);
    if (!n) return none();
    if (fn() > 0) endSelect();
  };
  const allOn = visible.length > 0 && visible.every((x) => ids.includes(x));

  const tags = data ? allTags(data) : [];
  const addTag = (raw: string) => {
    const tg = raw.trim().replace(/^#/, '').replace(/\s+/g, '-');
    if (!tg) return;
    setTag('');
    run(() => bulkTag(ids, tg));
  };

  return createPortal(
    <div className="tk-bulk" role="toolbar" aria-label={t('Действия с выбранными задачами')}>
      <div className="tk-bulk-top">
        <button className="icon-btn" onClick={endSelect} aria-label={t('Закончить выбор')}>
          <X size={18} />
        </button>
        <span className="tk-bulk-count">{n ? t('Выбрано: {n}', { n }) : t('Выберите задачи')}</span>
        <button className="tk-bulk-all" onClick={() => selectAll(visible)} disabled={!visible.length}>
          {allOn ? t('Снять выбор') : t('Выбрать все')}
        </button>
      </div>
      <div className="tk-bulk-acts">
        <button onClick={() => run(() => bulkComplete(ids))}>
          <CheckCheck size={20} />
          <span>{t('Готово')}</span>
        </button>
        <button ref={dateBtn} onClick={() => (n ? setPop('date') : none())}>
          <CalendarDays size={20} />
          <span>{t('Дата')}</span>
        </button>
        <button ref={listBtn} onClick={() => (n ? setPop('list') : none())}>
          <Folder size={20} />
          <span>{t('Список')}</span>
        </button>
        <button ref={prioBtn} onClick={() => (n ? setPop('prio') : none())}>
          <Flag size={20} />
          <span>{t('Приоритет')}</span>
        </button>
        <button ref={tagBtn} onClick={() => (n ? setPop('tag') : none())}>
          <Hash size={20} />
          <span>{t('Тег')}</span>
        </button>
        <button className="danger" onClick={() => run(() => bulkTrash(ids))}>
          <Trash2 size={20} />
          <span>{t('Удалить')}</span>
        </button>
      </div>

      {pop === 'date' && (
        <Popover anchor={dateBtn} onClose={() => setPop(null)} label={t('Дата')}>
          {(
            [
              [t('Сегодня'), today, t('Перенесено на сегодня')],
              [t('Завтра'), addDaysYmd(today, 1), t('Перенесено на завтра')],
              [t('Следующая неделя'), nextMonday(today), t('Перенесено на следующую неделю')],
            ] as const
          ).map(([l, d, msg]) => (
            <MenuItem key={l} icon={null} hint={dayHint(d)} onClick={() => run(() => bulkUpdate(ids, { date: d }, msg))}>
              {l}
            </MenuItem>
          ))}
          <MenuItem icon={null} onClick={() => run(() => bulkUpdate(ids, { date: undefined }, t('Без даты')))}>
            {t('Без даты')}
          </MenuItem>
          <MenuSep />
          <MenuItem
            icon={<CalendarDays />}
            onClick={() => {
              setPop(null);
              setPicking(true);
            }}
          >
            {t('Выбрать дату…')}
          </MenuItem>
        </Popover>
      )}
      {pop === 'list' && data && (
        <Popover anchor={listBtn} onClose={() => setPop(null)}>
          <MenuLabel>{t('Переместить в список')}</MenuLabel>
          {[...data.lists]
            .sort((a, b) => a.order - b.order)
            .flatMap((l) => [
              <MenuItem
                key={l.id}
                icon={l.emoji ? <span className="tk-emoji">{l.emoji}</span> : <i className="tk-dot" style={{ background: l.color }} />}
                onClick={() => run(() => bulkUpdate(ids, { listId: l.id }, t('В список «{name}»', { name: l.name })))}
              >
                {l.name}
              </MenuItem>,
              ...sectionsOf(l).map((s) => (
                <MenuItem key={s.id} icon={null} onClick={() => run(() => bulkUpdate(ids, { listId: l.id, sectionId: s.id }, t('В раздел «{name}»', { name: s.name })))}>
                  {s.name}
                </MenuItem>
              )),
            ])}
        </Popover>
      )}
      {pop === 'prio' && (
        <Popover anchor={prioBtn} onClose={() => setPop(null)}>
          {[1, 2, 3, 0].map((p) => (
            <MenuItem
              key={p}
              icon={<Flag style={{ color: PRIORITY_META[p]?.color ?? 'var(--ink-2)' } as CSSProperties} />}
              onClick={() => run(() => bulkUpdate(ids, { priority: p as 0 | 1 | 2 | 3 }, p ? t('Приоритет «{name}»', { name: PRIORITY_META[p].label.toLowerCase() }) : t('Без приоритета')))}
            >
              {p ? PRIORITY_META[p].label : t('Без приоритета')}
            </MenuItem>
          ))}
        </Popover>
      )}
      {pop === 'tag' && (
        <Popover anchor={tagBtn} onClose={() => setPop(null)}>
          <form
            className="tk-bulk-tag"
            onSubmit={(e) => {
              e.preventDefault();
              addTag(tag);
            }}
          >
            <input className="input" autoFocus value={tag} onChange={(e) => setTag(e.target.value)} placeholder={t('Новый тег')} aria-label={t('Тег')} />
            <button type="submit" className="icon-btn" aria-label={t('Добавить тег')} disabled={!tag.trim()}>
              <Check size={16} />
            </button>
          </form>
          {tags.slice(0, 12).map((g) => (
            <MenuItem key={g} icon={<Hash />} onClick={() => addTag(g)}>
              {g}
            </MenuItem>
          ))}
        </Popover>
      )}
      {picking && data && (
        <WhenSheet
          {...sharedWhen(data.tasks.filter((x) => ids.includes(x.id)))}
          count={n}
          onClose={() => setPicking(false)}
          onDone={(next, changed) => {
            if (!changed.length) return;
            run(() => bulkWhen(ids, bulkChange(next, changed), t('Новая дата')).changed);
          }}
        />
      )}
    </div>,
    document.body,
  );
}
