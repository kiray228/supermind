/**
 * Цели, сферы жизни и колесо баланса (как в MyLife).
 * Хранятся одним ключом 'goals'; у каждой сущности верхнего уровня есть id и updatedAt —
 * синхронизация сливает массивы по id, удалённые запоминаются в gone.
 */
import type { TaskItem } from '../tasks/model';
import { daysBetween, isEvent, mondayOf, MONTHS, shortDate } from '../tasks/model';
import { addDaysYmd, fromYmd, todayYmd, toYmd } from '../utils/mapTasks';
import { accountFlows, normalizeSavings, savingsFinance, savingsInfo, savingsNext } from './savings';
import { findHabit, habitData, habitEvents, habitTargetValue } from './habitLink';
import { intlDates, isEn, isEs, LOCALE, more, t, tn } from '../i18n/index';
import { fmtDate, monthYear } from '../i18n/dates';
import type { YearKey, YearPlan } from '../year/plan';

export type GoalPeriod = 'year' | 'quarter' | 'month' | 'week' | 'custom';
export type GoalStatus = 'active' | 'done' | 'paused' | 'archived';
/** manual — ползунок, stages — этапы и шаги, target — числовая цель, tasks — связанные задачи, savings — копилка (остаток счёта в Финансах) */
export type ProgressMode = 'manual' | 'stages' | 'target' | 'tasks' | 'savings';
export type GoalPriority = 0 | 1 | 2 | 3;

export interface LifeArea {
  id: string;
  updatedAt: number;
  name: string;
  emoji: string;
  color: string;
  order: number;
}

export interface GoalStep {
  id: string;
  title: string;
  done: boolean;
  doneAt?: number;
  /** созданная из шага задача */
  taskId?: string;
}

export interface GoalStage {
  id: string;
  title: string;
  deadline?: string;
  steps: GoalStep[];
  /** задачи этапа (созданные или привязанные) */
  taskIds: string[];
  /** ручная отметка для этапа без шагов и задач */
  done?: boolean;
  /** когда отметили этап (для графика прогресса; у старых отметок нет) */
  doneAt?: number;
}

export interface GoalTarget {
  start: number;
  target: number;
  current: number;
  unit: string;
  /** шаг кнопок +/− */
  step: number;
  /** значение считается само по привычке (дни с отметкой или сумма счётчика с начала цели); current — последнее посчитанное */
  habitId?: string;
}

/** Копилка: сколько накопить и на каком счёте лежат деньги */
export interface GoalSavings {
  /** счёт в Финансах */
  accountId: string;
  /** сколько накопить (в валюте цели) */
  amount: number;
  /** валюта цели (обычно — валюта счёта) */
  currency: string;
  /** остаток счёта при создании, который не засчитывается (нет — считается весь остаток) */
  base?: number;
}

export interface GoalHistoryEntry {
  id: string;
  at: number;
  text: string;
  /** изменение числовой цели */
  delta?: number;
  /** ручной процент после изменения (kind 'manual'; у старых записей — только в тексте) */
  pct?: number;
  kind?: 'manual' | 'target' | 'step' | 'status' | 'info' | 'checkin';
  /** обзор недели: как идёт цель (kind 'checkin'; старые версии видят только текст) */
  mood?: CheckinMood;
}

/** Как идёт цель по ощущениям: по плану / есть риски / не успеваю */
export type CheckinMood = 'good' | 'ok' | 'bad';

export interface Goal {
  id: string;
  updatedAt: number;
  createdAt: number;
  title: string;
  emoji: string;
  /** «зачем мне это» */
  why: string;
  /** «чем себя награжу», когда цель будет достигнута (необязательное поле) */
  reward?: string;
  notes: string;
  areaId?: string;
  period: GoalPeriod;
  start: string;
  deadline?: string;
  priority: GoalPriority;
  status: GoalStatus;
  mode: ProgressMode;
  /** процент для ручного режима */
  manual: number;
  target?: GoalTarget;
  /** режим «Копилка» (необязательное поле: старые версии его просто не знают) */
  savings?: GoalSavings;
  stages: GoalStage[];
  /** задачи, связанные с целью напрямую */
  taskIds: string[];
  /** привычки, которые ведут к цели (необязательное поле: старые версии его не знают и сохраняют как есть) */
  habitIds?: string[];
  history: GoalHistoryEntry[];
  completedAt?: number;
  /**
   * План ещё не составлен: цель завели с одним «первым маленьким шагом», остальные добавляются по ходу.
   * Доля «1 шаг из 1» тут ничего не значит, поэтому 100%, темпа и вех нет — цель завершает сам человек.
   * Поле снимается, когда шагов стало достаточно (settlePlan). Старые версии его не знают и сохраняют.
   */
  unplanned?: boolean;
}

export interface WheelSnapshot {
  id: string;
  updatedAt: number;
  date: string;
  /** areaId → 1..10 */
  scores: Record<string, number>;
  note: string;
}

export type GoalsView = 'active' | 'areas' | 'done';

export interface GoalsPrefs {
  view: GoalsView;
  /** до какой даты (YYYY-MM) не напоминать оценить колесо */
  wheelSnooze?: string;
  /** последний обзор целей (YYYY-MM-DD) */
  reviewAt?: string;
  /** до какого дня включительно не предлагать обзор */
  reviewSnooze?: string;
  /** не напоминать об обзоре недели */
  reviewOff?: boolean;
  /** «План на 2027»: у каждого года свой ключ — слияние устройств берёт их по отдельности */
  [year: YearKey]: YearPlan | undefined;
  updatedAt: number;
}

export interface GoalsData {
  version: 1;
  goals: Goal[];
  areas: LifeArea[];
  wheel: WheelSnapshot[];
  prefs: GoalsPrefs;
  gone?: Record<string, number>;
}

// ---------- Значения по умолчанию ----------

export const AREA_COLORS = ['#22c55e', '#3b82f6', '#f59e0b', '#ec4899', '#f97316', '#a855f7', '#14b8a6', '#6366f1', '#ef4444', '#64748b'];

/** Сферы по умолчанию. id постоянные — на разных устройствах не появятся дубликаты */
const DEFAULT_AREAS: [string, string, string, string][] = [
  ['area-health', t('Здоровье'), '💪', '#22c55e'],
  ['area-career', t('Карьера'), '💼', '#3b82f6'],
  ['area-finance', t('Финансы'), '💰', '#f59e0b'],
  ['area-love', t('Отношения'), '❤️', '#ec4899'],
  ['area-family', t('Семья'), '👨‍👩‍👧', '#f97316'],
  ['area-growth', t('Саморазвитие'), '📚', '#a855f7'],
  ['area-fun', t('Отдых и хобби'), '🎨', '#14b8a6'],
  ['area-social', t('Окружение'), '🤝', '#6366f1'],
];

