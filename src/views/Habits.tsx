/**
 * Раздел «Привычки» — главный экран дня вместо Ежедневника:
 * крупные карточки привычек по частям дня, неделя с кольцами выполнения,
 * серии, и внизу «Как прошёл день» (настроение + дневник).
 * Данные — те же, что у Ежедневника (IDB 'planner').
 */
import { isEs, isKk, more, t, tn, nw } from '../i18n/index';
import { fmtDate } from '../i18n/dates';
import { countWords } from '../utils/words';
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, ReactNode, TouchEvent as ReactTouchEvent } from 'react';
import { CaretDown, Check, Clock, Fire, Minus, MoonStars, NotePencil, Pause, PencilSimpleLine, Plant, Play, Plus, Prohibit, Snowflake, SquaresFour, Sparkle, Sun, SunHorizon, Table, Trophy } from '@phosphor-icons/react';
import { CaretLeft, CaretRight } from '../ui/dirIcons';
import type { Icon } from '@phosphor-icons/react';
import { NEW_HABIT_EVENT } from '../ui/createActions';
import type { Habit, HabitPart, PlannerData, PlannerDay } from '../types';
import { loadPlanner, savePlanner } from '../store/db';
import { toast } from '../store/appStore';
import { askNotifyIfNeeded, syncSoon } from '../tasks/sync';
import { celebrate } from '../ui/celebrate';
import { addDaysYmd, fromYmd, todayYmd, toYmd } from '../utils/mapTasks';
import {
  activeHabits,
  activeQuitHabits,
  cleanHabit,
  countOn,
  currentStreak,
  dayParts,
  doneOn,
  dueInOrder,
  durationLabel,
  freqLabel,
  freqOf,
  frozenOn,
  existedOn,
  isCounter,
  isDueOn as isDue,
  mondayOf,
  timesOf,
  reminderTimeOf,
  streakText,
  targetOf,
  timeRangeLabel,
  weekCount,
  weekGoal,
  withCount,
  withDone,
  withHabitBack,
  withoutHabit,
  historyDays,
  touchedOn,
  unitText,
} from '../habits/model';
import type { Streak } from '../habits/model';
import { dropNewHabit, noteHabitDone, OPEN_HABIT_EVENT } from '../habits/store';
import { HABIT_LIBRARY, habitFromPreset } from '../habits/library';
import { saveHabitsTable } from '../habits/saveTable';
import { Button } from '../ui/kit/Button';
import { HabitDeleteAsk, HabitDetail, HabitEditor, HabitsList } from '../habits/ui';
import { NoteLine } from '../habits/sheetParts';
import { HabitNoteSheet } from '../habits/dayNoteUi';
import { dayNoteOf, withDayNote } from '../habits/dayNotes';
import { unfinished, worthStarting } from '../habits/routine';
import { openRoutine, useRun } from '../habits/routineStore';
import { FreezeSheet } from '../habits/freeze';
import { QuitCard } from '../habits/quitUi';
import { useMainCurrency } from '../habits/quitText';
import { slipFlow } from '../habits/quitActions';
import { canMarkDay, toggleHeatDay } from '../habits/quit';
import { freezeHandlers, freezeStatus, hasPauseAhead } from '../habits/freezeActions';
import { mergeHandlers, useLongPress, useSwipeActions } from '../ui/gestures';
import { SwipeBg } from '../ui/SwipeBg';
import { ListMotion } from '../ui/motion/ListMotion';
import { hapticSelect, hapticSuccess } from '../ui/haptics';
import { MOODS } from '../journal/moods';
import { PromptChips } from '../journal/PromptChips';
import { focusAt } from '../journal/focus';
import { factorsOf, withFactor } from '../journal/factors';
import { FactorChips, MoodLinkLine } from '../journal/MoodFactors';
import type { Inserted } from '../journal/prompts';
import { YearAgoLink } from '../journal/OnThisDay';
import { openYearPixels } from '../journal/openers';
import './habits-page.css';
import { SX } from '../ui/dir';
import { HABITS_NAV, type HabitsNav } from '../nav/catalog';
import { useSectionNav } from '../nav/store';
import { useWide } from '../nav/useWide';

type Days = PlannerData['days'];

// ---------- Константы ----------

const WEEKDAYS = [t('воскресенье'), t('понедельник'), t('вторник'), t('среда'), t('четверг'), t('пятница'), t('суббота')];
const WD_SHORT = [t('Вс'), t('Пн'), t('Вт'), t('Ср'), t('Чт'), t('Пт'), t('Сб')];
const MONTHS_GEN = [t('января'), t('февраля'), t('марта'), t('апреля'), t('мая'), t('июня'), t('июля'), t('августа'), t('сентября'), t('октября'), t('ноября'), t('декабря')];
const MONTHS_SHORT = [t('янв'), t('фев'), t('мар'), t('апр'), t('мая@@short'), t('июн'), t('июл'), t('авг'), t('сен'), t('окт'), t('ноя'), t('дек')];
const PART_ICONS: Record<HabitPart, Icon> = { morning: SunHorizon, day: Sun, evening: MoonStars, any: Clock };
/** быстрый старт в пустом разделе: названия из библиотеки привычек (сравниваются с ней — по-русски и в переводе) */
const QUICK = ['Пить воду', 'Зарядка', 'Чтение', 'Медитация', 'Прогулка', 'Лечь спать до 23:00'];

const emptyDay = (): PlannerDay => ({ journal: '', tasks: [] });

function dateLine(ymd: string): string {
  const d = fromYmd(ymd);
  const y = d.getFullYear() !== new Date().getFullYear() ? ` ${d.getFullYear()}` : '';
  if (more) return fmtDate(d, { weekday: 'long', day: 'numeric', month: 'long', ...(y ? { year: 'numeric' } : {}) });
  // по-казахски год — перед числом: «Жұма, 2025 ж. 27 қараша»
  return t('{weekday}, {day} {month}', { weekday: WEEKDAYS[d.getDay()], day: isKk && y ? `${d.getFullYear()} ж. ${d.getDate()}` : d.getDate(), month: MONTHS_GEN[d.getMonth()] }) + (isKk ? '' : isEs && y ? ` de${y}` : y);
}

function relLabel(ymd: string, today: string): string {
  if (ymd === today) return t('Сегодня');
  if (ymd === addDaysYmd(today, -1)) return t('Вчера');
  if (ymd === addDaysYmd(today, 1)) return t('Завтра');
  const n = Math.round((fromYmd(today).getTime() - fromYmd(ymd).getTime()) / 86400000);
  return n > 0 ? t('{n} {days} назад', { n, days: tn(n, 'день', 'дня', 'дней') }) : t('Через {n} {days}', { n: -n, days: tn(-n, 'день', 'дня', 'дней') });
}

