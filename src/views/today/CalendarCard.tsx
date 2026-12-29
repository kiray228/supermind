/**
 * Календарь на «Сегодня»: неделя (свайп, ‹ ›), раскрываемая сетка месяца и план выбранного дня —
 * по времени, без времени, просроченные (для сегодняшнего). Касание дня выбирает его здесь же.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, ReactNode, RefObject, TouchEvent as RTouchEvent } from 'react';
import { CalendarBlank, CalendarDots, CaretUp, Plus, WarningCircle } from '@phosphor-icons/react';
import { CaretLeft, CaretRight } from '../../ui/dirIcons';
import { useApp } from '../../store/appStore';
import { openQuickAdd, openTask, useTasks } from '../../tasks/store';
import { Tick, useTaskActions } from '../../tasks/ui/TaskRow';
import { MONTHS, timeOf, WEEKDAYS } from '../../tasks/model';
import type { TaskItem } from '../../tasks/model';
import { fromYmd } from '../../utils/mapTasks';
import { MONTHS_GEN, MONTHS_SHORT } from '../../finance/model';
import { haptic } from '../../editor/touch';
import { ListMotion } from '../../ui/motion/ListMotion';
import { t } from '../../i18n/index';
import { activate, openCalendarAt } from '../Calendar';
import type { Item } from '../Calendar';
import { OverdueSheet } from './OverdueSheet';
import { DayUnloadSheet } from './UnloadSheet';
import { PlaceSheet } from './PlaceSheet';
import { deadlineOf, deadlinesSoon } from '../../tasks/deadline';
import { DeadlineTag } from '../../tasks/ui/DeadlineTag';
import { clockLabel, dayLoad, isOverloaded, placeable } from '../../ritual/load';
import { durationLabel } from '../../habits/model';
import { useDayItems } from './useDayItems';
import { busyBooks, shiftBusy, shownBooks } from '../../shifts/model';
import { CellMarks, cellShifts, cellShiftsText, ShiftLines } from '../../shifts/ui/calendar';
import { openTasksAt, openTasksSmart } from '../tasksNav';
import { applyFilter } from '../../tasks/filter';
import { datelessActive, dayDots, dayProgress, monthGrid, shiftDay, splitDay, weekOf } from './model';
import { SX } from '../../ui/dir';

const WD = [t('Пн'), t('Вт'), t('Ср'), t('Чт'), t('Пт'), t('Сб'), t('Вс')];
const MONTH_KEY = 'sm-today-month';

const loadMonth = () => {
  try {
    return localStorage.getItem(MONTH_KEY) === '1';
  } catch {
    return false;
  }
};

/** Строка плана: запись календаря или просроченная задача */
interface Line {
  key: string;
  title: string;
  color: string;
  start?: number;
  end?: number;
  done: boolean;
  late?: boolean;
  /** подпись под названием (просрочено · дата) */
  note?: string;
  task?: TaskItem;
  /** день, на котором показан повтор */
  date: string;
  /** это не будущий повтор — отметка работает сразу */
  base: boolean;
  /** событие (№13): без отметки; past — его время прошло, строка бледнее */
  ev?: boolean;
  past?: boolean;
  open: () => void;
}

function lineOf(it: Item): Line {
  const timedEnd = it.start != null && ((it.task && it.task.duration) || it.ev) ? it.start + it.dur : undefined;
  return {
    key: it.key,
    title: it.title,
    color: it.listColor ?? it.color,
    start: it.start,
    end: timedEnd,
    done: it.done,
    late: it.overdue,
    task: it.task,
    date: it.date,
    base: it.base,
    ev: it.kind === 'event',
    past: it.past,
    open: () => activate(it),
  };
}

function lateLine(task: TaskItem): Line {
  const d = fromYmd(task.date!);
  return {
    key: 'late:' + task.id,
    title: task.title || t('Без названия'),
    color: 'var(--danger)',
    done: false,
    late: true,
    note: t('просрочено · {day} {month}', { day: d.getDate(), month: MONTHS_SHORT[d.getMonth()] }),
    task,
    date: task.date!,
    base: true,
    open: () => openTask(task.id),
  };
}

function nodateLine(task: TaskItem): Line {
  return {
    key: 'nd:' + task.id,
    title: task.title || t('Без названия'),
    color: 'var(--text-3)',
    done: false,
    task,
    date: '',
    base: true,
    open: () => openTask(task.id),
  };
}

