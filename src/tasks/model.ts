import type { ID } from '../types';
import type { ShiftDay, ShiftPlan } from '../shifts/model';
import { isRu, LOCALE, lowerDate, t, tn, nw } from '../i18n/index';
import { fmtDate } from '../i18n/dates';
import { addDaysYmd, fromYmd, todayYmd, toYmd } from '../utils/mapTasks';

// ================= Модель задач (как в TickTick) =================

/** 0 — нет, 1 — высокий, 2 — средний, 3 — низкий (как у задач в картах) */
export type Priority = 0 | 1 | 2 | 3;

export type RepeatFreq = 'daily' | 'weekly' | 'monthly' | 'yearly';

export interface RepeatRule {
  freq: RepeatFreq;
  /** каждые N дней/недель/месяцев/лет */
  interval: number;
  /** для weekly: дни недели 0..6 (0 — воскресенье) */
  weekdays?: number[];
  /** для monthly: «N-й день недели месяца», n = 1..4 или -1 (последний) */
  monthWeek?: { n: number; wd: number };
  /** последний день месяца */
  lastDay?: boolean;
  /** повторять до даты включительно (YYYY-MM-DD) */
  until?: string;
  /** всего повторений (включая первое) */
  count?: number;
  /** следующий срок считается от даты выполнения, а не от прошлого срока */
  fromCompletion?: boolean;
  /** закреплённый день месяца (monthly/yearly): 31-е не «съезжает» на 28-е после февраля */
  day?: number;
  /** закреплённый месяц 0..11 (yearly) */
  month?: number;
  /** пропущенные (или выполненные заранее) повторы — YYYY-MM-DD: их нет ни в списках, ни в напоминаниях */
  skip?: string[];
}

export interface ChecklistItem {
  id: ID;
  text: string;
  done: boolean;
  /** когда отметили (опыт засчитывается в этот день) */
  doneAt?: number;
  /** напомнить о пункте: время; on — свой день, если у задачи даты нет (checkRemind.ts) */
  remind?: { time: string; on?: string };
}

/**
 * Вид записи: нет — задача (её выполняют), 'event' — событие (пожелание №13): напоминание без отметки выполнения,
 * не просрочивается, после времени просто остаётся в прошлом. Поле необязательное: старые версии приложения
 * видят событие обычной задачей и сохраняют поле как есть.
 */
export type TaskKind = 'event';

export interface TaskItem {
  id: ID;
  title: string;
  /** событие, а не задача (см. TaskKind); у события всегда есть дата */
  kind?: TaskKind;
  notes?: string;
  listId: ID;
  done: boolean;
  completedAt?: number;
  /** «Не буду делать» */
  wontDo?: boolean;
  createdAt: number;
  updatedAt: number;
  priority: Priority;
  tags: string[];
  /** дата срока / начала (YYYY-MM-DD) */
  date?: string;
  /** время начала HH:MM; без времени — задача на весь день */
  time?: string;
  /** длительность в минутах (для задач со временем) */
  duration?: number;
  /** крайний срок (YYYY-MM-DD): позже нельзя; date — день, когда делаем (правила — в deadline.ts) */
  deadline?: string;
  /** о крайнем сроке не напоминать */
  deadlineQuiet?: boolean;
  /** напоминания: минуты относительно начала (со временем) или полуночи дня срока (весь день); отрицательные — раньше */
  reminders: number[];
  /** напоминания звонят как будильник: громко и по кругу, пока не выключат (на Android — системный будильник) */
  alarm?: boolean;
  repeat?: RepeatRule;
  /** сколько повторений уже выполнено */
  repeatDone?: number;
  checklist: ChecklistItem[];
  order: number;
  pinned?: boolean;
  /** время перемещения в корзину */
  deleted?: number;
  /**
   * связанная тема карты; added — тему создала сама задача («В карту»): её название, срок и важность идут в карту,
   * в корзине задачи темы в карте нет, восстановили — тема снова в ветке branch
   */
  source?: { docId: ID; topicId: ID; docTitle?: string; added?: boolean; branch?: ID };
  /**
   * связь с заметкой (notes/taskLink): block — задача сделана из этого пункта чек-листа, отметка у них общая;
   * без block — напоминание о заметке (событие). done — отметка, на которой задача и пункт сошлись в последний раз,
   * at — когда; hid — в корзину напоминание ушло вместе с заметкой
   */
  noteRef?: { id: ID; block?: ID; done?: boolean; at?: number; hid?: boolean };
  /** событие в календаре телефона: id и «подпись» состояния, чтобы обновлять только изменённое */
  cal?: { id: string; sig: string };
  /** минуты фокуса (помодоро) по задаче */
  focusMinutes?: number;
  /** план в помидорах (по 25 минут); сколько сделано — pomos.ts */
  pomos?: number;
  /** задача сделана из пункта чек-листа этой задачи (подзадача со своей датой) */
  parentId?: ID;
  /** событие ведёт приложение: «Режим сна» (отбой, подъём) — autoEvents.ts */
  auto?: 'sleep-bed' | 'sleep-up';
  /** раздел внутри списка (sections.ts); такого раздела в списке нет — «Без раздела» */
  sectionId?: ID;
  /** общий список (together): кто делает — id человека; нет — любой */
  assignee?: string;
  /** общий список: выполнил другой человек (своё выполнение не помечается — опыт за него идёт как обычно) */
  doneBy?: string;
}

