/**
 * Окно задачи (design-final §6): неподвижная шапка (список, «Сохранено», «⋯», «×») → кружок и название →
 * строка «когда» (месяц или лента раскрываются на месте) → одна прокрутка: подзадачи-ветка,
 * заметки, повтор итогом, связи, история → неподвижный низ: док Важно · Куда · Теги + «Выполнить».
 * Всё сохраняется само («Сохранено»). Удаление — из «⋯», без вопроса, с тостом «Вернуть».
 * Телефон — лист почти во весь экран, компьютер — окно 520 по центру.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Alarm, ArrowCounterClockwise, CalendarDots, CalendarPlus, Check, Copy, DotsThree, FlagPennant, Graph, Layout, LinkBreak, Prohibit, PushPin, Repeat, Sparkle, Timer, Trash } from '@phosphor-icons/react';
import { ArrowElbowLeftUp, CaretRight } from '../../ui/dirIcons';
import { PRIORITY_META, todayYmd } from '../../utils/mapTasks';
import { inLang } from '../../ai/lang';
import { uid } from '../../utils/tree';
import { toast, useApp } from '../../store/appStore';
import { openDoc } from '../../actions';
import { durationLabel, isEvent, isOverdue, kidCounts, POMO_MINUTES, whenLabel, type ChecklistItem, type TaskItem } from '../model';
import { focusNotes, pomosDone, POMOS_MAX } from '../pomos';
import { sectionOf } from '../sections';
import {
  childTasks,
  duplicateTask,
  getTask,
  openTask,
  promoteChecklistItem,
  purgeTask,
  restoreTask,
  setTaskKind,
  setWontDo,
  toggleDone,
  trashTask,
  updateChecklist,
  updateTask,
  useTasks,
} from '../store';
import { addTaskToCalendar, askAlarmPermissions, askNotifyIfNeeded } from '../sync';
import { isAutoTitle } from '../autoTitle';
import { saveTaskTemplate } from '../templates';
import { alarmNow, busyIntervals, clearDate, draftOf, draftWhen, setAlarm, whenCtx, WHEN_KEYS, type WhenDraft } from '../when';
import { askText } from '../../ui/dialogs';
import { hapticSelection, hapticSuccess } from '../../ui/haptics';
import { Sheet } from '../../ui/sheet/Sheet';
import { Menu, MenuItem, MenuSep } from '../../ui/menu/Menu';
import { Chip } from '../../ui/kit/Chip';
import { Stepper } from '../../ui/kit/Stepper';
import { usePress } from '../../ui/kit/usePress';
import { Segmented } from '../../ui/kit/Segmented';
import { t } from '../../i18n/index';
import { fmtDateTime } from '../../i18n/dates';
import { WhenRow, type WhenSlot } from './detail/WhenRow';
import { DeadlinePage } from './when/DeadlinePage';
import { PomoTag } from './PomoTag';
import { deadlineLabel, deadlineOf, deadlineTone } from '../deadline';
import { MapPage } from './pages/MapPage';
import { placeInMap, removeFromMap } from '../mapLink';
import { Subtasks } from './detail/Subtasks';
import { DetailDock, type DockPage } from './detail/DetailDock';
import { ListPage } from './pages/ListPage';
import { PriorityPage } from './pages/PriorityPage';
import { TagsPage } from './pages/TagsPage';
import { repEnd, repShort } from './when/timeWords';
import { FromNote } from '../../notes/ui/FromNote';
import { TaskPeople, WhoChip, WhoPage } from '../../together/ui/TaskShare';
import './detail/detail.css';

/** Окно задачи поверх любого раздела */
export function TaskDetailHost() {
  const id = useTasks((s) => s.openTaskId);
  const task = useTasks((s) => (id ? s.data?.tasks.find((t) => t.id === id) : undefined));
  if (!id || !task) return null;
  return <TaskDetail key={id} task={task} onClose={() => openTask(null)} />;
}

/** Название и заметки пишутся сами — через столько после последней буквы, мс */
const SAVE_MS = 700;

