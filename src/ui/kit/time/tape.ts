/**
 * Лента дня: чистая математика (без DOM — проверяется тестами).
 * Минуты — от 00:00 текущего дня. 8 px = 5 минут (96 px в час), защёлка — каждые 5 минут.
 */

/** Занятое время дня (из busyIntervals): минуты от 00:00 */
export interface Busy {
  start: number;
  end: number;
  title: string;
  color?: string;
}

export const DAY = 1440;
/** шаг защёлки, мин */
export const STEP = 5;
/** px на минуту */
export const PX = 8 / 5;
/** px на шаг защёлки */
export const STEP_PX = STEP * PX;
/** самое позднее начало */
export const LAST_START = DAY - STEP;
/** ширина всей ленты, px */
export const TAPE_W = DAY * PX;

export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const p2 = (n: number) => String(n).padStart(2, '0');
/** «17:05»; после полуночи — время следующего дня: 1500 → «01:00» */
export const hm = (m: number) => `${p2(Math.floor(m / 60) % 24)}:${p2(((m % 60) + 60) % 60)}`;
/** «17:05» → 1025; неверное — NaN */
export const minOfHm = (s: string) => {
  const m = /^(\d{1,2}):(\d{2})/.exec(s);
  return m ? +m[1] * 60 + +m[2] : NaN;
};
export const xOf = (min: number) => min * PX;
/** ближайшее кратное шагу */
export const snap = (min: number, step = STEP) => Math.round(min / step) * step;
const ceilTo = (min: number, step = STEP) => Math.ceil(min / step) * step;
const floorTo = (min: number, step = STEP) => Math.floor(min / step) * step;

/** Какое время под меткой при этой прокрутке (с защёлкой) */
export const minAt = (scrollLeft: number) => clamp(snap(scrollLeft / PX), 0, DAY);
/** Прокрутка, при которой время m стоит под меткой */
export const scrollFor = (m: number) => clamp(m, 0, DAY) * PX;

export interface Span {
  start: number;
  /** длительность, мин; 0 — без конца */
  dur: number;
}

/** Где должна стоять метка: начало или конец (конец за полночью — у края ленты) */
export const needleMin = (s: Span, active: 'start' | 'end') => (active === 'start' ? s.start : Math.min(DAY, s.start + s.dur));

/** Метка сдвинула начало: длительность та же — и на краю суток тоже (задача уйдёт за полночь, а не сократится) */
export function moveStart(s: Span, start: number): Span {
  return { start: clamp(snap(start), 0, LAST_START), dur: s.dur };
}

/** Метка сдвинула конец: начало на месте, конец не раньше начала + 5 мин и не позже полуночи */
export function moveEnd(s: Span, end: number): Span {
  return { start: s.start, dur: clamp(snap(end), s.start + STEP, DAY) - s.start };
}

/**
 * Каретку другого конца протянули на dx px (1:1: 8 px = 5 мин).
 * Активно начало — меняется конец (длительность); активен конец — начало, конец стоит.
 * from — отрезок в момент касания каретки.
 */
export function dragCap(from: Span, active: 'start' | 'end', dx: number): Span {
  const d = snap(dx / PX);
  if (active === 'start') return { start: from.start, dur: clamp(from.dur + d, STEP, DAY - from.start) };
  const end = from.start + from.dur;
  const start = clamp(from.start + d, 0, end - STEP);
  return { start, dur: end - start };
}

/** Колёсико и стрелки: шаг ±5 мин (или ±1 ч) активного конца */
export function nudge(s: Span, active: 'start' | 'end', by: number): Span {
  return active === 'start' ? moveStart(s, s.start + by) : moveEnd(s, s.start + s.dur + by);
}

/** Колёсико: щелчок мыши (≥ 50 px или строки) — один шаг; мелкие сдвиги тачпада копятся */
export function wheelSteps(acc: number, deltaY: number, lines = false): { steps: number; acc: number } {
  if (lines || Math.abs(deltaY) >= 50) return { steps: Math.sign(deltaY), acc: 0 };
  const sum = acc + deltaY;
  const steps = Math.trunc(sum / 50);
  return { steps, acc: sum - steps * 50 };
}

/** Пересечения отрезка [start, end) с занятым временем — для обводки */
export function overlaps(busy: readonly Busy[], start: number, end: number): Busy[] {
  if (end <= start) return [];
  return busy.filter((b) => b.start < end && b.end > start).map((b) => ({ ...b, start: Math.max(b.start, start), end: Math.min(b.end, end) }));
}

/** Сколько минут отрезка уже занято (наложения дел друг на друга не считаются дважды) */
export function clashMinutes(busy: readonly Busy[], start: number, end: number): number {
  const parts = overlaps(busy, start, end).sort((a, b) => a.start - b.start);
  let sum = 0;
  let edge = -1;
  for (const p of parts) {
    const a = Math.max(p.start, edge);
    if (p.end > a) sum += p.end - a;
    edge = Math.max(edge, p.end);
  }
  return sum;
}

/** Первое дело, которое начинается не раньше at — «свободно до …»; undefined — свободно до конца дня */
export function nextBusy(busy: readonly Busy[], at: number): Busy | undefined {
  return [...busy].sort((a, b) => a.start - b.start).find((b) => b.start >= at);
}