export interface TaskList {
  id: ID;
  name: string;
  color: string;
  emoji?: string;
  order: number;
  /** разделы внутри списка */
  sections?: TaskSection[];
  /** свой вид списка с разделами (пока — только группировка) */
  view?: TaskView;
  /** список ведут несколько человек: id общего доступа (together) */
  share?: { id: string };
}

/** Раздел внутри списка (правила — в sections.ts) */
export interface TaskSection {
  id: ID;
  name: string;
  order: number;
}

export type WhenFilter = 'any' | 'overdue' | 'today' | 'tomorrow' | 'week' | 'nodate' | 'hasdate';

/** Умный фильтр пользователя */
export interface TaskFilter {
  id: ID;
  name: string;
  color: string;
  lists?: ID[];
  tags?: string[];
  priorities?: number[];
  when?: WhenFilter;
  query?: string;
  /** «кроме» этих списков, тегов и приоритетов */
  notLists?: ID[];
  notTags?: string[];
  notPriorities?: number[];
  /** период вместо when: ближайшие или прошедшие n дней (when остаётся для старых версий) */
  days?: { dir: 'next' | 'past'; n: number };
  /** не дольше стольких минут (задачи с известной длительностью) */
  maxMinutes?: number;
  /** свой вид фильтра: группировка, порядок, список или канбан */
  view?: TaskView;
  /** счётчик на экране «Сегодня» */
  onToday?: boolean;
}

/** section — по разделам, только внутри одного списка */
export type GroupBy = 'date' | 'priority' | 'list' | 'section' | 'none';

/** Как показывать задачи; нет поля — как во всём разделе */
export interface TaskView {
  mode?: 'list' | 'kanban';
  groupBy?: GroupBy;
  sortBy?: TaskPrefs['sortBy'];
}

/** Запись о выполнении (для статистики и повторяющихся задач) */
export interface CompletionLog {
  taskId: ID;
  title: string;
  listId: ID;
  at: number;
  /** дата повторения, которое выполнили */
  date?: string;
  /** отмеченных пунктов чек-листа в этом повторе (чек-лист повторяющейся задачи после выполнения сбрасывается) */
  ck?: number;
}

/** Итог дня по записям, ушедшим из журнала (журнал хранит последние 5000): опыт и счётчики не пропадают */
export interface LogDay {
  n: number;
  /** высокий / средний приоритет */
  hi: number;
  med: number;
  /** до 9 утра / после 23:00 */
  early: number;
  late: number;
  ck?: number;
}

export interface FocusSession {
  id: ID;
  start: number;
  minutes: number;
  taskId?: ID;
  kind: 'pomo' | 'stopwatch';
  /** какая планета выросла за сессию (focus/planets); нет — старая сессия, тип вычисляется */
  planet?: string;
  /** планета рассыпалась: вышли из приложения или сдались. Минуты считаются, завершённой сессией — нет */
  broken?: boolean;
  /** сколько минут планировали */
  planned?: number;
  /** метка сессии без задачи («Работа», «Чтение»…); у сессии с задачей срез даёт её список */
  label?: string;
  /** «Что успели?» — одной строкой после сессии */
  note?: string;
}

/** Запись расписания фокуса: в эти дни и время напоминает «Время фокуса» с кнопкой «Начать» */
export interface FocusSlot {
  id: ID;
  /** дни недели как у Date.getDay (0 — воскресенье) */
  days: number[];
  /** HH:MM */
  time: string;
  /** длительность, минут */
  minutes: number;
  /** false — запись выключена (нет — включена) */
  on?: boolean;
}

export interface Countdown {
  id: ID;
  title: string;
  date: string;
  emoji?: string;
  color: string;
  /** повторять каждый год (дни рождения, годовщины) */
  yearly?: boolean;
}

