/**
 * График смен: схема (цикл дней) + исключения. Чистая логика, без React и хранилища.
 *
 * Дни нигде не разворачиваются в записи: какая смена в день X — вычисление по схеме.
 * Даты считаются днями (addDaysYmd, daysBetween), поэтому перевод часов ничего не сдвигает.
 * Часы в итогах — по часам на стене: ночь 20:00–08:00 — всегда 12 часов.
 *
 * Хранение (данные задач): `shifts` — графики, `shiftDays` — исключения дней. Исключения лежат отдельным
 * списком, а не внутри графика: у каждого своё время изменения, и подмена, отмеченная на телефоне,
 * не спорит с правкой схемы на компьютере (слияние — по id, store/merge.ts).
 */
import type { ID } from '../types';
import { addDaysYmd, todayYmd } from '../utils/mapTasks';
import { daysBetween, minutesOf, mondayOf, timeOf } from '../tasks/model';

/** д — день, e — вечер, n — ночь, f — сутки, o — выходной */
export type ShiftCode = 'd' | 'e' | 'n' | 'f' | 'o';
export type WorkCode = Exclude<ShiftCode, 'o'>;
/** Что стоит в дне вместо графика; plan — «по графику» (день внутри отпуска, в который всё-таки вышли по схеме) */
export type DayKind = ShiftCode | 'vac' | 'sick' | 'plan';
export type RangeKind = 'vac' | 'sick';

/** Часы смены: конец не позже начала — смена идёт через полночь, одинаковые — сутки */
export interface ShiftHours {
  from: string;
  to: string;
}
export type HoursMap = Partial<Record<WorkCode, ShiftHours>>;

/** Прежняя схема: действовала по день until включительно (смена схемы не переписывает прошлое) */
export interface ShiftEra {
  id: ID;
  cycle: ShiftCode[];
  start: string;
  hours: HoursMap;
  until: string;
}

export interface ShiftPlan {
  id: ID;
  name: string;
  color: string;
  cycle: ShiftCode[];
  /** первый день цикла; раньше него смен нет */
  start: string;
  /** последний день графика (уволился, вахта закончилась) */
  until?: string;
  hours: HoursMap;
  past?: ShiftEra[];
  /** за сколько минут до смены напомнить */
  remind?: number[];
  /** напомнить накануне, «20:00» */
  eve?: string;
  /** напоминания перед сменой звонят как будильник */
  alarm?: boolean;
  /** смена занимает время в планах дня; нет поля — занимает */
  busy?: boolean;
  /** скрыт с календаря: не показывается, не напоминает и времени не занимает */
  off?: boolean;
  /** ставка: за час или за смену */
  rate?: { v: number; per: 'h' | 's'; cur: string };
  createdAt: number;
  updatedAt: number;
}

/** Исключение: один день (id «график:дата») или промежуток (отпуск, больничный) */
export interface ShiftDay {
  id: ID;
  plan: ID;
  date: string;
  /** последний день промежутка; нет — один день */
  to?: string;
  kind: DayKind;
  /** свои часы этого дня */
  hours?: ShiftHours;
  updatedAt: number;
}

/** Поля данных задач, в которых живут смены */
export interface ShiftData {
  shifts?: ShiftPlan[];
  shiftDays?: ShiftDay[];
}

/** График вместе со своими исключениями — то, с чем работают все расчёты */
export interface ShiftBook extends ShiftPlan {
  /** исключения одного дня: дата → запись */
  byDate: Map<string, ShiftDay>;
  /** отпуска и больничные, по дате начала */
  ranges: ShiftDay[];
}

export const WORK_CODES: WorkCode[] = ['d', 'e', 'n', 'f'];
export const DEFAULT_HOURS: Record<WorkCode, ShiftHours> = {
  d: { from: '08:00', to: '20:00' },
  e: { from: '16:00', to: '00:00' },
  n: { from: '20:00', to: '08:00' },
  f: { from: '08:00', to: '08:00' },
};
/** Самый длинный цикл: вахта 60 на 60 */
export const MAX_CYCLE = 120;
export const EVE_TIME = '20:00';

export const isWork = (c: unknown): c is WorkCode => c === 'd' || c === 'e' || c === 'n' || c === 'f';
export const isRange = (d: ShiftDay) => !!d.to && d.to > d.date;
export const dayId = (plan: ID, date: string) => `${plan}:${date}`;

// ---------- сбор ----------

let memo: { s: ShiftPlan[] | undefined; d: ShiftDay[] | undefined; out: ShiftBook[] } | null = null;