interface Props {
  /** весь столбец блоков: они едут вместе с планом */
  around: RefObject<HTMLElement | null>;
  today: string;
  tasks: TaskItem[];
  /** новичку: что показать вместо «На сегодня задач нет» */
  starter?: ReactNode;
  /** ближайшие шаги целей — под делами сегодняшнего дня */
  goals?: ReactNode;
  /** пуст ли сегодняшний день (вызывается, пока выбран он) */
  onEmpty?: (empty: boolean) => void;
}

export function CalendarCard({ around, today, tasks, starter, goals, onEmpty }: Props) {
  const go = useApp((s) => s.go);
  const loaded = useTasks((s) => !!s.data);
  const [pick, setPick] = useState<string | null>(null);
  const [month, setMonth] = useState(loadMonth);
  const [sorting, setSorting] = useState(false);
  const [unload, setUnload] = useState(false);
  const [placing, setPlacing] = useState(false);
  const dayEnd = useTasks((s) => s.data?.prefs.dayEnd);
  const filters = useTasks((s) => s.data?.filters);
  // графики смен: буквы в клетках, строка дня, занятое время
  const shiftData = useTasks((s) => s.data);
  const books = useMemo(() => shownBooks(shiftData), [shiftData]);
  // свои фильтры, которые человек вынес на «Сегодня»: сколько в них задач
  const pinned = useMemo(() => (filters ?? []).filter((f) => f.onToday).map((f) => ({ f, n: tasks.filter((x) => applyFilter(x, f, today)).length })), [filters, tasks, today]);
  const [now, setNow] = useState(() => Date.now());
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const sel = pick ?? today;
  const isToday = sel === today;

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);

  const week = useMemo(() => weekOf(sel), [sel]);
  const grid = useMemo(() => (month ? monthGrid(sel) : []), [month, sel]);
  const shown = month ? grid : week;
  const by = useDayItems(shown[0], shown[shown.length - 1], today, now);
  const dots = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const d of shown) m.set(d, dayDots((by[d] ?? []).map((it) => ({ color: it.listColor ?? it.color, done: it.done }))));
    return m;
  }, [by, shown]);

  // дела выбранного дня и просроченные (только для сегодняшнего)
  // сроки задач сегодняшнего дня показывает группа «Скоро крайний срок»
  const dayLines = useMemo(() => (by[sel] ?? []).filter((it) => !isToday || it.kind !== 'due').map(lineOf), [by, sel, isToday]);
  const late = useMemo(
    () => (isToday ? tasks.filter((x) => x.date && x.date < today).sort((a, b) => a.date!.localeCompare(b.date!)) : []),
    [isToday, tasks, today],
  );
  // задачи без даты: «+» создаёт их без дня, а здесь иначе их не видно
  // крайний срок в ближайшие три дня, а день не назначен — отдельной группой, чтобы не потерялись среди «Без даты»
  const soon = useMemo(() => (isToday ? deadlinesSoon(tasks, today) : []), [isToday, tasks, today]);
  const nodate = useMemo(() => (isToday ? datelessActive(tasks).filter((x) => !soon.includes(x)) : []), [isToday, tasks, soon]);
  const nowMin = isToday ? new Date(now).getHours() * 60 + new Date(now).getMinutes() : null;
  const { timed, untimed, nowAt } = useMemo(() => splitDay(dayLines, nowMin), [dayLines, nowMin]);
  // «сделано из всего» — только дела: встречи телефона и сроки целей здесь не отметить
  const { total, done } = useMemo(() => dayProgress(by[sel]), [by, sel]);
  // перегрузка: хватит ли времени до конца дня (прошедшие дни не считаем)
  const load = useMemo(() => (sel >= today ? dayLoad(by[sel] ?? [], nowMin, dayEnd, shiftBusy(busyBooks(shiftData), sel)) : null), [by, sel, today, nowMin, dayEnd, shiftData]);
  const heavy = !!load && isOverloaded(load);
  // «Разложить по времени»: сегодня и дальше, когда есть дела без времени
  const canPlace = useMemo(() => sel >= today && placeable(by[sel] ?? []).length > 0, [by, sel, today]);

  const setMonthOpen = (v: boolean) => {
    setMonth(v);
    try {
      localStorage.setItem(MONTH_KEY, v ? '1' : '0');
    } catch {
      /* не страшно */
    }
  };
  const choose = (day: string) => {
    haptic(6);
    setPick(day === today ? null : day);
  };
  const shift = (dir: number) => setPick((p) => {
    const next = shiftDay(p ?? today, dir, month, today);
    return next === today ? null : next;
  });
  const onTouchStart = (e: RTouchEvent) => {
    swipe.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  };
  const onTouchEnd = (e: RTouchEvent) => {
    const s = swipe.current;
    swipe.current = null;
    if (!s) return;
    const dx = e.changedTouches[0].clientX - s.x;
    const dy = e.changedTouches[0].clientY - s.y;
    if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.6) shift(SX * dx < 0 ? 1 : -1);
  };

  const sd = fromYmd(sel);
  // день недели коротко: рядом счётчик и «Календарь», на телефоне всё в одну строку
  const dateLabel = t('{weekday}, {day} {month}', { weekday: WD[(sd.getDay() + 6) % 7], day: sd.getDate(), month: MONTHS_GEN[sd.getMonth()] });
  const monthLabel = `${MONTHS[sd.getMonth()]}${sd.getFullYear() !== fromYmd(today).getFullYear() ? ' ' + sd.getFullYear() : ''}`;
  const cell = (day: string, big: boolean) => {
    const d = fromYmd(day);
    const dd = dots.get(day) ?? [];
    const sh = cellShifts(books, day);
    return (
      <button
        key={day}
        type="button"
        className={`td-day${big ? '' : ' is-cell'}${day === sel ? ' is-sel' : ''}${day === today ? ' is-today' : ''}${!big && d.getMonth() !== sd.getMonth() ? ' is-out' : ''}`}
        style={day === sel ? undefined : sh.style}
        onClick={() => choose(day)}
        aria-pressed={day === sel}
        aria-label={[t('{weekday}, {day} {month}', { weekday: WEEKDAYS[d.getDay()], day: d.getDate(), month: MONTHS_GEN[d.getMonth()] }), cellShiftsText(sh.marks)].filter(Boolean).join(', ')}
      >
        {big && <span>{WD[(d.getDay() + 6) % 7]}</span>}
        <b>{d.getDate()}</b>
        <i className="td-dots" aria-hidden="true">
          <CellMarks marks={sh.marks} />
          {(sh.marks.length ? dd.slice(0, sh.marks.length > 1 ? 1 : 2) : dd).map((c, k) => (
            <u key={k} style={{ background: c }} />
          ))}
        </i>
      </button>
    );
  };

  const row = (l: Line) => <PlanRow key={l.key} l={l} today={today} />;
  const empty = loaded && dayLines.length === 0 && late.length === 0 && nodate.length === 0 && soon.length === 0;
  const showStarter = empty && isToday && !!starter;
  // до отрисовки: карточка «Первые шаги» сразу нужного вида
  useLayoutEffect(() => {
    if (isToday && loaded) onEmpty?.(empty);
  }, [isToday, loaded, empty, onEmpty]);
  return (
    <section className="td-card td-cal" data-lm="box">
      <div className="td-cal-bar">
        <button className="td-nav" onClick={() => shift(-1)} aria-label={month ? t('Предыдущий месяц') : t('Предыдущая неделя')}>
          <CaretLeft size={18} weight="bold" />
        </button>
        <b className="td-cal-month">{monthLabel}</b>
        <button className="td-nav" onClick={() => shift(1)} aria-label={month ? t('Следующий месяц') : t('Следующая неделя')}>
          <CaretRight size={18} weight="bold" />
        </button>
        <span className="grow" />
        {!isToday && (
          <button className="td-chip" onClick={() => setPick(null)}>
            {t('Сегодня')}
          </button>
        )}
        <button className="td-nav" onClick={() => setMonthOpen(!month)} aria-expanded={month} aria-label={month ? t('Свернуть месяц') : t('Показать месяц')} title={month ? t('Свернуть месяц') : t('Показать месяц')}>
          {month ? <CaretUp size={18} weight="bold" /> : <CalendarBlank size={19} weight="bold" />}
        </button>
      </div>

      <div onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
        {month ? (
          <>
            <div className="td-wds" aria-hidden="true">
              {WD.map((w) => (
                <span key={w}>{w}</span>
              ))}
            </div>
            <div className="td-grid">{grid.map((d) => cell(d, false))}</div>
          </>
        ) : (
          <div className="td-week" role="group" aria-label={t('Неделя')}>
            {week.map((d) => cell(d, true))}
          </div>
        )}
      </div>

      <div className="td-cal-head">
        <b>{dateLabel}</b>
        {total > 0 && <small>{t('{done} из {total}', { done, total })}</small>}
        <span className="grow" />
        <button className="td-link" onClick={() => openCalendarAt(sel, 'day')} aria-label={t('Открыть календарь')}>
          {t('Календарь')} <CaretRight size={13} weight="bold" />
        </button>
      </div>

      <ShiftLines books={books} date={sel} nowMin={nowMin} />

      {isToday && pinned.length > 0 && (
        <div className="td-filters">
          {pinned.map(({ f, n }) => (
            <button key={f.id} type="button" className="td-filter" onClick={() => openTasksAt({ k: 'filter', id: f.id })}>
              <i style={{ background: f.color }} aria-hidden="true" />
              <span className="ellipsis">{f.name}</span>
              <b>{n}</b>
            </button>
          ))}
        </div>
      )}
      {heavy && load && (
        <div className="td-load" role="status">
          <WarningCircle size={18} weight="fill" aria-hidden="true" />
          <span className="grow">
            {load.shifts.length > 0
              ? t('Дел на {planned}, а вне смены до {end} — {free}', { planned: durationLabel(load.planned), end: clockLabel(load.end), free: durationLabel(load.free) })
              : isToday
              ? t('Дел на {planned}, а до {end} осталось {free}', { planned: durationLabel(load.planned), end: clockLabel(load.end), free: durationLabel(load.free) })
              : t('Дел на {planned}, а в дне — {free}', { planned: durationLabel(load.planned), free: durationLabel(load.free) })}
          </span>
          <button className="td-link" onClick={() => setUnload(true)}>
            {t('Разгрузить…')}
          </button>
        </div>
      )}
      {late.length > 0 && (
        <div className="td-group" data-lm="">
          <div className="td-late-h">
            <span className="td-sub">
              {t('Просрочено')} · {late.length}
            </span>
            <button className="td-link" onClick={() => setSorting(true)} aria-label={t('Разобрать просроченные')}>
              {t('Разобрать…')}
            </button>
          </div>
          {late.slice(0, 3).map((x) => row(lateLine(x)))}
          {late.length > 3 && (
            <button className="td-more" onClick={() => go('tasks')}>
              {t('Ещё просроченных: {n}', { n: late.length - 3 })}
            </button>
          )}
        </div>
      )}
      {timed.length > 0 && (
        <div className="td-group" data-lm="">
          {timed.map((l, i) => (
            <div key={l.key} className="td-seq" data-lm="">
              {i === nowAt && <NowLine min={nowMin!} />}
              {row(l)}
            </div>
          ))}
          {nowAt === timed.length && <NowLine min={nowMin!} />}
        </div>
      )}
      {untimed.length > 0 && (
        <div className="td-group" data-lm="">
          {(canPlace || timed.length > 0 || late.length > 0) && (
            <div className="td-late-h">
              <span className="td-sub">{t('Без времени')}</span>
              {canPlace && (
                <button className="td-link" onClick={() => setPlacing(true)}>
                  {t('Разложить по времени')}
                </button>
              )}
            </div>
          )}
          {untimed.map(row)}
        </div>
      )}
      {soon.length > 0 && (
        <div className="td-group" data-lm="">
          <div className="td-sub">{t('Скоро крайний срок')}</div>
          {soon.map((x) => row(nodateLine(x)))}
        </div>
      )}
      {showStarter ? starter : empty && <p className="td-empty">{isToday ? t('На сегодня задач нет') : t('На этот день задач нет')}</p>}
      {isToday && goals}
      {nodate.length > 0 && (
        <div className="td-group" data-lm="">
          <div className="td-sub">
            {t('Без даты')} · {nodate.length}
          </div>
          {nodate.slice(0, 3).map((x) => row(nodateLine(x)))}
          {nodate.length > 3 && (
            <button className="td-more td-more-nd" onClick={() => openTasksSmart('nodate')}>
              {t('Ещё без даты: {n}', { n: nodate.length - 3 })}
            </button>
          )}
        </div>
      )}

      <div className="td-plan-foot">
        {/* у новичка «Добавить задачу» уже есть выше */}
        {showStarter ? (
          <span />
        ) : (
          <button className="td-link" onClick={() => openQuickAdd(isToday ? { hintDate: sel } : { date: sel })}>
            <Plus size={14} weight="bold" /> {t('Задача')}
          </button>
        )}
        <button className="td-link" onClick={() => go('tasks')}>
          {t('Все задачи')} <CaretRight size={13} weight="bold" />
        </button>
      </div>
      {sorting && <OverdueSheet tasks={late} onClose={() => setSorting(false)} />}
      {placing && <PlaceSheet day={sel} items={by[sel] ?? []} nowMin={nowMin} onClose={() => setPlacing(false)} />}
      {unload && load && <DayUnloadSheet day={sel} items={by[sel] ?? []} load={load} nowMin={nowMin} onClose={() => setUnload(false)} />}
      <ListMotion root={around} turn={`${sel} ${month}`} />
    </section>
  );
}

