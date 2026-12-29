/**
 * Фокус: «Куда ушло время» (срезы по спискам и меткам), оценка дня, расписание фокуса и ритм дыхания.
 * Только чистые функции: окна и уведомления — в focus/Insights.tsx и tasks/sync.ts.
 */
import type { FocusSession, FocusSlot } from '../tasks/model';
import { t } from '../i18n/index';

const DAY = 86_400_000;

/** Дата «ГГГГ-ММ-ДД» по местному времени */
export function ymdOf(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Начало местных суток, мс */
const startOfDay = (ms: number) => {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};

const minOfHm = (hm: string): number => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hm);
  return m ? Math.min(23, +m[1]) * 60 + Math.min(59, +m[2]) : NaN;
};

// ================= Метки =================

/** Готовые метки сессии без задачи */
export const LABEL_PRESETS = [t('Работа'), t('Учёба'), t('Чтение'), t('Спорт'), t('Творчество')];
export const LABEL_MAX = 24;

export const cleanLabel = (s: string | undefined): string => (s ?? '').replace(/\s+/g, ' ').trim().slice(0, LABEL_MAX);

/** Свои метки: последние использованные (новые первыми), без готовых и повторов */
export function recentLabels(sessions: readonly FocusSession[], limit = 5): string[] {
  const out: string[] = [];
  const seen = new Set(LABEL_PRESETS.map((x) => x.toLowerCase()));
  const sorted = [...sessions].sort((a, b) => b.start - a.start);
  for (const s of sorted) {
    const l = cleanLabel(s.label);
    if (!l || seen.has(l.toLowerCase())) continue;
    seen.add(l.toLowerCase());
    out.push(l);
    if (out.length >= limit) break;
  }
  return out;
}

// ================= Куда ушло время =================

export type ReportPeriod = 'week' | 'month';
export const periodDays = (p: ReportPeriod) => (p === 'week' ? 7 : 30);

export interface TimeSlice {
  key: string;
  name: string;
  minutes: number;
  /** доля от итога, 0..1 */
  share: number;
  /** цвет списка; у меток и «Без метки» нет */
  color?: string;
  /** «Без метки» */
  none?: boolean;
}

export interface TimeReport {
  total: number;
  slices: TimeSlice[];
}

interface TaskLite {
  id: string;
  listId: string;
}
interface ListLite {
  id: string;
  name: string;
  color?: string;
  emoji?: string;
}

/**
 * Один общий срез: сессия с задачей — её список, без задачи — метка, иначе «Без метки».
 * Список и метка с одним названием («Работа») складываются вместе. Сорвавшиеся сессии тоже считаются: минуты были.
 * period — за сколько последних дней (включая сегодня); больше maxRows строк сворачиваются в «Другое».
 */
export function timeReport(
  sessions: readonly FocusSession[],
  tasks: readonly TaskLite[],
  lists: readonly ListLite[],
  today: string,
  period: ReportPeriod,
  maxRows = 7,
): TimeReport {
  const from = ymdOf(startOfDay(new Date(`${today}T12:00:00`).getTime()) - (periodDays(period) - 1) * DAY + 3_600_000);
  const taskList = new Map(tasks.map((x) => [x.id, x.listId]));
  const listById = new Map(lists.map((l) => [l.id, l]));
  const acc = new Map<string, TimeSlice>();
  let total = 0;
  for (const s of sessions) {
    if (!(s.minutes > 0)) continue;
    const day = ymdOf(s.start);
    if (day < from || day > today) continue;
    const list = s.taskId ? listById.get(taskList.get(s.taskId) ?? '') : undefined;
    const label = cleanLabel(s.label);
    const name = list ? `${list.emoji ? list.emoji + ' ' : ''}${list.name}` : label;
    const plain = list ? list.name : label;
    const key = plain ? `n:${plain.toLowerCase()}` : 'none';
    const cur = acc.get(key) ?? { key, name: name || t('Без метки'), minutes: 0, share: 0, ...(plain ? {} : { none: true }) };
    if (list?.color && !cur.color) cur.color = list.color;
    // название списка (с значком) важнее названия метки
    if (list && cur.name !== name) cur.name = name;
    cur.minutes += s.minutes;
    acc.set(key, cur);
    total += s.minutes;
  }
  let rows = [...acc.values()].sort((a, b) => b.minutes - a.minutes);
  // «Без метки» всегда последней среди равных и не прячется в «Другое» раньше меток
  rows.sort((a, b) => Number(!!a.none) - Number(!!b.none) || b.minutes - a.minutes);
  if (rows.length > maxRows) {
    const rest = rows.slice(maxRows - 1);
    rows = [...rows.slice(0, maxRows - 1), { key: 'rest', name: t('Другое'), minutes: rest.reduce((a, r) => a + r.minutes, 0), share: 0 }];
  }
  for (const r of rows) r.share = total ? r.minutes / total : 0;
  return { total, slices: rows };
}