export function defaultAreas(): LifeArea[] {
  // updatedAt = 1: любая правка пользователя на другом устройстве побеждает
  return DEFAULT_AREAS.map(([id, name, emoji, color], order) => ({ id, name, emoji, color, order, updatedAt: 1 }));
}

export const DEFAULT_GOALS_PREFS: GoalsPrefs = { view: 'active', updatedAt: 0 };

export function emptyGoalsData(): GoalsData {
  return { version: 1, goals: [], areas: defaultAreas(), wheel: [], prefs: { ...DEFAULT_GOALS_PREFS }, gone: {} };
}

export const GOAL_EMOJIS = ['🎯', '🏆', '🚀', '⭐', '💪', '🏃', '🧘', '🥗', '💼', '📈', '💰', '🏠', '🚗', '✈️', '❤️', '👨‍👩‍👧', '📚', '🎓', '🗣️', '🎨', '🎸', '📷', '🌱', '🤝'];

export const PERIODS: { v: GoalPeriod; label: string; group: string }[] = [
  { v: 'year', label: t('Год'), group: t('Цели на год') },
  { v: 'quarter', label: t('Квартал'), group: t('Цели на квартал') },
  { v: 'month', label: t('Месяц'), group: t('Цели на месяц') },
  { v: 'week', label: t('Неделя'), group: t('Цели на неделю') },
  { v: 'custom', label: t('Свой срок'), group: t('Свой срок') },
];

export const STATUS_LABEL: Record<GoalStatus, string> = {
  active: t('Активна'),
  done: t('Выполнена'),
  paused: t('Отложена'),
  archived: t('В архиве'),
};

export const MODES: { v: ProgressMode; label: string; hint: string }[] = [
  { v: 'stages', label: t('Этапы'), hint: t('Прогресс по выполненным шагам этапов') },
  { v: 'target', label: t('Число'), hint: t('Например, 12 книг или 100 км') },
  { v: 'tasks', label: t('Задачи'), hint: t('Прогресс по выполненным связанным задачам') },
  { v: 'manual', label: t('Вручную'), hint: t('Процент выполнения задаёте сами') },
  { v: 'savings', label: t('Копилка'), hint: t('Деньги на счёте в Финансах — прогресс по остатку') },
];

export const GOAL_PRIORITIES: { v: GoalPriority; label: string; color: string }[] = [
  { v: 0, label: t('Нет'), color: 'var(--text-3)' },
  { v: 3, label: t('Низкий'), color: '#3b82f6' },
  { v: 2, label: t('Средний'), color: '#f97316' },
  { v: 1, label: t('Высокий'), color: '#ef4444' },
];

// ---------- Нормализация ----------

export function normalizeGoal(g: Partial<Goal> & { id: string }): Goal {
  const now = Date.now();
  const savings = normalizeSavings(g.savings);
  const out: Goal = {
    updatedAt: now,
    createdAt: g.updatedAt ?? now,
    title: '',
    emoji: '🎯',
    why: '',
    notes: '',
    period: 'custom',
    start: todayYmd(),
    priority: 0,
    status: 'active',
    mode: 'stages',
    manual: 0,
    ...g,
    stages: (g.stages ?? []).map((s) => ({ ...s, steps: s.steps ?? [], taskIds: s.taskIds ?? [] })),
    taskIds: g.taskIds ?? [],
    history: g.history ?? [],
  };
  // битую копилку отбрасываем: цель покажет «выберите счёт»
  if (savings) out.savings = savings;
  else delete out.savings;
  if (Array.isArray(g.habitIds)) out.habitIds = g.habitIds.filter((x) => typeof x === 'string' && x);
  else delete out.habitIds;
  if (typeof g.reward !== 'string' || !g.reward.trim()) delete out.reward;
  if (g.unplanned !== true) delete out.unplanned;
  return out;
}

export function normalizeGoalsData(raw: Partial<GoalsData> | undefined | null): GoalsData {
  if (!raw || typeof raw !== 'object') return emptyGoalsData();
  return {
    version: 1,
    goals: (raw.goals ?? []).filter((g) => g && g.id).map(normalizeGoal),
    areas: (raw.areas ?? []).filter((a) => a && a.id).map((a, i) => ({ ...a, order: a.order ?? i, updatedAt: a.updatedAt ?? 1 })),
    wheel: (raw.wheel ?? []).filter((w) => w && w.id).map((w) => ({ ...w, scores: w.scores ?? {}, note: w.note ?? '' })),
    prefs: { ...DEFAULT_GOALS_PREFS, ...(raw.prefs ?? {}) },
    gone: raw.gone ?? {},
  };
}

export const sortedAreas = (d: GoalsData) => [...d.areas].sort((a, b) => a.order - b.order);

// ---------- Периоды и сроки ----------

/** Границы периода, в который попадает ref (n — сдвиг на n периодов вперёд) */
export function periodRange(p: GoalPeriod, ref = todayYmd(), n = 0): { start: string; end: string } | null {
  const d = fromYmd(ref);
  const y = d.getFullYear();
  const m = d.getMonth();
  switch (p) {
    case 'year':
      return { start: `${y + n}-01-01`, end: `${y + n}-12-31` };
    case 'quarter': {
      const q = Math.floor(m / 3) + n;
      return { start: toYmd(new Date(y, q * 3, 1)), end: toYmd(new Date(y, q * 3 + 3, 0)) };
    }
    case 'month':
      return { start: toYmd(new Date(y, m + n, 1)), end: toYmd(new Date(y, m + n + 1, 0)) };
    case 'week': {
      const s = addDaysYmd(mondayOf(ref), n * 7);
      return { start: s, end: addDaysYmd(s, 6) };
    }
    default:
      return null;
  }
}

const QUARTERS = ['I', 'II', 'III', 'IV'];

export function periodLabel(g: Pick<Goal, 'period' | 'start' | 'deadline'>): string {
  const d = fromYmd(g.start);
  const y = d.getFullYear();
  switch (g.period) {
    case 'year':
      return t('{y} год', { y });
    case 'quarter':
      return t('{q} квартал {y}', { q: isEn || isEs || more ? Math.floor(d.getMonth() / 3) + 1 : QUARTERS[Math.floor(d.getMonth() / 3)], y });
    case 'month':
      return monthYear(d, MONTHS[d.getMonth()]);
    case 'week':
      return t('Неделя {from} – {to}', { from: shortDate(g.start), to: shortDate(g.deadline ?? addDaysYmd(g.start, 6)) });
    default:
      return g.deadline ? t('до {date}', { date: fullDate(g.deadline) }) : t('Без срока@@goal');
  }
}

