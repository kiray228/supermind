import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type RefObject } from 'react';
import { ArrowDown, ArrowUp, Bell, CalendarDays, CalendarOff, Check, CheckSquare, Circle, CircleCheck, CornerDownRight, Flag, ListChecks, Network, Pin, PinOff, Repeat, SkipForward, Sun, Sunrise, Timer, AlignLeft, Trash2, Undo2 } from 'lucide-react';
import { addDaysYmd, todayYmd } from '../../utils/mapTasks';
import { dayLabelInline, isEvent, isOverdue, subtaskProgress, whenLabel, type TaskItem, type TaskList } from '../model';
import { toast } from '../../store/appStore';
import { kidsProgress, moveOccurrence, openTask, purgeTask, restoreTask, skipOccurrence, toggleDone, trashTask, updateTask, useTasks } from '../store';
import { mergeHandlers, useLongPressDrag, useSwipeActions } from '../../ui/gestures';
import { liftRow, registerDropZone, startTouchDrag } from './touchDrag';
import { startSelect, toggleSelect, useBulk } from '../bulk';
import { SwipeBg } from '../../ui/SwipeBg';
import { WhenSheet } from './when/WhenSheet';
import { t } from '../../i18n/index';
import { Menu, MenuItem, MenuRow, MenuSep } from '../../ui/menu/Menu';
import { hapticSuccess, hapticTick } from '../../ui/haptics';
import { doneQueue, registerRow } from './doneMotion';
import { playDoneSound } from '../doneSound';
import { hideSwipeHint, SwipeHint } from './SwipeHint';
import { EventMark, TaskCheck, Tick } from './TaskCheck';
import { DeadlineTag } from './DeadlineTag';
import { TaskPomos } from './PomoTag';
import { deadlineOf } from '../deadline';
import { DeadlineSheet } from './when/DeadlinePage';
import { TaskPerson } from '../../together/ui/people';
import './tasks.css';

export { EventMark, TaskCheck, Tick };

/** «Вручную»: перенос внутри группы кнопками меню и перетаскиванием на строку */
export interface Reorder {
  /** на месте выше / ниже (нет соседа — пункта нет) */
  up?: () => void;
  down?: () => void;
  /** перетащили задачу movedId на эту строку: выше или ниже её середины */
  drop: (movedId: string, place: 'before' | 'after') => void;
}

const finePointer = typeof matchMedia === 'function' && matchMedia('(pointer: fine)').matches;

/**
 * Жесты и меню задачи (строки списков, ежедневника и календаря): свайп вправо — выполнить (в корзине — вернуть),
 * влево — удалить с «Вернуть» (в корзине — навсегда), долгое нажатие / правая кнопка — лист действий.
 * Разметка: обёртка ref={swipe.wrap} className={swipe.wrapClass}, первым — bg, строка — класс sw-row, style={swipe.style}, {...handlers}; overlays — после строки; hint (разовая подсказка о свайпах) — после обёртки.
 */