/** Отметка «сейчас» между делами сегодняшнего дня */
function NowLine({ min }: { min: number }) {
  return (
    <div className="td-nowline" aria-hidden="true">
      <span>{timeOf(min)}</span>
      <i />
    </div>
  );
}

function PlanRow({ l, today }: { l: Line; today: string }) {
  // у дел без задачи (событие телефона, дело из карты, срок цели) отметки нет
  return l.task ? <TaskPlanRow l={l} task={l.task} today={today} /> : <RowBody l={l} />;
}

/** Задача: свайп вправо — выполнить, влево — удалить; отметка у будущего повтора объясняет, что делать.
 *  Событие: отметки и свайпа «Выполнить» нет — значок события на месте кружка */
function TaskPlanRow({ l, task, today }: { l: Line; task: TaskItem; today: string }) {
  const { swipe, handlers, bg, overlays, hint, done, completing } = useTaskActions(task, l.date || undefined);
  return (
    <>
      <div ref={swipe.wrap} className={`td-row-wrap ${swipe.wrapClass}`} data-flip={task.id}>
        {bg}
        <RowBody l={l} tag={deadlineOf(task) && !l.done ? <DeadlineTag task={task} today={today} /> : undefined} completing={completing} swipeStyle={swipe.style} handlers={handlers} onCheck={l.ev ? undefined : done} />
        {overlays}
      </div>
      {hint}
    </>
  );
}