/** «5 окт 2026» / «2026 ж. 5 қаз.» */
export function fullDate(ymd: string): string {
  if (intlDates) return fmtDate(fromYmd(ymd), { day: 'numeric', month: 'short', year: 'numeric' });
  return isEn ? `${shortDate(ymd)}, ${fromYmd(ymd).getFullYear()}` : `${shortDate(ymd)} ${fromYmd(ymd).getFullYear()}`;
}

export interface DeadlineInfo {
  text: string;
  state: 'overdue' | 'soon' | 'ok' | 'none' | 'done';
  days?: number;
}

export function deadlineInfo(g: Pick<Goal, 'deadline' | 'status' | 'completedAt'>, today = todayYmd()): DeadlineInfo {
  if (g.status === 'done') return { text: g.completedAt ? t('выполнена {date}', { date: shortDate(toYmd(new Date(g.completedAt))) }) : t('выполнена'), state: 'done' };
  if (!g.deadline) return { text: t('без срока@@goal'), state: 'none' };
  const n = daysBetween(today, g.deadline);
  if (n < 0) return { text: t('просрочена на {n} {days}', { n: -n, days: tn(-n, 'день', 'дня', 'дней') }), state: 'overdue', days: n };
  if (n === 0) return { text: t('последний день'), state: 'soon', days: 0 };
  return { text: t('{left} {n} {days}', { left: tn(n, 'остался', 'осталось', 'осталось'), n, days: tn(n, 'день', 'дня', 'дней') }), state: n <= 7 ? 'soon' : 'ok', days: n };
}

/** Какая доля срока уже прошла (0..100) */
export function timeElapsed(g: Pick<Goal, 'start' | 'deadline'>, today = todayYmd()): number | null {
  if (!g.deadline) return null;
  const total = daysBetween(g.start, g.deadline) + 1;
  if (total <= 0) return 100;
  return clamp(Math.round(((daysBetween(g.start, today) + 1) / total) * 100), 0, 100);
}

/**
 * Отстаёт ли цель от графика. Срок считаем с начала периода, но не раньше дня создания:
 * цель «на этот год», заведённая в ноябре, не должна сразу просить «ускориться».
 */
export function behindPace(g: Pick<Goal, 'start' | 'deadline' | 'createdAt'>, pct: number, today = todayYmd()): boolean {
  if (pct >= 100 || !g.deadline) return false;
  const e = timeElapsed({ start: paceFrom(g), deadline: g.deadline }, today);
  return e !== null && e > pct + 15;
}

/** С какого дня считать темп: начало периода, но не раньше дня создания цели */
export function paceFrom(g: Pick<Goal, 'start' | 'deadline' | 'createdAt'>): string {
  const created = g.createdAt ? toYmd(new Date(g.createdAt)) : g.start;
  return created > g.start && (!g.deadline || created <= g.deadline) ? created : g.start;
}

// ---------- Темп и прогноз (как линия темпа в Strides) ----------

/** ahead — опережает, on — в графике, behind — отстаёт, late — срок прошёл, none — темп не считается */
export type PaceState = 'ahead' | 'on' | 'behind' | 'late' | 'none';

/** Сколько надо делать, чтобы успеть: amount единиц за период */
export interface PaceNeed {
  amount: number;
  /** end — до срока (осталось меньше периода) */
  per: 'day' | 'week' | 'month' | 'end';
  /** что считаем: число цели (unit — её единица), шаги, задачи или проценты */
  kind: 'target' | 'steps' | 'tasks' | 'pct';
  unit: string;
}

export interface PaceInfo {
  state: PaceState;
  /** сколько процентов ожидалось к сегодня по ровной линии от начала до срока */
  expected: number;
  /** pct − expected */
  diff: number;
  /** когда при нынешнем темпе дойдём до 100% (YYYY-MM-DD); нет — движения пока нет или срока не хватит на расчёт */
  forecast?: string;
  /** прирост в день (проценты), по которому считали прогноз */
  rate?: number;
  need?: PaceNeed;
}

/** допуск: в пределах ±10% от линии — «в графике» */
const PACE_TOL = 10;

/**
 * Темп цели: ожидаемый к сегодня процент (ровная линия от начала до срока), отставание или опережение,
 * прогноз даты при нынешнем темпе и сколько нужно делать, чтобы успеть.
 * rate — прирост в день за последние недели (из графика); нет — средний с начала.
 */
export function goalPace(g: Goal, info: ProgressInfo, today = todayYmd(), rate?: number): PaceInfo {
  const pct = info.pct;
  const none: PaceInfo = { state: 'none', expected: 0, diff: 0 };
  if (g.status !== 'active' || pct >= 100) return none;
  // без плана темпа нет: неизвестно, сколько всего шагов. Прошедший срок — виден
  if (isUnplanned(g)) return g.deadline && today > g.deadline ? { ...none, state: 'late' } : none;
  const from = paceFrom(g);
  if (today < from) return none;
  const days = daysBetween(from, today) + 1;
  const r = rate ?? (pct > 0 ? pct / days : 0);
  // прогноз — только когда есть движение и прошло хотя бы три дня (иначе темп случайный)
  const ahead = r > 0 ? Math.ceil((100 - pct) / r) : Infinity;
  // темп такой медленный, что прогноз — через десятилетия: не показываем
  const forecast = days >= 3 && ahead <= 3650 ? addDaysYmd(today, ahead) : undefined;
  if (!g.deadline) return { ...none, ...(forecast ? { forecast, rate: r } : {}) };
  const expected = timeElapsed({ start: from, deadline: g.deadline }, today) ?? 0;
  const diff = pct - expected;
  const state: PaceState = today > g.deadline ? 'late' : expected >= 15 && diff < -PACE_TOL ? 'behind' : diff > PACE_TOL ? 'ahead' : 'on';
  const out: PaceInfo = { state, expected, diff, ...(forecast ? { forecast, rate: r } : {}) };
  const need = paceNeed(g, info, today);
  if (need) out.need = need;
  return out;
}