function weekLabel(mon: string, today: string): string {
  const cur = mondayOf(today);
  if (mon === cur) return t('Эта неделя');
  if (mon === addDaysYmd(cur, -7)) return t('Прошлая неделя');
  const a = fromYmd(mon);
  const b = fromYmd(addDaysYmd(mon, 6));
  return a.getMonth() === b.getMonth()
    ? t('{from}–{to} {month}', { from: a.getDate(), to: b.getDate(), month: MONTHS_SHORT[b.getMonth()] })
    : t('{from} {fromMonth} – {to} {toMonth}', { from: a.getDate(), fromMonth: MONTHS_SHORT[a.getMonth()], to: b.getDate(), toMonth: MONTHS_SHORT[b.getMonth()] });
}

/** Заморожена в этот день (пропуск или пауза) — среди тех, что уже существовали */
const isFrozen = (days: Days, h: Habit, ymd: string) => existedOn(h, ymd) && !!frozenOn(days, h, ymd);

/** Выполнено / запланировано / заморожено за день */
function dayScore(days: Days, habits: Habit[], ymd: string): { done: number; due: number; frozen: number } {
  let done = 0;
  let due = 0;
  let frozen = 0;
  for (const h of habits) {
    if (isFrozen(days, h, ymd)) frozen++;
    if (!isDue(days, h, ymd)) continue;
    due++;
    if (doneOn(days, h, ymd)) done++;
  }
  return { done, due, frozen };
}

const haptic = () => hapticSelect();

// ---------- Данные: ежедневник из IDB ----------

/** своё событие об изменении — чтобы не перечитывать то, что только что записали сами */
let selfEvent = false;
function announce() {
  selfEvent = true;
  try {
    window.dispatchEvent(new Event('sm-planner-changed'));
  } finally {
    selfEvent = false;
  }
}

function usePlannerData() {
  const [data, setData] = useState<PlannerData | null>(null);
  const ref = useRef<PlannerData | null>(null);
  /** сколько сохранений ещё в пути; внешнее изменение в это время — перечитать после них */
  const pending = useRef(0);
  const reloadAfter = useRef(false);
  const loadRef = useRef<() => void>(() => undefined);

  const adopt = useCallback((p: PlannerData) => {
    ref.current = p;
    setData(p);
  }, []);

  useEffect(() => {
    let alive = true;
    const load = () =>
      void loadPlanner()
        .then((p) => {
          if (alive) adopt({ days: p.days ?? {}, habits: p.habits ?? [] });
        })
        .catch(() => alive && !ref.current && adopt({ days: {}, habits: [] }));
    loadRef.current = load;
    load();
    const onChange = () => {
      if (selfEvent) return;
      if (pending.current > 0) reloadAfter.current = true;
      else load();
    };
    window.addEventListener('sm-planner-changed', onChange);
    return () => {
      alive = false;
      window.removeEventListener('sm-planner-changed', onChange);
    };
  }, [adopt]);

  const commit = useCallback(
    (p: PlannerData) => {
      adopt(p);
      pending.current++;
      savePlanner(p)
        .then((saved) => {
          // в сохранённом могут быть дни и привычки с другого устройства — взять те, что здесь не трогали
          const cur = ref.current;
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
          if (changed) adopt({ ...cur, days, habits });
          // календарь, виджет, брифинг — пусть обновятся
          announce();
        })
        .catch(() => toast(t('Не удалось сохранить привычки')))
        .finally(() => {
          pending.current--;
          if (pending.current === 0 && reloadAfter.current) {
            reloadAfter.current = false;
            loadRef.current();
          }
        });
    },
    [adopt],
  );

  const updateDay = useCallback(
    (ymd: string, fn: (d: PlannerDay) => PlannerDay) => {
      const p = ref.current;
      if (!p) return;
      // пустой день не удаляем: отсутствие дня синхронизация не считает удалением
      commit({ ...p, days: { ...p.days, [ymd]: fn({ ...(p.days[ymd] ?? emptyDay()) }) } });
    },
    [commit],
  );

  /** изменить список привычек на свежих данных */
  const updateHabits = useCallback(
    (fn: (list: Habit[]) => Habit[]) => {
      const p = ref.current;
      if (p) commit({ ...p, habits: fn(p.habits) });
    },
    [commit],
  );

  return { data, ref, commit, updateDay, updateHabits };
}

/** Сегодняшняя дата, которая сама меняется после полуночи */
function useToday(): string {
  const [today, setToday] = useState(todayYmd);
  useEffect(() => {
    const check = () => setToday(todayYmd());
    const t = setInterval(check, 60_000);
    document.addEventListener('visibilitychange', check);
    window.addEventListener('focus', check);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('focus', check);
    };
  }, []);
  return today;
}

// ---------- Раздел ----------

