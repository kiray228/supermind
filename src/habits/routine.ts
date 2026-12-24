/**
 * «Начать утро»: привычки части дня подряд, одна за другой, с таймером. Только чистые функции.
 *
 * Время считается по моментам (когда таймер пошёл), а не по тикам: свёрнутое приложение и погасший экран
 * счёт не сбивают. Проход целиком хранится на устройстве (routineStore.ts), отметки — сразу в дне, как обычно:
 * закрыли посередине — сделанное отмечено, остальное ждёт «Продолжить».
 */
import type { Habit, HabitPart, PlannerData } from '../types';
import { countOn, dayParts, doneOn, dueInOrder, isActiveHabit, isQuit, partNow } from './model';

type Days = PlannerData['days'];

/** 'one' — одна привычка с таймером, вне цепочки */
export type RoutinePart = HabitPart | 'one';

export interface StepTimer {
  /** сколько всего, мс (с добавленными минутами) */
  total: number;
  /** сколько осталось на момент остановки, мс */
  left: number;
}

export interface RoutineRun {
  /** день, YYYY-MM-DD */
  day: string;
  part: RoutinePart;
  /** привычки по порядку */
  ids: string[];
  /** текущий шаг; равен ids.length — цепочка пройдена */
  i: number;
  /** чем закончился шаг; нет — ещё не дошли */
  res: Record<string, 'done' | 'skip'>;
  timers: Record<string, StepTimer>;
  /** таймер текущего шага идёт с этого момента; нет — стоит */
  at?: number;
  startedAt: number;
  /** сколько простояли на паузе, мс */
  idle: number;
  pausedAt?: number;
  /** когда проход видели на экране в последний раз */
  seen: number;
  endedAt?: number;
}

export const MINUTE = 60_000;
/** Отлучились дольше — это уже не «делаю», а перерыв: в общее время не идёт */
const AWAY = 30 * MINUTE;
/** Запас после конца таймера, пока отлучка ещё считается делом */
const OVER = 10 * MINUTE;

// ---------- Что предложить ----------

/** Неотмеченные привычки части дня по порядку списка */
export function pendingIn(days: Days, habits: Habit[], day: string, part: HabitPart): Habit[] {
  const g = dayParts(days, dueInOrder(days, habits, day), day).find((x) => x.id === part);
  return (g?.list ?? []).filter((h) => !doneOn(days, h, day));
}

/** Есть ли смысл в кнопке «Начать»: две и больше — цепочка; одна — только если у неё есть таймер */
export const worthStarting = (pending: Habit[]) => pending.length > 1 || (pending.length === 1 && !!pending[0].duration);

/** Часть дня по часам — та же граница, что у привычек со временем */
export const partOfHour = (hour: number): HabitPart => (hour < 12 ? 'morning' : hour < 17 ? 'day' : 'evening');

/** Что предложить на «Сегодня»: сначала то, что сейчас по часам, потом «любое время», потом остальное по порядку дня */
export function suggestPart(days: Days, habits: Habit[], day: string, hour: number): HabitPart | null {
  const now = partOfHour(hour);
  const order = [...new Set<HabitPart>([now, 'any', 'morning', 'day', 'evening'])];
  // вечер, пока он не наступил, не предлагаем
  const early = (p: HabitPart) => (p === 'evening' && now !== 'evening') || (p === 'day' && now === 'morning');
  return order.find((p) => !early(p) && worthStarting(pendingIn(days, habits, day, p))) ?? null;
}

// ---------- Время ----------

export const currentId = (r: RoutineRun): string | undefined => r.ids[r.i];

/** Сколько осталось на таймере шага, мс; null — у шага нет таймера */
export function leftMs(r: RoutineRun, now: number): number | null {
  const tm = r.timers[currentId(r) ?? ''];
  if (!tm) return null;
  return Math.max(0, tm.left - (r.at != null ? Math.max(0, now - r.at) : 0));
}

/** Сколько длится проход без пауз, мс */
export const elapsedMs = (r: RoutineRun, now: number) => Math.max(0, (r.endedAt ?? r.pausedAt ?? now) - r.startedAt - r.idle);

/** Целые минуты для «Утро готово, 18 минут»: меньше минуты — одна */
export const elapsedMin = (r: RoutineRun, now: number) => Math.max(1, Math.round(elapsedMs(r, now) / MINUTE));

