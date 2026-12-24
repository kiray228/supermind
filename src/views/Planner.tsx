import { isEn, isEs, isKk, more, t, tn, nw } from '../i18n/index';
import { fmtDate, yearFirst } from '../i18n/dates';
import { countWords } from '../utils/words';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  ExternalLink,
  Flame,
  ListChecks,
  Network,
  Plus,
  Settings2,
  Smile,
  Sparkles,
} from 'lucide-react';
import type { Habit, PlannerData, PlannerDay } from '../types';
import { useTasks, ensureTasks, addTask } from '../tasks/store';
import { compareTasks, isEvent, occurrences, parsedReminder } from '../tasks/model';
import { parseTask } from '../tasks/parse';
import { askNotifyIfNeeded, syncSoon } from '../tasks/sync';
import { TaskRow } from '../tasks/ui/TaskRow';
import '../tasks/ui/tasks.css';
import { loadAllDocs, loadPlanner, savePlanner } from '../store/db';
import { addDaysYmd, collectMapTasks, fromYmd, PRIORITY_META, todayYmd, toYmd, updateMapTask } from '../utils/mapTasks';
import { useToday } from '../ui/useToday';
import type { MapTask } from '../utils/mapTasks';
import { openDoc } from '../actions';
import { toast } from '../store/appStore';
import { activeHabits, activeQuitHabits, cleanHabit, countOn, doneOn, dueOn, historyDays, isCounter, reminderTimeOf, withCount, withDone, withoutHabit } from '../habits/model';
import { noteHabitDone } from '../habits/store';
import { HabitDeleteAsk, HabitDetail, HabitEditor, HabitsManager, HabitsToday } from '../habits/ui';
import { slipFlow } from '../habits/quitActions';
import { canMarkDay, toggleHeatDay } from '../habits/quit';
import { FreezeSheet } from '../habits/freeze';
import { freezeHandlers } from '../habits/freezeActions';
import { hapticSuccess } from '../ui/haptics';
import { Sheet } from '../ui/sheet/Sheet';
import { PromptChips } from '../journal/PromptChips';
import { focusAt } from '../journal/focus';
import type { Inserted } from '../journal/prompts';
import './views.css';
import './plannerSheet.css';

// ---------- Константы ----------

const WEEKDAYS = [t('Воскресенье'), t('Понедельник'), t('Вторник'), t('Среда'), t('Четверг'), t('Пятница'), t('Суббота')];
const WD_SHORT = [t('Пн'), t('Вт'), t('Ср'), t('Чт'), t('Пт'), t('Сб'), t('Вс')];
const WD_SHORT_BY_DAY = [t('Вс'), t('Пн'), t('Вт'), t('Ср'), t('Чт'), t('Пт'), t('Сб')];
const MONTHS = [t('Январь'), t('Февраль'), t('Март'), t('Апрель'), t('Май'), t('Июнь'), t('Июль'), t('Август'), t('Сентябрь'), t('Октябрь'), t('Ноябрь'), t('Декабрь')];
const MONTHS_GEN = [t('января'), t('февраля'), t('марта'), t('апреля'), t('мая'), t('июня'), t('июля'), t('августа'), t('сентября'), t('октября'), t('ноября'), t('декабря')];
const MOODS = ['😄', '🙂', '😐', '😕', '😢', '😡', '🤩', '😴'];
const MOOD_NAMES: Record<string, string> = {
  '😄': t('Отлично'),
  '🙂': t('Хорошо'),
  '😐': t('Нормально'),
  '😕': t('Так себе'),
  '😢': t('Грустно'),
  '😡': t('Злость'),
  '🤩': t('Восторг'),
  '😴': t('Усталость'),
};

const emptyDay = (): PlannerDay => ({ journal: '', tasks: [] });

/** Понедельник недели, в которую входит дата */
function mondayOf(ymd: string): string {
  const d = fromYmd(ymd);
  const shift = (d.getDay() + 6) % 7;
  return addDaysYmd(ymd, -shift);
}

function longTitle(ymd: string): string {
  const d = fromYmd(ymd);
  const y = d.getFullYear() !== new Date().getFullYear() ? ` ${d.getFullYear()}` : '';
  if (more) return fmtDate(d, { weekday: 'long', day: 'numeric', month: 'long', ...(y ? { year: 'numeric' } : {}) });
  // по-казахски год — перед числом: «Жұма, 2025 ж. 27 қараша»
  return t('{weekday}, {day} {month}', { weekday: WEEKDAYS[d.getDay()], day: isKk && y ? `${d.getFullYear()} ж. ${d.getDate()}` : d.getDate(), month: MONTHS_GEN[d.getMonth()] }) + (isKk ? '' : isEs && y ? ` de${y}` : y);
}