/** Сколько делать в день / неделю / месяц, чтобы успеть к сроку (null — без срока, срок прошёл или делать нечего) */
export function paceNeed(g: Goal, info: ProgressInfo, today = todayYmd()): PaceNeed | null {
  if (!g.deadline || today > g.deadline || info.pct >= 100) return null;
  const daysLeft = daysBetween(today, g.deadline) + 1;
  let left = 0;
  let kind: PaceNeed['kind'] = 'pct';
  let unit = '';
  switch (g.mode) {
    case 'target': {
      const tg = targetNow(g);
      if (!tg || tg.target === tg.start) return null;
      left = Math.abs(tg.target - tg.current);
      kind = 'target';
      unit = tg.unit;
      break;
    }
    case 'stages':
    case 'tasks':
      if (!info.total) return null;
      left = info.total - (info.pct / 100) * info.total;
      kind = g.mode === 'stages' ? 'steps' : 'tasks';
      break;
    case 'manual':
      left = 100 - info.pct;
      break;
    default:
      // у копилки свои подсказки (сумма в месяц) — в окне копилки
      return null;
  }
  if (left <= 0) return null;
  const perDay = left / daysLeft;
  // период, в котором выходит хотя бы одна единица (не «0,1 книги в день», а «1 книга в неделю»)
  const periods: [PaceNeed['per'], number][] = [
    ['day', 1],
    ['week', 7],
    ['month', 30],
  ];
  let [per, n] = periods[periods.length - 1];
  for (const p of periods)
    if (perDay * p[1] >= 1) {
      [per, n] = p;
      break;
    }
  // до срока меньше периода — всё оставшееся «до срока»
  if (per !== 'day' && daysLeft <= n) per = 'end';
  const raw = per === 'end' ? left : perDay * n;
  const amount = raw >= 10 ? Math.ceil(raw) : Math.ceil(raw * 10) / 10;
  return { amount, per, kind, unit };
}

/** «Отстаёт на 12%», «В графике», «Опережает на 8%» */
export function paceLabel(p: PaceInfo): string {
  switch (p.state) {
    case 'behind':
      return t('Отстаёт на {n}%', { n: Math.round(-p.diff) });
    case 'ahead':
      return t('Опережает на {n}%', { n: Math.round(p.diff) });
    case 'on':
      return t('В графике');
    case 'late':
      return t('Срок прошёл');
    default:
      return '';
  }
}

/** Короткая метка для строки цели: «отстаёт», «в графике», «опережает» */
export function paceShort(p: PaceInfo): string {
  return p.state === 'behind' ? t('отстаёт') : p.state === 'ahead' ? t('опережает') : p.state === 'on' ? t('в графике') : '';
}

/** «+2 книги в неделю», «≈3 шага в неделю», «+5% в день» */
export function needText(n: PaceNeed): string {
  const per = n.per === 'day' ? t('в день') : n.per === 'week' ? t('в неделю') : n.per === 'month' ? t('в месяц') : t('до срока');
  const num = fmtNum(n.amount);
  if (n.kind === 'target') return t('+{amount} {per}', { amount: `${num}${n.unit ? ' ' + n.unit : ''}`, per });
  if (n.kind === 'pct') return t('+{amount} {per}', { amount: `${num}%`, per });
  // доли шагов — «≈1,5 шага»
  const whole = Number.isInteger(n.amount);
  const word = n.kind === 'steps' ? (whole ? tn(n.amount, 'шаг', 'шага', 'шагов') : tn(2, 'шаг', 'шага', 'шагов')) : whole ? tn(n.amount, 'задача', 'задачи', 'задач') : tn(2, 'задача', 'задачи', 'задач');
  return t('≈{n} {what} {per}', { n: num, what: word, per });
}

// ---------- Прогресс ----------

/** Поиск задачи по id; kids — подзадачи (задачи из пунктов чек-листа, parentId), если поиск их знает */
export type TaskLookup = ((id: string) => TaskItem | undefined) & { kids?: (id: string) => TaskItem[] };

export function makeTaskLookup(tasks: TaskItem[] | undefined): TaskLookup {
  const m = new Map<string, TaskItem>();
  const kids = new Map<string, TaskItem[]>();
  for (const t of tasks ?? []) {
    if (t.deleted) continue;
    m.set(t.id, t);
    if (t.parentId) {
      const list = kids.get(t.parentId);
      if (list) list.push(t);
      else kids.set(t.parentId, [t]);
    }
  }
  const look: TaskLookup = (id) => m.get(id);
  look.kids = (id) => kids.get(id) ?? [];
  return look;
}

export const taskClosed = (t: TaskItem) => t.done || !!t.wontDo;
export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** Подзадачи задачи: пункты чек-листа и задачи, сделанные из пунктов (parentId). null — подзадач нет */
export function taskSubs(t: TaskItem, look: TaskLookup): { done: number; total: number } | null {
  // у повторяющейся задачи чек-лист каждый раз начинается заново — частичный прогресс не копится
  if (t.repeat) return null;
  let done = 0;
  let total = 0;
  for (const c of t.checklist ?? []) {
    total++;
    if (c.done) done++;
  }
  for (const k of look.kids?.(t.id) ?? []) {
    total++;
    if (taskClosed(k)) done++;
  }
  return total ? { done, total } : null;
}

/**
 * Доля выполнения задачи 0..1: выполненная — 1; с подзадачами — доля выполненных подзадач
 * (2 из 4 пунктов — половина задачи); иначе 0. Так цель растёт по мере выполнения подзадач.
 */
export function taskShare(t: TaskItem, look: TaskLookup): number {
  if (taskClosed(t)) return 1;
  const s = taskSubs(t, look);
  // подзадачи все отмечены, а сама задача — нет: почти готово, но не 100%
  return s ? Math.min(s.done / s.total, 0.99) : 0;
}

/** Шаг выполнен: отмечен вручную или выполнена созданная из него задача */
export function stepDone(s: GoalStep, look: TaskLookup): boolean {
  if (s.done) return true;
  const t = s.taskId ? look(s.taskId) : undefined;
  return !!t && taskClosed(t);
}

/** Доля выполнения шага 0..1 (у шага-задачи — с её подзадачами) */
export function stepShare(s: GoalStep, look: TaskLookup): number {
  if (s.done) return 1;
  const t = s.taskId ? look(s.taskId) : undefined;
  return t ? taskShare(t, look) : 0;
}

/**
 * Единицы этапа: шаги и задачи. done — сколько выполнено целиком (для подписей «3 из 5»),
 * share — с долями подзадач (для процентов)
 */
