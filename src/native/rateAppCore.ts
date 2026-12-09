/**
 * Когда попросить оценку в магазине (без зависимостей — проверяется тестами; окно — src/native/rateApp.ts).
 * Только после хорошего момента (серия привычки, выполненная цель, каждая десятая задача), не раньше чем через
 * 5 дней знакомства с приложением, не чаще раза в 120 дней и не больше 3 раз всего.
 */

const DAY = 86_400_000;
/** сколько дней человек должен пользоваться приложением до первой просьбы */
export const MIN_DAYS = 5;
/** перерыв между просьбами, дней */
export const GAP_DAYS = 120;
/** больше не просим никогда */
export const MAX_ASKS = 3;
/** серия привычки, которая считается успехом (и каждая кратная ей), дней */
export const HABIT_DAYS = 7;
/** серия «N раз в неделю», которая считается успехом, недель */
export const HABIT_WEEKS = 2;
/** каждая какая выполненная задача — успех */
export const TASK_STEP = 10;

export interface RateState {
  /** с какого времени считаем знакомство с приложением, мс */
  first: number;
  /** когда уже просили оценить, мс */
  asks: number[];
  /** сколько задач выполнено на этом устройстве с тех пор */
  tasks: number;
}

const isTime = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x) && x > 0;

/**
 * Когда началось знакомство: время окончания знакомства с приложением (sm-onboarded), если это время;
 * иначе — сейчас (у давних пользователей метки 'existing' — отсчёт с этого обновления)
 */
export function firstUse(onboarded: string | null, now: number): number {
  const n = Number(onboarded);
  return isTime(n) && n <= now ? n : now;
}

/** Состояние из localStorage; нет или испорчено — новое, знакомство с `since` */
export function readRateState(raw: string | null, now: number, since = now): RateState {
  let j: Partial<RateState> | null = null;
  try {
    j = raw ? (JSON.parse(raw) as Partial<RateState>) : null;
  } catch {
    j = null;
  }
  if (!j || typeof j !== 'object') return { first: Math.min(since, now), asks: [], tasks: 0 };
  return {
    // часы перевели назад — знакомство не может начаться в будущем
    first: isTime(j.first) ? Math.min(j.first, now) : Math.min(since, now),
    asks: Array.isArray(j.asks) ? j.asks.filter(isTime).slice(-MAX_ASKS) : [],
    tasks: typeof j.tasks === 'number' && Number.isSafeInteger(j.tasks) && j.tasks > 0 ? j.tasks : 0,
  };
}

/** Можно ли сейчас попросить оценку */
export function canAsk(s: RateState, now: number): boolean {
  if (s.asks.length >= MAX_ASKS) return false;
  if (now - s.first < MIN_DAYS * DAY) return false;
  const last = s.asks.length ? Math.max(...s.asks) : 0;
  // last > now — часы перевели назад: ждём, пока догонят
  return !last || (last <= now && now - last >= GAP_DAYS * DAY);
}

export const markAsked = (s: RateState, now: number): RateState => ({ ...s, asks: [...s.asks, now] });

/** Ещё одна выполненная задача */
export const withTask = (s: RateState): RateState => ({ ...s, tasks: s.tasks + 1 });

/** Задача под этим номером — успех: 10-я, 20-я, 30-я… */
export const taskMoment = (count: number) => count >= TASK_STEP && count % TASK_STEP === 0;

/** Серия привычки после отметки — успех: 7, 14, 21… дней подряд или 2+ недели подряд с выполненной целью */
export function habitMoment(streak: { n: number; unit: 'day' | 'week' }): boolean {
  if (streak.unit === 'week') return streak.n >= HABIT_WEEKS;
  return streak.n >= HABIT_DAYS && streak.n % HABIT_DAYS === 0;
}