function relativeLabel(ymd: string, today: string): string {
  if (ymd === today) return t('Сегодня');
  if (ymd === addDaysYmd(today, 1)) return t('Завтра');
  if (ymd === addDaysYmd(today, -1)) return t('Вчера');
  const diff = Math.round((fromYmd(ymd).getTime() - fromYmd(today).getTime()) / 86400000);
  const n = Math.abs(diff);
  const word = tn(n, 'день', 'дня', 'дней');
  return diff > 0 ? t('Через {n} {days}', { n, days: word }) : t('{n} {days} назад', { n, days: word });
}

interface DayMarks {
  t?: boolean;
  j?: boolean;
  m?: boolean;
}

// ---------- Ежедневник ----------

export default function Planner() {
  const [data, setData] = useState<PlannerData | null>(null);
  const dataRef = useRef<PlannerData | null>(null);
  const [date, setDate] = useState(todayYmd);
  const [mapTasks, setMapTasks] = useState<MapTask[]>([]);
  const [calOpen, setCalOpen] = useState(false);
  /** окно «Привычки»: свои / библиотека */
  const [habitsOpen, setHabitsOpen] = useState<false | 'mine' | 'library'>(false);
  /** карточка привычки со статистикой */
  const [detailId, setDetailId] = useState<string | null>(null);
  /** редактор: привычка или новая */
  const [editing, setEditing] = useState<Habit | 'new' | null>(null);
  /** лист «Пауза…» для привычки */
  const [pauseId, setPauseId] = useState<string | null>(null);
  /** вопрос об удалении привычки с историей */
  const [askDel, setAskDel] = useState<Habit | null>(null);
  const tasksDataState = useTasks((s) => s.data);
  const today = useToday();
  // открыт «сегодняшний» день, а наступил новый — показать новый
  const prevToday = useRef(today);
  useEffect(() => {
    if (prevToday.current === today) return;
    setDate((d) => (d === prevToday.current ? today : d));
    prevToday.current = today;
  }, [today]);

  useEffect(() => {
    let alive = true;
    // задачи дня хранятся в общем списке задач — сначала он (перенос старых задач ежедневника)
    ensureTasks().then(() => loadPlanner()).then((p) => {
      if (!alive) return;
      const n: PlannerData = { days: p.days ?? {}, habits: p.habits ?? [] };
      dataRef.current = n;
      setData(n);
    });
    loadAllDocs()
      .then((docs) => alive && setMapTasks(collectMapTasks(docs)))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  // привычку отметили из уведомления — перечитать ежедневник
  useEffect(() => {
    const reload = () =>
      void loadPlanner().then((p) => {
        const n: PlannerData = { days: p.days ?? {}, habits: p.habits ?? [] };
        dataRef.current = n;
        setData(n);
      });
    window.addEventListener('sm-planner-changed', reload);
    return () => window.removeEventListener('sm-planner-changed', reload);
  }, []);

  const commit = useCallback((p: PlannerData) => {
    dataRef.current = p;
    setData(p);
    savePlanner(p)
      .then((saved) => {
        // в сохранённом могут быть дни и привычки с другого устройства — взять те, что здесь не трогали
        const cur = dataRef.current;
        if (!cur) return;
        const sig = (d: PlannerDay | undefined) => (d ? JSON.stringify({ ...d, updatedAt: 0 }) : '');
        let changed = false;
        const days = { ...cur.days };
        for (const [k, d] of Object.entries(saved.days)) {
          if (cur.days[k] === p.days[k] && sig(d) !== sig(cur.days[k])) {
            days[k] = d;
            changed = true;
          }
        }
        let habits = cur.habits;
        if (cur.habits === p.habits && JSON.stringify(saved.habits) !== JSON.stringify(cur.habits)) {
          habits = saved.habits;
          changed = true;
        }
        if (!changed) return;
        const n = { ...cur, days, habits };
        dataRef.current = n;
        setData(n);
      })
      .catch(() => toast(t('Не удалось сохранить ежедневник')));
  }, []);

  const updateDays = useCallback(
    (fn: (get: (ymd: string) => PlannerDay, put: (ymd: string, d: PlannerDay) => void) => void) => {
      const p = dataRef.current;
      if (!p) return;
      const days = { ...p.days };
      fn(
        (ymd) => ({ ...(days[ymd] ?? emptyDay()) }),
        (ymd, d) => {
          // пустой день не удаляем: отсутствие дня синхронизация не считает удалением
          days[ymd] = d;
        },
      );
      commit({ ...p, days });
    },
    [commit],
  );

  const updateDay = useCallback(
    (ymd: string, fn: (d: PlannerDay) => PlannerDay) => updateDays((get, put) => put(ymd, fn(get(ymd)))),
    [updateDays],
  );

  const saveJournal = useCallback((ymd: string, text: string) => updateDay(ymd, (d) => ({ ...d, journal: text })), [updateDay]);
  /** изменить список привычек на свежих данных (заморозка серии) */
  const updateHabits = useCallback(
    (fn: (list: Habit[]) => Habit[]) => {
      const p = dataRef.current;
      if (p) commit({ ...p, habits: fn(p.habits) });
    },
    [commit],
  );

  // отметки для календаря
  const marks = useMemo(() => {
    const m: Record<string, DayMarks> = {};
    if (data)
      for (const [k, d] of Object.entries(data.days)) {
        m[k] = { j: !!d.journal.trim() };
      }
    for (const t of mapTasks) if (t.task.due) (m[t.task.due] ??= {}).m = true;
    for (const t of tasksDataState?.tasks ?? []) if (t.date && !t.deleted && !t.wontDo) (m[t.date] ??= {}).t = true;
    return m;
  }, [data, mapTasks, tasksDataState]);

  if (!data) {
    return (
      <div className="page pl-page">
        <div className="page-header">
          <h1>{t('Ежедневник')}</h1>
        </div>
        <div className="page-body">
          <div className="empty">{t('Загрузка…')}</div>
        </div>
      </div>
    );
  }

  const day = data.days[date] ?? emptyDay();
  const tasks = (tasksDataState?.tasks ?? [])
    // события (№13) не входят в «Задачи дня»: их не отмечают
    .filter((t) => !t.deleted && !t.wontDo && !isEvent(t) && (t.date === date || (t.repeat && !t.done && occurrences(t, date, date).length > 0)))
    .sort((a, b) => compareTasks(a, b, 'date'));
  const doneCount = tasks.filter((t) => t.done).length;

  // ----- задачи дня (общий список задач с напоминаниями) -----
  const addDayTask = (raw: string) => {
    const p = parseTask(raw);
    if (!p.title.trim()) return;
    const list = p.list ? tasksDataState?.lists.find((l) => l.name.toLowerCase().startsWith(p.list!.toLowerCase())) : undefined;
    const t = addTask({
      title: p.title,
      date: p.dateImplicit || !p.date ? date : p.date,
      time: p.time,
      duration: p.duration,
      repeat: p.repeat,
      priority: p.priority ?? 0,
      tags: p.tags,
      listId: list?.id,
      ...(p.reminder !== undefined ? { reminders: [parsedReminder(p.reminder, !!p.time)] } : {}),
    });
    if (t?.reminders.length) void askNotifyIfNeeded();
  };

  // ----- задачи из карт -----
  // темы карт, у которых уже есть задача с напоминанием, показываются как задача — без дубля
  const linked = new Set((tasksDataState?.tasks ?? []).filter((t) => t.source && !t.deleted).map((t) => t.source!.topicId));
  const unlinked = mapTasks.filter((t) => !linked.has(t.topicId));
  const dueMaps = unlinked.filter((t) => t.task.due === date);
  const overdueMaps = date === today ? unlinked.filter((t) => t.task.due && t.task.due < today && t.task.status !== 'done') : [];
  const toggleMap = async (mt: MapTask) => {
    const done = mt.task.status !== 'done';
    const patch = done ? { status: 'done' as const, progress: 100 } : { status: 'todo' as const };
    setMapTasks((ts) => ts.map((x) => (x.docId === mt.docId && x.topicId === mt.topicId ? { ...x, task: { ...x.task, ...patch } } : x)));
    try {
      await updateMapTask(mt.docId, mt.topicId, patch);
    } catch {
      toast(t('Не удалось обновить задачу в карте'));
    }
  };

  // ----- привычки -----
  const habits = activeHabits(data.habits);
  /** привычки «бросить» — отдельная группа «Бросаю», в «X из Y» не входят */
  const quitHabits = activeQuitHabits(data.habits);
  const dueHabits = habits.filter((h) => dueOn(data.days, h, date));
  const dueIds = new Set(dueHabits.map((h) => h.id));
  const habitsDoneToday = dueHabits.filter((h) => doneOn(data.days, h, date)).length;

  /** нажатие на кружок: отметка или +1 (выполненный счётчик — −1) */
  const tapHabit = (h: Habit, delta?: -1) => {
    if (date > today) {
      toast(t('Отметить привычку заранее нельзя'));
      return;
    }
    const before = dataRef.current!;
    let nowDone = false;
    updateDay(date, (d) => {
      const on = doneOn({ [date]: d }, h, date);
      const next = isCounter(h) ? withCount(d, h, countOn(d, h) + (delta ?? (on ? -1 : 1))) : withDone(d, h, !on);
      nowDone = !on && doneOn({ [date]: next }, h, date);
      return next;
    });
    if (date === today) syncSoon(1500);
    // все привычки дня выполнены — маленький праздник
    const after = dataRef.current!;
    if (nowDone) {
      hapticSuccess();
      noteHabitDone(after.days, h, date);
    }
    const allNow = dueHabits.length > 0 && dueHabits.every((x) => doneOn(after.days, x, date));
    const allBefore = dueHabits.every((x) => doneOn(before.days, x, date));
    if (nowDone && allNow && !allBefore) toast(t('🎉 Все привычки на сегодня выполнены!'));
  };
  /** отметка дня из карточки привычки (тепловая карта) */
  const toggleHabitDay = (h: Habit, ymd: string) => {
    if (!canMarkDay(h, ymd, today)) return;
    updateDay(ymd, (d) => toggleHeatDay(d, h, ymd));
    if (ymd === today) syncSoon(1500);
  };
  const saveHabit = (h: Habit) => {
    const p = dataRef.current!;
    const exists = p.habits.some((x) => x.id === h.id);
    commit({ ...p, habits: exists ? p.habits.map((x) => (x.id === h.id ? h : x)) : [...p.habits, h] });
    if (reminderTimeOf(h) && !h.archived) void askNotifyIfNeeded();
    syncSoon(300);
  };
  const addPreset = (h: Habit) => {
    saveHabit(h);
    toast(t('{icon} «{name}» добавлена', { icon: h.icon ?? '', name: h.name }).trim());
  };
  const archiveHabit = (h: Habit, archived: boolean) => {
    saveHabit(cleanHabit({ ...h, archived }));
    toast(archived ? t('Привычка в архиве — история сохранена') : t('Привычка снова активна'));
    if (archived) setDetailId(null);
  };
  /** Удалить: привычку с историей — после вопроса с деревом последствий (как в разделе «Привычки»), без истории — сразу */
  const deleteHabit = (h: Habit) => {
    if (historyDays(dataRef.current!.days, h)) return setAskDel(h);
    removeHabit(h);
  };
  /** Удалить сразу — с «Вернуть» в течение нескольких секунд */
  const removeHabit = (h: Habit) => {
    const p = dataRef.current!;
    const orig = p.habits.find((x) => x.id === h.id);
    if (!orig) return;
    const touched: Record<string, PlannerDay> = {};
    const days = { ...p.days };
    for (const [k, d] of Object.entries(p.days)) {
      if (!d.habits?.includes(h.id) && !d.skipped?.includes(h.id) && !d.slips?.includes(h.id) && d.habitCounts?.[h.id] == null) continue;
      touched[k] = d;
      days[k] = withoutHabit(d, h.id);
    }
    // отметка об удалении остаётся в списке — чтобы привычка не вернулась при синхронизации с другого устройства
    const tomb: Habit = { id: h.id, name: h.name, color: h.color, deleted: true, archived: true, updatedAt: Date.now() };
    commit({ habits: p.habits.map((x) => (x.id === h.id ? tomb : x)), days });
    setDetailId(null);
    setEditing(null);
    syncSoon(300);
    toast(t('«{name}» удалена', { name: h.name }), {
      label: t('Вернуть'),
      run: () => {
        const c = dataRef.current;
        if (!c) return;
        const next = { ...c.days };
        for (const [k, old] of Object.entries(touched)) {
          const cur: PlannerDay = { ...(next[k] ?? { journal: '', tasks: [] }) };
          if (old.habits?.includes(h.id)) cur.habits = [...new Set([...(cur.habits ?? []), h.id])];
          if (old.skipped?.includes(h.id)) cur.skipped = [...new Set([...(cur.skipped ?? []), h.id])];
          if (old.slips?.includes(h.id)) cur.slips = [...new Set([...(cur.slips ?? []), h.id])];
          const n = old.habitCounts?.[h.id];
          if (n != null) cur.habitCounts = { ...cur.habitCounts, [h.id]: n };
          next[k] = cur;
        }
        // свежая отметка времени — восстановленная привычка побеждает удаление и на других устройствах
        commit({ ...c, habits: c.habits.map((x) => (x.id === h.id ? { ...orig, updatedAt: Date.now() } : x)), days: next });
        syncSoon(300);
      },
    });
  };
  const detail = detailId ? data.habits.find((h) => h.id === detailId && !h.deleted) : undefined;
  const freeze = freezeHandlers(() => ({ updateHabits, updateDay, today }));
  const pauseHabit = pauseId ? data.habits.find((h) => h.id === pauseId && !h.deleted) : undefined;

  const pick = (ymd: string) => {
    setDate(ymd);
    setCalOpen(false);
  };

  return (
    <div className="page pl-page">
      <div className="page-header">
        <h1>{t('Ежедневник')}</h1>
        <div className="grow" />
        <div className="row">
          <button className="btn btn-sm pl-mobile-only" onClick={() => setCalOpen(true)}>
            <CalendarDays size={16} /> {t('Календарь')}
          </button>
          <button className="btn btn-sm" disabled={date === today} onClick={() => setDate(today)}>
            {t('Сегодня')}
          </button>
        </div>
      </div>

      <div className="page-body pl-body">
        <div className="pl-layout">
          <aside className="pl-side">
            <div className="card pl-cal-card">
              <MonthCalendar selected={date} today={today} marks={marks} onPick={pick} />
            </div>
            <CalendarLegend />
          </aside>

          <main className="pl-main">
            <WeekStrip selected={date} today={today} marks={marks} onPick={pick} />

            <div className="pl-day-head">
              <button className="icon-btn pl-nav" onClick={() => setDate(addDaysYmd(date, -1))} aria-label={t('Предыдущий день')}>
                <ChevronLeft />
              </button>
              <div className="grow pl-day-title">
                <div className={`pl-day-rel${date === today ? ' is-today' : ''}`}>{relativeLabel(date, today)}</div>
                <h2>{longTitle(date)}</h2>
              </div>
              {day.mood && (
                <span className="pl-day-mood" title={MOOD_NAMES[day.mood]}>
                  {day.mood}
                </span>
              )}
              <button className="icon-btn pl-nav" onClick={() => setDate(addDaysYmd(date, 1))} aria-label={t('Следующий день')}>
                <ChevronRight />
              </button>
            </div>

            <div className="pl-sections">
              <div className="pl-col">
                {/* a) Задачи дня */}
                <section className="card pl-section">
                  <header className="pl-sec-head">
                    <ListChecks size={18} className="pl-sec-icon" />
                    <h3>{t('Задачи дня')}</h3>
                    <div className="grow" />
                    {tasks.length > 0 && (
                      <span className="pl-sec-meta">
                        {t('{done} из {total}', { done: doneCount, total: tasks.length })}
                      </span>
                    )}
                  </header>
                  {tasks.length > 0 && (
                    <div className={`pl-progress${doneCount === tasks.length ? ' is-full' : ''}`}>
                      <span style={{ width: `${(doneCount / tasks.length) * 100}%` }} />
                    </div>
                  )}
                  <div className="pl-tasks">
                    {tasks.map((t) => (
                      <TaskRow key={t.id} task={t} occurrence={date} list={tasksDataState?.lists.find((l) => l.id === t.listId)} timeOnly tagColors={tasksDataState?.tagColors} />
                    ))}
                  </div>
                  <AddTaskInput key={date} onAdd={addDayTask} />
                </section>

                {/* b) Из карт — только если есть задачи на этот день */}
                {dueMaps.length + overdueMaps.length > 0 && (
                  <section className="card pl-section">
                    <header className="pl-sec-head">
                      <Network size={18} className="pl-sec-icon" />
                      <h3>{t('Из карт')}</h3>
                      <div className="grow" />
                      <span className="pl-sec-meta">{dueMaps.length + overdueMaps.length}</span>
                    </header>
                    <div className="pl-tasks">
                      {overdueMaps.map((t) => (
                        <MapTaskRow key={`o-${t.docId}-${t.topicId}`} task={t} overdue onToggle={() => toggleMap(t)} />
                      ))}
                      {dueMaps.map((t) => (
                        <MapTaskRow key={`${t.docId}-${t.topicId}`} task={t} onToggle={() => toggleMap(t)} />
                      ))}
                    </div>
                  </section>
                )}
              </div>

              <div className="pl-col">
                {/* c) Настроение */}
                <section className="card pl-section">
                  <header className="pl-sec-head">
                    <Smile size={18} className="pl-sec-icon" />
                    <h3>{t('Настроение')}</h3>
                    <div className="grow" />
                    {day.mood && <span className="pl-sec-meta">{MOOD_NAMES[day.mood] ?? ''}</span>}
                  </header>
                  <div className="pl-moods">
                    {MOODS.map((m) => (
                      <button
                        key={m}
                        className={`pl-mood${day.mood === m ? ' active' : ''}`}
                        title={MOOD_NAMES[m]}
                        aria-pressed={day.mood === m}
                        onClick={() => updateDay(date, (d) => ({ ...d, mood: d.mood === m ? undefined : m }))}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                </section>

                {/* d) Привычки */}
                <section className="card pl-section">
                  <header className="pl-sec-head">
                    <Flame size={18} className="pl-sec-icon" />
                    <h3>{t('Привычки')}</h3>
                    <div className="grow" />
                    {dueHabits.length > 0 && (
                      <span className="pl-sec-meta">
                        {t('{done} из {total}', { done: habitsDoneToday, total: dueHabits.length })}
                      </span>
                    )}
                    <button className="icon-btn pl-sec-btn" onClick={() => setHabitsOpen('library')} title={t('Библиотека привычек')}>
                      <Sparkles />
                    </button>
                    <button className="icon-btn pl-sec-btn" onClick={() => setHabitsOpen('mine')} title={t('Мои привычки')}>
                      <Settings2 />
                    </button>
                  </header>
                  {habits.length === 0 && quitHabits.length === 0 ? (
                    <div className="pl-habit-empty">
                      <div className="small muted">{t('Полезные привычки — по шагу каждый день. Отмечайте и следите за сериями.')}</div>
                      <div className="row">
                        <button className="btn btn-sm btn-primary" onClick={() => setEditing('new')}>
                          <Plus size={15} /> {t('Своя привычка')}
                        </button>
                        <button className="btn btn-sm" onClick={() => setHabitsOpen('library')}>
                          <Sparkles size={15} /> {t('Из библиотеки')}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      {dueHabits.length > 0 && (
                        <div className={`pl-progress${habitsDoneToday === dueHabits.length ? ' is-full' : ''}`}>
                          <span style={{ width: `${(habitsDoneToday / dueHabits.length) * 100}%` }} />
                        </div>
                      )}
                      <HabitsToday
                        habits={habits}
                        days={data.days}
                        date={date}
                        dueIds={dueIds}
                        quit={quitHabits}
                        today={today}
                        onSlip={(h) => void slipFlow(h, date, today, data.days[date], updateDay)}
                        onTap={(h) => tapHabit(h)}
                        onMinus={(h) => tapHabit(h, -1)}
                        onOpen={(h) => setDetailId(h.id)}
                      />
                    </>
                  )}
                </section>

                {/* e) Дневник */}
                <section className="card pl-section">
                  <header className="pl-sec-head">
                    <BookOpen size={18} className="pl-sec-icon" />
                    <h3>{t('Дневник')}</h3>
                  </header>
                  <Journal key={date} date={date} initial={day.journal} onSave={saveJournal} />
                </section>
              </div>
            </div>
          </main>
        </div>
      </div>

      {calOpen && (
        <Sheet
          title={t('Календарь')}
          width={420}
          className="pl-cal-sheet"
          onClose={() => setCalOpen(false)}
          secondary={date === today ? undefined : { label: t('Сегодня'), onClick: () => pick(today) }}
        >
          <MonthCalendar selected={date} today={today} marks={marks} onPick={pick} />
          <CalendarLegend />
        </Sheet>
      )}

      {habitsOpen && (
        <HabitsManager
          key={habitsOpen}
          habits={data.habits}
          initialTab={habitsOpen}
          onEdit={(h) => setDetailId(h.id)}
          onCreate={() => setEditing('new')}
          onAddPreset={addPreset}
          onRestore={(h) => archiveHabit(h, false)}
          onReorder={(changed) => {
            const p = dataRef.current;
            if (!p || !changed.length) return;
            const byId = new Map(changed.map((h) => [h.id, h]));
            commit({ ...p, habits: p.habits.map((h) => byId.get(h.id) ?? h) });
          }}
          onClose={() => setHabitsOpen(false)}
        />
      )}
      {detail && (
        <HabitDetail
          h={detail}
          days={data.days}
          today={today}
          onClose={() => setDetailId(null)}
          onEdit={() => setEditing(detail)}
          onArchive={(a) => archiveHabit(detail, a)}
          onDelete={() => deleteHabit(detail)}
          onToggleDay={(ymd) => toggleHabitDay(detail, ymd)}
          onSlipToday={() => void slipFlow(detail, today, today, data.days[today], updateDay)}
          freeze={{
            onSkip: (on) => freeze.skip(detail, today, on),
            onPause: () => setPauseId(detail.id),
            onResume: () => freeze.resume(detail),
          }}
        />
      )}
      {pauseHabit && (
        <FreezeSheet h={pauseHabit} days={data.days} date={today} today={today} initial="pause" handlers={freeze} onClose={() => setPauseId(null)} />
      )}
      {editing && (
        <HabitEditor
          key={editing === 'new' ? 'new' : editing.id}
          habit={editing === 'new' ? undefined : editing}
          colorIndex={data.habits.length}
          onSave={(h) => {
            saveHabit(h);
            setEditing(null);
            if (editing === 'new') toast(t('Привычка «{name}» добавлена', { name: h.name }));
          }}
          onDelete={editing === 'new' ? undefined : () => deleteHabit(editing)}
          onClose={() => setEditing(null)}
        />
      )}
      {askDel && (
        <HabitDeleteAsk
          h={askDel}
          days={data.days}
          today={today}
          onYes={() => removeHabit(askDel)}
          onArchive={() => {
            setEditing(null);
            archiveHabit(askDel, true);
          }}
          onClose={() => setAskDel(null)}
        />
      )}
    </div>
  );
}

// ---------- Календарь ----------

function MonthCalendar({
  selected,
  today,
  marks,
  onPick,
}: {
  selected: string;
  today: string;
  marks: Record<string, DayMarks>;
  onPick: (ymd: string) => void;
}) {
  const sel = fromYmd(selected);
  const [view, setView] = useState({ y: sel.getFullYear(), m: sel.getMonth() });
  useEffect(() => {
    const d = fromYmd(selected);
    setView({ y: d.getFullYear(), m: d.getMonth() });
  }, [selected]);

  const first = toYmd(new Date(view.y, view.m, 1));
  const start = mondayOf(first);
  const daysInMonth = new Date(view.y, view.m + 1, 0).getDate();
  const lead = (new Date(view.y, view.m, 1).getDay() + 6) % 7;
  const weeks = Math.ceil((lead + daysInMonth) / 7);
  const cells = Array.from({ length: weeks * 7 }, (_, i) => addDaysYmd(start, i));
  const shift = (n: number) => setView((v) => {
    const d = new Date(v.y, v.m + n, 1);
    return { y: d.getFullYear(), m: d.getMonth() };
  });

  return (
    <div className="pl-cal">
      <div className="pl-cal-head">
        <button className="icon-btn" onClick={() => shift(-1)} aria-label={t('Предыдущий месяц')}>
          <ChevronLeft />
        </button>
        <div className="grow pl-cal-title">
          {yearFirst(view.y) ? <><span className="faint">{yearFirst(view.y)}</span>{MONTHS[view.m]}</> : <>{MONTHS[view.m]} <span className="faint">{view.y}</span></>}
        </div>
        <button className="icon-btn" onClick={() => shift(1)} aria-label={t('Следующий месяц')}>
          <ChevronRight />
        </button>
      </div>
      <div className="pl-cal-grid">
        {WD_SHORT.map((w, i) => (
          <div key={w} className={`pl-cal-wd${i >= 5 ? ' we' : ''}`}>
            {w}
          </div>
        ))}
        {cells.map((ymd) => {
          const d = fromYmd(ymd);
          const out = d.getMonth() !== view.m;
          const mk = marks[ymd];
          return (
            <button
              key={ymd}
              className={`pl-cal-day${out ? ' out' : ''}${ymd === today ? ' today' : ''}${ymd === selected ? ' sel' : ''}`}
              onClick={() => onPick(ymd)}
            >
              <span className="pl-cal-num">{d.getDate()}</span>
              <span className="pl-dots">
                {mk?.t && <i className="pl-dot-t" />}
                {mk?.j && <i className="pl-dot-j" />}
                {mk?.m && <i className="pl-dot-m" />}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function CalendarLegend() {
  return (
    <div className="pl-legend tiny muted">
      <span>
        <i className="pl-dot-t" /> {t('Задачи')}
      </span>
      <span>
        <i className="pl-dot-j" /> {t('Дневник')}
      </span>
      <span>
        <i className="pl-dot-m" /> {t('Сроки в картах')}
      </span>
    </div>
  );
}

function WeekStrip({
  selected,
  today,
  marks,
  onPick,
}: {
  selected: string;
  today: string;
  marks: Record<string, DayMarks>;
  onPick: (ymd: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const start = addDaysYmd(mondayOf(selected), -14);
  const days = Array.from({ length: 35 }, (_, i) => addDaysYmd(start, i));
  const firstScroll = useRef(true);
  useEffect(() => {
    const strip = ref.current;
    const el = strip?.querySelector<HTMLElement>('.pl-week-day.sel');
    if (!strip || !el) return;
    const sr = strip.getBoundingClientRect();
    const er = el.getBoundingClientRect();
    const left = strip.scrollLeft + (er.left - sr.left) - strip.clientWidth / 2 + er.width / 2;
    strip.scrollTo({ left, behavior: firstScroll.current ? 'auto' : 'smooth' });
    firstScroll.current = false;
  }, [selected]);
  return (
    <div className="pl-week pl-mobile-only" ref={ref}>
      {days.map((ymd) => {
        const d = fromYmd(ymd);
        const mk = marks[ymd];
        const wd = d.getDay();
        return (
          <button
            key={ymd}
            className={`pl-week-day${ymd === selected ? ' sel' : ''}${ymd === today ? ' today' : ''}${wd === 0 || wd === 6 ? ' we' : ''}`}
            onClick={() => onPick(ymd)}
          >
            <span className="pl-week-wd">{WD_SHORT_BY_DAY[wd]}</span>
            <span className="pl-week-num">{d.getDate()}</span>
            <span className="pl-dots">
              {mk?.t && <i className="pl-dot-t" />}
              {mk?.j && <i className="pl-dot-j" />}
              {mk?.m && <i className="pl-dot-m" />}
            </span>
          </button>
        );
      })}
    </div>
  );
}

// ---------- Задачи ----------

function AddTaskInput({ onAdd }: { onAdd: (t: string) => void }) {
  const [text, setText] = useState('');
  const submit = () => {
    if (!text.trim()) return;
    onAdd(text);
    setText('');
  };
  return (
    <div className="pl-add">
      <Plus size={18} className="pl-add-icon" />
      <input
        className="pl-add-input"
        placeholder={t('Новая задача, напр. «Созвон в 9:30»')}
        value={text}
        enterKeyHint="done"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            submit();
          }
        }}
      />
      {text.trim() && (
        <button className="btn btn-primary btn-sm" onClick={submit}>
          {t('Добавить')}
        </button>
      )}
    </div>
  );
}

function MapTaskRow({ task, overdue, onToggle }: { task: MapTask; overdue?: boolean; onToggle: () => void }) {
  const done = task.task.status === 'done';
  const pc = task.task.priority ? PRIORITY_META[task.task.priority] : undefined;
  const d = task.task.due ? fromYmd(task.task.due) : null;
  return (
    <div className={`pl-task pl-map-task${done ? ' is-done' : ''}`}>
      <button className={`pl-check${done ? ' on' : ''}`} onClick={onToggle} aria-label={done ? t('Отметить невыполненной') : t('Отметить выполненной')}>
        {done && <Check size={14} strokeWidth={3} />}
      </button>
      {pc && <span className="pl-prio static" style={{ background: pc.color, borderColor: pc.color }} title={t('Приоритет: {level}', { level: pc.label })} />}
      <button className="pl-map-body" onClick={() => openDoc(task.docId, task.topicId)} title={t('Открыть в карте')}>
        <span className="pl-map-text">{task.text || t('Без названия')}</span>
        <span className="pl-map-src ellipsis">
          {overdue && d && (
            <span className="pl-overdue">
              <CircleAlert size={12} /> {t('Просрочено · {day} {month}', { day: d.getDate(), month: MONTHS_GEN[d.getMonth()] })}
            </span>
          )}
          <span className="ellipsis">
            {task.docTitle || t('Без названия')}
            {task.path.length > 0 && ` › ${task.path.slice(-2).join(' › ')}`}
          </span>
        </span>
      </button>
      <ExternalLink size={15} className="pl-map-open" />
    </div>
  );
}

// ---------- Дневник ----------

function Journal({ date, initial, onSave }: { date: string; initial: string; onSave: (ymd: string, text: string) => void }) {
  const [text, setText] = useState(initial);
  const ref = useRef<HTMLTextAreaElement>(null);
  const pending = useRef<{ timer: ReturnType<typeof setTimeout>; text: string } | null>(null);
  const saveRef = useRef(onSave);
  saveRef.current = onSave;

  const resize = () => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.max(120, el.scrollHeight)}px`;
  };
  useEffect(resize, [text]);

  useEffect(
    () => () => {
      // сохранить несохранённое при смене дня / уходе со страницы
      const p = pending.current;
      if (p) {
        clearTimeout(p.timer);
        saveRef.current(date, p.text);
      }
    },
    [date],
  );
  // приложение свернули или закрыли — сохранить сразу, не дожидаясь паузы в наборе
  useEffect(() => {
    const flush = () => {
      const p = pending.current;
      if (!p) return;
      clearTimeout(p.timer);
      pending.current = null;
      saveRef.current(date, p.text);
    };
    const vis = () => document.visibilityState === 'hidden' && flush();
    document.addEventListener('visibilitychange', vis);
    window.addEventListener('pagehide', flush);
    return () => {
      document.removeEventListener('visibilitychange', vis);
      window.removeEventListener('pagehide', flush);
    };
  }, [date]);

  const change = (v: string) => {
    setText(v);
    if (pending.current) clearTimeout(pending.current.timer);
    const timer = setTimeout(() => {
      pending.current = null;
      saveRef.current(date, v);
    }, 500);
    pending.current = { timer, text: v };
  };

  const insert = (r: Inserted) => {
    change(r.text);
    focusAt(ref.current, r.caret);
  };

  const words = countWords(text);
  return (
    <div className="pl-journal">
      <textarea
        ref={ref}
        className="pl-journal-text"
        placeholder={t('Как прошёл день? Мысли, идеи, благодарности…')}
        value={text}
        onChange={(e) => change(e.target.value)}
      />
      <PromptChips date={date} text={text} onInsert={insert} />
      {words > 0 && <div className="tiny faint pl-journal-count">{isEn || isEs || more ? `${nw(words, 'слово', 'слова', 'слов')}` : t('{n} сл.', { n: words })}</div>}
    </div>
  );
}