// ================= Оценка фокуса =================

/** Норма минут в день, если цель не задана */
export const SCORE_DEFAULT_GOAL = 120;
/** Сколько очков даёт полная цель дня; остальное — бонус за завершённые сессии */
export const SCORE_BASE = 85;
export const SCORE_BONUS_EACH = 3;
export const SCORE_BONUS_MAX = 15;
export const SCORE_BROKEN_EACH = 3;
export const SCORE_BROKEN_MAX = 15;
/** Короче этого сессия бонуса не даёт */
export const SCORE_MIN_SESSION = 5;

export interface ScoreParts {
  score: number;
  minutes: number;
  done: number;
  broken: number;
}

/**
 * Оценка дня 0..100: минуты к цели дня (до 85 очков; рассыпавшаяся сессия — половина минут),
 * +3 за каждую завершённую сессию от 5 минут (до +15), −3 за каждую рассыпавшуюся (до −15). Без минут — 0.
 */
export function scoreOfDay(sessions: readonly FocusSession[], day: string, goalMin?: number): ScoreParts {
  const goal = goalMin && goalMin > 0 ? goalMin : SCORE_DEFAULT_GOAL;
  let eff = 0;
  let minutes = 0;
  let done = 0;
  let broken = 0;
  for (const s of sessions) {
    if (!(s.minutes > 0) || ymdOf(s.start) !== day) continue;
    minutes += s.minutes;
    if (s.broken) {
      broken++;
      eff += s.minutes / 2;
    } else {
      eff += s.minutes;
      if (s.minutes >= SCORE_MIN_SESSION) done++;
    }
  }
  if (!minutes) return { score: 0, minutes: 0, done: 0, broken: 0 };
  const raw = SCORE_BASE * Math.min(1, eff / goal) + Math.min(SCORE_BONUS_MAX, done * SCORE_BONUS_EACH) - Math.min(SCORE_BROKEN_MAX, broken * SCORE_BROKEN_EACH);
  return { score: Math.max(0, Math.min(100, Math.round(raw))), minutes, done, broken };
}

export const focusScore = (sessions: readonly FocusSession[], day: string, goalMin?: number): number => scoreOfDay(sessions, day, goalMin).score;

/** Сессии по дням: считать год по всему списку на каждый день было бы долго */
function byDay(sessions: readonly FocusSession[], from: string): Map<string, FocusSession[]> {
  const m = new Map<string, FocusSession[]>();
  // сутки в запас: начало дня зависит от часового пояса и перевода часов
  const min = new Date(`${from}T12:00:00`).getTime() - DAY;
  for (const s of sessions) {
    if (!(s.minutes > 0) || s.start < min) continue;
    const d = ymdOf(s.start);
    const l = m.get(d);
    if (l) l.push(s);
    else m.set(d, [s]);
  }
  return m;
}