export default function Habits() {
  const { data, ref, commit, updateDay, updateHabits } = usePlannerData();
  const today = useToday();
  /** выбранный день; null — всегда «сегодня» */
  const [picked, setPicked] = useState<string | null>(null);
  const date = picked ?? today;
  const list = useRef<HTMLElement>(null);
  /** показанная неделя; null — та, где выбранный день */
  const [weekPin, setWeekPin] = useState<string | null>(null);
  const weekStart = weekPin ?? mondayOf(date);
  const [weekDir, setWeekDir] = useState<'l' | 'r' | ''>('');
  /** «Не по плану»: null — само (раскрыто, когда по плану пусто: например, вчера для привычек, заведённых сегодня) */
  const [showOff, setShowOff] = useState<boolean | null>(null);
  const [tab, setTab] = useState<HabitsNav>('day');
  // на компьютере дневник и настроение — рядом с привычками, отдельная страница не нужна
  const page = useWide() && tab === 'journal' ? 'day' : tab;
  useSectionNav('habits', { tabs: HABITS_NAV, active: page, onSelect: setTab, action: { label: t('Новая привычка'), run: () => setEditing('new') } });
  const [detailId, setDetailId] = useState<string | null>(null);
  const [editing, setEditing] = useState<Habit | 'new' | null>(null);
  // «Создать → Привычка» из меню микрофона
  useEffect(() => {
    const onNew = () => setEditing('new');
    // «Здоровье» и поиск ведут сразу в карточку привычки
    const onOpen = (e: Event) => setDetailId((e as CustomEvent<string>).detail);
    window.addEventListener(NEW_HABIT_EVENT, onNew);
    window.addEventListener(OPEN_HABIT_EVENT, onOpen);
    return () => {
      window.removeEventListener(NEW_HABIT_EVENT, onNew);
      window.removeEventListener(OPEN_HABIT_EVENT, onOpen);
    };
  }, []);
  const [burst, setBurst] = useState<string | null>(null);
  /** лист заморозки: меню привычки или сразу «Пауза…» */
  const [sheet, setSheet] = useState<{ id: string; stage: 'menu' | 'pause' } | null>(null);
  /** окно записи к отметке: какая привычка и за какой день */
  const [noting, setNoting] = useState<{ id: string; ymd: string } | null>(null);
  const run = useRun();
  /** вопрос об удалении привычки с историей */
  const [askDel, setAskDel] = useState<Habit | null>(null);
  const burstTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(burstTimer.current), []);

  const habits = useMemo(() => activeHabits(data?.habits), [data]);
  /** «бросить»: отдельная группа «Бросаю»; в план дня, кольцо и «X из Y» не входят */
  const quitList = useMemo(() => activeQuitHabits(data?.habits), [data]);
  const cur = useMainCurrency(quitList.some((h) => !!h.quitCost));
  const days = useMemo(() => data?.days ?? {}, [data]);

  const pick = (ymd: string) => {
    setPicked(ymd === today ? null : ymd);
    setWeekPin(null);
  };
  const shiftWeek = (n: number) => {
    const next = addDaysYmd(weekStart, n * 7);
    if (next > mondayOf(today)) return;
    setWeekDir(n > 0 ? 'r' : 'l');
    setWeekPin(next === mondayOf(date) ? null : next);
  };

  // ----- сводка -----
  const due = useMemo(() => dueInOrder(days, habits, date), [habits, days, date]);
  const frozen = useMemo(() => habits.filter((h) => isFrozen(days, h, date)), [habits, days, date]);
  const off = useMemo(() => habits.filter((h) => !isDue(days, h, date) && !isFrozen(days, h, date)), [habits, days, date]);
  const doneCount = due.filter((h) => doneOn(days, h, date)).length;
  const bestNow = useMemo(() => {
    let best: { h: Habit; s: Streak } | null = null;
    for (const h of habits) {
      const s = currentStreak(days, h, today);
      if (s.n === 0) continue;
      // дни сравниваем с днями; недели — только если серий по дням нет
      const score = s.unit === 'week' ? s.n * 7 - 0.5 : s.n;
      const bScore = best ? (best.s.unit === 'week' ? best.s.n * 7 - 0.5 : best.s.n) : -1;
      if (score > bScore) best = { h, s };
    }
    return best;
  }, [habits, days, today]);
  const weekRate = useMemo(() => {
    let done = 0;
    let all = 0;
    const mon = mondayOf(today);
    for (let i = 0; i < 7; i++) {
      const d = addDaysYmd(mon, i);
      if (d > today) break;
      const s = dayScore(days, habits, d);
      done += s.done;
      all += s.due;
    }
    return all ? done / all : null;
  }, [habits, days, today]);

  // ----- действия -----
  const tap = (h: Habit, delta?: -1) => {
    if (date > today) {
      toast(t('Отметить привычку заранее нельзя'));
      return;
    }
    const before = ref.current;
    if (!before) return;
    let nowDone = false;
    updateDay(date, (d) => {
      const on = doneOn({ [date]: d }, h, date);
      const next = isCounter(h) ? withCount(d, h, countOn(d, h) + (delta ?? (on ? -1 : 1))) : withDone(d, h, !on);
      nowDone = !on && doneOn({ [date]: next }, h, date);
      return next;
    });
    if (date === today) syncSoon(1500);
    if (nowDone) {
      hapticSuccess();
      clearTimeout(burstTimer.current);
      setBurst(h.id);
      burstTimer.current = setTimeout(() => setBurst(null), 750);
      const after = ref.current!;
      noteHabitDone(after.days, h, date);
      const list = habits.filter((x) => isDue(after.days, x, date));
      const allNow = list.length > 0 && list.every((x) => doneOn(after.days, x, date));
      const allBefore = list.every((x) => doneOn(before.days, x, date));
      if (allNow && !allBefore) {
        toast(date === today ? t('🎉 Все привычки на сегодня выполнены!') : t('🎉 Все привычки за этот день выполнены'));
        celebrate();
      }
    }
  };
  /** отметка дня из карточки привычки (тепловая карта) */
  const toggleHabitDay = (h: Habit, ymd: string) => {
    if (!canMarkDay(h, ymd, today)) return;
    updateDay(ymd, (d) => toggleHeatDay(d, h, ymd));
    if (ymd === today) syncSoon(1500);
  };
  const saveHabit = (h: Habit) => {
    const p = ref.current;
    if (!p) return;
    const exists = p.habits.some((x) => x.id === h.id);
    commit({ ...p, habits: exists ? p.habits.map((x) => (x.id === h.id ? h : x)) : [...p.habits, h] });
    if (reminderTimeOf(h) && !h.archived) void askNotifyIfNeeded();
    syncSoon(300);
  };
  // ----- заморозка серии -----
  const freeze = freezeHandlers(() => ({ updateHabits, updateDay, today, feedback: haptic }));

  /** одна привычка с таймером */
  const startOne = (h: Habit) => {
    setDetailId(null);
    void openRoutine('one', h);
  };

  const addPreset = (h: Habit) => {
    saveHabit(h);
    toast(t('{icon} «{name}» добавлена', { icon: h.icon ?? '', name: h.name }).trim(), { label: t('Отменить'), run: () => void dropNewHabit(h.id) });
  };
  const archiveHabit = (h: Habit, archived: boolean) => {
    saveHabit(cleanHabit({ ...h, archived }));
    toast(archived ? t('Привычка в архиве — история сохранена') : t('Привычка снова активна'), {
      label: archived ? t('Вернуть') : t('Отменить'),
      run: () => {
        const cur = ref.current?.habits.find((x) => x.id === h.id && !x.deleted);
        if (cur) saveHabit(cleanHabit({ ...cur, archived: !archived }));
      },
    });
    if (archived) setDetailId(null);
  };
  /** Удалить: привычку с историей — после вопроса с деревом последствий, без истории — сразу (тост «Вернуть») */
  const deleteHabit = (h: Habit) => {
    const p = ref.current;
    if (!p) return;
    if (historyDays(p.days, h)) return setAskDel(h);
    setEditing(null);
    removeHabit(h);
  };

  /** Удалить сразу (свайп, меню) — с возможностью вернуть в течение нескольких секунд */
  const removeHabit = (h: Habit) => {
    const p = ref.current;
    const orig = p?.habits.find((x) => x.id === h.id);
    if (!p || !orig) return;
    const touched: Record<string, PlannerDay> = {};
    const nextDays = { ...p.days };
    for (const [k, d] of Object.entries(p.days)) {
      if (!touchedOn(d, h.id)) continue;
      touched[k] = d;
      nextDays[k] = withoutHabit(d, h.id);
    }
    const tomb: Habit = { id: h.id, name: h.name, color: h.color, deleted: true, archived: true, updatedAt: Date.now() };
    commit({ ...p, habits: p.habits.map((x) => (x.id === h.id ? tomb : x)), days: nextDays });
    if (detailId === h.id) setDetailId(null);
    haptic();
    syncSoon(300);
    toast(t('«{name}» удалена', { name: h.name }), {
      label: t('Вернуть'),
      run: () => {
        const c = ref.current;
        if (!c) return;
        const days = { ...c.days };
        for (const [k, old] of Object.entries(touched)) days[k] = withHabitBack(days[k] ?? emptyDay(), old, h.id);
        // свежая отметка времени — восстановленная привычка побеждает удаление и на других устройствах
        commit({ ...c, habits: c.habits.map((x) => (x.id === h.id ? { ...orig, updatedAt: Date.now() } : x)), days });
        syncSoon(300);
      },
    });
  };

  if (!data) {
    return (
      <div className="page hp-page">
        <div className="page-body hp-body">
          <div className="hp-wrap">
            <div className="hp-hero hp-skel" />
            <div className="hp-week hp-skel" />
            <div className="hp-card hp-skel" />
            <div className="hp-card hp-skel" />
          </div>
        </div>
      </div>
    );
  }

  const day = data.days[date] ?? emptyDay();
  const detail = detailId ? data.habits.find((h) => h.id === detailId && !h.deleted) : undefined;
  const notingHabit = noting ? data.habits.find((h) => h.id === noting.id && !h.deleted) : undefined;
  const sheetHabit = sheet ? data.habits.find((h) => h.id === sheet.id && !h.deleted) : undefined;
  const pausedNow = habits.filter((h) => hasPauseAhead(h, today));
  const groups = dayParts(days, due, date);
  const offOpen = showOff ?? (due.length === 0 && frozen.length === 0);
  const names = new Set([...habits, ...quitList].map((h) => h.name.toLowerCase()));
  // первый день: быстрый старт не пропадает после первой же привычки
  const starting = date === today && habits.length + quitList.length <= 3 && [...habits, ...quitList].every((h) => h.createdAt && toYmd(new Date(h.createdAt)) === today);
  const isToday = date === today;
  const future = date > today;
  // настроение и дневник нужны и тем, у кого нет ни одной привычки
  const dayCard = (
    <DayCard
      key={date}
      date={date}
      today={today}
      day={day}
      days={days}
      habits={data.habits}
      onMood={(m) => updateDay(date, (d) => ({ ...d, mood: d.mood === m ? undefined : m }))}
      onFactor={(id, on) => updateDay(date, (d) => withFactor(d, id, on))}
      onJournal={(ymd, text) => updateDay(ymd, (d) => ({ ...d, journal: text }))}
    />
  );
  const card = (h: Habit, isOff?: boolean) => (
    <HabitCard
      key={h.id}
      h={h}
      days={days}
      date={date}
      off={isOff}
      burst={burst === h.id}
      onTap={() => tap(h)}
      onMinus={() => tap(h, -1)}
      onOpen={() => setDetailId(h.id)}
      onMenu={() => setSheet({ id: h.id, stage: 'menu' })}
      onNote={() => setNoting({ id: h.id, ymd: date })}
      onDelete={() => deleteHabit(h)}
    />
  );

  return (
    <div className="page hp-page">
      {/* компактная стеклянная панель — появляется при прокрутке (src/ui/navbar.ts) */}
      <div className="page-header hp-navbar" aria-hidden="true">
        <h1>{t('Привычки')}</h1>
      </div>
      <div className="page-body hp-body">
        <div className="hp-wrap">
          {/* ----- шапка: заголовок и кнопки ----- */}
          <header className="hp-top">
            <h1 className="hp-title">{page === 'day' ? t('Привычки') : HABITS_NAV.find((x) => x.id === page)?.label}</h1>
            <div className="hp-hero-actions">
              <div className="segmented nav-dup">
                {HABITS_NAV.filter((x) => x.only !== 'phone').map((x) => (
                  <button key={x.id} className={page === x.id ? 'active' : ''} onClick={() => setTab(x.id)}>
                    {x.label}
                  </button>
                ))}
              </div>
              <button className="hp-round hp-round-accent nav-act" onClick={() => setEditing('new')} aria-label={t('Новая привычка')} title={t('Новая привычка')}>
                <Plus size={20} weight="bold" />
              </button>
            </div>
          </header>

          {page === 'mine' || page === 'library' ? (
            <section className="hp-manage hb-sheet">
              <HabitsList
                key={page}
                habits={data.habits}
                tab={page}
                onLibrary={() => setTab('library')}
                onEdit={(h) => setDetailId(h.id)}
                onAddPreset={addPreset}
                onRestore={(h) => archiveHabit(h, false)}
                onReorder={(changed) => {
                  const p = ref.current;
                  if (!p || !changed.length) return;
                  const byId = new Map(changed.map((h) => [h.id, h]));
                  commit({ ...p, habits: p.habits.map((h) => byId.get(h.id) ?? h) });
                }}
              />
              {page === 'mine' && data.habits.some((h) => !h.deleted) && (
                <div className="hp-table">
                  <Button kind="quiet" size="m" icon={<Table size={20} weight="duotone" />} onClick={() => void saveHabitsTable(data)}>
                    {t('Скачать таблицей (CSV)')}
                  </Button>
                </div>
              )}
            </section>
          ) : page === 'day' && habits.length === 0 && quitList.length === 0 ? (
            <>
              <EmptyState names={names} onLibrary={() => setTab('library')} onCreate={() => setEditing('new')} onQuick={addPreset} />
              <div className="hp-empty-day">{dayCard}</div>
            </>
          ) : (
            <>
              {/* ----- сводка дня и неделя — одна компактная карточка ----- */}
              {(habits.length > 0 || page === 'journal') && (
              <section className={`hp-sum${page === 'journal' ? ' is-week' : ''}${due.length > 0 && doneCount === due.length ? ' full' : ''}`}>
                {page === 'day' && (
                <div className="hp-sum-row">
                  <BigRing done={doneCount} total={due.length} size={58} />
                  <div className="hp-sum-text">
                    <div className="hp-sum-big">
                      {due.length === 0 ? (
                        frozen.length > 0 ? (
                          t('Пауза ❄️')
                        ) : (
                          t('Свободный день')
                        )
                      ) : (
                        <>
                          {isToday ? t('{done} из {total} сегодня', { done: doneCount, total: due.length }) : future ? t('{done} из {total} по плану', { done: doneCount, total: due.length }) : t('{done} из {total} за день', { done: doneCount, total: due.length })}
                        </>
                      )}
                      {!isToday && <span className="hp-sum-date"> · {relLabel(date, today).toLowerCase()}</span>}
                    </div>
                    <div className="hp-sum-chips">
                      {bestNow && (
                        <span className="hp-chip fire" title={t('Лучшая текущая серия: «{name}»', { name: bestNow.h.name })}>
                          <Fire size={14} weight="fill" />
                          <b>{streakText(bestNow.s)}</b>
                        </span>
                      )}
                      {weekRate !== null && (bestNow || weekRate > 0) && (
                        <span className="hp-chip" title={t('Выполнено за эту неделю')}>
                          <Trophy size={14} weight="duotone" />
                          <b>{Math.round(weekRate * 100)}%</b>
                          <span className="hp-chip-dim">{t('за неделю')}</span>
                        </span>
                      )}
                      {pausedNow.length > 0 && (
                        <button
                          className="hp-chip hp-chip-pause"
                          onClick={() => (pausedNow.length === 1 ? setSheet({ id: pausedNow[0].id, stage: 'menu' }) : freeze.resume('all'))}
                          title={pausedNow.length === 1 ? t('Пауза: возобновить или продлить') : t('Снять паузу со всех привычек')}
                        >
                          <Pause size={14} weight="fill" />
                          <b className="ellipsis">
                            {pausedNow.length === 1
                              ? pausedNow[0].name
                              : pausedNow.length === habits.length
                                ? t('Все на паузе')
                                : t('{n} на паузе', { n: pausedNow.length })}
                          </b>
                        </button>
                      )}
                      {!bestNow && !(weekRate !== null && weekRate > 0) && pausedNow.length === 0 && (
                        <span className="hp-sum-hint">
                          {due.length === 0 && frozen.length > 0 ? t('Серии заморожены — они не прервутся') : heroHint(doneCount, due.length, isToday, future)}
                        </span>
                      )}
                    </div>
                  </div>
                  {(date !== today || weekStart < mondayOf(today)) && (
                    <button className="hp-today-btn" onClick={() => pick(today)}>
                      {t('Сегодня')}
                    </button>
                  )}
                </div>
                )}
                <WeekStrip
                  weekStart={weekStart}
                  dir={weekDir}
                  date={date}
                  today={today}
                  score={(ymd) => dayScore(days, habits, ymd)}
                  onPick={pick}
                  onShift={shiftWeek}
                />
              </section>
              )}

              <div className="hp-layout">
                {page === 'day' && (
                <main className="hp-main" ref={list}>
                  <ListMotion root={list} scope={date} />
                  {future && <div className="hp-note">{t('Это будущий день — здесь видно, что запланировано. Отмечать можно в сам день.')}</div>}
                  {habits.length > 0 && due.length === 0 && frozen.length === 0 && (
                    <div className="hp-free">
                      <span className="hp-free-ic">
                        <Sun size={30} weight="duotone" />
                      </span>
                      <div>
                        <div className="hp-free-title">{t('На этот день привычек нет по плану')}</div>
                        <div className="hp-free-sub">{t('Можно отметить любую из списка ниже — это бонус к статистике.')}</div>
                      </div>
                    </div>
                  )}
                  {groups.map((g) => {
                    const PartIcon = PART_ICONS[g.id];
                    const done = g.list.filter((h) => doneOn(days, h, date)).length;
                    // «Начать»: пройти часть дня подряд, с таймером; начатое сегодня — «Продолжить»
                    const going = isToday && run?.part === g.id && unfinished(run, days, habits, today);
                    const start = going || (isToday && worthStarting(g.list.filter((h) => !doneOn(days, h, date))));
                    return (
                      <section key={g.id} className={`hp-group part-${g.id}`} data-lm="">
                        <div className="hp-group-head">
                          <span className="hp-part-ic">
                            <PartIcon size={22} weight="duotone" />
                          </span>
                          <h2>{g.label}</h2>
                          {start && (
                            <button className="hp-today-btn hp-go" onClick={() => void openRoutine(g.id)} aria-label={`${going ? t('Продолжить') : t('Начать@@habit')}: ${g.label}`} title={t('Привычки подряд, с таймером')}>
                              <Play size={14} weight="fill" /> {going ? t('Продолжить') : t('Начать@@habit')}
                            </button>
                          )}
                          <span className={`hp-count${done === g.list.length ? ' full' : ''}`}>
                            {done === g.list.length && <Check size={14} weight="bold" />}
                            {done}/{g.list.length}
                          </span>
                        </div>
                        <div className="hp-list" data-lm="">
                          {g.list.map((h) => card(h))}
                        </div>
                      </section>
                    );
                  })}
                  {quitList.length > 0 && (
                    <section className="hp-group hq-group" data-lm="">
                      <div className="hp-group-head">
                        <span className="hp-part-ic">
                          <Prohibit size={22} weight="duotone" />
                        </span>
                        <h2>{t('Бросаю')}</h2>
                        <span className="hp-count">{quitList.length}</span>
                      </div>
                      <div className="hp-list" data-lm="">
                        {quitList.map((h) => (
                          <QuitCard key={h.id} h={h} days={days} date={date} today={today} cur={cur} onSlip={() => void slipFlow(h, date, today, days[date], updateDay)} onNote={() => setNoting({ id: h.id, ymd: date })} onOpen={() => setDetailId(h.id)} />
                        ))}
                      </div>
                    </section>
                  )}
                  {frozen.length > 0 && (
                    <section className="hp-group hp-frozen" data-lm="">
                      <div className="hp-group-head">
                        <span className="hp-part-ic">
                          <Snowflake size={22} weight="duotone" />
                        </span>
                        <h2>{t('Пауза и пропуски')}</h2>
                        <span className="hp-count">{frozen.length}</span>
                      </div>
                      <div className="hp-list" data-lm="">
                        {frozen.map((h) => card(h, true))}
                      </div>
                    </section>
                  )}
                  {off.length > 0 && (
                    <section className="hp-group hp-off">
                      <button className={`hp-off-toggle${offOpen ? ' open' : ''}`} onClick={() => setShowOff(!offOpen)} aria-expanded={offOpen}>
                        <CaretDown size={20} weight="bold" className="hp-off-caret" />
                        <span className="grow">{isToday ? t('Не по плану сегодня') : t('Не по плану в этот день')}</span>
                        <span className="hp-count">{off.length}</span>
                      </button>
                      {offOpen && <div className="hp-list">{off.map((h) => card(h, true))}</div>}
                    </section>
                  )}
                  {starting && <QuickStart title={t('Добавить ещё')} names={names} hideAdded onQuick={addPreset} />}
                </main>
                )}

                <aside className={`hp-aside${page === 'day' ? ' is-side' : ''}`}>{dayCard}</aside>
              </div>
            </>
          )}
        </div>
      </div>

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
          onNote={(ymd) => setNoting({ id: detail.id, ymd })}
          onTimer={detail.duration ? () => startOne(detail) : undefined}
          onSlipToday={() => void slipFlow(detail, today, today, data.days[today], updateDay)}
          freeze={{
            onSkip: (on) => freeze.skip(detail, today, on),
            onPause: () => setSheet({ id: detail.id, stage: 'pause' }),
            onResume: () => freeze.resume(detail),
          }}
        />
      )}
      {sheet && sheetHabit && (
        <FreezeSheet
          key={`${sheet.id}|${sheet.stage}`}
          h={sheetHabit}
          days={data.days}
          date={detail ? today : date}
          today={today}
          initial={sheet.stage}
          handlers={freeze}
          onOpen={detail ? undefined : () => setDetailId(sheetHabit.id)}
          onNote={date <= today ? () => setNoting({ id: sheetHabit.id, ymd: detail ? today : date }) : undefined}
          onTimer={sheetHabit.duration && date === today && !doneOn(days, sheetHabit, today) ? () => startOne(sheetHabit) : undefined}
          onDelete={detail ? undefined : () => deleteHabit(sheetHabit)}
          onDone={() => {
            const ymd = detail ? today : date;
            updateDay(ymd, (d) => withDone(d, sheetHabit, true));
            if (ymd === today) syncSoon(1500);
          }}
          onClose={() => setSheet(null)}
        />
      )}
      {noting && notingHabit && (
        <HabitNoteSheet
          key={`${noting.id}|${noting.ymd}`}
          h={notingHabit}
          ymd={noting.ymd}
          today={today}
          value={dayNoteOf(data.days[noting.ymd], noting.id)}
          onSave={(text) => updateDay(noting.ymd, (d) => withDayNote(d, noting.id, text))}
          onClose={() => setNoting(null)}
        />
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
          onYes={() => {
            setEditing(null);
            removeHabit(askDel);
          }}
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

function heroHint(done: number, total: number, isToday: boolean, future: boolean): string {
  if (total === 0) return t('По плану ничего нет — отдыхайте или отметьте что-то сверх плана');
  if (future) return t('Запланировано на этот день');
  const left = total - done;
  if (left === 0) return isToday ? t('Всё выполнено — отличный день! 🎉') : t('Всё выполнено 🎉');
  if (done === 0) return isToday ? t('Начните с самой простой привычки') : t('Не отмечено {n} {habits}', { n: total, habits: tn(total, 'привычка', 'привычки', 'привычек') });
  return isToday ? t('Осталось {n} {habits} — вы справитесь', { n: left, habits: tn(left, 'привычка', 'привычки', 'привычек') }) : t('Осталось {n} {habits}', { n: left, habits: tn(left, 'привычка', 'привычки', 'привычек') });
}

// ---------- Кольца ----------

function Ring({ size, stroke, value, className, children }: { size: number; stroke: number; value: number; className?: string; children?: ReactNode }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(1, value));
  return (
    <span className={`hp-ring ${className ?? ''}`} style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden>
        <circle className="hp-ring-track" cx={size / 2} cy={size / 2} r={r} strokeWidth={stroke} fill="none" />
        {v > 0 && (
          <circle
            className="hp-ring-bar"
            cx={size / 2}
            cy={size / 2}
            r={r}
            strokeWidth={stroke}
            fill="none"
            strokeLinecap="round"
            strokeDasharray={c}
            strokeDashoffset={c * (1 - v)}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
          />
        )}
      </svg>
      {children != null && <span className="hp-ring-in">{children}</span>}
    </span>
  );
}

function BigRing({ done, total, size = 96 }: { done: number; total: number; size?: number }) {
  const gid = `hpg${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const stroke = Math.max(6, Math.round(size / 9.6));
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = total ? done / total : 0;
  const full = total > 0 && done === total;
  return (
    <span className={`hp-big-ring${full ? ' full' : ''}`} style={{ width: size, height: size }} role="img" aria-label={t('Выполнено {done} из {total}', { done, total })}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden>
        <defs>
          <linearGradient id={gid} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" className="hp-g1" />
            <stop offset="100%" className="hp-g2" />
          </linearGradient>
        </defs>
        <circle className="hp-ring-track" cx={size / 2} cy={size / 2} r={r} strokeWidth={stroke} fill="none" />
        {v > 0 && (
          <circle
            className="hp-ring-bar"
            cx={size / 2}
            cy={size / 2}
            r={r}
            strokeWidth={stroke}
            fill="none"
            stroke={`url(#${gid})`}
            strokeLinecap="round"
            strokeDasharray={c}
            strokeDashoffset={c * (1 - v)}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
          />
        )}
      </svg>
      <span className="hp-big-ring-in">
        {full ? (
          <Check size={Math.round(size * 0.42)} weight="bold" />
        ) : (
          <>
            <b>{done}</b>
            <small>/{total}</small>
          </>
        )}
      </span>
    </span>
  );
}