export interface TaskPrefs {
  /** напоминания включены */
  notify: boolean;
  /** напоминания по умолчанию для задач со временем */
  timedReminders: number[];
  /** напоминания по умолчанию для задач на весь день */
  allDayReminders: number[];
  /** записывать задачи в календарь телефона (приложения для Android, iPhone и iPad) */
  calendarSync: boolean;
  calendarId?: string;
  /** показывать события календаря телефона в SuperMind */
  showPhoneEvents: boolean;
  /** goal — цель фокуса на день, минут (нет или 0 — без цели) */
  pomo: { work: number; short: number; long: number; longEvery: number; autoNext: boolean; goal?: number };
  /** скрывать выполненные в списках */
  hideCompleted: boolean;
  sortBy: 'date' | 'priority' | 'title' | 'created' | 'manual';
  /** дата новой задачи, если её не выбрали и не написали: без даты (по умолчанию) или сегодня */
  newTaskDate?: 'none' | 'today';
  /** «настойчивое» напоминание — повторяется каждые N минут, пока не отметите (0 — выкл) */
  nag: number;
  /** утренний брифинг: время HH:MM, '' — выключен (по умолчанию 08:00) */
  briefing?: string;
  /** вечернее «серия под угрозой»: время HH:MM, '' — выключено (по умолчанию 20:30, если уведомления разрешены) */
  streakSaver?: string;
  /**
   * вечером «Записать траты за сегодня?» (если за день не записано ни одной траты): время HH:MM, '' — выключено.
   * По умолчанию 21:00 — если уведомления разрешены и траты записывали последние две недели.
   */
  spendReminder?: string;
  /** конец дня HH:MM для «перегрузки дня»: сколько времени осталось на дела (по умолчанию 22:00) */
  dayEnd?: string;
  /** ритуал дня на «Сегодня» (утром — план, вечером — закрыть день): false — выключен */
  ritual?: boolean;
  /** расписание фокуса: до 5 записей «дни + время + минуты» */
  focusSchedule?: FocusSlot[];
  /** звук, когда отмечаете задачу выполненной (tasks/doneSound.ts): false — выключен (по умолчанию включён) */
  doneSound?: boolean;
  /** время изменения (для слияния с другими устройствами) */
  updatedAt?: number;
}

/** Шаблон задачи (tasks/templates.ts) */
export interface TaskTemplate {
  id: ID;
  /** имя в списке шаблонов */
  name: string;
  title: string;
  notes?: string;
  priority: Priority;
  tags: string[];
  listId: ID;
  /** пункты чек-листа */
  checklist: string[];
  time?: string;
  duration?: number;
  createdAt: number;
  updatedAt: number;
}

export interface TasksData {
  version: 1;
  tasks: TaskItem[];
  templates?: TaskTemplate[];
  lists: TaskList[];
  filters: TaskFilter[];
  tagColors: Record<string, string>;
  log: CompletionLog[];
  /** итоги по дням для записей, вытесненных из журнала */
  logArchive?: Record<string, LogDay>;
  focus: FocusSession[];
  countdowns: Countdown[];
  /** графики смен (src/shifts) и исключения дней: подмены, отпуска, больничные */
  shifts?: ShiftPlan[];
  shiftDays?: ShiftDay[];
  prefs: TaskPrefs;
  /** удалённое навсегда (id) — чтобы синхронизация не вернула его с другого устройства */
  gone?: Record<string, number>;
}

export const INBOX = 'inbox';

export const LIST_COLORS = ['#3b82f6', '#22c55e', '#f97316', '#a855f7', '#ec4899', '#ef4444', '#14b8a6', '#f59e0b', '#6366f1', '#64748b'];

export const DEFAULT_PREFS: TaskPrefs = {
  notify: true,
  timedReminders: [0],
  allDayReminders: [540],
  calendarSync: false,
  showPhoneEvents: true,
  pomo: { work: 25, short: 5, long: 15, longEvery: 4, autoNext: false },
  hideCompleted: false,
  sortBy: 'date',
  newTaskDate: 'none',
  nag: 0,
};

export function emptyTasksData(): TasksData {
  return {
    version: 1,
    tasks: [],
    lists: [
      { id: INBOX, name: t('Входящие'), color: '#3b82f6', emoji: '📥', order: 0 },
      { id: 'personal', name: t('Личное'), color: '#22c55e', emoji: '🏡', order: 1 },
      { id: 'work', name: t('Работа'), color: '#f97316', emoji: '💼', order: 2 },
    ],
    filters: [],
    tagColors: {},
    log: [],
    focus: [],
    countdowns: [],
    prefs: structuredClone(DEFAULT_PREFS),
  };
}

// ================= Даты и время =================

export const pad2 = (n: number) => String(n).padStart(2, '0');