export function stageUnits(st: GoalStage, look: TaskLookup): { done: number; total: number; share: number } {
  let done = 0;
  let total = 0;
  let share = 0;
  for (const s of st.steps) {
    total++;
    const v = stepShare(s, look);
    share += v;
    if (v >= 1) done++;
  }
  for (const id of st.taskIds) {
    const t = look(id);
    if (!t) continue;
    total++;
    const v = taskShare(t, look);
    share += v;
    if (v >= 1) done++;
  }
  if (!total) return { done: st.done ? 1 : 0, total: 1, share: st.done ? 1 : 0 };
  return { done, total, share };
}

export function stageDone(st: GoalStage, look: TaskLookup): boolean {
  const u = stageUnits(st, look);
  return u.done === u.total;
}

/** Все задачи цели: прямые, этапов и шагов (без повторов) */
export function linkedTaskIds(g: Goal): string[] {
  const s = new Set(g.taskIds);
  for (const st of g.stages) {
    for (const id of st.taskIds) s.add(id);
    for (const sp of st.steps) if (sp.taskId) s.add(sp.taskId);
  }
  return [...s];
}

/** Числовая цель с текущим значением: у цели «по привычке» — посчитанным по отметкам (если привычки загружены) */
export function targetNow(g: Pick<Goal, 'target' | 'start'>): GoalTarget | undefined {
  const tg = g.target;
  if (!tg?.habitId) return tg;
  const v = habitTargetValue(g);
  return v === null ? tg : { ...tg, current: v };
}

export function targetPercent(t: GoalTarget | undefined): number {
  if (!t || t.target === t.start) return 0;
  return clamp(((t.current - t.start) / (t.target - t.start)) * 100, 0, 100);
}

export interface ProgressInfo {
  /** 0..100, с долями подзадач */
  pct: number;
  /** выполнено целиком (шагов, задач) или текущее значение */
  done: number;
  total: number;
}

/** Цель без плана: шаги добавляются по одному, «сколько всего» неизвестно */
export const isUnplanned = (g: Pick<Goal, 'mode' | 'unplanned'>) => g.mode === 'stages' && !!g.unplanned;

/**
 * Прогресс цели без плана: растёт с каждым шагом, никогда не падает от нового шага и не доходит до 100%
 * (1 шаг — 20%, 4 — 50%, 12 — 75%). Это длина полосы, а не обещание: рядом показывается «3 шага сделано».
 */
const unplannedPct = (share: number) => (share / (share + 4)) * 100;

export function goalProgressInfo(g: Goal, look: TaskLookup): ProgressInfo {
  switch (g.mode) {
    case 'manual':
      return { pct: clamp(g.manual, 0, 100), done: 0, total: 0 };
    case 'target': {
      const tg = targetNow(g);
      return { pct: targetPercent(tg), done: tg?.current ?? 0, total: tg?.target ?? 0 };
    }
    case 'savings': {
      const s = savingsInfo(g);
      return { pct: s.reached ? 100 : s.pct, done: s.saved, total: s.amount };
    }
    case 'tasks': {
      let done = 0;
      let total = 0;
      let share = 0;
      for (const id of linkedTaskIds(g)) {
        const t = look(id);
        if (!t) continue;
        total++;
        const v = taskShare(t, look);
        share += v;
        if (v >= 1) done++;
      }
      return { pct: total ? (share / total) * 100 : 0, done, total };
    }
    default: {
      let done = 0;
      let total = 0;
      let share = 0;
      for (const st of g.stages) {
        const u = stageUnits(st, look);
        done += u.done;
        total += u.total;
        share += u.share;
      }
      if (isUnplanned(g)) return { pct: unplannedPct(share), done, total };
      return { pct: total ? (share / total) * 100 : 0, done, total };
    }
  }
}

/** Прогресс цели 0..100 без округления (для сравнений «дошли до 100%?»; выполненная — всегда 100) */
export function goalProgressRaw(g: Goal, look: TaskLookup): number {
  if (g.status === 'done') return 100;
  return goalProgressInfo(g, look).pct;
}

/** Прогресс цели 0..100 для показа: 100 — только когда дошли до конца (99,6% — это ещё 99) */
export function goalProgress(g: Goal, look: TaskLookup): number {
  const pct = goalProgressRaw(g, look);
  return pct >= 100 ? 100 : Math.min(99, Math.round(pct));
}

// ---------- График прогресса ----------

/** Точка графика: прогресс 0..100 на конец дня d */
export interface SeriesPoint {
  d: string;
  p: number;
}

/** Изменение прогресса в день d (в процентах) */
interface ProgressEvent {
  d: string;
  v: number;
}

const ymdOf = (ms: number | undefined) => (ms ? toYmd(new Date(ms)) : undefined);
/** Когда задачу закрыли: выполнили или «не буду делать» */
const closedDay = (t: TaskItem) => ymdOf(t.completedAt ?? t.updatedAt);

/** События одной единицы прогресса (задачи) с весом w: подзадачи по мере отметки, остаток — в день выполнения */
function taskEvents(t: TaskItem, look: TaskLookup, w: number, out: ProgressEvent[]) {
  const subs: (string | undefined)[] = [];
  let n = 0;
  if (!t.repeat) {
    for (const c of t.checklist ?? []) {
      n++;
      if (c.done) subs.push(ymdOf(c.doneAt));
    }
    for (const k of look.kids?.(t.id) ?? []) {
      n++;
      if (taskClosed(k)) subs.push(closedDay(k));
    }
  }
  if (taskClosed(t)) {
    const end = closedDay(t);
    let before = 0;
    for (const d of subs)
      if (d && end && d <= end) {
        out.push({ d, v: w / n });
        before += w / n;
      }
    if (end) out.push({ d: end, v: w - before });
    return;
  }
  // открытая задача: её доля (до 99%) — поровну на отмеченные подзадачи
  const share = taskShare(t, look) * w;
  if (!subs.length || !share) return;
  for (const d of subs) if (d) out.push({ d, v: share / subs.length });
}