/** Графики с исключениями (последний ответ помнится: те же данные — те же объекты) */
export function shiftBooks(data: ShiftData | null | undefined): ShiftBook[] {
  const s = data?.shifts;
  const d = data?.shiftDays;
  if (!s?.length) return [];
  if (memo && memo.s === s && memo.d === d) return memo.out;
  memo = { s, d, out: s.filter(validPlan).map((p) => bookOf(p, d ?? [])) };
  return memo.out;
}

/** Запись без схемы (данные испорчены или из будущей версии) не должна ронять календарь */
const validPlan = (p: ShiftPlan) => Array.isArray(p.cycle) && p.cycle.length > 0 && typeof p.start === 'string';

export function bookOf(p: ShiftPlan, days: ShiftDay[]): ShiftBook {
  const byDate = new Map<string, ShiftDay>();
  const ranges: ShiftDay[] = [];
  for (const x of days) {
    if (x.plan !== p.id) continue;
    if (isRange(x)) ranges.push(x);
    else byDate.set(x.date, x);
  }
  ranges.sort((a, b) => (a.date < b.date ? -1 : 1));
  return { ...p, byDate, ranges };
}

/** Графики, видимые на календаре */
export const shownBooks = (data: ShiftData | null | undefined) => shiftBooks(data).filter((b) => !b.off);
/** Графики, которые занимают время в планах дня */
export const busyBooks = (data: ShiftData | null | undefined) => shownBooks(data).filter((b) => b.busy !== false);

// ---------- день ----------

export interface ShiftSpan {
  /** минуты от полуночи дня, в который смена началась */
  start: number;
  /** длительность в минутах, 1…1440 */
  dur: number;
}

/** 08:00–20:00 → начало и длительность; конец не позже начала — через полночь, равны — сутки */
export function spanOf(h: ShiftHours): ShiftSpan {
  const start = minutesOf(h.from);
  const dur = minutesOf(h.to) - start;
  return { start, dur: dur > 0 ? dur : dur + 1440 };
}

export type DayState = 'work' | 'off' | 'vac' | 'sick' | 'none';

export interface DayShift {
  date: string;
  /** none — график ещё не начался или уже закончился */
  state: DayState;
  /** для state 'work' */
  code?: WorkCode;
  hours?: ShiftHours;
  start?: number;
  dur?: number;
  /** день изменён руками (подмена, отпуск…) */
  changed: boolean;
}

/** Что стоит в этот день по схеме, без исключений */
export function baseDay(p: ShiftPlan, date: string): DayShift {
  const none: DayShift = { date, state: 'none', changed: false };
  // прежние схемы: действует та, что закончилась раньше всех, но не раньше этого дня
  let era: ShiftEra | ShiftPlan = p;
  let edge = '';
  for (const e of p.past ?? []) if (date <= e.until && (!edge || e.until < edge)) [era, edge] = [e, e.until];
  if (date < era.start || (!edge && p.until && date > p.until) || !era.cycle?.length) return none;
  const n = era.cycle.length;
  const code = era.cycle[((daysBetween(era.start, date) % n) + n) % n];
  return isWork(code) ? work(date, code, era.hours?.[code] ?? DEFAULT_HOURS[code], false) : { date, state: 'off', changed: false };
}

function work(date: string, code: WorkCode, hours: ShiftHours, changed: boolean): DayShift {
  return { date, state: 'work', code, hours, ...spanOf(hours), changed };
}

/** Отпуск или больничный, который накрывает этот день (больничный важнее отпуска) */
export function rangeOn(b: ShiftBook, date: string): ShiftDay | undefined {
  let hit: ShiftDay | undefined;
  for (const r of b.ranges) if (r.date <= date && date <= r.to! && (!hit || (r.kind === 'sick' && hit.kind !== 'sick'))) hit = r;
  return hit;
}

/** Какая смена в этот день на самом деле: исключение дня → отпуск/больничный → схема */
export function shiftOn(b: ShiftBook, date: string): DayShift {
  const own = b.byDate.get(date);
  if (own && own.kind !== 'plan') return exception(b, own, date);
  if (!own) {
    const r = rangeOn(b, date);
    if (r) return exception(b, r, date);
  }
  return baseDay(b, date);
}

function exception(b: ShiftBook, x: ShiftDay, date: string): DayShift {
  if (x.kind === 'vac' || x.kind === 'sick') return { date, state: x.kind, changed: true };
  if (isWork(x.kind)) return work(date, x.kind, x.hours ?? hoursFor(b, x.kind), true);
  return { date, state: 'off', changed: true };
}