/** История оценок за n дней, последний — today */
export function scoreHistory(sessions: readonly FocusSession[], today: string, goalMin: number | undefined, n = 14): { day: string; score: number; minutes: number }[] {
  const end = new Date(`${today}T12:00:00`).getTime();
  const days = Array.from({ length: n }, (_, i) => ymdOf(end - (n - 1 - i) * DAY));
  const by = byDay(sessions, days[0]);
  return days.map((day) => {
    const p = scoreOfDay(by.get(day) ?? [], day, goalMin);
    return { day, score: p.score, minutes: p.minutes };
  });
}

/** За год: средняя оценка дней с фокусом по месяцам «ГГГГ-ММ», последний — месяц today. Дни без фокуса среднее не портят */
export function scoreMonths(sessions: readonly FocusSession[], today: string, goalMin: number | undefined, n = 12): { month: string; score: number; days: number }[] {
  const [y, m] = today.split('-').map(Number);
  const months = Array.from({ length: n }, (_, i) => ymdOf(new Date(y, m - 1 - (n - 1 - i), 1, 12).getTime()).slice(0, 7));
  const sum = new Map(months.map((k) => [k, { all: 0, days: 0 }]));
  for (const [day, list] of byDay(sessions, `${months[0]}-01`)) {
    const x = sum.get(day.slice(0, 7));
    if (!x || day > today) continue;
    x.all += scoreOfDay(list, day, goalMin).score;
    x.days++;
  }
  return months.map((month) => {
    const x = sum.get(month)!;
    return { month, score: x.days ? Math.round(x.all / x.days) : 0, days: x.days };
  });
}

/** Средняя оценка дней с фокусом; null — фокуса за период не было */
export function meanScore(list: readonly { score: number; minutes: number }[]): number | null {
  const on = list.filter((x) => x.minutes > 0);
  return on.length ? Math.round(on.reduce((a, x) => a + x.score, 0) / on.length) : null;
}

// ================= Сессии в календаре =================

export interface FocusPiece {
  id: string;
  /** минуты от полуночи этого дня; сессия через полночь — двумя частями */
  start: number;
  end: number;
  minutes: number;
  taskId?: string;
  label?: string;
}

/** Сессии, которые шли в этот день, — для сетки времени календаря. Короче минуты не показываем */
export function focusPieces(sessions: readonly FocusSession[], day: string): FocusPiece[] {
  const [y, m, d] = day.split('-').map(Number);
  const from = new Date(y, m - 1, d).getTime();
  const to = new Date(y, m - 1, d + 1).getTime();
  const out: FocusPiece[] = [];
  for (const s of sessions) {
    const end = s.start + s.minutes * 60_000;
    if (!(s.minutes >= 1) || end <= from || s.start >= to) continue;
    // минуты — по часам на стене: в день перевода часов сутки не ровно 1440 минут
    const wall = (ms: number) => {
      const x = new Date(ms);
      return x.getHours() * 60 + x.getMinutes() + x.getSeconds() / 60;
    };
    const a = s.start <= from ? 0 : wall(s.start);
    const b = end >= to ? 1440 : wall(end);
    if (b - a < 1) continue;
    out.push({ id: s.id, start: a, end: b, minutes: s.minutes, ...(s.taskId ? { taskId: s.taskId } : {}), ...(s.label ? { label: s.label } : {}) });
  }
  return out.sort((a, b) => a.start - b.start);
}

// ================= Расписание фокуса =================

export const MAX_SLOTS = 5;
export const SLOT_DEFAULT: Omit<FocusSlot, 'id'> = { days: [1, 2, 3, 4, 5], time: '09:00', minutes: 50 };

export interface SlotReminder {
  slotId: string;
  /** день записи «ГГГГ-ММ-ДД» */
  day: string;
  at: number;
  minutes: number;
}

/**
 * Напоминания расписания в отрезке [fromMs, toMs]: ни одного в прошлом (раньше fromMs) и дальше horizonDays от fromMs.
 * Дни недели — как у Date.getDay (0 — воскресенье).
 */