/** «9:05», «1:02:00» */
export function clockText(ms: number): string {
  const s = Math.ceil(ms / 1000);
  const p = (n: number) => String(n).padStart(2, '0');
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h}:${p(m)}:${p(s % 60)}` : `${m}:${p(s % 60)}`;
}

// ---------- Проход ----------

/** Остановить таймер шага на этом моменте */
function settle(r: RoutineRun, now: number): RoutineRun {
  if (r.at == null) return r;
  const id = currentId(r)!;
  const { at: _at, ...rest } = r;
  void _at;
  return { ...rest, timers: { ...r.timers, [id]: { ...r.timers[id], left: leftMs(r, now)! } } };
}

/** Встать на шаг: у привычки с длительностью таймер идёт сразу, у отмеченной — стоит */
function enter(r: RoutineRun, i: number, h: Habit | undefined, now: number): RoutineRun {
  let out: RoutineRun = { ...settle(r, now), i, seen: now };
  if (!h) return out;
  if (h.duration && !out.timers[h.id]) out = { ...out, timers: { ...out.timers, [h.id]: { total: h.duration * MINUTE, left: h.duration * MINUTE } } };
  if (out.timers[h.id]?.left && out.res[h.id] !== 'done' && out.pausedAt == null) out.at = now;
  return out;
}

export function startRun(day: string, part: RoutinePart, list: Habit[], now: number): RoutineRun {
  const r: RoutineRun = { day, part, ids: list.map((h) => h.id), i: 0, res: {}, timers: {}, startedAt: now, idle: 0, seen: now };
  return enter(r, 0, list[0], now);
}

export function pauseRun(r: RoutineRun, now: number): RoutineRun {
  if (r.pausedAt != null || r.endedAt != null) return r;
  return { ...settle(r, now), pausedAt: now, seen: now };
}

export function resumeRun(r: RoutineRun, now: number): RoutineRun {
  if (r.pausedAt == null) return r;
  const { pausedAt, ...rest } = r;
  const out: RoutineRun = { ...rest, idle: r.idle + Math.max(0, now - pausedAt), seen: now };
  const id = currentId(out);
  if (id && out.timers[id]?.left && out.res[id] !== 'done') out.at = now;
  return out;
}

/**
 * Проход снова на экране. Недолгая отлучка (и вся медитация с погашенным экраном) — это дело, время идёт;
 * долгая (приложение закрыли и вернулись к обеду) — перерыв с того момента, когда его видели.
 */
export function wakeRun(r: RoutineRun, now: number): RoutineRun {
  if (r.endedAt != null || r.pausedAt != null) return r;
  const gap = now - r.seen;
  if (gap <= Math.max(AWAY, (leftMs(r, r.seen) ?? 0) + OVER)) return { ...r, seen: now };
  return resumeRun(pauseRun(r, r.seen), now);
}

/** «+1 мин»: таймеру шага; нет таймера — появится */
export function addTime(r: RoutineRun, ms: number, now: number): RoutineRun {
  const id = currentId(r);
  if (!id) return r;
  const s = settle(r, now);
  const tm = s.timers[id] ?? { total: 0, left: 0 };
  const left = tm.left + ms;
  const out: RoutineRun = { ...s, timers: { ...s.timers, [id]: { total: Math.max(tm.total, left), left } }, seen: now };
  if (out.pausedAt == null) out.at = now;
  return out;
}

/**
 * Привычку ещё можно пройти: она есть, не в архиве и не отмечена (в том числе с другого устройства).
 * «Утром и вечером»: утренний приём отмечен — привычка ушла в «Вечер», утром её больше не предлагаем.
 */
const openStep = (days: Days, h: Habit | undefined, r: Pick<RoutineRun, 'day' | 'part'>) =>
  !!h && isActiveHabit(h) && !isQuit(h) && !doneOn(days, h, r.day) && (r.part === 'one' || partNow(h, countOn(days[r.day], h)) === r.part);

const byId = (habits: Habit[]) => new Map(habits.map((h) => [h.id, h]));

/** Закончить шаг и встать на следующий неотмеченный; их нет — проход закончен */
export function finishStep(r: RoutineRun, how: 'done' | 'skip', days: Days, habits: Habit[], now: number): RoutineRun {
  const id = currentId(r);
  if (!id) return r;
  const map = byId(habits);
  // отмеченное «Дальше» не превращает в пропуск
  const was = r.res[id];
  let out: RoutineRun = { ...settle(r.pausedAt != null ? resumeRun(r, now) : r, now), res: { ...r.res, [id]: was === 'done' ? 'done' : how } };
  for (let j = r.i + 1; j < r.ids.length; j++) {
    const h = map.get(r.ids[j]);
    if (openStep(days, h, r)) return enter(out, j, h, now);
    // отметили не здесь (виджет, другое устройство) — тоже сделано
    if (h && doneOn(days, h, r.day)) out = { ...out, res: { ...out.res, [h.id]: 'done' } };
  }
  return { ...out, i: r.ids.length, endedAt: now, seen: now };
}

/** Есть ли куда вернуться; удалённые привычки пропускаем */
export function prevIndex(r: RoutineRun, habits: Habit[]): number {
  const map = byId(habits);
  for (let j = r.i - 1; j >= 0; j--) {
    const h = map.get(r.ids[j]);
    if (h && isActiveHabit(h)) return j;
  }
  return -1;
}

export function stepBack(r: RoutineRun, habits: Habit[], now: number): RoutineRun {
  const j = prevIndex(r, habits);
  if (j < 0) return r;
  return enter(r.pausedAt != null ? resumeRun(r, now) : r, j, habits.find((h) => h.id === r.ids[j]), now);
}

/** Сняли отметку на этом шаге: он снова ждёт, таймер идёт дальше */
export function reopenStep(r: RoutineRun, habits: Habit[], now: number): RoutineRun {
  const id = currentId(r);
  if (!id) return r;
  const { [id]: _was, ...res } = r.res;
  void _was;
  return enter({ ...r, res }, r.i, habits.find((h) => h.id === id), now);
}

export const skippedIds = (r: RoutineRun) => r.ids.filter((id) => r.res[id] !== 'done');
export const doneIds = (r: RoutineRun) => r.ids.filter((id) => r.res[id] === 'done');

/** Пройти пропущенные ещё раз: сделанное остаётся в итоге, время продолжается */
export function retrySkipped(r: RoutineRun, days: Days, habits: Habit[], now: number): RoutineRun {
  const map = byId(habits);
  const again = skippedIds(r).filter((id) => openStep(days, map.get(id), r));
  if (!again.length) return r;
  const done = doneIds(r);
  const res = Object.fromEntries(done.map((id) => [id, 'done' as const]));
  const { endedAt, ...rest } = r;
  return enter({ ...rest, ids: [...done, ...again], i: done.length, res, idle: r.idle + (endedAt != null ? Math.max(0, now - endedAt) : 0) }, done.length, map.get(again[0]), now);
}

/** Незаконченный проход этого дня, в котором ещё есть что делать */
export function unfinished(r: RoutineRun | null, days: Days, habits: Habit[], day: string): boolean {
  if (!r || r.day !== day || r.endedAt != null) return false;
  const map = byId(habits);
  return r.ids.slice(r.i).some((id) => openStep(days, map.get(id), r));
}

/**
 * Вернуться к незаконченному проходу: текущий шаг могли отметить в другом месте — тогда следующий;
 * привычки, которые появились в части дня после начала, встают в конец.
 */
export function continueRun(r: RoutineRun, days: Days, habits: Habit[], now: number): RoutineRun {
  const map = byId(habits);
  const extra = r.part === 'one' ? [] : pendingIn(days, habits, r.day, r.part).filter((h) => !r.ids.includes(h.id));
  const out: RoutineRun = resumeRun(wakeRun({ ...r, ids: [...r.ids, ...extra.map((h) => h.id)] }, now), now);
  const h = map.get(currentId(out) ?? '');
  if (openStep(days, h, r)) return out;
  return finishStep(out, h && doneOn(days, h, r.day) ? 'done' : 'skip', days, habits, now);
}

// ---------- Хранение ----------

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Прочитать сохранённый проход; испорченный или чужой формат — null, а не падение */
export function parseRun(raw: string | null): RoutineRun | null {
  if (!raw) return null;
  try {
    const r = JSON.parse(raw) as RoutineRun;
    if (!r || typeof r !== 'object' || typeof r.day !== 'string' || !Array.isArray(r.ids) || !r.ids.every((x) => typeof x === 'string')) return null;
    if (!isNum(r.i) || r.i < 0 || r.i > r.ids.length || !isNum(r.startedAt) || !isNum(r.idle) || !isNum(r.seen)) return null;
    if (!r.res || typeof r.res !== 'object' || !r.timers || typeof r.timers !== 'object') return null;
    if (!Object.values(r.timers).every((x) => x && isNum(x.total) && isNum(x.left))) return null;
    if (r.at != null && !(isNum(r.at) && r.timers[r.ids[r.i]])) return null;
    return r;
  } catch {
    return null;
  }
}