// ---------- Неделя ----------

function WeekStrip({
  weekStart,
  dir,
  date,
  today,
  score,
  onPick,
  onShift,
}: {
  weekStart: string;
  dir: 'l' | 'r' | '';
  date: string;
  today: string;
  score: (ymd: string) => { done: number; due: number; frozen: number };
  onPick: (ymd: string) => void;
  onShift: (n: number) => void;
}) {
  const touch = useRef<{ x: number; y: number } | null>(null);
  const atCurrent = weekStart >= mondayOf(today);
  const onStart = (e: ReactTouchEvent) => {
    const t = e.touches[0];
    touch.current = { x: t.clientX, y: t.clientY };
  };
  const onEnd = (e: ReactTouchEvent) => {
    const s = touch.current;
    touch.current = null;
    if (!s) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - s.x;
    const dy = t.clientY - s.y;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.4) onShift(SX * dx > 0 ? -1 : 1);
  };
  return (
    <div className="hp-week" aria-label={t('Неделя')}>
      {!atCurrent && <div className="hp-week-title">{weekLabel(weekStart, today)}</div>}
      <div className="hp-week-row">
        <button className="hp-week-nav" onClick={() => onShift(-1)} aria-label={t('Предыдущая неделя')}>
          <CaretLeft size={16} weight="bold" />
        </button>
      <div key={weekStart} className={`hp-week-days${dir ? ` slide-${dir}` : ''}`} onTouchStart={onStart} onTouchEnd={onEnd}>
        {Array.from({ length: 7 }, (_, i) => {
          const ymd = addDaysYmd(weekStart, i);
          const d = fromYmd(ymd);
          const fut = ymd > today;
          const s = score(ymd);
          const v = s.due ? s.done / s.due : 0;
          const full = !fut && s.due > 0 && s.done === s.due;
          // все привычки дня заморожены — кольцо «ледяное»
          const iced = s.due === 0 && s.frozen > 0;
          return (
            <button
              key={ymd}
              className={`hp-day${ymd === date ? ' sel' : ''}${ymd === today ? ' today' : ''}${fut ? ' future' : ''}${full ? ' full' : ''}${iced ? ' iced' : ''}`}
              onClick={() => onPick(ymd)}
              aria-pressed={ymd === date}
              aria-label={`${dateLine(ymd)}${s.due && !fut ? t(': {done} из {total}', { done: s.done, total: s.due }) : ''}${iced ? t(' — пауза') : s.frozen ? t(' (на паузе: {n})', { n: s.frozen }) : ''}`}
            >
              <span className="hp-day-wd">{WD_SHORT[d.getDay()]}</span>
              <Ring size={36} stroke={3.5} value={fut ? 0 : v} className="hp-day-ring">
                {full ? <Check size={15} weight="bold" /> : d.getDate()}
              </Ring>
              {s.frozen > 0 && (
                <span className="hp-day-ice" aria-hidden>
                  <Snowflake size={11} weight="bold" />
                </span>
              )}
            </button>
          );
        })}
      </div>
        <button className="hp-week-nav" onClick={() => onShift(1)} disabled={atCurrent} aria-label={t('Следующая неделя')}>
          <CaretRight size={16} weight="bold" />
        </button>
      </div>
    </div>
  );
}