export function minutesOf(time: string): number {
  const [h, m] = time.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

export function timeOf(min: number): string {
  const m = ((Math.round(min) % 1440) + 1440) % 1440;
  return `${pad2(Math.floor(m / 60))}:${pad2(m % 60)}`;
}

/** Начало задачи (локальное время) для даты повторения */
export function startAt(task: Pick<TaskItem, 'time'>, date: string): Date {
  const d = fromYmd(date);
  if (task.time) d.setMinutes(minutesOf(task.time));
  return d;
}

export function daysBetween(a: string, b: string): number {
  return Math.round((fromYmd(b).getTime() - fromYmd(a).getTime()) / 86400000);
}

export function mondayOf(ymd: string): string {
  const d = fromYmd(ymd);
  return addDaysYmd(ymd, -((d.getDay() + 6) % 7));
}

export function addMonthsClamped(ymd: string, n: number, day?: number): string {
  const d = fromYmd(ymd);
  const want = day ?? d.getDate();
  const t = new Date(d.getFullYear(), d.getMonth() + n, 1);
  const last = new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate();
  t.setDate(Math.min(want, last));
  return toYmd(t);
}

function nthWeekdayOfMonth(y: number, m: number, n: number, wd: number): string | null {
  if (n === -1) {
    const last = new Date(y, m + 1, 0);
    while (last.getDay() !== wd) last.setDate(last.getDate() - 1);
    return toYmd(last);
  }
  const d = new Date(y, m, 1);
  while (d.getDay() !== wd) d.setDate(d.getDate() + 1);
  d.setDate(d.getDate() + (n - 1) * 7);
  return d.getMonth() === m ? toYmd(d) : null;
}

/**
 * Закрепить в правиле день недели / число / месяц по дате задачи.
 * После этого перенос задачи на другой день не меняет расписание повторов.
 */
/** «По будням», выбранное в субботу: дата задачи — первый день, который входит в правило */
export function snapToRule(rule: RepeatRule, date: string): string {
  const wd = rule.freq === 'weekly' ? rule.weekdays : undefined;
  if (!wd?.length || wd.includes(fromYmd(date).getDay())) return date;
  for (let i = 1; i <= 7; i++) {
    const d = addDaysYmd(date, i);
    if (wd.includes(fromYmd(d).getDay())) return d;
  }
  return date;
}

export function pinRule(rule: RepeatRule, date: string): RepeatRule {
  const d = fromYmd(date);
  const r = { ...rule };
  if (r.freq === 'weekly' && !r.weekdays?.length) r.weekdays = [d.getDay()];
  if (r.freq === 'monthly' && !r.monthWeek && !r.lastDay && !r.day) r.day = d.getDate();
  if (r.freq === 'yearly') {
    r.day ??= d.getDate();
    r.month ??= d.getMonth();
  }
  // окончание раньше самой задачи (дату сдвинули к расписанию) — задача пропала бы из календаря
  if (r.until && r.until < date) r.until = date;
  return r;
}

/** Следующая дата повторения строго после `from` (с учётом правила; без проверки until/count) */
export function nextOccurrence(rule: RepeatRule, from: string, anchor = from): string {
  const iv = Math.max(1, rule.interval || 1);
  switch (rule.freq) {
    case 'daily':
      return addDaysYmd(from, iv);
    case 'weekly': {
      const days = rule.weekdays?.length ? rule.weekdays : [fromYmd(anchor).getDay()];
      const aMon = mondayOf(anchor);
      for (let i = 1; i <= 7 * iv + 7; i++) {
        const d = addDaysYmd(from, i);
        const weeks = Math.round(daysBetween(aMon, mondayOf(d)) / 7);
        if (weeks % iv === 0 && days.includes(fromYmd(d).getDay())) return d;
      }
      return addDaysYmd(from, 7 * iv);
    }
    case 'monthly': {
      if (rule.monthWeek) {
        const f = fromYmd(from);
        for (let k = 0; k <= Math.max(24, iv * 2); k++) {
          const t = new Date(f.getFullYear(), f.getMonth() + k * 1, 1);
          const monthsFromAnchor = (t.getFullYear() - fromYmd(anchor).getFullYear()) * 12 + t.getMonth() - fromYmd(anchor).getMonth();
          if (monthsFromAnchor % iv !== 0) continue;
          const c = nthWeekdayOfMonth(t.getFullYear(), t.getMonth(), rule.monthWeek.n, rule.monthWeek.wd);
          if (c && c > from) return c;
        }
        return addMonthsClamped(from, iv);
      }
      if (rule.lastDay) return addMonthsClamped(from, iv, 31);
      return addMonthsClamped(from, iv, rule.day ?? fromYmd(anchor).getDate());
    }
    case 'yearly': {
      const a = fromYmd(anchor);
      const f = fromYmd(from);
      const month = rule.month ?? a.getMonth();
      const day = rule.day ?? a.getDate();
      // ближайший год, в котором дата повторения позже `from`
      for (let k = 0; k <= iv * 2; k += iv) {
        const t = new Date(f.getFullYear() + k, month, 1);
        const last = new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate();
        t.setDate(Math.min(day, last));
        if (toYmd(t) > from) return toYmd(t);
      }
      return toYmd(new Date(f.getFullYear() + iv, month, Math.min(day, 28)));
    }
  }
}

function withinRule(rule: RepeatRule, date: string, doneCount: number): boolean {
  if (rule.until && date > rule.until) return false;
  if (rule.count && doneCount >= rule.count) return false;
  return true;
}

/** Даты повторений задачи в диапазоне [from, to] (для календаря и напоминаний) */
export function occurrences(task: TaskItem, from: string, to: string, limit = 400): string[] {
  if (!task.date) return [];
  if (!task.repeat || task.done) return task.date >= from && task.date <= to ? [task.date] : [];
  const out: string[] = [];
  const skip = new Set(task.repeat.skip ?? []);
  let d = task.date;
  let n = task.repeatDone ?? 0;
  for (let i = 0; i < 5000 && out.length < limit && d <= to; i++) {
    if (!withinRule(task.repeat, d, n)) break;
    if (d >= from && !skip.has(d)) out.push(d);
    // «от даты выполнения» — будущие даты неизвестны, показываем только ближайшую
    if (task.repeat.fromCompletion) break;
    d = nextOccurrence(task.repeat, d, task.date);
    n++;
  }
  return out;
}

/**
 * «От даты выполнения»: ровно N дней/недель/месяцев/лет после выполнения
 * (закреплённые день недели/число относятся к сроку, а не к дате выполнения)
 */
function afterCompletion(rule: RepeatRule, done: string): string {
  const iv = Math.max(1, rule.interval || 1);
  if (rule.freq === 'daily') return addDaysYmd(done, iv);
  if (rule.freq === 'weekly') {
    // несколько дней недели — ближайший из них; один — через N недель
    if ((rule.weekdays?.length ?? 0) > 1) return nextOccurrence(rule, done, done);
    return addDaysYmd(done, 7 * iv);
  }
  if (rule.freq === 'monthly') {
    if (rule.monthWeek || rule.lastDay) return nextOccurrence(rule, done, done);
    return addMonthsClamped(done, iv);
  }
  return addMonthsClamped(done, 12 * iv);
}

/** Следующая дата после выполнения повторяющейся задачи; null — повторы закончились */
export function advanceRepeat(task: TaskItem, completedOn = todayYmd()): string | null {
  return advanceRepeatSteps(task, completedOn)?.next ?? null;
}

/**
 * То же, и сколько повторов серии пройдено (steps — прибавить к repeatDone): выполненный плюс те, что отмечены
 * в skip (пропущенные или выполненные заранее). Так «повторить N раз» не даёт лишнего повтора.
 */
export function advanceRepeatSteps(task: TaskItem, completedOn = todayYmd()): { next: string; steps: number } | null {
  if (!task.repeat || !task.date) return null;
  const rule = task.repeat;
  let next = rule.fromCompletion ? afterCompletion(rule, completedOn) : nextOccurrence(rule, task.date, task.date);
  // пропущенные повторы не копятся: просроченная задача после выполнения переносится на ближайший день после сегодня
  if (!rule.fromCompletion) {
    for (let i = 0; i < 5000 && next <= completedOn; i++) next = nextOccurrence(rule, next, task.date);
  }
  // пропущенные и заранее выполненные повторы — мимо, но в счёт серии
  const skip = new Set(rule.skip ?? []);
  let steps = 1;
  for (let i = 0; i < 400 && skip.has(next); i++) {
    if (!withinRule(rule, next, (task.repeatDone ?? 0) + steps)) return null;
    next = nextOccurrence(rule, next, task.date);
    steps++;
  }
  if (!withinRule(rule, next, (task.repeatDone ?? 0) + steps)) return null;
  return { next, steps };
}

/** Правило без пропусков, которые уже позади (раньше from) */
export function pruneSkip(rule: RepeatRule, from: string): RepeatRule {
  const skip = (rule.skip ?? []).filter((d) => d >= from);
  const r = { ...rule };
  if (skip.length) r.skip = [...new Set(skip)].sort();
  else delete r.skip;
  return r;
}

// ================= Напоминания =================

export interface ReminderFire {
  task: TaskItem;
  date: string;
  at: number;
  offset: number;
}

/** Все срабатывания напоминаний в интервале времени [fromMs, toMs] */
export function reminderFires(tasks: TaskItem[], fromMs: number, toMs: number): ReminderFire[] {
  const out: ReminderFire[] = [];
  const fromDay = toYmd(new Date(fromMs - 2 * 86400000));
  for (const t of tasks) {
    if (t.done || t.deleted || t.wontDo || !t.date || !t.reminders.length || !forMe(t)) continue;
    // напоминание «за 2 недели» срабатывает задолго до самой задачи — расширяем окно поиска
    const ahead = Math.max(2 * 1440, ...t.reminders.map((r) => -r + 1440));
    const toDay = toYmd(new Date(toMs + ahead * 60000));
    for (const d of occurrences(t, fromDay, toDay, 120)) {
      for (const off of t.reminders) {
        // сдвиг по местному времени: «за 1 день в 09:00» остаётся в 09:00 и при переходе на летнее время
        const s = startAt(t, d);
        s.setMinutes(s.getMinutes() + off);
        const at = s.getTime();
        if (at >= fromMs && at <= toMs) out.push({ task: t, date: d, at, offset: off });
      }
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

export const TIMED_REMINDER_OPTIONS: { v: number; label: string }[] = [
  { v: 0, label: t('В момент начала') },
  { v: -5, label: t('За 5 минут') },
  { v: -10, label: t('За 10 минут') },
  { v: -15, label: t('За 15 минут') },
  { v: -30, label: t('За 30 минут') },
  { v: -60, label: t('За 1 час') },
  { v: -120, label: t('За 2 часа') },
  { v: -1440, label: t('За 1 день') },
  { v: -2880, label: t('За 2 дня') },
  { v: -10080, label: t('За неделю') },
];

export const ALLDAY_REMINDER_OPTIONS: { v: number; label: string }[] = [
  { v: 540, label: t('В день срока (09:00)') },
  { v: -900, label: t('За 1 день (09:00)') },
  { v: -2340, label: t('За 2 дня (09:00)') },
  { v: -3780, label: t('За 3 дня (09:00)') },
  { v: -9540, label: t('За неделю (09:00)') },
];

function plural(n: number, one: string, few: string, many: string) {
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b === 1) return one;
  if (b >= 2 && b <= 4) return few;
  return many;
}
export { plural };

export function reminderLabel(off: number, timed: boolean): string {
  const list = timed ? TIMED_REMINDER_OPTIONS : ALLDAY_REMINDER_OPTIONS;
  const known = list.find((o) => o.v === off);
  if (known) return known.label;
  if (timed) {
    const m = -off;
    if (m === 0) return t('В момент начала');
    if (m < 0) return t('Через {n} мин после начала', { n: -m });
    if (m % 1440 === 0) return t('За {n} {unit}', { n: m / 1440, unit: tn(m / 1440, 'день', 'дня', 'дней') });
    if (m % 60 === 0) return t('За {n} {unit}', { n: m / 60, unit: tn(m / 60, 'час', 'часа', 'часов') });
    return t('За {n} мин', { n: m });
  }
  const days = Math.ceil(-off / 1440);
  const time = timeOf(off + days * 1440);
  return days <= 0 ? t('В день срока ({time})', { time }) : t('За {n} {unit} ({time})', { n: days, unit: tn(days, 'день', 'дня', 'дней'), time });
}

/** «напомнить за N …» из текста: для задачи без времени — за нужное число дней в 09:00 */
export function parsedReminder(offset: number, timed: boolean): number {
  if (timed) return offset;
  return allDayOffset(Math.floor(-offset / 1440), '09:00');
}

/** Для задачи на весь день: напоминание «за N дней в HH:MM» */
export function allDayOffset(daysBefore: number, time: string): number {
  return -daysBefore * 1440 + minutesOf(time);
}

// ================= Повторы: подписи =================

const EVERY_WD = [t('Каждое воскресенье'), t('Каждый понедельник'), t('Каждый вторник'), t('Каждую среду'), t('Каждый четверг'), t('Каждую пятницу'), t('Каждую субботу')];
export const WD_SHORT = [t('Вс'), t('Пн'), t('Вт'), t('Ср'), t('Чт'), t('Пт'), t('Сб')];
const NTH = { 1: t('первый'), 2: t('второй'), 3: t('третий'), 4: t('четвёртый'), [-1]: t('последний') } as Record<number, string>;

/** «Каждую неделю: вт, чт, до 30 ноя» — год у даты окончания только не текущий (относительно today) */
export function repeatLabel(r: RepeatRule, today = todayYmd()): string {
  const iv = r.interval || 1;
  let s: string;
  switch (r.freq) {
    case 'daily':
      s = iv === 1 ? t('Каждый день') : t('Каждые {n} {unit}', { n: iv, unit: tn(iv, 'день', 'дня', 'дней') });
      break;
    case 'weekly': {
      const wd = [...(r.weekdays ?? [])].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
      const isWork = wd.length === 5 && [1, 2, 3, 4, 5].every((x) => wd.includes(x));
      const isWeekend = wd.length === 2 && wd.includes(0) && wd.includes(6);
      if (iv === 1 && isWork) s = t('По будням');
      else if (iv === 1 && isWeekend) s = t('По выходным');
      else {
        s = iv === 1 ? t('Каждую неделю') : t('Каждые {n} {unit}', { n: iv, unit: tn(iv, 'неделю', 'недели', 'недель') });
        // «от даты выполнения» с одним днём недели — просто через N недель, день не закреплён
        if (r.fromCompletion && wd.length === 1) break;
        if (wd.length === 1) s = iv === 1 ? EVERY_WD[wd[0]] : `${s}: ${WD_SHORT[wd[0]]}`;
        else if (wd.length > 1) s += `: ${wd.map((x) => WD_SHORT[x]).join(', ')}`;
      }
      break;
    }
    case 'monthly':
      s = iv === 1 ? t('Каждый месяц') : t('Каждые {n} {unit}', { n: iv, unit: tn(iv, 'месяц', 'месяца', 'месяцев') });
      if (r.monthWeek) s += ` (${NTH[r.monthWeek.n] ?? ''} ${lowerDate(WD_SHORT[r.monthWeek.wd])})`;
      else if (r.lastDay) s += t(' (последний день)');
      break;
    case 'yearly':
      s = iv === 1 ? t('Каждый год') : t('Каждые {n} {unit}', { n: iv, unit: tn(iv, 'год', 'года', 'лет') });
      break;
  }
  if (r.fromCompletion) s += t(', от даты выполнения');
  if (r.until) {
    const u = fromYmd(r.until);
    s += t(', до {date}', { date: dayMonth(u, u.getFullYear() !== fromYmd(today).getFullYear(), true) });
  }
  if (r.count) s += `, ${nw(r.count, 'раз', 'раза', 'раз')}`;
  return s;
}

// ================= Подписи дат =================

const MONTHS_GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
export const MONTHS = [t('Январь'), t('Февраль'), t('Март'), t('Апрель'), t('Май'), t('Июнь'), t('Июль'), t('Август'), t('Сентябрь'), t('Октябрь'), t('Ноябрь'), t('Декабрь')];
export const WEEKDAYS = [t('Воскресенье'), t('Понедельник'), t('Вторник'), t('Среда'), t('Четверг'), t('Пятница'), t('Суббота')];

/** «5 марта» / «March 5» / «5 наурыз» (с годом, если задан; по-казахски год впереди: «2026 ж. 5 наурыз») */
export function dayMonth(d: Date, withYear = false, short = false): string {
  if (!isRu) return fmtDate(d, { month: short ? 'short' : 'long', day: 'numeric', ...(withYear ? { year: 'numeric' } : {}) });
  const m = MONTHS_GEN[d.getMonth()];
  return `${d.getDate()} ${short ? m.slice(0, 3) : m}${withYear ? ` ${d.getFullYear()}` : ''}`;
}

export function dayLabel(date: string, today = todayYmd()): string {
  const diff = daysBetween(today, date);
  if (diff === 0) return t('Сегодня');
  if (diff === 1) return t('Завтра');
  if (diff === -1) return t('Вчера');
  if (diff === 2) return t('Послезавтра');
  const d = fromYmd(date);
  if (diff > 2 && diff < 7) return WEEKDAYS[d.getDay()];
  return dayMonth(d, d.getFullYear() !== fromYmd(today).getFullYear());
}

/** dayLabel внутри фразы: «… завтра» / «… tomorrow», но «… Monday», «… March 5» (в английском названия дней и месяцев — с заглавной) */
export function dayLabelInline(date: string, today = todayYmd()): string {
  const s = dayLabel(date, today);
  if (lowerDate('A') === 'a') return s.toLowerCase();
  const diff = daysBetween(today, date);
  return diff >= -1 && diff <= 2 ? s.toLowerCase() : s;
}

export function longDate(date: string): string {
  const d = fromYmd(date);
  return `${WEEKDAYS[d.getDay()]}, ${dayMonth(d)}`;
}

export function shortDate(date: string): string {
  return dayMonth(fromYmd(date), false, true);
}

/** «Сегодня, 18:30–19:00» */
export function whenLabel(t: Pick<TaskItem, 'date' | 'time' | 'duration'>, today = todayYmd()): string {
  if (!t.date) return '';
  let s = dayLabel(t.date, today);
  if (t.time) {
    s += `, ${t.time}`;
    if (t.duration) s += `–${timeOf(minutesOf(t.time) + t.duration)}`;
  }
  return s;
}

/** Без длительности дело занимает полчаса — столько же, сколько в календаре */
export const DEFAULT_MINUTES = 30;
/** Помидор в плане задачи (TaskItem.pomos) */
export const POMO_MINUTES = 25;

/** Длительность, а без неё — план в помидорах; ничего не указано — undefined */
export const knownMinutes = (t: Pick<TaskItem, 'duration' | 'pomos'>): number | undefined => t.duration || (t.pomos ? t.pomos * POMO_MINUTES : undefined);

/** Сколько минут займёт дело */
export const taskMinutes = (t: Pick<TaskItem, 'duration' | 'pomos'>): number => knownMinutes(t) ?? DEFAULT_MINUTES;

export function durationLabel(min: number): string {
  if (min < 60) return t('{n} мин', { n: min });
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? t('{h} ч {m} мин', { h, m }) : t('{h} ч', { h });
}

// ================= Подзадачи: сколько готово =================

/** Ход подзадач: done из total, pct — сколько процентов готово (100 — только когда готово всё) */
export interface SubProgress {
  done: number;
  total: number;
  pct: number;
}

/** Отдельные задачи из пунктов (parentId): сколько выполнено из скольких. «Не буду делать» и корзина не считаются */
export function kidCounts(kids: Pick<TaskItem, 'done' | 'wontDo' | 'deleted'>[]): { done: number; total: number } {
  let done = 0;
  let total = 0;
  for (const k of kids) {
    if (k.deleted || k.wontDo) continue;
    total++;
    if (k.done) done++;
  }
  return { done, total };
}

/**
 * Сколько готово до выполнения самой задачи (пожелание №19): пункты чек-листа и отдельные задачи из них — вместе.
 * null — подзадач нет. Проценты округляются вниз: 199 из 200 — это 99%, а не «100%, но не готово».
 */
export function subtaskProgress(checklist: Pick<ChecklistItem, 'done'>[], kids: { done: number; total: number } = { done: 0, total: 0 }): SubProgress | null {
  const total = checklist.length + kids.total;
  if (!total) return null;
  const done = checklist.filter((c) => c.done).length + kids.done;
  return { done, total, pct: Math.floor((done / total) * 100) };
}

// ================= Отбор и сортировка =================

export type SmartId = 'today' | 'tomorrow' | 'week' | 'inbox' | 'all' | 'completed' | 'trash' | 'nodate' | 'overdue' | 'maps';

/** Событие (не задача): без отметки выполнения и просрочки */
export const isEvent = (t: Pick<TaskItem, 'kind'>) => t.kind === 'event';

/** Не удалено и не закрыто — задача или событие (календарь, занятое время, календарь телефона) */
export function isLive(t: Pick<TaskItem, 'deleted' | 'done' | 'wontDo'>) {
  return !t.deleted && !t.done && !t.wontDo;
}

/** Задача в работе: не удалена, не выполнена и не событие (события в списки дел, счётчики, просрочку и виджеты не идут) */
export function isActive(t: TaskItem) {
  return isLive(t) && !isEvent(t);
}

/** Кто открыл приложение (id аккаунта); без входа — пусто. Нужен только общим спискам: чья задача */
let meId = '';
export const setMe = (id: string) => void (meId = id);
export const me = () => meId;

/** Задача общего списка, которую делает другой человек, — не моя: её нет в «Сегодня», напоминаниях и счётчиках */
export const forMe = (t: Pick<TaskItem, 'assignee'>) => !t.assignee || !meId || t.assignee === meId;

/** Моя задача в работе */
export const isMine = (t: TaskItem) => isActive(t) && forMe(t);

/**
 * Событие без даты некуда поставить — оно снова задача (иначе пропало бы из всех экранов).
 * Событие не бывает выполненным: отметка от старой версии приложения снимается. Возвращает ту же задачу, если править нечего
 */
export function healKind<T extends Partial<TaskItem>>(t: T): T {
  if (t.kind !== 'event') return t;
  if (!t.date) {
    const { kind: _k, ...rest } = t;
    return rest as T;
  }
  if (!t.done && !t.wontDo) return t;
  const { completedAt: _c, wontDo: _w, ...rest } = t;
  return { ...rest, done: false } as T;
}

/** Событие уже прошло: со временем — закончилось (начало + длительность), на весь день — день позади */
export function eventPast(t: Pick<TaskItem, 'time' | 'duration'>, date: string, today = todayYmd(), now = Date.now()): boolean {
  if (date < today) return true;
  if (date > today || !t.time) return false;
  return startAt(t, date).getTime() + (t.duration ?? 0) * 60000 <= now;
}

export function isOverdue(t: TaskItem, today = todayYmd(), now = Date.now()): boolean {
  if (!isActive(t) || !t.date) return false;
  if (t.date < today) return true;
  if (t.date === today && t.time) return startAt(t, t.date).getTime() + (t.duration ?? 0) * 60000 < now - 60000;
  return false;
}

export function matchesWhen(t: TaskItem, when: WhenFilter, today = todayYmd()): boolean {
  switch (when) {
    case 'any':
      return true;
    case 'overdue':
      return !!t.date && t.date < today;
    case 'today':
      return !!t.date && t.date <= today;
    case 'tomorrow':
      return t.date === addDaysYmd(today, 1);
    case 'week':
      return !!t.date && t.date <= addDaysYmd(today, 6);
    case 'nodate':
      return !t.date;
    case 'hasdate':
      return !!t.date;
  }
}

export function compareTasks(a: TaskItem, b: TaskItem, by: TaskPrefs['sortBy']): number {
  if (!!a.pinned !== !!b.pinned) return a.pinned ? -1 : 1;
  if (a.done !== b.done) return a.done ? 1 : -1;
  const pr = (p: number) => (p === 0 ? 9 : p);
  const dateKey = (t: TaskItem) => (t.date ?? '9999-99-99') + (t.time ?? '99:99');
  const dueKey = (t: TaskItem) => (t.repeat ? '' : t.deadline) || '9999-99-99';
  switch (by) {
    case 'priority':
      return pr(a.priority) - pr(b.priority) || dateKey(a).localeCompare(dateKey(b)) || a.order - b.order;
    case 'title':
      return a.title.localeCompare(b.title, LOCALE);
    case 'created':
      return b.createdAt - a.createdAt;
    case 'manual':
      return a.order - b.order || b.createdAt - a.createdAt;
    default:
      // один и тот же день и время: ближе крайний срок — выше
      return dateKey(a).localeCompare(dateKey(b)) || dueKey(a).localeCompare(dueKey(b)) || pr(a.priority) - pr(b.priority) || a.order - b.order;
  }
}

/** Квадрант матрицы Эйзенхауэра (как в TickTick — по приоритету): 1 — высокий … 4 — без приоритета */
export function quadrantOf(t: TaskItem): 1 | 2 | 3 | 4 {
  return t.priority === 1 ? 1 : t.priority === 2 ? 2 : t.priority === 3 ? 3 : 4;
}

export const QUADRANTS: { q: 1 | 2 | 3 | 4; title: string; hint: string; color: string; priority: Priority }[] = [
  { q: 1, title: t('Срочно и важно'), hint: t('Сделать сейчас'), color: '#ef4444', priority: 1 },
  { q: 2, title: t('Важно, не срочно'), hint: t('Запланировать'), color: '#f97316', priority: 2 },
  { q: 3, title: t('Срочно, не важно'), hint: t('Делегировать'), color: '#3b82f6', priority: 3 },
  { q: 4, title: t('Не срочно и не важно'), hint: t('Отложить или удалить'), color: '#64748b', priority: 0 },
];