/** События прогресса цели (что и когда её продвинуло); то, у чего нет даты, попадёт в начальную точку */
function progressEvents(g: Goal, look: TaskLookup, today: string): ProgressEvent[] {
  const out: ProgressEvent[] = [];
  switch (g.mode) {
    case 'target': {
      const tg = g.target;
      const span = tg ? tg.target - tg.start : 0;
      if (!tg || !span) break;
      // по привычке — по дням отметок
      const p = tg.habitId ? habitData() : null;
      const h = p ? findHabit(p, tg.habitId) : undefined;
      if (p && h) {
        for (const e of habitEvents(p.days ?? {}, h, g.start, today)) out.push({ d: e.d, v: (e.v / span) * 100 });
        break;
      }
      for (const x of g.history) if (x.kind === 'target' && x.delta) out.push({ d: toYmd(new Date(x.at)), v: (x.delta / span) * 100 });
      break;
    }
    case 'manual': {
      let prev = 0;
      for (const h of g.history) {
        if (h.kind !== 'manual') continue;
        // «Прогресс: 40%» — у старых записей число только в тексте
        const v = typeof h.pct === 'number' ? h.pct : Number(/(\d{1,3})\s*%/.exec(h.text)?.[1]);
        if (!Number.isFinite(v)) continue;
        out.push({ d: toYmd(new Date(h.at)), v: v - prev });
        prev = v;
      }
      break;
    }
    case 'savings': {
      const sv = g.savings;
      if (!sv || !(sv.amount > 0)) break;
      for (const f of accountFlows(savingsFinance(), sv.accountId, sv.currency, '0000', today)) out.push({ d: f.d, v: (f.v / sv.amount) * 100 });
      break;
    }
    case 'tasks': {
      const ids = linkedTaskIds(g).filter((id) => look(id));
      for (const id of ids) taskEvents(look(id)!, look, 100 / ids.length, out);
      break;
    }
    default: {
      let total = 0;
      for (const st of g.stages) total += stageUnits(st, look).total;
      if (!total) break;
      const w = 100 / total;
      for (const st of g.stages) {
        if (!st.steps.length && !st.taskIds.some((id) => look(id))) {
          const d = ymdOf(st.doneAt);
          if (st.done && d) out.push({ d, v: w });
          continue;
        }
        for (const s of st.steps) {
          const tk = s.taskId ? look(s.taskId) : undefined;
          if (s.done) {
            const d = ymdOf(s.doneAt);
            if (d) out.push({ d, v: w });
          } else if (tk) taskEvents(tk, look, w, out);
        }
        for (const id of st.taskIds) {
          const tk = look(id);
          if (tk) taskEvents(tk, look, w, out);
        }
      }
    }
  }
  return out;
}

/** На сколько процентов цель продвинулась за день (у цели без плана процент условный — 0) */
export function dayGain(g: Goal, look: TaskLookup, day: string): number {
  if (isUnplanned(g)) return 0;
  return progressEvents(g, look, day).reduce((s, e) => s + (e.d === day ? e.v : 0), 0);
}

/** Сколько раз цель двигали вперёд по дням с from по to: шаги, задачи и подзадачи, числа, проценты, пополнения */
export function moveDays(g: Goal, look: TaskLookup, from: string, to: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const e of progressEvents(g, look, to)) if (e.v > 0 && e.d >= from && e.d <= to) out.set(e.d, (out.get(e.d) ?? 0) + 1);
  return out;
}

/** С какого дня строить график: начало цели (не раньше создания) */
export function seriesFrom(g: Goal): string {
  return paceFrom(g);
}

/**
 * Прогресс по дням от начала цели до сегодня — для графика и «+12% за неделю».
 * Строится из того, что уже хранится: даты шагов, подзадач и задач, история числа и ручного процента,
 * движения счёта-копилки. Последняя точка всегда равна текущему прогрессу; изменения без даты — в первой.
 */
export function progressSeries(g: Goal, look: TaskLookup, today = todayYmd()): SeriesPoint[] {
  const from = seriesFrom(g);
  const end = g.status === 'done' && g.completedAt ? ymdOf(g.completedAt)! : today;
  if (end < from) return [];
  const now = goalProgressRaw(g, look);
  const ev = progressEvents(g, look, end).filter((e) => e.d <= end);
  const after = ev.filter((e) => e.d > from);
  const base = now - after.reduce((s, e) => s + e.v, 0);
  const byDay = new Map<string, number>();
  for (const e of after) byDay.set(e.d, (byDay.get(e.d) ?? 0) + e.v);
  const out: SeriesPoint[] = [];
  let p = base;
  // график не длиннее двух лет: дальше — по неделям хватит и последних 730 дней
  const start = daysBetween(from, end) > 730 ? addDaysYmd(end, -730) : from;
  if (start > from) for (const [d, v] of byDay) if (d <= start) p += v;
  for (let d = start; d <= end; d = addDaysYmd(d, 1)) {
    if (d > start) p += byDay.get(d) ?? 0;
    out.push({ d, p: clamp(p, 0, 100) });
  }
  // выполненная цель заканчивается на 100%
  if (g.status === 'done' && out.length) out[out.length - 1].p = 100;
  return out;
}

/** Прогресс n дней назад по графику (нет данных — null) */
export function seriesAt(s: SeriesPoint[], d: string): number | null {
  if (!s.length || d < s[0].d) return null;
  for (let i = s.length - 1; i >= 0; i--) if (s[i].d <= d) return s[i].p;
  return null;
}

/** Прирост за последние n дней (в процентах); null — цель моложе */
export function seriesGain(s: SeriesPoint[], days: number, today = todayYmd()): number | null {
  const was = seriesAt(s, addDaysYmd(today, -days));
  const now = seriesAt(s, today);
  return was === null || now === null ? null : now - was;
}

/**
 * Темп за последние недели (% в день) — для прогноза. Берём 4 недели (меньше — сколько есть, но не меньше недели);
 * без движения за это время — средний темп с начала
 */
export function recentRate(s: SeriesPoint[], today = todayYmd()): number | undefined {
  if (s.length < 8) return undefined;
  const days = Math.min(28, s.length - 1);
  const gain = seriesGain(s, days, today);
  if (gain === null) return undefined;
  // месяц без движения — прогноза нет (0), а не «средний с начала»
  return gain > 0 ? gain / days : s.length > 28 ? 0 : undefined;
}

export function fmtNum(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toLocaleString(LOCALE, { maximumFractionDigits: 2 });
}

/** Ближайшее действие по цели — и то, чем его отметить (карточка цели, «Сегодня», план недели) */
export type GoalMove =
  /** шаг этапа; taskId — из него сделана задача */
  | { kind: 'step'; id: string; stageId: string; taskId?: string; title: string }
  /** этап без шагов и задач */
  | { kind: 'stage'; id: string; title: string }
  /** связанная задача */
  | { kind: 'task'; id: string; title: string }
  /** число: прибавить delta (не больше, чем осталось; у цели «вниз» — отрицательная) */
  | { kind: 'number'; delta: number; left: string }
  /** число считается само по привычке — отмечают привычку */
  | { kind: 'habit'; left: string }
  /** ручной процент: прибавить delta */
  | { kind: 'percent'; delta: number }
  /** копилка: пополнить */
  | { kind: 'savings' }
  /** шагов впереди нет — придумать следующий; any — какие-то уже сделаны */
  | { kind: 'first'; any: boolean }
  /** всё сделано — завершить цель */
  | { kind: 'finish' };