// ---------- Карточка привычки ----------

function HabitCard({
  h,
  days,
  date,
  off,
  burst,
  onTap,
  onMinus,
  onOpen,
  onMenu,
  onNote,
  onDelete,
}: {
  h: Habit;
  days: Days;
  date: string;
  off?: boolean;
  burst?: boolean;
  onTap: () => void;
  onMinus: () => void;
  onOpen: () => void;
  /** долгое нажатие / правая кнопка: пропуск, пауза, удаление */
  onMenu: () => void;
  /** запись к отметке: «3 × 15, 40 кг» */
  onNote: () => void;
  /** свайп влево — «Удалить» */
  onDelete: () => void;
}) {
  const press = useLongPress(onMenu);
  const on0 = doneOn(days, h, date);
  // свайп вправо — отметить (как «Выполнить» у задач); уже отмеченную и замороженную — не трогаем
  const swipe = useSwipeActions({ onDelete, onRight: on0 || frozenOn(days, h, date) ? undefined : onTap });
  const g = mergeHandlers(press, swipe.bind);
  const ice = freezeStatus(days, h, date);
  const fz = frozenOn(days, h, date);
  const on = on0;
  const note = dayNoteOf(days[date], h.id);
  const target = targetOf(h);
  const count = countOn(days[date], h);
  const counter = target > 1;
  const streak = currentStreak(days, h, date);
  const f = freqOf(h);
  const slots = timesOf(h);
  const time = slots.length ? (h.duration ? durationLabel(h.duration) : '') : timeRangeLabel(h) || (h.duration ? durationLabel(h.duration) : '');
  const freq = f === 'weekly' ? t('{done} из {goal} за неделю', { done: weekCount(days, h, date), goal: weekGoal(days, h, date) }) : f === 'weekdays' ? freqLabel(h) : '';
  return (
    <div ref={swipe.wrap} className={`hp-swipe ${swipe.wrapClass}`} data-flip={h.id}>
      <SwipeBg dx={swipe.dx} armed={swipe.armed} onDelete={swipe.confirmDelete} rightLabel={counter && !slots.length ? '+1' : t('Отметить')} deleteLabel={t('Удалить')} />
    <div
      className={`hp-card sw-row${on ? ' on' : ''}${off ? ' off' : ''}${fz ? ` frozen ${fz}` : ''}${burst ? ' burst' : ''}`}
      style={{ '--hc': h.color, ...swipe.style } as CSSProperties}
      {...g}
    >
      <button className="hp-card-main" onClick={onOpen} aria-label={t('{name}: статистика и настройки', { name: h.name })}>
        <span className="hp-tile" aria-hidden>
          {h.icon ?? '🔥'}
        </span>
        <span className="hp-card-body">
          <span className="hp-name">{h.name}</span>
          <span className="hp-meta">
            {slots.length > 0 && (
              <span className="hp-slots" aria-label={t('Отмечено {done} из {total}', { done: Math.min(count, slots.length), total: slots.length })}>
                {slots.map((tm, i) => (
                  <span key={i} className={`hp-slot${count > i ? ' on' : ''}`}>
                    {count > i ? <Check size={12} weight="bold" /> : <Clock size={12} weight="bold" />}
                    {tm}
                  </span>
                ))}
              </span>
            )}
            {counter && !slots.length && (
              <span className="hp-meta-count">
                {`${count} / ${target} ${unitText(h)}`.trim()}
              </span>
            )}
            {time && (
              <span className="hp-meta-item">
                <Clock size={15} weight="duotone" />
                {time}
              </span>
            )}
            {ice && (
              <span className="hp-meta-ice">
                {fz === 'skip' ? <Snowflake size={15} weight="bold" /> : <Pause size={15} weight="fill" />}
                {ice}
              </span>
            )}
            {!ice && freq && <span className="hp-meta-item">{freq}</span>}
            {!ice && !counter && !time && !freq && <span className="hp-meta-item">{t('Каждый день')}</span>}
            {streak.n > 0 && (
              <span className="hp-streak" title={t('Серия: {streak}', { streak: streakText(streak) })}>
                <Fire size={15} weight="fill" />
                {streak.n}
                {streak.unit === 'week' ? t(' нед') : ''}
              </span>
            )}
          </span>
          {note ? (
            <span className="hp-written">
              <PencilSimpleLine size={14} aria-hidden="true" />
              <span>{note}</span>
            </span>
          ) : (
            <NoteLine note={h.note} />
          )}
        </span>
      </button>
      {on && (
        <button className="hp-write" onClick={onNote} aria-label={note ? t('{name}: изменить запись', { name: h.name }) : t('{name}: записать пару слов', { name: h.name })} title={t('Записать@@habit')}>
          <PencilSimpleLine size={19} />
        </button>
      )}
      {counter && count > 0 && !on && !fz && (
        <button className="hp-minus" onClick={onMinus} aria-label={`${h.name}: −1`}>
          <Minus size={18} weight="bold" />
        </button>
      )}
      {fz ? (
        <button className="hp-check hp-check-ice" onClick={onMenu} aria-label={t('{name}: {status} — изменить', { name: h.name, status: ice ?? '' })}>
          {fz === 'skip' ? <Snowflake size={26} weight="bold" /> : <Pause size={24} weight="fill" />}
        </button>
      ) : (
      <button
        className={`hp-check${counter && !on ? ' is-counter' : ''}`}
        onClick={onTap}
        aria-pressed={on}
        aria-label={counter && !on ? `${h.name}: +1` : on ? t('{name}: снять отметку', { name: h.name }) : t('{name}: отметить', { name: h.name })}
      >
        {counter && !on ? (
          <Ring size={56} stroke={5} value={count / target} className="hp-check-ring">
            <span className="hp-check-num">{count > 0 ? count : <Plus size={22} weight="bold" />}</span>
          </Ring>
        ) : (
          <Check size={28} weight="bold" className="hp-check-ic" />
        )}
      </button>
      )}
    </div>
    </div>
  );
}

