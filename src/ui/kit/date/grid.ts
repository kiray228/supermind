/**
 * Месяц для выбора даты: дни сетки, перелистывание, ход стрелками, «загрузка» дня. Чистая логика, без DOM и языка.
 * Дата — строка 'YYYY-MM-DD'. Считаем в UTC: переход на летнее время и пояс не сдвигают день.
 */
export type Ymd = string;

/** Неделя начинается с понедельника (1) или воскресенья (0) */
export type WeekStart = 0 | 1;

/** Всегда 6 рядов: высота месяца не прыгает при листании */
export const ROWS = 6;
export const CELLS = ROWS * 7;

const pad = (n: number) => String(n).padStart(2, '0');
const parts = (d: Ymd) => d.split('-').map(Number) as [number, number, number];
const utc = (d: Ymd) => {
  const [y, m, day] = parts(d);
  return Date.UTC(y, m - 1, day);
};
const ymdOf = (ms: number): Ymd => {
  const x = new Date(ms);
  return `${x.getUTCFullYear()}-${pad(x.getUTCMonth() + 1)}-${pad(x.getUTCDate())}`;
};

export const addDays = (d: Ymd, n: number): Ymd => ymdOf(utc(d) + n * 864e5);
/** День недели как у Date.getDay: 0 — воскресенье */
export const weekdayOf = (d: Ymd) => new Date(utc(d)).getUTCDay();
export const daysInMonth = (y: number, m0: number) => new Date(Date.UTC(y, m0 + 1, 0)).getUTCDate();

/** Номер месяца подряд (год × 12 + месяц от 0): удобно листать и сравнивать */
export const monthIndex = (d: Ymd) => {
  const [y, m] = parts(d);
  return y * 12 + m - 1;
};
/** Первое число месяца по номеру */
export const monthOf = (i: number): Ymd => `${Math.floor(i / 12)}-${pad((((i % 12) + 12) % 12) + 1)}-01`;
export const monthStart = (d: Ymd): Ymd => `${d.slice(0, 7)}-01`;
export const sameMonth = (a: Ymd, b: Ymd) => a.slice(0, 7) === b.slice(0, 7);

/** Тот же день через n месяцев; 31 января + 1 → 28 (29) февраля */
export function addMonths(d: Ymd, n: number): Ymd {
  const i = monthIndex(d) + n;
  const y = Math.floor(i / 12);
  const m0 = i - y * 12;
  return `${y}-${pad(m0 + 1)}-${pad(Math.min(parts(d)[2], daysInMonth(y, m0)))}`;
}

/** Порядок дней недели в шапке (номера Date.getDay) */
export const weekdayOrder = (ws: WeekStart = 1): number[] => Array.from({ length: 7 }, (_, k) => (k + ws) % 7);

/** Начало недели, в которой лежит день */
export const weekStartOf = (d: Ymd, ws: WeekStart = 1): Ymd => addDays(d, -((weekdayOf(d) - ws + 7) % 7));

/** 42 дня сетки месяца: с начала недели, где 1-е число; хвосты соседних месяцев — до полных 6 рядов */
export function monthCells(month: Ymd, ws: WeekStart = 1): Ymd[] {
  const from = weekStartOf(monthStart(month), ws);
  return Array.from({ length: CELLS }, (_, k) => addDays(from, k));
}

export const clampYmd = (d: Ymd, min?: Ymd, max?: Ymd): Ymd => (min && d < min ? min : max && d > max ? max : d);
export const inRange = (d: Ymd, min?: Ymd, max?: Ymd) => (!min || d >= min) && (!max || d <= max);

/** Можно ли показать месяц: в нём есть хоть один разрешённый день */
export const monthAllowed = (i: number, min?: Ymd, max?: Ymd) => (!min || i >= monthIndex(min)) && (!max || i <= monthIndex(max));

/**
 * Куда уйти фокусу по клавише: стрелки — день и неделя, Home/End — начало и конец недели,
 * PageUp/PageDown — месяц (с Shift — год). Не та клавиша — null. За пределы min/max не уходит.
 */
export function moveKey(d: Ymd, key: string, o: { shift?: boolean; ws?: WeekStart; min?: Ymd; max?: Ymd } = {}): Ymd | null {
  const ws = o.ws ?? 1;
  const to: Ymd | null =
    key === 'ArrowLeft' ? addDays(d, -1)
    : key === 'ArrowRight' ? addDays(d, 1)
    : key === 'ArrowUp' ? addDays(d, -7)
    : key === 'ArrowDown' ? addDays(d, 7)
    : key === 'Home' ? weekStartOf(d, ws)
    : key === 'End' ? addDays(weekStartOf(d, ws), 6)
    : key === 'PageUp' ? addMonths(d, o.shift ? -12 : -1)
    : key === 'PageDown' ? addMonths(d, o.shift ? 12 : 1)
    : null;
  return to && clampYmd(to, o.min, o.max);
}

/** Как показать число дел под днём: 1–3 — столько же рисок, 4–5 — полоска, 6 и больше — длинная полоска-предупреждение */
export type LoadMark = { kind: 'none' } | { kind: 'ticks'; n: 1 | 2 | 3 } | { kind: 'bar' } | { kind: 'full' };

export function loadMark(n: number): LoadMark {
  if (!(n >= 1)) return { kind: 'none' };
  if (n <= 3) return { kind: 'ticks', n: Math.floor(n) as 1 | 2 | 3 };
  return n <= 5 ? { kind: 'bar' } : { kind: 'full' };
}

/** Скорость броска, с которой месяц листается в сторону пальца, а не к ближайшему: месяцев в секунду (~ 0,5 экрана/с) */
export const FLICK = 0.5;

/**
 * Куда встать, когда отпустили: медленно — ближайший месяц, бросок — следующий по направлению пальца
 * (как постраничная прокрутка). Не дальше одного месяца от того, где начался жест. pos, from — в месяцах, v — месяцев/с.
 */
export function pageAfterFling(pos: number, from: number, v: number, allowed: (i: number) => boolean = () => true): number {
  const raw = Math.abs(v) < FLICK ? Math.round(pos) : v > 0 ? Math.floor(pos + 1e-6) + 1 : Math.ceil(pos - 1e-6) - 1;
  let to = Math.max(from - 1, Math.min(from + 1, raw));
  // за разрешённые месяцы — к ближайшему разрешённому в сторону начала
  while (!allowed(to) && to !== from) to += Math.sign(from - to);
  return allowed(to) ? to : Math.round(pos);
}

/** Варианты без повторов по дате (первый остаётся): в пятницу «Завтра» — это и есть выходные, в субботу «След. выходные» — через неделю */
export function uniqueDates<T extends { date: Ymd }>(list: T[]): T[] {
  const seen = new Set<Ymd>();
  return list.filter((q) => !seen.has(q.date) && !!seen.add(q.date));
}