function RowBody({ l, tag, completing, swipeStyle, handlers, onCheck }: { l: Line; tag?: ReactNode; completing?: boolean; swipeStyle?: CSSProperties; handlers?: object; onCheck?: () => void }) {
  const isDone = l.done || !!completing;
  return (
    <div className={`td-row sw-row${isDone ? ' is-done' : ''}${completing ? ' completing' : ''}${l.late ? ' is-late' : ''}${l.past ? ' is-past' : ''}`} style={swipeStyle} onClick={l.open} {...handlers}>
      <span className="td-t" aria-hidden={l.start == null}>
        {l.start != null && (
          <>
            <b>{timeOf(l.start)}</b>
            {l.end != null && <i>{timeOf(l.end)}</i>}
          </>
        )}
      </span>
      <span className="td-bar" style={{ background: l.color }} aria-hidden="true" />
      {/* кнопка — чтобы открыть дело с клавиатуры; нажатие обрабатывает строка */}
      <button type="button" className="td-ttl">
        <span className="ellipsis">{l.title}</span>
        {l.note && <small>{l.note}</small>}
        {tag}
      </button>
      {onCheck && (
        <button
          className={`td-check${isDone ? ' on' : ''}${l.base ? '' : ' is-future'}`}
          style={{ '--c': l.late ? 'var(--danger)' : 'var(--accent)' } as CSSProperties}
          onClick={(e) => {
            e.stopPropagation();
            onCheck();
          }}
          aria-label={t('Выполнено: {name}', { name: l.title })}
        >
          {isDone && <Tick draw={completing} />}
        </button>
      )}
      {l.ev && (
        <span className="td-evmark" style={{ color: l.color }} role="img" aria-label={t('Событие')}>
          <CalendarDots weight="fill" />
        </span>
      )}
    </div>
  );
}