export function planFocusSlots(slots: readonly FocusSlot[] | undefined, fromMs: number, toMs: number, horizonDays = 14): SlotReminder[] {
  const out: SlotReminder[] = [];
  if (!slots?.length) return out;
  const end = Math.min(toMs, fromMs + horizonDays * DAY);
  for (let d = startOfDay(fromMs); d <= end; ) {
    const date = new Date(d);
    for (const s of slots.slice(0, MAX_SLOTS)) {
      if (s.on === false || !s.days.includes(date.getDay())) continue;
      const m = minOfHm(s.time);
      if (!Number.isFinite(m) || !(s.minutes > 0)) continue;
      const at = new Date(date.getFullYear(), date.getMonth(), date.getDate(), Math.floor(m / 60), m % 60).getTime();
      if (at >= fromMs && at <= end) out.push({ slotId: s.id, day: ymdOf(d), at, minutes: Math.round(s.minutes) });
    }
    // следующие сутки по календарю (в сутки перехода на летнее время не ровно 24 часа)
    d = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1).getTime();
  }
  return out.sort((a, b) => a.at - b.at);
}

/** Короткое описание дней: «Пн–Пт», «Каждый день», «Сб, Вс» */
export function daysLabel(days: readonly number[], names: readonly string[], every: string, work: string): string {
  const set = [...new Set(days)].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
  if (set.length === 7) return every;
  if (set.length === 5 && [1, 2, 3, 4, 5].every((x) => set.includes(x))) return work;
  return set.map((d) => names[d]).join(', ');
}

// ================= Дыхание =================

export type BreathKind = 'box' | '478';
export type BreathPhase = 'in' | 'hold' | 'out';
export interface BreathStep {
  phase: BreathPhase;
  sec: number;
  /** лёгкая вибрация и круг: «вдох» растёт, «выдох» сжимается, «задержка» стоит */
  hold?: 'full' | 'empty';
}

export const BREATH_TOTAL_SEC = 60;

/** Таблица шагов одного цикла */
export const BREATH_PATTERNS: Record<BreathKind, BreathStep[]> = {
  box: [
    { phase: 'in', sec: 4 },
    { phase: 'hold', sec: 4, hold: 'full' },
    { phase: 'out', sec: 4 },
    { phase: 'hold', sec: 4, hold: 'empty' },
  ],
  '478': [
    { phase: 'in', sec: 4 },
    { phase: 'hold', sec: 7, hold: 'full' },
    { phase: 'out', sec: 8 },
  ],
};

export const breathCycleSec = (k: BreathKind) => BREATH_PATTERNS[k].reduce((a, s) => a + s.sec, 0);

export interface BreathNow {
  phase: BreathPhase;
  /** сколько секунд осталось в шаге (целых, не меньше 1 пока идёт шаг) */
  left: number;
  /** размер круга 0..1 */
  size: number;
  /** номер шага с начала упражнения — по нему меняется вибрация */
  step: number;
  done: boolean;
}

/** Что происходит через sec секунд после начала упражнения */
export function breathAt(kind: BreathKind, sec: number, total = BREATH_TOTAL_SEC): BreathNow {
  const steps = BREATH_PATTERNS[kind];
  const cycle = breathCycleSec(kind);
  if (sec >= total) return { phase: 'out', left: 0, size: 0, step: -1, done: true };
  const x = Math.max(0, sec);
  let rest = x % cycle;
  let index = Math.floor(x / cycle) * steps.length;
  for (const s of steps) {
    if (rest < s.sec) {
      const p = rest / s.sec;
      const size = s.phase === 'in' ? p : s.phase === 'out' ? 1 - p : s.hold === 'full' ? 1 : 0;
      return { phase: s.phase, left: Math.max(1, Math.ceil(s.sec - rest)), size, step: index, done: false };
    }
    rest -= s.sec;
    index++;
  }
  return { phase: 'in', left: 1, size: 0, step: index, done: false };
}