/** Обычные часы такой смены в этом графике */
export const hoursFor = (p: Pick<ShiftPlan, 'hours'>, code: WorkCode): ShiftHours => p.hours?.[code] ?? DEFAULT_HOURS[code];

/** Кусок смены внутри дня (минуты от полуночи, 0…1440) */
export interface ShiftPiece {
  /** день, в который смена началась */
  date: string;
  code: WorkCode;
  start: number;
  end: number;
  /** продолжение вчерашней смены */
  tail: boolean;
}

/** Куски смен, которые приходятся на этот день: хвост вчерашней и своя */
export function piecesOn(b: ShiftBook, date: string): ShiftPiece[] {
  const out: ShiftPiece[] = [];
  const y = shiftOn(b, addDaysYmd(date, -1));
  if (y.state === 'work' && y.start! + y.dur! > 1440) out.push({ date: y.date, code: y.code!, start: 0, end: y.start! + y.dur! - 1440, tail: true });
  const s = shiftOn(b, date);
  if (s.state === 'work') out.push({ date, code: s.code!, start: s.start!, end: Math.min(1440, s.start! + s.dur!), tail: false });
  return out;
}

/** Смена, которая идёт прямо сейчас: сегодняшняя или вчерашняя, если она через полночь */
export function runningShift(b: ShiftBook, today: string, nowMin: number): ShiftPiece | undefined {
  return piecesOn(b, today).find((p) => p.start <= nowMin && nowMin < p.end);
}

/** Ближайшая смена, начиная с дня from (не дальше limit дней) */
export function nextShift(b: ShiftBook, from: string, limit = 400): DayShift | undefined {
  for (let i = 0; i < limit; i++) {
    const s = shiftOn(b, addDaysYmd(from, i));
    if (s.state === 'work') return s;
  }
  return undefined;
}

// ---------- занятое время ----------

export interface ShiftBusy {
  plan: ID;
  start: number;
  end: number;
}

/** Время дня, занятое сменами включённых графиков */
export function shiftBusy(books: ShiftBook[], date: string): ShiftBusy[] {
  return books.flatMap((b) => (b.off || b.busy === false ? [] : piecesOn(b, date).map((p) => ({ plan: b.id, start: p.start, end: p.end }))));
}

/** Минуты из [from, to), накрытые промежутками (накладки считаются один раз) */
export function coveredMinutes(spans: { start: number; end: number }[], from: number, to: number): number {
  let at = from;
  let sum = 0;
  for (const s of [...spans].sort((a, b) => a.start - b.start)) {
    const a = Math.max(at, s.start);
    const b = Math.min(to, s.end);
    if (b > a) {
      sum += b - a;
      at = b;
    }
  }
  return sum;
}

// ---------- итоги ----------

export interface ShiftTotals {
  shifts: number;
  minutes: number;
  /** ночные смены и сутки в ночь не входят: только ночные */
  nights: number;
  vac: number;
  sick: number;
  /** примерный заработок по ставке графика */
  pay?: number;
}

/** Итоги за дни [from, to]: смена целиком относится ко дню, в который началась */
export function shiftTotals(b: ShiftBook, from: string, to: string): ShiftTotals {
  const out: ShiftTotals = { shifts: 0, minutes: 0, nights: 0, vac: 0, sick: 0 };
  for (let d = from; d <= to; d = addDaysYmd(d, 1)) {
    const s = shiftOn(b, d);
    if (s.state === 'work') {
      out.shifts++;
      out.minutes += s.dur!;
      if (s.code === 'n') out.nights++;
    } else if (s.state === 'vac') out.vac++;
    else if (s.state === 'sick') out.sick++;
  }
  if (b.rate && b.rate.v > 0) out.pay = b.rate.per === 'h' ? (out.minutes / 60) * b.rate.v : out.shifts * b.rate.v;
  return out;
}

// ---------- напоминания ----------

export interface ShiftAlert {
  /** день смены */
  date: string;
  at: number;
  /** за сколько минут; eve — накануне вечером */
  before: number | 'eve';
  shift: DayShift;
}

/** Момент «минуты дня» на настенных часах этого дня (перевод часов учитывает сам Date) */
export function momentOf(date: string, min: number): number {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, m - 1, d, 0, min).getTime();
}