// ---------- Пусто ----------

function EmptyState({ names, onLibrary, onCreate, onQuick }: { names: Set<string>; onLibrary: () => void; onCreate: () => void; onQuick: (h: Habit) => void }) {
  return (
    <section className="hp-empty">
      <span className="hp-empty-art">
        <Plant size={46} weight="duotone" />
      </span>
      <h2>{t('Начните с одной привычки')}</h2>
      <p>{t('Маленькие шаги каждый день дают большой результат. Отмечайте выполнение одним касанием и следите за сериями 🔥')}</p>
      {/* одно касание — раньше кнопок с окнами: видно без прокрутки и на маленьком телефоне */}
      <QuickStart title={t('Быстрый старт — одно касание')} names={names} onQuick={onQuick} />
      <div className="hp-empty-actions">
        <button className="hp-btn" onClick={onLibrary}>
          <Sparkle size={22} weight="fill" /> {t('Из библиотеки')}
        </button>
        <button className="hp-btn" onClick={onCreate}>
          <Plus size={22} weight="bold" /> {t('Своя привычка')}
        </button>
      </div>
    </section>
  );
}

/** Готовые привычки в одно касание: на пустом экране и в первый день под списком */
function QuickStart({ title, names, hideAdded, onQuick }: { title: string; names: Set<string>; hideAdded?: boolean; onQuick: (h: Habit) => void }) {
  const quick = QUICK.map((n) => HABIT_LIBRARY.find((p) => p.name === n || p.name === t(n)))
    .filter((p) => p !== undefined)
    .filter((p) => !hideAdded || !names.has(p.name.toLowerCase()));
  if (!quick.length) return null;
  return (
    <section className="hp-quickstart">
      <div className="hp-quick-title">{title}</div>
      <div className="hp-quick">
        {quick.map((p) => {
          const added = names.has(p.name.toLowerCase());
          return (
            <button
              key={p.name}
              className={`hp-quick-item${added ? ' added' : ''}`}
              style={{ '--hc': p.color ?? 'var(--accent)' } as CSSProperties}
              disabled={added}
              onClick={() => onQuick(habitFromPreset(p))}
            >
              <span className="hp-quick-ic">{p.icon}</span>
              <span className="hp-quick-name">{p.name}</span>
              {added ? <Check size={18} weight="bold" /> : <Plus size={18} weight="bold" />}
            </button>
          );
        })}
      </div>
    </section>
  );
}