/** dragRow — строку можно перетащить пальцем (долгое нажатие и повести) */
export function useTaskActions(task: TaskItem, occurrence?: string, dragRow?: RefObject<HTMLElement | null>, selectable = false, reorder?: Reorder) {
  const [picking, setPicking] = useState(false);
  const [due, setDue] = useState(false);
  const [menu, setMenu] = useState(false);
  const today = todayYmd();
  const tomorrow = addDaysYmd(today, 1);

  const future = !!occurrence && !!task.date && occurrence !== task.date;
  const trashed = !!task.deleted;
  /** показанный повтор (у обычной задачи — её дата) */
  const occ = occurrence ?? task.date;
  const repeating = !!task.repeat && !!occ && !trashed;
  /** событие (№13): выполнять нечего — ни свайпа «Выполнить», ни пункта меню */
  const ev = isEvent(task);
  const completing = useSyncExternalStore(doneQueue.subscribe, () => !future && doneQueue.has(task.id));
  const done = () => {
    if (ev || doneQueue.busy(task.id)) return;
    if (future) {
      hapticTick();
      toast(t('Сначала отметьте повтор {day}', { day: dayLabelInline(task.date!) }));
      return;
    }
    if (task.done || task.wontDo) {
      hapticTick();
      return toggleDone(task.id);
    }
    // сначала видна галочка, потом меняется список (doneMotion.ts); повторное нажатие ничего не меняет.
    // звук — сразу, в обработчике касания: иначе телефон его не пустит
    if (doneQueue.begin(task.id)) {
      hapticSuccess();
      playDoneSound();
    }
  };
  /** удалить всю серию повторов (или обычную задачу) */
  const removeAll = () => {
    trashTask(task.id);
    toast(repeating ? t('Задача удалена со всеми повторами') : t('Задача удалена'), { label: t('Вернуть'), run: () => restoreTask(task.id) });
  };
  const remove = () => {
    // у повторяющейся — только этот повтор (вся серия — из меню)
    if (repeating) {
      skipOccurrence(task.id, occ!);
      return;
    }
    if (trashed) {
      purgeTask(task.id);
      toast(t('Задача удалена навсегда'));
      return;
    }
    trashTask(task.id);
    toast(t('Задача удалена'), { label: t('Вернуть'), run: () => restoreTask(task.id) });
  };

  const swipeDone = () => {
    hideSwipeHint();
    done();
  };
  const swipeRemove = () => {
    // подсказка исчезает вместе со строкой, одним движением списка
    hideSwipeHint(true);
    remove();
  };
  // сенсорный экран: вправо — выполнить (в корзине — восстановить), влево — удалить; долгое нажатие — меню
  // долгое нажатие: отпустили — меню; повели — перетаскивание (если строку можно перетаскивать)
  const swipe = useSwipeActions({ onDelete: swipeRemove, onRight: trashed ? () => restoreTask(task.id) : future || ev ? undefined : swipeDone });
  const { wrap } = swipe;
  useEffect(() => registerRow(task.id, wrap), [task.id, wrap]);
  // строку сдвинули влево до «Удалить» — про свайп уже знают
  const swiped = swipe.dx < 0 && !swipe.dragging && !trashed;
  useEffect(() => {
    if (swiped) hideSwipeHint();
  }, [swiped]);
  const press = useLongPressDrag(
    () => setMenu(true),
    dragRow && !task.deleted
      ? (x, y) => {
          swipe.abort();
          if (dragRow.current) startTouchDrag(task.id, dragRow.current, x, y);
        }
      : undefined,
    (x, y) => (dragRow?.current ? liftRow(dragRow.current, x, y) : () => undefined),
  );
  const handlers = mergeHandlers(press, swipe.bind);
  /** Сегодня / Завтра из меню: у будущего повтора переносится только он */
  const moveTo = (date: string) => (repeating && future ? moveOccurrence(task.id, occ!, date) : updateTask(task.id, { date }));

  const bg = (
    <SwipeBg
      dx={swipe.dx}
      armed={swipe.armed}
      onDelete={swipe.confirmDelete}
      rightLabel={trashed ? t('Вернуть') : task.done ? t('Не готово') : t('Выполнить')}
      rightIcon={trashed || task.done ? <Undo2 size={22} strokeWidth={2.4} /> : undefined}
      deleteLabel={trashed ? t('Навсегда') : repeating ? t('Пропустить') : t('Удалить')}
    />
  );
  const overlays = (
    <>
      {menu && (
        <Menu title={task.title || t('Без названия')} label={t('Действия')} onClose={() => setMenu(false)}>
          {trashed ? (
            <>
              <MenuItem icon={<Undo2 />} onClick={() => restoreTask(task.id)}>
                {t('Восстановить')}
              </MenuItem>
              <MenuItem icon={<Trash2 />} danger onClick={remove}>
                {t('Удалить навсегда')}
              </MenuItem>
            </>
          ) : (
            <>
              {!task.done && (
                <MenuRow label={t('Дата')}>
                  <MenuItem icon={<Sun />} checked={occ === today} onClick={() => moveTo(today)}>
                    {t('Сегодня')}
                  </MenuItem>
                  <MenuItem icon={<Sunrise />} checked={occ === tomorrow} onClick={() => moveTo(tomorrow)}>
                    {t('Завтра')}
                  </MenuItem>
                  {!repeating && !ev && (
                    <MenuItem icon={<CalendarOff />} checked={!task.date} onClick={() => updateTask(task.id, { date: undefined })}>
                      {t('Без даты')}
                    </MenuItem>
                  )}
                  <MenuItem icon={<CalendarDays />} onClick={() => setPicking(true)}>
                    {t('Дата…')}
                  </MenuItem>
                </MenuRow>
              )}
              {!ev && (
                <MenuItem icon={task.done ? <Circle /> : <CircleCheck />} onClick={done}>
                  {task.done ? t('Отметить невыполненной') : t('Выполнить')}
                </MenuItem>
              )}
              {task.done && (
                <MenuItem icon={<CalendarDays />} onClick={() => setPicking(true)}>
                  {t('Выбрать дату')}
                </MenuItem>
              )}
              {!task.done && !ev && !task.repeat && (
                <MenuItem icon={<Flag />} onClick={() => setDue(true)}>
                  {t('Крайний срок')}
                </MenuItem>
              )}
              {reorder?.up && (
                <MenuItem icon={<ArrowUp />} onClick={reorder.up}>
                  {t('Выше')}
                </MenuItem>
              )}
              {reorder?.down && (
                <MenuItem icon={<ArrowDown />} onClick={reorder.down}>
                  {t('Ниже')}
                </MenuItem>
              )}
              <MenuItem icon={task.pinned ? <PinOff /> : <Pin />} onClick={() => updateTask(task.id, { pinned: !task.pinned })}>
                {task.pinned ? t('Открепить') : t('Закрепить')}
              </MenuItem>
              {selectable && (
                <MenuItem icon={<CheckSquare />} onClick={() => startSelect(task.id)}>
                  {t('Выбрать несколько')}
                </MenuItem>
              )}
              <MenuSep />
              {repeating ? (
                <>
                  <MenuItem icon={<SkipForward />} onClick={remove}>
                    {t('Пропустить этот повтор')}
                  </MenuItem>
                  <MenuItem icon={<Trash2 />} danger onClick={removeAll}>
                    {t('Удалить все повторы')}
                  </MenuItem>
                </>
              ) : (
                <MenuItem icon={<Trash2 />} danger onClick={remove}>
                  {t('Удалить')}
                </MenuItem>
              )}
            </>
          )}
        </Menu>
      )}
      {due && <DeadlineSheet id={task.id} onClose={() => setDue(false)} />}
      {picking && (
        <WhenSheet
          value={repeating && future ? { ...task, date: occ, repeat: undefined } : task}
          dated={repeating && future}
          exclude={task.id}
          onClose={() => setPicking(false)}
          onDone={(v, changed) => {
            if (!changed.length) return;
            // будущий повтор — переносится только он (отдельной задачей), серия остаётся
            if (repeating && future) {
              if (!v.date) return;
              const c = moveOccurrence(task.id, occ!, v.date);
              if (c && c.id !== task.id) updateTask(c.id, { time: v.time, duration: v.duration, reminders: v.reminders, alarm: v.alarm, ...(v.repeat ? { repeat: v.repeat } : {}) });
              return;
            }
            updateTask(task.id, { date: v.date, time: v.time, duration: v.duration, reminders: v.reminders, repeat: v.repeat, alarm: v.alarm });
          }}
        />
      )}
    </>
  );
  const hint = !task.done && !task.wontDo && !trashed && !future && !ev && <SwipeHint skip={repeating} />;
  return { swipe, handlers, bg, overlays, hint, done, completing, future };
}