/** Напоминания о сменах в промежутке [fromMs, toMs] */
export function shiftAlerts(b: ShiftBook, fromMs: number, toMs: number): ShiftAlert[] {
  const mins = (b.remind ?? []).filter((m) => Number.isFinite(m) && m >= 0);
  if (b.off || (!mins.length && !b.eve) || toMs < fromMs) return [];
  const out: ShiftAlert[] = [];
  const first = ymdOf(fromMs);
  const far = Math.ceil(Math.max(1440, ...mins) / 1440);
  const n = daysBetween(first, ymdOf(toMs)) + far;
  for (let i = 0; i <= n; i++) {
    const date = addDaysYmd(first, i);
    const shift = shiftOn(b, date);
    if (shift.state !== 'work') continue;
    const start = momentOf(date, shift.start!);
    for (const m of mins) out.push({ date, at: start - m * 60000, before: m, shift });
    if (b.eve) out.push({ date, at: momentOf(addDaysYmd(date, -1), minutesOf(b.eve)), before: 'eve', shift });
  }
  return out.filter((x) => x.at >= fromMs && x.at <= toMs).sort((x, y) => x.at - y.at);
}

function ymdOf(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// ---------- готовые схемы ----------

export type PresetId = '2x2' | '3x3' | '5x2' | 'f2' | 'f3' | 'dn' | 'w15' | 'w30';
/** one — вся работа одного вида (его можно сменить: день, ночь, сутки) */
export const PRESETS: { id: PresetId; cycle: ShiftCode[]; one?: boolean; watch?: boolean }[] = [
  { id: '2x2', cycle: block('d', 2, 2), one: true },
  { id: '3x3', cycle: block('d', 3, 3), one: true },
  { id: '5x2', cycle: block('d', 5, 2), one: true },
  { id: 'f2', cycle: block('f', 1, 2) },
  { id: 'f3', cycle: block('f', 1, 3) },
  { id: 'dn', cycle: ['d', 'n', 'o', 'o'] },
  { id: 'w15', cycle: block('d', 15, 15), one: true, watch: true },
  { id: 'w30', cycle: block('d', 30, 30), one: true, watch: true },
];

/** work рабочих дней подряд, потом rest выходных */
export function block(code: WorkCode, workDays: number, rest: number): ShiftCode[] {
  return [...Array<ShiftCode>(workDays).fill(code), ...Array<ShiftCode>(rest).fill('o')];
}

/** Схема вида «N рабочих, потом M выходных» одного вида смен; иначе null */
export function blockOf(cycle: ShiftCode[]): { code: WorkCode; work: number; rest: number } | null {
  const code = cycle[0];
  if (!isWork(code)) return null;
  let w = 0;
  while (w < cycle.length && cycle[w] === code) w++;
  return cycle.slice(w).every((c) => c === 'o') ? { code, work: w, rest: cycle.length - w } : null;
}

/** Какой готовой схеме соответствует цикл (вид смены у «2/2» и похожих не важен) */
export function presetOf(cycle: ShiftCode[]): PresetId | null {
  const key = cycle.join('');
  const b = blockOf(cycle);
  for (const p of PRESETS) {
    if (p.cycle.join('') === key) return p.id;
    if (p.one && b && block('d', b.work, b.rest).join('') === p.cycle.join('')) return p.id;
  }
  return null;
}

/** Первый день цикла по умолчанию: пятидневка начинается с понедельника, остальное — с сегодня */
export const defaultStart = (cycle: ShiftCode[], today = todayYmd()) => (cycle.length === 7 && blockOf(cycle)?.work === 5 ? mondayOf(today) : today);

/** Виды смен, которые есть в схеме */
export const codesIn = (cycle: ShiftCode[]): WorkCode[] => WORK_CODES.filter((c) => cycle.includes(c));

/** Те же дни и часы у обеих схем (название, цвет и напоминания не в счёт) */
export function sameScheme(a: Pick<ShiftPlan, 'cycle' | 'start' | 'hours'>, b: Pick<ShiftPlan, 'cycle' | 'start' | 'hours'>): boolean {
  if (a.start !== b.start || a.cycle.join('') !== b.cycle.join('')) return false;
  return codesIn(a.cycle).every((c) => hoursFor(a, c).from === hoursFor(b, c).from && hoursFor(a, c).to === hoursFor(b, c).to);
}

// ---------- правки ----------

/** Правка исключений: что записать и что убрать */
export interface DayPatch {
  put: ShiftDay[];
  drop: ID[];
}

/** Изменить один день. Выбрали то же, что по графику, — исключение не нужно */
export function setDayPatch(b: ShiftBook, date: string, kind: DayKind, hours?: ShiftHours, now = Date.now()): DayPatch {
  const id = dayId(b.id, date);
  const base = baseDay(b, date);
  const same =
    kind === 'plan' ||
    (kind === 'o' && base.state === 'off') ||
    (isWork(kind) && base.state === 'work' && base.code === kind && (!hours || (hours.from === base.hours!.from && hours.to === base.hours!.to)));
  if (same) return rangeOn(b, date) ? { put: [{ id, plan: b.id, date, kind: 'plan', updatedAt: now }], drop: [] } : { put: [], drop: b.byDate.has(date) ? [id] : [] };
  const own = isWork(kind) && hours && !sameHours(hours, hoursFor(b, kind)) ? { hours: { ...hours } } : {};
  return { put: [{ id, plan: b.id, date, kind, ...own, updatedAt: now }], drop: [] };
}

const sameHours = (a: ShiftHours, b: ShiftHours) => a.from === b.from && a.to === b.to;

/** Поменялся сменой: в день from — выходной, такая же смена — в день to */
export function swapPatch(b: ShiftBook, from: string, to: string, now = Date.now()): DayPatch {
  const s = shiftOn(b, from);
  const a = setDayPatch(b, from, 'o', undefined, now);
  if (s.state !== 'work' || from === to) return a;
  const c = setDayPatch(b, to, s.code!, s.hours, now);
  return { put: [...a.put, ...c.put], drop: [...a.drop, ...c.drop] };
}

/**
 * Отпуск или больничный с from по to. Дни, изменённые раньше внутри промежутка, уходят (иначе посреди отпуска
 * осталась бы старая подмена); такие же промежутки, которых он касается, сливаются с ним; больничный под отпуском
 * обрезается, а отпуск под больничным остаётся — больничный важнее и так.
 * editId — правят уже записанный промежуток.
 */
export function rangePatch(b: ShiftBook, kind: RangeKind, from: string, to: string, newId: () => ID, editId?: ID, now = Date.now()): DayPatch {
  const put: ShiftDay[] = [];
  const drop: ID[] = [];
  let lo = from < to ? from : to;
  let hi = from < to ? to : from;
  const [cutLo, cutHi] = [lo, hi];
  for (const r of b.ranges) {
    if (r.id === editId || r.to! < lo || r.date > hi) continue;
    if (r.kind === kind) {
      if (r.date < lo) lo = r.date;
      if (r.to! > hi) hi = r.to!;
      drop.push(r.id);
    } else if (kind === 'vac') {
      drop.push(r.id);
      if (r.date < cutLo) put.push(rangeRec(b.id, r.kind as RangeKind, r.date, addDaysYmd(cutLo, -1), newId, now));
      if (r.to! > cutHi) put.push(rangeRec(b.id, r.kind as RangeKind, addDaysYmd(cutHi, 1), r.to!, newId, now));
    }
  }
  for (const [d, x] of b.byDate) if (d >= cutLo && d <= cutHi && x.id !== editId) drop.push(x.id);
  const rec = rangeRec(b.id, kind, lo, hi, () => (editId && lo !== hi ? editId : newId()), now);
  if (editId && rec.id !== editId) drop.push(editId);
  return { put: [...put, rec], drop: drop.filter((id) => id !== rec.id) };
}

/** Промежуток из одного дня — обычное исключение дня: у него предсказуемый id */
const rangeRec = (plan: ID, kind: RangeKind, from: string, to: string, newId: () => ID, now: number): ShiftDay =>
  from === to ? { id: dayId(plan, from), plan, date: from, kind, updatedAt: now } : { id: newId(), plan, date: from, to, kind, updatedAt: now };

/**
 * Новая схема начинает действовать с дня from, прежняя остаётся в прошлом до дня накануне.
 * Схема ещё не начиналась — прошлого у неё нет, просто заменяется.
 */
export function changeScheme(p: ShiftPlan, next: Pick<ShiftPlan, 'cycle' | 'start' | 'hours'>, from: string, newId: () => ID): ShiftPlan {
  const until = addDaysYmd(from, -1);
  const past = (p.past ?? []).filter((e) => e.until < until);
  const keep = p.start <= until ? [{ id: newId(), cycle: [...p.cycle], start: p.start, hours: { ...p.hours }, until }] : (p.past ?? []).filter((e) => e.until >= until).map((e) => ({ ...e, until }));
  const all = [...past, ...keep.slice(0, 1)];
  const out: ShiftPlan = { ...p, ...next };
  if (all.length) out.past = all;
  else delete out.past;
  return out;
}

/** «08:00–20:00» */
export const hoursText = (h: ShiftHours) => `${h.from}–${h.to}`;
/** Конец смены часами: 480 → «08:00», 1440 → «00:00» */
export const endText = (min: number) => timeOf(min);