// ---------- Как прошёл день ----------

function DayCard({
  date,
  today,
  day,
  days,
  habits,
  onMood,
  onFactor,
  onJournal,
}: {
  date: string;
  today: string;
  day: PlannerDay;
  days: Days;
  habits: Habit[];
  onMood: (m: string) => void;
  /** метка «что повлияло»: включить или снять */
  onFactor: (id: string, on: boolean) => void;
  onJournal: (ymd: string, text: string) => void;
}) {
  const mood = MOODS.find((m) => m.e === day.mood);
  return (
    <section className="hp-daycard">
      <div className="hp-daycard-head">
        <span className="hp-daycard-ic">
          <NotePencil size={22} weight="duotone" />
        </span>
        <div className="grow">
          <h2>{t('Как прошёл день')}</h2>
          <div className="hp-daycard-sub">{date === today ? t('Сегодня') : dateLine(date)}</div>
        </div>
        {mood && <span className="hp-mood-name">{mood.name}</span>}
      </div>
      <div className="hp-moods" role="group" aria-label={t('Настроение')}>
        {MOODS.map((m) => (
          <button key={m.e} className={`hp-mood${day.mood === m.e ? ' active' : ''}`} aria-pressed={day.mood === m.e} title={m.name} aria-label={m.name} onClick={() => onMood(m.e)}>
            <span>{m.e}</span>
          </button>
        ))}
      </div>
      {(day.mood || factorsOf(day).length > 0) && <FactorChips day={day} days={days} ymd={date} onChange={onFactor} />}
      {date === today && <MoodLinkLine days={days} habits={habits} today={today} onOpen={() => void openYearPixels()} />}
      <YearAgoLink date={date} />
      <Journal date={date} initial={day.journal} onSave={onJournal} />
      <button type="button" className="jr-pixels-btn" onClick={() => void openYearPixels(Number(date.slice(0, 4)))}>
        <SquaresFour size={20} weight="duotone" />
        {t('Год в пикселях')}
      </button>
    </section>
  );
}

function Journal({ date, initial, onSave }: { date: string; initial: string; onSave: (ymd: string, text: string) => void }) {
  const [text, setText] = useState(initial);
  const ref = useRef<HTMLTextAreaElement>(null);
  const pending = useRef<{ timer: ReturnType<typeof setTimeout>; text: string } | null>(null);
  const saveRef = useRef(onSave);
  useLayoutEffect(() => {
    saveRef.current = onSave;
  });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.max(112, el.scrollHeight)}px`;
  }, [text]);

  // несохранённое — сохранить при уходе со страницы / смене дня (компонент пересоздаётся по ключу дня)
  useEffect(
    () => () => {
      const p = pending.current;
      if (p) {
        clearTimeout(p.timer);
        saveRef.current(date, p.text);
      }
    },
    [date],
  );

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
    <div className="hp-journal">
      <textarea ref={ref} className="hp-journal-text" placeholder={t('Мысли, победы дня, за что благодарны…')} value={text} onChange={(e) => change(e.target.value)} />
      <PromptChips date={date} text={text} onInsert={insert} />
      {words > 0 && (
        <div className="hp-journal-count">
          {nw(words, 'слово', 'слова', 'слов')}
        </div>
      )}
    </div>
  );
}