/** «Сегодня, 10:00» → «10:00» */
const stripToday = (s: string) => {
  const p = `${t('Сегодня')}, `;
  return s.startsWith(p) ? s.slice(p.length) : s;
};

export function TaskRow({
  task,
  list,
  showList = true,
  showDate = true,
  timeOnly,
  tagColors,
  draggable,
  occurrence,
  selectable,
  reorder,
}: {
  /** ручной порядок («Вручную»): пункты «Выше»/«Ниже» и приём перетаскивания на строку */
  reorder?: Reorder;
  /** можно выбрать вместе с другими (раздел «Задачи») */
  selectable?: boolean;
  /** дата показанного повтора (ежедневник/календарь); если это не текущий повтор — галочка недоступна */
  occurrence?: string;
  task: TaskItem;
  list?: TaskList;
  showList?: boolean;
  showDate?: boolean;
  /** показывать только время (в ежедневнике день и так выбран) */
  timeOnly?: boolean;
  tagColors?: Record<string, string>;
  draggable?: boolean;
}) {
  const today = todayYmd();
  const overdue = isOverdue(task, today);
  // сегодняшним задачам достаточно времени: «10:00–11:00» вместо «Сегодня, 10:00–11:00»
  const when = !task.date
    ? ''
    : timeOnly
      ? task.time
        ? stripToday(whenLabel({ ...task, date: today }, today))
        : ''
      : task.date === today && task.time
        ? stripToday(whenLabel(task, today))
        : whenLabel(task, today);
  // подзадачи: пункты чек-листа и отдельные задачи из них — проценты и тонкая полоса (пожелание №19)
  const kids = useTasks((s) => {
    const k = s.data ? kidsProgress(s.data.tasks, task.id) : undefined;
    return k ? `${k.done}/${k.total}` : '';
  });
  const [kd, kt] = kids ? kids.split('/').map(Number) : [0, 0];
  const prog = subtaskProgress(task.checklist, { done: kd, total: kt });
  // подзадача: название родительской задачи
  const parentTitle = useTasks((s) => (task.parentId ? s.data?.tasks.find((t) => t.id === task.parentId && !t.deleted)?.title : undefined));
  const rowRef = useRef<HTMLDivElement>(null);
  const { swipe, handlers, bg, overlays, hint, done, completing, future } = useTaskActions(task, occurrence, draggable && !finePointer ? rowRef : undefined, selectable, reorder);
  // место, куда ляжет перетаскиваемая задача: линия над строкой или под ней
  const [dropAt, setDropAt] = useState<'before' | 'after' | null>(null);
  const dropRef = useRef(reorder?.drop);
  useEffect(() => {
    dropRef.current = reorder?.drop;
  });
  const dropOn = !!reorder;
  const halfOf = (y: number) => {
    const r = rowRef.current?.getBoundingClientRect();
    return r && y > r.top + r.height / 2 ? 'after' : 'before';
  };
  useEffect(() => {
    const el = rowRef.current;
    if (!dropOn || !el || task.deleted) return;
    return registerDropZone({
      el,
      onDrop: (id, pt) => dropRef.current?.(id, halfOf(pt?.y ?? 0)),
      setOver: (v) => !v && setDropAt(null),
      hover: (_x, y) => setDropAt(halfOf(y)),
    });
  }, [dropOn, task.deleted]);
  // режим выбора нескольких задач (tasks/bulk.ts): нажатие — выбрать, жесты и перетаскивание выключены
  const picking = useBulk((s) => selectable && s.ids !== null);
  const picked = useBulk((s) => !!s.ids?.includes(task.id));

  return (
    <>
      <div ref={swipe.wrap} className={`tk-row-wrap ${swipe.wrapClass}${dropAt ? ' drop-' + dropAt : ''}`} data-flip={task.id}>
        {bg}
        <div
          ref={rowRef}
          className={`tk-row sw-row${task.done ? ' is-done' : ''}${completing ? ' completing' : ''}${picking ? ' picking' : ''}${picked ? ' picked' : ''}`}
          style={picking ? undefined : swipe.style}
          onClick={(e) => {
            if (picking) return toggleSelect(task.id);
            // Ctrl/⌘ + щелчок — начать выбор нескольких
            if (selectable && (e.ctrlKey || e.metaKey) && !task.deleted) return startSelect(task.id);
            openTask(task.id);
          }}
          aria-selected={picking ? picked : undefined}
          {...(picking ? {} : handlers)}
          // мышь — drag-and-drop браузера; палец — долгое нажатие и повести (touchDrag.ts)
          draggable={draggable && finePointer && !picking}
          onDragOver={
            dropOn
              ? (e) => {
                  if (!e.dataTransfer.types.includes('text/sm-task')) return;
                  e.preventDefault();
                  setDropAt(halfOf(e.clientY));
                }
              : undefined
          }
          onDragLeave={dropOn ? () => setDropAt(null) : undefined}
          onDrop={
            dropOn
              ? (e) => {
                  setDropAt(null);
                  const id = e.dataTransfer.getData('text/sm-task');
                  if (!id) return;
                  e.preventDefault();
                  // группа выше не должна принять то же перетаскивание второй раз (DropZone в Tasks.tsx)
                  (e.nativeEvent as DragEvent & { smRow?: boolean }).smRow = true;
                  dropRef.current?.(id, halfOf(e.clientY));
                }
              : undefined
          }
          onDragStart={(e) => {
            e.dataTransfer.setData('text/sm-task', task.id);
            e.dataTransfer.effectAllowed = 'move';
          }}
        >
          {picking ? (
            <span className={`tk-pick${picked ? ' on' : ''}`} aria-hidden>
              {picked && <Check size={13} strokeWidth={3.2} />}
            </span>
          ) : isEvent(task) ? (
            <EventMark color={list?.color} />
          ) : (
            <span className={future ? 'tk-check-future' : undefined}>
              <TaskCheck task={task} completing={completing} onToggle={done} />
            </span>
          )}
          <div className="tk-body">
            <div className="tk-title">
              {task.pinned && <Pin size={12} className="tk-pin" />}
              {task.title || <span className="faint">{t('Без названия')}</span>}
            </div>
            {(when || deadlineOf(task) || task.pomos || task.repeat || task.reminders.length > 0 || prog || task.tags.length > 0 || task.source || task.notes || parentTitle) && (
              <div className="tk-meta">
                {parentTitle !== undefined && (
                  <span className="tk-mi-text tk-parent">
                    <CornerDownRight size={12} /> <span className="ellipsis">{parentTitle || t('Без названия')}</span>
                  </span>
                )}
                {showDate && when && <span className={`tk-when${overdue ? ' overdue' : task.date === today ? ' today' : ''}`}>{when}</span>}
                <DeadlineTag task={task} today={today} />
                <TaskPomos task={task} />
                {task.repeat && <Repeat size={12} className="tk-mi" />}
                {task.date && task.reminders.length > 0 && !task.done && <Bell size={12} className="tk-mi" />}
                {prog && (
                  <span className={`tk-mi-text tk-prog${prog.pct === 100 ? ' full' : ''}`} title={t('Подзадачи: {n} из {m}', { n: prog.done, m: prog.total })} aria-label={t('Подзадачи: {n} из {m}', { n: prog.done, m: prog.total })}>
                    <ListChecks size={12} aria-hidden />
                    <span className="tk-prog-bar" aria-hidden>
                      <i style={{ width: `${prog.pct}%` }} />
                    </span>
                    <span aria-hidden>{prog.pct}%</span>
                  </span>
                )}
                {task.notes?.trim() && <AlignLeft size={12} className="tk-mi" />}
                {!!task.focusMinutes && (
                  <span className="tk-mi-text">
                    <Timer size={12} /> {t('{n}м', { n: task.focusMinutes })}
                  </span>
                )}
                {task.source && <Network size={12} className="tk-mi" />}
                {task.tags.map((g) => (
                  <span key={g} className="tk-tag" style={tagColors?.[g] ? ({ '--tc': tagColors[g] } as CSSProperties) : undefined}>
                    #{g}
                  </span>
                ))}
              </div>
            )}
          </div>
          {list?.share && <TaskPerson spaceId={list.share.id} assignee={task.assignee} doneBy={task.doneBy} done={task.done} />}
          {showList && list && (
            <span className="tk-list-dot" title={list.name}>
              <i style={{ background: list.color }} />
              <span className="ellipsis">{list.name}</span>
            </span>
          )}
        </div>
        {overlays}
      </div>
      {!picking && hint}
    </>
  );
}
