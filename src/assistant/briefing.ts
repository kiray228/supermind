/**
 * Утренний брифинг: сводка дня, которая считается локально (без ИИ),
 * и необязательная ИИ-сводка (кэшируется на день).
 */
import { streamText } from '../ai/claude';
import { get } from '../store/kv';
import { useCloud } from '../store/cloud';
import { ensureTasks, useTasks } from '../tasks/store';
import { forMe, isMine, isEvent, isLive, longDate, occurrences, type TaskItem, type TasksData } from '../tasks/model';
import { ensureGoals, useGoals } from '../goals/store';
import { goalsDueBetween, makeTaskLookup, type GoalDue, type GoalsData } from '../goals/model';
import { ensureFinance, upcomingPayments, useFinance } from '../finance/store';
import { fmtMoney, type FinanceData, type UpcomingPayment } from '../finance/model';
import { addDaysYmd, fromYmd, todayYmd, toYmd } from '../utils/mapTasks';
import type { Habit, PlannerData } from '../types';
import { activeHabits, compareByTime, countOn, doneOn, dueOn, targetOf } from '../habits/model';
import { lang as uiLang, t, tn, type Lang } from '../i18n/index';
import { LANG_NAME } from '../ai/lang';

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => !!x && typeof x === 'object' && !Array.isArray(x);

export interface BriefHabit {
  id: string;
  name: string;
  color: string;
  icon?: string;
  done: boolean;
  /** для привычек «N раз в день» */
  count?: number;
  target?: number;
  /** описание привычки */
  note?: string;
}

export interface BriefingData {
  today: string;
  greeting: string;
  /** имя пользователя (из облачного аккаунта), может быть пустым */
  name: string;
  dateLabel: string;
  overdue: TaskItem[];
  /** все активные задачи на сегодня — по важности, затем по времени */
  todayTasks: TaskItem[];
  /** главное: первые 5 задач на сегодня */
  top: TaskItem[];
  /** задачи и события на сегодня со временем — по времени */
  scheduled: TaskItem[];
  /** события на сегодня (без отметки выполнения) — по времени, без времени — первыми */
  events: TaskItem[];
  doneToday: number;
  habits: BriefHabit[];
  goals: GoalDue[];
  payments: UpcomingPayment[];
  yesterday: { count: number; titles: string[] };
  /** настроение за последние дни (новые — первыми) */
  moods: { date: string; mood: string }[];
}

export interface BriefingInputs {
  tasks: TasksData | null;
  goals: GoalsData | null;
  finance: FinanceData | null;
  planner: PlannerData | null;
  name?: string;
  now?: Date;
}

export function greetingFor(hour: number): string {
  if (hour >= 5 && hour < 12) return t('Доброе утро');
  if (hour >= 12 && hour < 17) return t('Добрый день');
  if (hour >= 17 && hour < 23) return t('Добрый вечер');
  return t('Доброй ночи');
}

export function firstName(full: string | undefined | null): string {
  const s = (full ?? '').trim().split(/\s+/)[0] ?? '';
  // e-mail вместо имени не показываем
  return s.includes('@') ? '' : s.slice(0, 24);
}

/** 1 — высокий … 3 — низкий, 0 (без приоритета) — в конце */
export const prioRank = (p: number | undefined) => (p && p >= 1 && p <= 3 ? p : 9);

export function byPriorityThenTime(a: TaskItem, b: TaskItem): number {
  return prioRank(a.priority) - prioRank(b.priority) || (a.time ?? '99:99').localeCompare(b.time ?? '99:99') || a.order - b.order;
}

// ---------- Привычки ----------

/**
 * Привычки на день — по тем же правилам, что и раздел «Привычки» (habits/model): дни недели, «раз в N дней»,
 * «N раз в неделю» (пока недельная цель не набрана), пропуски и паузы.
 */
export function habitsForDay(planner: PlannerData | null, ymd: string): BriefHabit[] {
  if (!planner || !Array.isArray(planner.habits)) return [];
  const days = (isObj(planner.days) ? planner.days : {}) as Parameters<typeof dueOn>[0];
  const list = activeHabits((planner.habits as unknown[]).filter((h): h is Habit => isObj(h) && typeof h.id === 'string' && typeof h.name === 'string'));
  return list
    .filter((h) => dueOn(days, h, ymd))
    .sort(compareByTime)
    .map((h) => {
      const target = targetOf(h);
      const count = countOn(days[ymd], h);
      return {
        id: h.id,
        name: h.name,
        color: typeof h.color === 'string' ? h.color : '#22c55e',
        icon: typeof h.icon === 'string' ? h.icon : undefined,
        done: doneOn(days, h, ymd),
        ...(target > 1 ? { count, target } : {}),
        ...(typeof h.note === 'string' && h.note.trim() ? { note: h.note } : {}),
      };
    });
}