const whenKey = (x: Partial<TaskItem> | undefined) => JSON.stringify(WHEN_KEYS.map((k) => x?.[k] ?? null));
const stamp = (ms: number) => fmtDateTime(new Date(ms), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

function TaskDetail({ task, onClose: closeNow }: { task: TaskItem; onClose: () => void }) {
  const data = useTasks((s) => s.data)!;
  const ctx = useMemo(() => whenCtx(data.prefs), [data.prefs]);
  const [title, setTitle] = useState(task.title);
  const [notes, setNotes] = useState(task.notes ?? '');
  const [slot, setSlot] = useState<WhenSlot>(null);
  const [page, setPage] = useState<DockPage>(null);
  /** раскрыто под строкой «когда»: крайний срок, помидоры, кто делает */
  const [extra, setExtra] = useState<'deadline' | 'pomos' | 'who' | null>(null);
  const [menu, setMenu] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);
  const [flash, setFlash] = useState(0);
  const moreRef = useRef<HTMLButtonElement>(null);
  const rest = useRef<HTMLDivElement>(null);
  const latest = useRef({ title, notes, task });
  useLayoutEffect(() => {
    latest.current = { title, notes, task };
  });

  // «когда» — черновик окна (в нём то, чего нет в задаче: время до «весь день», прежнее до «Без даты»)
  const [draft, setDraft] = useState<WhenDraft>(() => draftOf(task));
  const [known, setKnown] = useState(() => whenKey(task));
  const outside = whenKey(task);
  if (outside !== known) {
    // задачу поменяли не здесь (синхронизация, другое окно, «Выполнить» у повтора) — черновик заново
    setKnown(outside);
    setDraft(draftOf(task));
  }

  const saved = () => setFlash((n) => n + 1);
  const save = (p: Partial<TaskItem>) => {
    updateTask(task.id, p);
    saved();
  };

  // название и заметки пишутся сами; при закрытии — то, что не успело
  const commit = () => {
    const { title: ti, notes: n, task: tk } = latest.current;
    const patch: Partial<TaskItem> = {};
    if (ti.trim() && ti.trim() !== tk.title) patch.title = ti.trim();
    if (n !== (tk.notes ?? '')) patch.notes = n || undefined;
    if (!Object.keys(patch).length) return false;
    updateTask(tk.id, patch);
    return true;
  };
  useEffect(() => {
    const id = setTimeout(() => commit() && saved(), SAVE_MS);
    return () => clearTimeout(id);
  }, [title, notes]);
  useEffect(() => () => void commit(), []);

  const changeWhen = (next: WhenDraft) => {
    setDraft(next);
    const w = draftWhen(next);
    updateTask(task.id, w);
    setKnown(whenKey(getTask(task.id)));
    saved();
    if (w.date && w.reminders.length && todayYmd() <= w.date) void askNotifyIfNeeded();
  };

  /** «Будильник» одним касанием: без времени встаёт ближайшее, лента открыта — поправить */
  const alarm = (on: boolean) => {
    changeWhen(on ? alarmNow(draft, ctx) : setAlarm(draft, false, ctx));
    if (!on) return;
    void askAlarmPermissions();
    setPage(null);
    setExtra(null);
    setSlot('time');
  };

  // строка или поле, в котором курсор, записывается при уходе курсора — и при закрытии тоже
  const onClose = () => {
    const el = document.activeElement;
    if (el instanceof HTMLElement && el.closest('.tdx')) el.blur();
    closeNow();
  };

  const setChecklist = (fn: (c: ChecklistItem[]) => ChecklistItem[]) => {
    updateChecklist(task.id, fn);
    saved();
  };
  const children = childTasks(data, task.id);
  const parent = task.parentId ? data.tasks.find((x) => x.id === task.parentId && !x.deleted) : undefined;
  const list = data.lists.find((l) => l.id === task.listId);
  const section = sectionOf(task, list);
  const did = focusNotes(task.id, data.focus);
  const busy = useMemo(() => busyIntervals(data.tasks, draft.date ?? ctx.today, { today: ctx.today, exclude: task.id, shifts: data }), [data, draft.date, ctx.today, task.id]);
  const closed = task.done || task.wontDo;
  const deadline = deadlineOf(task);
  const openExtra = (x: NonNullable<typeof extra>) => {
    setSlot(null);
    setPage(null);
    setExtra(extra === x ? null : x);
  };
  /** событие (№13): без отметки выполнения, просрочки и «Не буду делать» */
  const ev = isEvent(task);
  /** задача лежит в общем списке */
  const spaceId = data.lists.find((l) => l.id === task.listId)?.share?.id;
  const setKind = (v: 'task' | 'event') => {
    setTaskKind(task.id, v === 'event' ? 'event' : undefined);
    saved();
  };

  const aiSplit = async () => {
    try {
      const { streamText } = await import('../../ai/claude');
      const r = await streamText({
        system: `Ты помощник по планированию. Разбей задачу на 3–8 конкретных выполнимых шагов. Ответ — только список шагов, по одному на строку, без нумерации и пояснений, ${inLang()}.`,
        messages: [{ role: 'user', content: `Задача: ${task.title}${task.notes ? `\nОписание: ${task.notes}` : ''}` }],
        effort: 'low',
      });
      const steps = r
        .split('\n')
        .map((s) => s.replace(/^[\s\-–•*\d.)]+/, '').trim())
        .filter(Boolean)
        .slice(0, 12);
      if (steps.length) setChecklist((c) => [...c, ...steps.map((text) => ({ id: uid(), text, done: false }))]);
      toast(t('Добавлено подзадач: {n}', { n: steps.length }));
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
    }
  };

  const startFocus = async () => {
    try {
      const { useFocus } = await import('../focusTimer');
      const f = useFocus.getState();
      f.setTask(task.id);
      f.start();
      onClose();
      useApp.getState().go('focus');
    } catch {
      toast(t('Таймер фокуса недоступен'));
    }
  };

  const remove = () => {
    onClose();
    trashTask(task.id);
    toast(t('Задача удалена'), { label: t('Вернуть'), run: () => restoreTask(task.id) });
  };

  // главная кнопка дока (у события выполнять нечего — «Готово» просто закрывает окно)
  const action = task.deleted
    ? { label: t('Восстановить'), onClick: () => (hapticSelection(), restoreTask(task.id)) }
    : ev
      ? { label: t('Готово'), onClick: () => (commit(), onClose()) }
      : closed
      ? { label: t('Вернуть'), onClick: () => (hapticSelection(), toggleDone(task.id)) }
      : {
          label: t('Выполнить'),
          onClick: () => {
            hapticSuccess();
            commit();
            onClose();
            toggleDone(task.id);
          },
        };

  const pages = {
    prio: <PriorityPage value={task.priority} onChange={(p) => save({ priority: p })} />,
    list: (
      <ListPage
        value={task.listId}
        onChange={(id) => {
          save({ listId: id });
          // у списка есть разделы — страница остаётся: выбрать раздел
          if (!data.lists.find((l) => l.id === id)?.sections?.length) setPage(null);
        }}
        section={task.sectionId}
        onSection={(id) => {
          save({ sectionId: id ?? undefined });
          setPage(null);
        }}
      />
    ),
    tags: <TagsPage value={task.tags} onChange={(tags) => save({ tags })} />,
  };

  return (
    <Sheet
      onClose={onClose}
      size="tall"
      width={520}
      className="tdx"
      label={task.title || (ev ? t('Событие') : t('Задача'))}
      // Escape и «назад»: сначала свернуть месяц/ленту или страницу дока, потом уже закрыть окно
      back={() => {
        if (slot) setSlot(null);
        else if (page) setPage(null);
        else if (extra) setExtra(null);
        else return false;
        return true;
      }}
      head={
        <button type="button" className="tdx-crumb" onClick={() => setPage(page === 'list' ? null : 'list')} aria-label={`${t('Список')}: ${list?.name ?? ''}${section ? ` › ${section.name}` : ''}`}>
          <u style={{ background: list?.color ?? 'var(--ink-3)' }} aria-hidden="true" />
          <span>
            {list ? (list.emoji ? `${list.emoji} ${list.name}` : list.name) : t('Входящие')}
            {section && ` › ${section.name}`}
          </span>
        </button>
      }
      trail={
        <>
          <Saved n={flash} />
          <button ref={moreRef} type="button" className="icon-btn tdx-ib" aria-label={t('Ещё')} aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(!menu)}>
            <DotsThree weight="bold" />
          </button>
        </>
      }
      foot={<DetailDock task={task} list={list} page={page} onPage={setPage} pages={pages} action={action} />}
    >
      <div className="tdx-in">
        {(task.deleted || task.wontDo) && (
          <div className="tdx-banner" role="status">
            {task.deleted ? t('Задача в корзине') : t('Отмечено «Не буду делать»')}
            <button type="button" className="tdx-banner-btn" onClick={() => (task.deleted ? restoreTask(task.id) : toggleDone(task.id))}>
              {t('Вернуть')}
            </button>
          </div>
        )}

        <div className="tdx-tt">
          {ev ? <EventMark color={list?.color} /> : <DoneRing task={task} />}
          <AutoText
            className={'tdx-title' + (closed && !ev ? ' is-done' : '')}
            value={title}
            placeholder={ev ? t('Что за событие?') : t('Что нужно сделать?')}
            label={ev ? t('Название события') : t('Название задачи')}
            onChange={setTitle}
            onEnter={() => commit() && saved()}
          />
        </div>

        {!task.deleted && (
          <Segmented
            className="tdx-kind"
            label={t('Задача или событие')}
            value={ev ? 'event' : 'task'}
            onChange={setKind}
            options={[
              { value: 'task', label: t('Задача') },
              { value: 'event', label: t('Событие') },
            ]}
          />
        )}
        {ev && <p className="tdx-kind-hint">{t('Событие напомнит в своё время, отмечать его не нужно')}</p>}

        <WhenRow
          draft={draft}
          ctx={ctx}
          slot={slot}
          onSlot={(s) => {
            setSlot(s);
            if (s) (setPage(null), setExtra(null));
          }}
          onChange={changeWhen}
          onClear={() => changeWhen(clearDate(draft))}
          busy={busy}
          overdue={isOverdue(task)}
          rest={rest}
          keepDate={ev}
        />

        <div ref={rest} className="tdx-rest">
          {!task.deleted && !(ev && closed) && (
            <div className="tdx-extras">
              {/* будильник на виду: ни день, ни время заранее выбирать не нужно */}
              {!closed && (
                <Chip kind={draft.alarm ? 'value' : 'suggest'} icon={<Alarm weight={draft.alarm ? 'fill' : 'regular'} aria-hidden="true" />} onClick={() => (draft.alarm ? setSlot('time') : alarm(true))} onClear={draft.alarm ? () => alarm(false) : undefined} clearLabel={t('Выключить будильник')}>
                  {draft.alarm && draft.time ? t('Будильник {time}', { time: draft.time }) : t('Будильник')}
                </Chip>
              )}
              {!ev && !task.repeat && <Chip
                kind={deadline ? 'value' : 'suggest'}
                selected={extra === 'deadline'}
                icon={<FlagPennant weight={deadline ? 'fill' : 'regular'} className={deadline ? `dl-ico is-${closed ? 'far' : deadlineTone(deadline, ctx.today)}` : undefined} aria-hidden="true" />}
                onClick={() => openExtra('deadline')}
                onClear={deadline ? () => save({ deadline: undefined }) : undefined}
                clearLabel={t('Убрать срок')}
              >
                {deadline ? deadlineLabel(deadline, ctx.today) : t('Крайний срок')}
              </Chip>}
              {!ev && <Chip
                kind={task.pomos ? 'value' : 'suggest'}
                selected={extra === 'pomos'}
                icon={task.pomos ? undefined : <Timer aria-hidden="true" />}
                onClick={() => {
                  // первое касание сразу ставит один помидор — дальше только «+»
                  if (!task.pomos) save({ pomos: 1 });
                  openExtra('pomos');
                }}
                onClear={task.pomos ? () => (save({ pomos: undefined }), setExtra(null)) : undefined}
                clearLabel={t('Убрать помидоры')}
              >
                {task.pomos ? <PomoTag done={pomosDone(task, data.focus, data.log)} of={task.pomos} /> : t('Помидоры')}
              </Chip>}
              {spaceId && <WhoChip task={task} spaceId={spaceId} open={extra === 'who'} onOpen={() => openExtra('who')} onClear={() => (save({ assignee: undefined }), setExtra(null))} />}
            </div>
          )}
          {extra === 'deadline' && !task.repeat && <DeadlinePage task={task} onChange={saved} />}
          {extra === 'pomos' && !!task.pomos && (
            <div className="tdx-dl">
              <div className="tdx-dl-rem">
                <span>
                  {t('Сколько помидоров займёт')}
                  <small>{t('по 25 минут, всего {time}', { time: durationLabel(task.pomos * POMO_MINUTES) })}</small>
                </span>
                <Stepper value={task.pomos} min={1} max={POMOS_MAX} onChange={(n) => save({ pomos: n })} label={t('Помидоры')} />
              </div>
              {!closed && (
                <button type="button" className="btn tdx-pomo-go" onClick={() => void startFocus()}>
                  <Timer weight="fill" aria-hidden="true" /> {t('Начать фокус')}
                </button>
              )}
            </div>
          )}
          {extra === 'who' && spaceId && <WhoPage task={task} spaceId={spaceId} onPick={(id) => (save({ assignee: id }), setExtra(null))} />}
          {/* у события подзадачи — только если они уже есть (событие не выполняют) */}
          {(!ev || task.checklist.length > 0 || children.length > 0) && <Subtasks
            task={task}
            list={task.checklist}
            kids={kidCounts(children)}
            setList={setChecklist}
            onPromote={(cid) => {
              const n = promoteChecklistItem(task.id, cid);
              if (n) toast(t('«{title}» — теперь отдельная задача', { title: n.title }), { label: t('Открыть'), run: () => openTask(n.id) });
            }}
          />}

          {children.length > 0 && (
            <section className="tdx-kids" aria-label={t('Отдельные задачи')}>
              <h3 className="tdx-sec">{t('Отдельные задачи')}</h3>
              {children.map((c) => (
                <button key={c.id} type="button" className={'tdx-kid' + (c.done ? ' is-done' : '')} onClick={() => openTask(c.id)}>
                  <span className={'tdx-kid-mark' + (c.done ? ' is-done' : '')} aria-label={c.done ? t('Выполнено') : t('Не выполнено')}>
                    {c.done && <Check weight="bold" />}
                  </span>
                  <span className="tdx-kid-tx">{c.title || t('Без названия')}</span>
                  {c.date && <small className={isOverdue(c) ? 'is-late' : ''}>{whenLabel(c, todayYmd())}</small>}
                  <CaretRight aria-hidden="true" />
                </button>
              ))}
            </section>
          )}
          {parent && (
            <button type="button" className="tdx-parent" onClick={() => openTask(parent.id)}>
              <ArrowElbowLeftUp /> {t('Из задачи «{title}»', { title: parent.title || t('Без названия') })}
            </button>
          )}
          {task.noteRef?.block && <FromNote id={task.noteRef.id} onOpen={() => openTask(null)} />}

          <h3 className="tdx-sec">{t('Заметки')}</h3>
          <AutoText className="tdx-notes" value={notes} placeholder={t('Описание, заметки, ссылки…')} label={t('Заметки')} onChange={setNotes} multiline />

          {task.repeat && (
            <button type="button" className="tdx-rep" onClick={() => setSlot('time')}>
              <Repeat weight="bold" aria-hidden="true" />
              <span>
                <b>{repShort(task.repeat)}</b>
                <small>{repEnd(task.repeat, task.date)}</small>
              </span>
              <CaretRight aria-hidden="true" />
            </button>
          )}
          {task.source && (
            <button type="button" className="tdx-rep" onClick={() => (onClose(), void openDoc(task.source!.docId, task.source!.topicId))}>
              <Graph aria-hidden="true" />
              <span>
                <b>{task.source.docTitle || t('Открыть тему')}</b>
                <small>{t('Карта')}</small>
              </span>
              <CaretRight aria-hidden="true" />
            </button>
          )}
          {!task.source && !task.deleted && (
            <button type="button" className="tdx-rep tdx-tomap" onClick={() => setMapOpen(true)}>
              <Graph aria-hidden="true" />
              <span>
                <b>{t('Добавить в карту')}</b>
                <small>{t('По желанию: положить задачу в ветку интеллект-карты')}</small>
              </span>
              <CaretRight aria-hidden="true" />
            </button>
          )}

          {did.length > 0 && (
            <section aria-label={t('Что успели')}>
              <h3 className="tdx-sec">{t('Что успели')}</h3>
              <ul className="tdx-did">
                {did.slice(0, 10).map((s) => (
                  <li key={s.id}>
                    {s.note}
                    <small>
                      {stamp(s.start)} · {durationLabel(s.minutes)}
                    </small>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <p className="tdx-hist">
            {t('Создано {date}', { date: stamp(task.createdAt) })}
            {task.completedAt && t(' · выполнено {date}', { date: stamp(task.completedAt) })}
            {!!task.repeatDone && t(' · повторов выполнено: {n}', { n: task.repeatDone })}
            {!!task.focusMinutes && t(' · фокус: {n} мин', { n: task.focusMinutes })}
            {spaceId && <TaskPeople task={task} spaceId={spaceId} />}
          </p>
        </div>
      </div>

      {menu && (
        <Menu anchor={moreRef} align="end" onClose={() => setMenu(false)} label={t('Действия с задачей')}>
          {!ev && (
            <MenuItem icon={<Timer />} onClick={() => void startFocus()}>
              {t('Начать фокус (помодоро)')}
            </MenuItem>
          )}
          {!ev && (
            <MenuItem icon={<Sparkle />} onClick={() => void aiSplit()}>
              {t('ИИ: разбить на подзадачи')}
            </MenuItem>
          )}
          <MenuItem icon={<PushPin />} onClick={() => save({ pinned: !task.pinned || undefined })}>
            {task.pinned ? t('Открепить') : t('Закрепить сверху')}
          </MenuItem>
          <MenuItem
            icon={<Copy />}
            onClick={() => {
              const c = duplicateTask(task.id);
              if (c) openTask(c.id);
            }}
          >
            {t('Дублировать')}
          </MenuItem>
          <MenuItem
            icon={<Layout />}
            onClick={async () => {
              const name = await askText(t('Сохранить как шаблон'), { value: task.title, message: t('Название, описание, чек-лист, теги и время — для похожих задач. Новая задача по шаблону: «Задачи» → «⋯» → «Из шаблона…».') });
              if (name?.trim() && saveTaskTemplate(task.id, name)) toast(t('Шаблон «{name}» сохранён', { name: name.trim() }));
            }}
          >
            {t('Сохранить как шаблон')}
          </MenuItem>
          <MenuItem icon={<CalendarPlus />} onClick={() => void addTaskToCalendar(task)}>
            {t('Добавить в календарь телефона')}
          </MenuItem>
          {task.source && (
            <MenuItem icon={<Graph />} onClick={() => (onClose(), void openDoc(task.source!.docId, task.source!.topicId))}>
              {t('Открыть в карте')}
            </MenuItem>
          )}
          {task.source?.added && (
            <MenuItem
              icon={<LinkBreak />}
              onClick={() => {
                const title = task.source?.docTitle ?? '';
                void removeFromMap(task.id).then(() => toast(t('Задача убрана из карты «{title}»', { title })));
              }}
            >
              {t('Убрать из карты')}
            </MenuItem>
          )}
          {!closed && !ev && (
            <MenuItem icon={<Prohibit />} onClick={() => setWontDo(task.id)}>
              {t('Не буду делать')}
            </MenuItem>
          )}
          <MenuSep />
          {task.deleted ? (
            <>
              <MenuItem icon={<ArrowCounterClockwise />} onClick={() => restoreTask(task.id)}>
                {t('Восстановить')}
              </MenuItem>
              <MenuItem icon={<Trash />} danger onClick={() => (onClose(), purgeTask(task.id))}>
                {t('Удалить навсегда')}
              </MenuItem>
            </>
          ) : (
            <MenuItem icon={<Trash />} danger onClick={remove}>
              {t('Удалить')}
            </MenuItem>
          )}
        </Menu>
      )}
      {mapOpen && (
        <Sheet title={t('Добавить в карту')} width={480} onClose={() => setMapOpen(false)}>
          <MapPage
            none={false}
            onChange={(m) => {
              setMapOpen(false);
              if (!m) return;
              void placeInMap(task.id, m).then((ok) =>
                ok
                  ? toast(t('Задача в карте «{title}» · {branch}', { title: m.docTitle, branch: m.branch }), { label: t('Открыть'), run: () => void openDoc(m.docId, getTask(task.id)?.source?.topicId) })
                  : toast(t('Не получилось положить задачу в карту «{title}»: ветки больше нет', { title: m.docTitle })),
              );
            }}
          />
        </Sheet>
      )}
    </Sheet>
  );
}

/** «Сохранено» — тихо, 13; после каждой записи проявляется заново (новый узел — новая вспышка) */
function Saved({ n }: { n: number }) {
  return (
    <span key={n} className={'tdx-saved' + (n ? ' is-on' : '')} role="status" aria-live="polite">
      <Check weight="bold" aria-hidden="true" />
      {t('Сохранено')}
    </span>
  );
}

/** Значок события вместо кружка выполнения: событие не отмечают */
function EventMark({ color }: { color?: string }) {
  return (
    <span className="tdx-evmark" style={color ? ({ '--c': color } as CSSProperties) : undefined} role="img" aria-label={t('Событие')}>
      <CalendarDots weight="fill" />
    </span>
  );
}

/** Кружок выполнения 28 в зоне 44: цвет — важность, выполнено — заливка с галочкой */
function DoneRing({ task }: { task: TaskItem }) {
  const { ref, onPointerDown, onClickCapture } = usePress<HTMLButtonElement>({ scale: 0.9 });
  const done = task.done;
  const c = task.priority ? PRIORITY_META[task.priority].color : undefined;
  return (
    <button
      ref={ref}
      type="button"
      className={'tdx-ring' + (done ? ' is-done' : '') + (task.wontDo ? ' is-wont' : '')}
      role="checkbox"
      aria-checked={done}
      aria-label={done ? t('Вернуть в работу') : t('Выполнить')}
      style={c ? ({ '--c': c } as CSSProperties) : undefined}
      onPointerDown={onPointerDown}
      onClickCapture={onClickCapture}
      onClick={() => {
        if (done) hapticSelection();
        else hapticSuccess();
        toggleDone(task.id);
      }}
    >
      <i aria-hidden="true">{done && <Check weight="bold" />}</i>
    </button>
  );
}

/** Поле, растущее по высоте текста; без multiline — Enter не переносит строку, а записывает */
function AutoText({ value, onChange, onEnter, placeholder, className, multiline, label }: {
  value: string;
  onChange: (v: string) => void;
  onEnter?: () => void;
  placeholder: string;
  className: string;
  multiline?: boolean;
  label?: string;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = el.scrollHeight + 'px';
  }, [value]);
  return (
    <textarea
      ref={ref}
      rows={1}
      className={className}
      value={value}
      placeholder={placeholder}
      aria-label={label}
      enterKeyHint={multiline ? undefined : 'done'}
      // название дали мы сами («Новая задача») — выделено целиком, новое пишется поверх
      onFocus={(e) => {
        const el = e.currentTarget;
        // сразу нельзя: касание после фокуса ставит курсор и снимает выделение
        if (!multiline && isAutoTitle(value)) setTimeout(() => document.activeElement === el && el.select());
      }}
      onChange={(e) => onChange(multiline ? e.target.value : e.target.value.replace(/\n/g, ' '))}
      onKeyDown={(e) => {
        if (!multiline && e.key === 'Enter') {
          e.preventDefault();
          onEnter?.();
          (e.target as HTMLTextAreaElement).blur();
        }
      }}
    />
  );
}