/** Сколько прибавляет к ручному проценту одно касание */
const MANUAL_STEP = 10;

/** Открытая задача, которую можно отметить (событие календаря — нельзя) */
const canCheck = (t: TaskItem | undefined): t is TaskItem => !!t && !taskClosed(t) && !isEvent(t);

/** Следующее действие по цели; null — цель не в работе или данные ещё не загружены */
export function nextMove(g: Goal, look: TaskLookup): GoalMove | null {
  if (g.status === 'done') return null;
  if (g.mode === 'savings') {
    const s = savingsInfo(g);
    if (s.loading) return null;
    return s.reached ? { kind: 'finish' } : { kind: 'savings' };
  }
  const tg = g.mode === 'target' ? targetNow(g) : undefined;
  if (tg) {
    const up = tg.target >= tg.start;
    const rest = Math.round((up ? tg.target - tg.current : tg.current - tg.target) * 1000) / 1000;
    if (rest <= 0) return { kind: 'finish' };
    // число ещё не трогали, а первый шаг записан («Выбрать первые 3 книги») — начинают с него
    const steps = tg.current === tg.start ? g.stages.flatMap((st) => st.steps.map((s) => ({ s, st }))) : [];
    if (steps.length && !steps.some((x) => stepDone(x.s, look))) {
      const { s, st } = steps[0];
      return { kind: 'step', id: s.id, stageId: st.id, ...(s.taskId && look(s.taskId) ? { taskId: s.taskId } : {}), title: s.title };
    }
    const left = t('Осталось {amount}', { amount: `${fmtNum(rest)}${tg.unit ? ' ' + tg.unit : ''}` });
    // «по привычке» — пока привычка есть; удалили её — снова считаем вручную
    if (tg.habitId && habitTargetValue(g) !== null) return { kind: 'habit', left };
    const step = Math.min(tg.step > 0 ? tg.step : 1, rest);
    return { kind: 'number', delta: up ? step : -step, left };
  }
  if (g.mode === 'tasks') {
    for (const id of linkedTaskIds(g)) {
      const tk = look(id);
      if (canCheck(tk)) return { kind: 'task', id: tk.id, title: tk.title };
    }
  }
  for (const st of g.stages) {
    const s = st.steps.find((x) => !stepDone(x, look));
    if (s) return { kind: 'step', id: s.id, stageId: st.id, ...(s.taskId && look(s.taskId) ? { taskId: s.taskId } : {}), title: s.title };
    const tk = st.taskIds.map(look).find(canCheck);
    if (tk) return { kind: 'task', id: tk.id, title: tk.title };
    // этап без шагов (или задачи этапа удалены) отмечается целиком
    if (!st.steps.length && !st.taskIds.some((id) => look(id)) && !st.done) return { kind: 'stage', id: st.id, title: st.title };
  }
  const { pct, done } = goalProgressInfo(g, look);
  if (pct >= 100) return { kind: 'finish' };
  if (g.mode === 'manual') return { kind: 'percent', delta: Math.min(MANUAL_STEP, 100 - Math.round(pct)) };
  return { kind: 'first', any: done > 0 };
}

/** Следующий шаг словами — для карточки отложенной цели и ассистента */
export function nextStep(g: Goal, look: TaskLookup): string | null {
  if (g.status === 'done') return null;
  if (g.mode === 'savings') return savingsNext(g);
  const m = nextMove(g, look);
  switch (m?.kind) {
    case 'step':
    case 'stage':
    case 'task':
      return m.title;
    case 'number':
    case 'habit':
      return m.left;
    case 'finish':
      return g.mode === 'target' && g.target ? t('Цель по числу достигнута') : null;
    default:
      return null;
  }
}

/** Ближайший невыполненный этап со сроком */
export function currentStage(g: Goal, look: TaskLookup): GoalStage | undefined {
  return g.stages.find((s) => !stageDone(s, look));
}

/** Сортировка: сначала со сроком (ближайшие), затем по важности */
export function compareGoals(a: Goal, b: Goal): number {
  const da = a.deadline ?? '9999';
  const db = b.deadline ?? '9999';
  if (da !== db) return da < db ? -1 : 1;
  const pa = a.priority || 9;
  const pb = b.priority || 9;
  if (pa !== pb) return pa - pb;
  return a.createdAt - b.createdAt;
}

// ---------- Для календаря ----------

export interface GoalDue {
  id: string;
  goalId: string;
  title: string;
  date: string;
  emoji: string;
  kind: 'goal' | 'stage';
}

/** Сроки целей и их этапов в диапазоне [fromYmd, toYmd] (только активные цели) */
export function goalsDueBetween(data: GoalsData | null | undefined, fromYmd: string, toYmd: string, look?: TaskLookup): GoalDue[] {
  const out: GoalDue[] = [];
  if (!data) return out;
  for (const g of data.goals) {
    if (g.status !== 'active') continue;
    if (g.deadline && g.deadline >= fromYmd && g.deadline <= toYmd)
      out.push({ id: g.id, goalId: g.id, title: g.title, date: g.deadline, emoji: g.emoji, kind: 'goal' });
    for (const st of g.stages) {
      if (!st.deadline || st.deadline < fromYmd || st.deadline > toYmd) continue;
      // выполненный этап — без напоминаний (шаги могли быть выполнены через свои задачи)
      if (look ? stageDone(st, look) : st.steps.length ? st.steps.every((s) => s.done) : st.done) continue;
      out.push({ id: `${g.id}:${st.id}`, goalId: g.id, title: `${g.title}: ${st.title}`, date: st.deadline, emoji: g.emoji, kind: 'stage' });
    }
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

// ---------- Колесо баланса ----------

export function wheelSorted(d: GoalsData): WheelSnapshot[] {
  return [...d.wheel].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.updatedAt - a.updatedAt));
}

export function wheelAverage(s: WheelSnapshot, areas: LifeArea[]): number | null {
  const v = areas.map((a) => s.scores[a.id]).filter((x): x is number => typeof x === 'number');
  return v.length ? v.reduce((p, c) => p + c, 0) / v.length : null;
}

/** Самые слабые сферы (с наименьшей оценкой, до двух) */
export function weakestAreas(s: WheelSnapshot, areas: LifeArea[]): LifeArea[] {
  const rated = areas.filter((a) => typeof s.scores[a.id] === 'number');
  if (!rated.length) return [];
  const min = Math.min(...rated.map((a) => s.scores[a.id]));
  if (rated.every((a) => s.scores[a.id] === min)) return [];
  return rated.filter((a) => s.scores[a.id] === min).slice(0, 2);
}