export function recentMoods(planner: PlannerData | null, today: string, days = 7): { date: string; mood: string }[] {
  const out: { date: string; mood: string }[] = [];
  if (!planner || !isObj(planner.days)) return out;
  for (let i = 0; i < days; i++) {
    const d = addDaysYmd(today, -i);
    const m = (planner.days as Obj)[d];
    if (isObj(m) && typeof m.mood === 'string' && m.mood) out.push({ date: d, mood: m.mood });
  }
  return out;
}

// ---------- Расчёт ----------

export function computeBriefing({ tasks, goals, finance, planner, name, now = new Date() }: BriefingInputs): BriefingData {
  const today = toYmd(now);
  const yesterday = addDaysYmd(today, -1);
  const list = (tasks?.tasks ?? []).filter(isMine);
  const overdue = list.filter((t) => !!t.date && t.date < today).sort((a, b) => (a.date ?? '').localeCompare(b.date ?? '') || byPriorityThenTime(a, b));
  const todayTasks = list.filter((t) => t.date === today).sort(byPriorityThenTime);
  // события (№13): повторяющееся стоит на дате начала серии — сегодняшний повтор ищем по правилу
  const events = (tasks?.tasks ?? []).filter((t) => isEvent(t) && isLive(t) && forMe(t) && occurrences(t, today, today, 1).length > 0).sort((a, b) => (a.time ?? '').localeCompare(b.time ?? ''));
  const scheduled = [...todayTasks, ...events].filter((t) => !!t.time).sort((a, b) => (a.time ?? '').localeCompare(b.time ?? ''));

  const dayStart = fromYmd(today).getTime();
  const yStart = fromYmd(yesterday).getTime();
  const log = tasks?.log ?? [];
  const yLog = log.filter((l) => l.at >= yStart && l.at < dayStart);
  const doneToday = log.filter((l) => l.at >= dayStart).length;

  let payments: UpcomingPayment[] = [];
  try {
    if (finance) payments = upcomingPayments(finance, today, addDaysYmd(today, 6));
  } catch {
    payments = [];
  }

  return {
    today,
    greeting: greetingFor(now.getHours()),
    name: firstName(name),
    dateLabel: longDate(today),
    overdue,
    todayTasks,
    top: todayTasks.slice(0, 5),
    scheduled,
    events,
    doneToday,
    habits: habitsForDay(planner, today),
    goals: goals ? goalsDueBetween(goals, today, addDaysYmd(today, 7), makeTaskLookup(tasks?.tasks)) : [],
    payments,
    yesterday: { count: yLog.length, titles: yLog.slice(-5).map((l) => l.title) },
    moods: recentMoods(planner, today),
  };
}

/** Загрузить всё нужное для брифинга (каждый раздел — независимо: ошибка одного не мешает другим) */
export async function loadBriefingInputs(): Promise<BriefingInputs> {
  const [t, g, f, p] = await Promise.allSettled([ensureTasks(), ensureGoals(), ensureFinance(), get<PlannerData>('planner')]);
  return {
    tasks: t.status === 'fulfilled' ? t.value : useTasks.getState().data,
    goals: g.status === 'fulfilled' ? g.value : useGoals.getState().data,
    finance: f.status === 'fulfilled' ? f.value : useFinance.getState().data,
    planner: p.status === 'fulfilled' ? (p.value ?? null) : null,
    name: useCloud.getState().account?.user.name,
  };
}

// ---------- Текст для уведомления ----------

const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);

export function plural(n: number, one: string, few: string, many: string): string {
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b > 1 && b < 5) return few;
  if (b === 1) return one;
  return many;
}

function relDay(ymd: string, today: string): string {
  const diff = Math.round((fromYmd(ymd).getTime() - fromYmd(today).getTime()) / 86400000);
  if (diff <= 0) return t('сегодня');
  if (diff === 1) return t('завтра');
  return t('через {n} {days}', { n: diff, days: tn(diff, 'день', 'дня', 'дней') });
}