/** Свободные промежутки дня в [from, to] по порядку */
export function freeGaps(busy: readonly Busy[], from = 0, to = DAY): [number, number][] {
  const out: [number, number][] = [];
  let at = from;
  for (const b of [...busy].sort((a, c) => a.start - c.start)) {
    if (b.end <= at) continue;
    if (b.start >= to) break;
    if (b.start > at) out.push([at, b.start]);
    at = Math.max(at, b.end);
  }
  if (at < to) out.push([at, to]);
  return out;
}

/** Начала (кратные 5), с которых окно длиной dur помещается в промежуток; null — не помещается */
function startsIn([a, b]: [number, number], dur: number): [number, number] | null {
  const lo = ceilTo(a);
  const hi = floorTo(b - dur);
  return hi >= lo ? [lo, hi] : null;
}

/** Первое свободное окно длиной dur, начиная с from (кратно 5); undefined — до полуночи не помещается */
export function freeSlot(busy: readonly Busy[], dur: number, from = 0): number | undefined {
  for (const g of freeGaps(busy, Math.max(0, from), DAY)) {
    const r = startsIn(g, Math.max(STEP, dur));
    if (r) return r[0];
  }
  return undefined;
}

/**
 * Ближайшее к want свободное окно длиной dur, не раньше min — «Сдвинуть на …».
 * Из двух одинаково близких — более позднее (дело обычно отодвигают, а не торопят)
 */
export function freeNear(busy: readonly Busy[], want: number, dur: number, min = 0): number | undefined {
  let best: number | undefined;
  for (const g of freeGaps(busy, Math.max(0, min), DAY)) {
    const r = startsIn(g, Math.max(STEP, dur));
    if (!r) continue;
    const c = clamp(snap(want), r[0], r[1]);
    if (best === undefined || Math.abs(c - want) < Math.abs(best - want) || (Math.abs(c - want) === Math.abs(best - want) && c > best)) best = c;
  }
  return best;
}

/** С какого времени искать свободное: сегодня — не в прошлом (кратно 5), в другие дни — с 9:00 */
export function searchFrom(isToday: boolean, now: number): number {
  return isToday ? ceilTo(now + 1) : 540;
}

/**
 * «Указать время»: ближайшее свободное время нужной длины (кратное 5, не в прошлом).
 * Свободного нет — просто ближайшее кратное 5 (или 9:00 в другой день)
 */
export function firstFreeTime(busy: readonly Busy[], dur: number, isToday: boolean, now: number): number {
  const from = searchFrom(isToday, now);
  return freeSlot(busy, dur, from) ?? Math.min(LAST_START, from);
}

/** Занятость из busyIntervals: цвет дела — по желанию */
export function busyOf<T extends { start: number; end: number; title: string }>(list: readonly T[], color?: (x: T) => string | undefined): Busy[] {
  return list.map((x) => ({ start: x.start, end: x.end, title: x.title, color: color?.(x) }));
}

/**
 * Ряды для дел на ленте: дело, которое ни с кем не пересекается, — во всю высоту (lane −1);
 * пересекающиеся — в два ряда по половине высоты (0 — верхний, 1 — нижний), подписи не наезжают друг на друга.
 * Третье одновременное дело встаёт в ряд, который освободится раньше.
 */
export function busyLanes(busy: readonly Busy[]): number[] {
  const order = busy.map((_, i) => i).sort((a, b) => busy[a].start - busy[b].start || busy[b].end - busy[a].end);
  const lanes = busy.map(() => -1);
  const ends = [-Infinity, -Infinity];
  /** конец текущей группы пересечений и её дела */
  let groupEnd = -Infinity;
  let group: number[] = [];
  const close = () => {
    if (group.length < 2) group.forEach((i) => (lanes[i] = -1));
    group = [];
    ends[0] = ends[1] = -Infinity;
  };
  for (const i of order) {
    const b = busy[i];
    if (b.start >= groupEnd) close();
    const lane = ends[0] <= b.start ? 0 : ends[1] <= b.start ? 1 : ends[0] <= ends[1] ? 0 : 1;
    lanes[i] = lane;
    ends[lane] = Math.max(ends[lane], b.end);
    groupEnd = Math.max(groupEnd, b.end);
    group.push(i);
  }
  close();
  return lanes;
}

/**
 * «Колокол» над рисками: накладка цвета фона с вырезом. Путь для viewBox 0 0 w h:
 * сверху всё закрыто, к низу вырез плавно поднимается к центру (риски у метки видны выше)
 */
export function bellPath(w = 190, h = 27): string {
  const c = w / 2;
  const k = w * 0.29;
  return `M0 0H${w}V${h}C${w - k} ${h} ${c + k * 0.5} 1 ${c} 1C${c - k * 0.5} 1 ${k} ${h} 0 ${h}Z`;
}

/** Подписи часов на ленте: каждый час */
export const HOURS = Array.from({ length: 25 }, (_, h) => h);
/** Риски: каждые 5 минут (и защёлки там же) */
export const TICKS = Array.from({ length: DAY / STEP + 1 }, (_, i) => i * STEP);
export const tickKind = (m: number) => (m % 60 === 0 ? 'h' : m % 15 === 0 ? 'q' : '');