/** Пора ли снова оценить колесо (нет оценок или последней больше 30 дней) */
export function wheelDue(d: GoalsData, today = todayYmd()): boolean {
  if (d.prefs.wheelSnooze && d.prefs.wheelSnooze >= today.slice(0, 7)) return false;
  const last = wheelSorted(d)[0];
  return !last || daysBetween(last.date, today) >= 30;
}

// ---------- Обзор недели ----------

/** Цель без движения столько дней и дольше — «застряла» */
export const STALL_DAYS = 14;
/** Особый id: openGoal(REVIEW_ID) открывает обзор недели (так его открывает напоминание) */
export const REVIEW_ID = '@review';

export const CHECKIN_MOODS: CheckinMood[] = ['good', 'ok', 'bad'];
const MOOD_EMOJI: Record<CheckinMood, string> = { good: '🟢', ok: '🟡', bad: '🔴' };
export const moodEmoji = (m: CheckinMood) => MOOD_EMOJI[m];
export function moodLabel(m: CheckinMood): string {
  return m === 'good' ? t('Идёт по плану') : m === 'ok' ? t('Есть риски') : t('Не успеваю');
}

/** Последний день, когда цель двигалась: шаг, число, процент, задача, копилка, смена статуса (не раньше начала) */
export function lastMoveDay(g: Goal, look: TaskLookup, today = todayYmd()): string {
  let last = paceFrom(g);
  for (const e of progressEvents(g, look, today)) if (e.v && e.d > last && e.d <= today) last = e.d;
  for (const h of g.history) {
    if (!h.kind || h.kind === 'info' || h.kind === 'checkin') continue;
    const d = ymdOf(h.at);
    if (d && d > last && d <= today) last = d;
  }
  return last;
}

/** Сколько дней цель без движения, если STALL_DAYS и больше (иначе null): только активные и недостигнутые */
export function stalledDays(g: Goal, look: TaskLookup, today = todayYmd()): number | null {
  if (g.status !== 'active' || goalProgress(g, look) >= 100) return null;
  const n = daysBetween(lastMoveDay(g, look, today), today);
  return n >= STALL_DAYS ? n : null;
}

/** Последняя отметка «как идёт» из обзора */
export function lastCheckin(g: Goal): GoalHistoryEntry | undefined {
  let best: GoalHistoryEntry | undefined;
  for (const h of g.history) if (h.kind === 'checkin' && (!best || h.at > best.at)) best = h;
  return best;
}

/** Пора ли предложить обзор: неделя с прошлого (или с появления первой цели), не скрыт и не выключен */
export function reviewDue(d: GoalsData, today = todayYmd()): boolean {
  if (d.prefs.reviewOff) return false;
  if (d.prefs.reviewSnooze && d.prefs.reviewSnooze >= today) return false;
  const active = d.goals.filter((g) => g.status === 'active');
  if (!active.length) return false;
  if (d.prefs.reviewAt) return daysBetween(d.prefs.reviewAt, today) >= 7;
  return active.some((g) => daysBetween(ymdOf(g.createdAt) ?? today, today) >= 7);
}

/** Цели для обзора: сначала те, что требуют внимания (застряли, отстают, просрочены), дальше — как в списке */
export function reviewGoals(d: GoalsData, look: TaskLookup, today = todayYmd()): Goal[] {
  const rank = (g: Goal) => {
    if (stalledDays(g, look, today) !== null) return 0;
    const s = goalPace(g, goalProgressInfo(g, look), today).state;
    return s === 'late' || s === 'behind' ? 1 : 2;
  };
  return d.goals
    .filter((g) => g.status === 'active')
    .map((g) => ({ g, r: rank(g) }))
    .sort((a, b) => a.r - b.r || compareGoals(a.g, b.g))
    .map((x) => x.g);
}

/** Итог обзора: сколько целей двинулось за неделю и сколько стоит */
export function weekSummary(d: GoalsData, look: TaskLookup, today = todayYmd()): { active: number; moved: number; stalled: number } {
  let moved = 0;
  let stalled = 0;
  const active = d.goals.filter((g) => g.status === 'active');
  for (const g of active) {
    if ((seriesGain(progressSeries(g, look, today), 7, today) ?? 0) > 0) moved++;
    if (stalledDays(g, look, today) !== null) stalled++;
  }
  return { active: active.length, moved, stalled };
}

/** Эта неделя (с понедельника): сколько шагов сделано, в какие дни и сколько целей стоит — строка вверху «Целей» */
export interface WeekMoves {
  /** понедельник … воскресенье: сколько раз двигали цели (будущие дни — 0) */
  days: number[];
  steps: number;
  stalled: number;
}

export function weekMoves(d: GoalsData, look: TaskLookup, today = todayYmd()): WeekMoves {
  const mon = mondayOf(today);
  const days = Array.from({ length: 7 }, () => 0);
  let stalled = 0;
  for (const g of d.goals) {
    // выполненная на этой неделе цель тоже двигалась
    if (g.status !== 'active' && g.status !== 'done') continue;
    for (const [day, n] of moveDays(g, look, mon, today)) days[daysBetween(mon, day)] += n;
    if (stalledDays(g, look, today) !== null) stalled++;
  }
  return { days, steps: days.reduce((a, b) => a + b, 0), stalled };
}

/** День обзора: воскресенье (тогда же напоминание) и понедельник — если в выходной не дошли руки */
export function isReviewDay(today = todayYmd()): boolean {
  const wd = fromYmd(today).getDay();
  return wd === 0 || wd === 1;
}

// ---------- Вехи ----------

/** Вехи пути: четверть, половина, три четверти (100% — сама цель, её празднует выполнение) */
export const MILESTONES = [25, 50, 75] as const;
export type Milestone = (typeof MILESTONES)[number];

/** Какую веху прогресс перешёл вверх (если сразу несколько — самую дальнюю); дошли до 100% или не перешли — null */
export function crossedMilestone(before: number, after: number): Milestone | null {
  if (after >= 100) return null;
  let out: Milestone | null = null;
  for (const m of MILESTONES) if (before < m && after >= m) out = m;
  return out;
}

export function milestoneText(m: Milestone, title: string): string {
  return m === 25 ? t('Четверть пути к «{title}» — так держать!', { title }) : m === 50 ? t('Половина пути к «{title}»!', { title }) : t('75% — финиш близко: «{title}»', { title });
}