/** Короткий текст для уведомления: заголовок ≤ 50 символов, текст ≤ 180 */
export function formatBriefing(b: BriefingData): { title: string; body: string } {
  const icon = b.greeting === t('Доброе утро') ? '☀️' : b.greeting === t('Доброй ночи') ? '🌙' : '👋';
  let title = `${icon} ${b.greeting}${b.name ? ', ' + b.name : ''}!`;
  if (title.length > 50) title = `${icon} ${b.greeting}!`;

  const parts: string[] = [];
  const n = b.todayTasks.length;
  const od = b.overdue.length;
  const v = { n, tasks: tn(n, 'задача', 'задачи', 'задач'), od, overdue: tn(od, 'просрочена', 'просрочены', 'просрочено') };
  const first = n ? (od ? t('Сегодня {n} {tasks}, {od} {overdue}', v) : t('Сегодня {n} {tasks}', v)) : od ? t('На сегодня задач нет, {od} {overdue}', v) : t('На сегодня задач нет');
  parts.push(first);
  const main = b.top[0];
  if (main) parts.push(main.time ? t('Главное: {title} в {time}', { title: cut(main.title, 40), time: main.time }) : t('Главное: {title}', { title: cut(main.title, 40) }));
  // «первая задача» — именно задача; события — отдельной строкой
  const firstTimed = b.scheduled.find((x) => !isEvent(x));
  if (firstTimed && firstTimed !== main) parts.push(t('Первая задача в {time}', { time: firstTimed.time ?? '' }));
  const ev = b.events[0];
  if (ev) {
    const more = b.events.length - 1;
    const what = ev.time ? t('{title} в {time}', { title: cut(ev.title, 34), time: ev.time }) : cut(ev.title, 40);
    parts.push(more ? t('События: {what} и ещё {n}', { what, n: more }) : t('Событие: {what}', { what }));
  }
  const habitsLeft = b.habits.filter((h) => !h.done).length;
  if (habitsLeft) parts.push(t('Привычки: {n}', { n: habitsLeft }));
  const g = b.goals[0];
  if (g) parts.push(t('Срок «{title}» {when}', { title: cut(g.title, 30), when: relDay(g.date, b.today) }));
  const p = b.payments[0];
  if (p) {
    const vars = { title: cut(p.title, 24), amount: `${p.income ? '+' : ''}${fmtMoney(p.amount, p.currency)}`, when: relDay(p.date, b.today) };
    parts.push(p.income ? t('Поступление {title} {amount} {when}', vars) : t('Платёж {title} {amount} {when}', vars));
  }
  if (b.yesterday.count) parts.push(t('Вчера сделано: {n}', { n: b.yesterday.count }));

  let body = '';
  for (const part of parts) {
    const next = body ? `${body}. ${part}` : part;
    if (next.length + 1 > 180) break;
    body = next;
  }
  return { title, body: cut(body ? body + '.' : '', 180) };
}

/**
 * Брифинг для утреннего уведомления (без ИИ, работает офлайн).
 * Заголовок ≤ 50 символов, текст ≤ 180.
 */
export async function buildBriefing(): Promise<{ title: string; body: string; data: BriefingData }> {
  const data = computeBriefing(await loadBriefingInputs());
  return { ...formatBriefing(data), data };
}

// ---------- ИИ-сводка (кэш на день) ----------

const AI_CACHE = 'sm-assistant-brief';

/** План из кэша — только того же дня и того же языка интерфейса (записи без языка — из версий до 1.63, они русские) */
export function cachedAiBrief(today = todayYmd(), l: Lang = uiLang): string | null {
  try {
    const raw = JSON.parse(localStorage.getItem(AI_CACHE) ?? 'null') as { date?: string; text?: string; lang?: string } | null;
    return raw && raw.date === today && (raw.lang ?? 'ru') === l && typeof raw.text === 'string' ? raw.text : null;
  } catch {
    return null;
  }
}

function saveAiBrief(text: string, today: string, l: Lang) {
  try {
    localStorage.setItem(AI_CACHE, JSON.stringify({ date: today, text, lang: l }));
  } catch {
    /* хранилище недоступно — просто без кэша */
  }
}

/** Подписи данных для ИИ: русские — для русского интерфейса, английские — для остальных (язык ответа задаёт подсказка) */
const BRIEF_WORDS = {
  ru: {
    now: (date: string, _ymd: string, time: string) => `Сегодня: ${date}. Сейчас ${time}.`,
    tasks: 'Задачи на сегодня',
    noTasks: 'Задач на сегодня нет.',
    prio: (p: number) => `приоритет ${p === 1 ? 'высокий' : p === 2 ? 'средний' : 'низкий'}`,
    overdue: 'Просрочено',
    due: 'срок',
    habits: 'Привычки на сегодня',
    goals: 'Сроки целей на неделе',
    payments: 'Платежи и поступления на неделе',
    yesterday: 'Вчера выполнено задач',
    moods: 'Настроение за последние дни',
  },
  other: {
    now: (date: string, ymd: string, time: string) => `Today: ${date} (${ymd}). Current time: ${time}.`,
    tasks: 'Tasks for today',
    noTasks: 'No tasks for today.',
    prio: (p: number) => `priority ${p === 1 ? 'high' : p === 2 ? 'medium' : 'low'}`,
    overdue: 'Overdue',
    due: 'due',
    habits: 'Habits for today (✓ = done)',
    goals: 'Goal deadlines this week',
    payments: 'Payments and income this week',
    yesterday: 'Tasks completed yesterday',
    moods: 'Mood over the last days',
  },
};

/** Данные дня текстом для ИИ: подписи на русском (русский интерфейс) или английском (остальные) */
export function briefingAsText(b: BriefingData, l: Lang = uiLang, now = new Date()): string {
  const w = l === 'ru' ? BRIEF_WORDS.ru : BRIEF_WORDS.other;
  const line = (x: TaskItem) => `${x.time ? x.time + ' ' : ''}${x.title}${x.priority ? ` (${w.prio(x.priority)})` : ''}`;
  const lines = [w.now(b.dateLabel, b.today, now.toTimeString().slice(0, 5))];
  lines.push(b.todayTasks.length ? `${w.tasks} (${b.todayTasks.length}):\n${b.todayTasks.slice(0, 15).map((x) => '- ' + line(x)).join('\n')}` : w.noTasks);
  if (b.overdue.length) lines.push(`${w.overdue} (${b.overdue.length}):\n${b.overdue.slice(0, 8).map((x) => `- ${x.title} (${w.due} ${x.date})`).join('\n')}`);
  if (b.habits.length) lines.push(`${w.habits}: ${b.habits.map((h) => `${h.name}${h.done ? ' ✓' : ''}`).join(', ')}`);
  if (b.goals.length) lines.push(`${w.goals}: ${b.goals.map((g) => `${g.title} — ${g.date}`).join('; ')}`);
  if (b.payments.length) lines.push(`${w.payments}: ${b.payments.slice(0, 5).map((p) => `${p.title} ${p.income ? '+' : '−'}${fmtMoney(p.amount, p.currency)} — ${p.date}`).join('; ')}`);
  lines.push(`${w.yesterday}: ${b.yesterday.count}${b.yesterday.titles.length ? ` (${b.yesterday.titles.join(', ')})` : ''}.`);
  if (b.moods.length) lines.push(`${w.moods}: ${b.moods.map((m) => m.mood).join(' ')}`);
  return lines.join('\n\n');
}

/**
 * Подсказка для ИИ-плана на день на языке интерфейса. Русская — для русского интерфейса;
 * для английского, казахского и испанского — английская с явным языком ответа: русская подсказка
 * с «Пиши по-русски» и русскими подписями данных перебивала правило языка, и план приходил по-русски (обращение №20).
 */
export function aiBriefPrompt(b: BriefingData, l: Lang = uiLang, now = new Date()): { system: string; user: string } {
  const system =
    l === 'ru'
      ? `Ты — тёплый и практичный личный ассистент в приложении SuperMind. По данным пользователя составь короткий мотивирующий план на день.
Формат (Markdown, без заголовков и таблиц):
- одна живая фраза-приветствие${b.name ? ` (имя: ${b.name})` : ''};
- 3–5 пунктов плана «- **время или блок дня** — что сделать», самое важное — первым, учитывай задачи со временем и просрочку;
- в конце одна строка с советом или поддержкой.
Не больше 110 слов. Пиши по-русски, конкретно, без воды и без выдуманных задач.`
      : `You are a warm and practical personal assistant in the SuperMind app. Using the user's data, write a short motivating plan for the day.
Format (Markdown, no headings or tables):
- one lively greeting line${b.name ? ` (name: ${b.name})` : ''};
- 3–5 plan items «- **time or part of the day** — what to do», the most important first; take into account tasks with a set time and overdue tasks;
- one closing line with a tip or encouragement.
At most 110 words. Write in ${LANG_NAME[l]}, concretely, without filler and without inventing tasks. Keep the titles of the user's tasks as they are written.`;
  return { system, user: briefingAsText(b, l, now) };
}

/** Попросить ИИ о коротком мотивирующем плане на день на языке интерфейса (ответ кэшируется до конца дня) */
export async function aiBrief(b: BriefingData, opts: { onText?: (s: string) => void; signal?: AbortSignal } = {}): Promise<string> {
  const p = aiBriefPrompt(b);
  const text = await streamText({
    system: p.system,
    messages: [{ role: 'user', content: p.user }],
    effort: 'low',
    onText: opts.onText,
    signal: opts.signal,
  });
  const clean = text.trim();
  if (clean) saveAiBrief(clean, b.today, uiLang);
  return clean;
}
