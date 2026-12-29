/**
 * «Когда»: дата, время, длительность, повтор, напоминания и будильник задачи — все правила в одном месте.
 * Чистая логика: этим пользуются запись задач (store.ts), окно выбора даты, быстрый ввод и правка нескольких задач.
 *
 * normalizeWhen — правила готовой задачи. WhenDraft и функции над ним — черновик открытого окна:
 * функция не меняет черновик, а возвращает новый, и его всегда можно сохранить
 * (мешает только ошибка в повторе — см. whenError).
 */
import { t } from '../i18n/index';
import { addDaysYmd, fromYmd, toYmd } from '../utils/mapTasks';
import {
  DEFAULT_PREFS,
  minutesOf,
  nextOccurrence,
  pad2,
  repeatLabel,
  timeOf,
  whenLabel,
  type RepeatRule,
  type TaskItem,
  type TaskPrefs,
} from './model';

export * from './busy';

export type When = Pick<TaskItem, 'date' | 'time' | 'duration' | 'reminders' | 'repeat' | 'alarm'>;
export const WHEN_KEYS: readonly (keyof When)[] = ['date', 'time', 'duration', 'reminders', 'repeat', 'alarm'];

/** Напоминания по умолчанию */
export interface DefaultReminders {
  timed: number[];
  allDay: number[];
}

/** Что нужно знать о «сейчас» и настройках */
export interface WhenCtx extends DefaultReminders {
  today: string;
  /** сколько минут прошло с полуночи */
  now: number;
}

type ReminderPrefs = Pick<TaskPrefs, 'timedReminders' | 'allDayReminders'>;

export function whenCtx(prefs: ReminderPrefs = DEFAULT_PREFS, now = new Date()): WhenCtx {
  return { today: toYmd(now), now: now.getHours() * 60 + now.getMinutes(), timed: prefs.timedReminders, allDay: prefs.allDayReminders };
}

export const remindersFor = (rem: DefaultReminders, timed: boolean) => [...(timed ? rem.timed : rem.allDay)];

// ================= Правила готовой задачи =================

/** Настоящий день в виде YYYY-MM-DD; пусто или «30 февраля» — undefined */
export function cleanDate(s: string | null | undefined): string | undefined {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s?.trim() ?? '');
  if (!m) return undefined;
  const d = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  return toYmd(fromYmd(d)) === d ? d : undefined;
}

/** Время в виде HH:MM; «24:10» — undefined */
export function cleanTime(s: string | null | undefined): string | undefined {
  const m = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(s?.trim() ?? '');
  return m && +m[1] < 24 && +m[2] < 60 ? `${pad2(+m[1])}:${m[2]}` : undefined;
}

/** Самая большая длительность — сутки */
export const MAX_DURATION = 1440;
function cleanDuration(min: number | null | undefined): number | undefined {
  return min && min > 0 && Number.isFinite(min) ? Math.min(MAX_DURATION, Math.max(1, Math.round(min))) : undefined;
}

const atLeast1 = (n: number | undefined) => Math.max(1, Math.floor(n || 1));

/** Убрать пустые поля (у копии) */
function compact<T extends object>(x: T): T {
  return Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined)) as T;
}

/** Правило для записи: без пустых полей, окончание не раньше самой задачи (иначе она пропала бы из календаря) */
function cleanRepeat(rule: RepeatRule, date: string): RepeatRule {
  const until = cleanDate(rule.until);
  return compact({
    ...rule,
    interval: atLeast1(rule.interval),
    until: until && until < date ? date : until,
    count: rule.count === undefined ? undefined : atLeast1(rule.count),
    weekdays: rule.weekdays?.length ? rule.weekdays : undefined,
  });
}

/** Нет даты — нет и всего, что от неё зависит */
function withoutDate<T extends Partial<When>>(x: T): T {
  const { date: _d, time: _t, duration: _l, repeat: _r, alarm: _a, ...rest } = x;
  return (rest.reminders ? { ...rest, reminders: [] } : rest) as unknown as T;
}

/**
 * Привести поля «когда» к правилам: без даты нет времени, длительности, повтора, напоминаний и будильника;
 * без времени нет длительности; неверная дата — это «без даты». Остальные поля не меняются.
 *
 * change — задачу меняют (old — какой она была). Появилась дата или «весь день» сменился временем (и наоборот) —
 * напоминания ставятся по умолчанию: 0 значит «в момент начала», а у задачи на весь день это была бы полночь.
 */
export function normalizeWhen<T extends Partial<When>>(w: T, change?: { old: Partial<When>; rem: DefaultReminders }): T {
  const date = cleanDate(w.date);
  if (!date) return withoutDate(w);
  const time = cleanTime(w.time);
  const renew = change && (!change.old.date || !!change.old.time !== !!time);
  const reminders = renew ? remindersFor(change.rem, !!time) : w.reminders;
  const next: Partial<When> = {
    ...w,
    date,
    time,
    duration: time ? cleanDuration(w.duration) : undefined,
    repeat: w.repeat ? cleanRepeat(w.repeat, date) : undefined,
    reminders,
    alarm: (w.alarm && reminders?.length !== 0) || undefined,
  };
  for (const k of WHEN_KEYS) if (next[k] === undefined) delete next[k];
  return next as T;
}

/** Все поля «когда»; пустые — undefined (так updateTask их удалит) */
export type WhenFields = { [K in Exclude<keyof When, 'reminders'>]: When[K] | undefined } & { reminders: number[] };

const fields = (w: Partial<When>): WhenFields => ({
  date: w.date,
  time: w.time,
  duration: w.duration,
  reminders: w.reminders ?? [],
  repeat: w.repeat,
  alarm: w.alarm,
});

const sameList = (a: number[] | undefined, b: number[] | undefined) => JSON.stringify(a ?? []) === JSON.stringify(b ?? []);

export const touchesWhen = (patch: object) => WHEN_KEYS.some((k) => k in patch);

/**
 * Поля «когда» после правки задачи: old — до неё, next — с ней.
 * Напоминания, заданные в самой правке, остаются. Те же, что были (передали всю задачу целиком), — не в счёт.
 */
export function editWhen(old: Partial<When>, next: Partial<When>, patch: Partial<When>, rem: DefaultReminders): WhenFields {
  const chosen = 'reminders' in patch && !(patch.reminders?.length && sameList(patch.reminders, old.reminders));
  const moved = 'date' in patch || 'time' in patch;
  return fields(normalizeWhen(next, moved && !chosen ? { old, rem } : undefined));
}

/**
 * Записи старых версий: время, повтор или напоминания без даты — невидимые, но «всплывали» при выборе даты.
 * Отметка времени не меняется: это не правка человека, при слиянии она не должна побеждать.
 */
export function healWhen<T extends Partial<When>>(x: T): T {
  const broken = !x.date && (x.time || x.duration || x.repeat || x.alarm || x.reminders?.length);
  return broken ? withoutDate(x) : x;
}

// ================= Дни =================

/** Сегодня, если это время ещё впереди, иначе завтра */
export function dayForTime(time: string, ctx: Pick<WhenCtx, 'today' | 'now'>): string {
  return minutesOf(time) > ctx.now ? ctx.today : addDaysYmd(ctx.today, 1);
}

/** Какой это по счёту день недели в месяце: «2-й вторник»; последний — n = -1 */
export function monthWeekOf(date: string): { n: number; wd: number } {
  const d = fromYmd(date);
  const n = Math.ceil(d.getDate() / 7);
  const last = fromYmd(addDaysYmd(date, 7)).getMonth() !== d.getMonth();
  return { n: last && n >= 4 ? -1 : n, wd: d.getDay() };
}

/** День подходит под расписание (дни недели, «2-й вторник», последний день месяца) */
function fits(rule: RepeatRule, date: string): boolean {
  const d = fromYmd(date);
  if (rule.freq === 'weekly') return !rule.weekdays?.length || rule.weekdays.includes(d.getDay());
  if (rule.freq !== 'monthly') return true;
  if (rule.monthWeek) {
    const { n, wd } = rule.monthWeek;
    if (d.getDay() !== wd) return false;
    return n === -1 ? fromYmd(addDaysYmd(date, 7)).getMonth() !== d.getMonth() : Math.ceil(d.getDate() / 7) === n;
  }
  return !rule.lastDay || fromYmd(addDaysYmd(date, 1)).getDate() === 1;
}

/** Первый подходящий день не раньше date */
function firstFit(rule: RepeatRule, date: string): string {
  let d = date;
  for (let i = 0; i < 70; i++, d = addDaysYmd(d, 1)) if (fits(rule, d)) return d;
  return date;
}

/** Первый день повтора, для которого дату не выбирали; passed — сегодня это время уже прошло */
export function firstRepeatDay(rule: RepeatRule, today: string, passed = false): string {
  const first = firstFit(rule, today);
  return passed && first === today ? nextOccurrence(rule, today, today) : first;
}

// ================= Черновик окна =================

export interface WhenDraft extends When {
  /** день, который выбрал человек. Дата, поставленная временем или повтором, сюда не попадает: она меняется вместе с ними */
  chosen?: string;
  /** повтор выбран в этом окне (ещё не сохранён): дата и дни повтора подстраиваются друг под друга */
  fresh?: boolean;
  /** напоминания другого вида («весь день» / «со временем») — вернутся при обратном переключении */
  otherReminders?: number[];
  /** напоминания убраны руками — сами они больше не появятся */
  silent?: boolean;
  /** время до «весь день» */
  clock?: { time: string; duration?: number };
  /** каким был черновик до «Без даты» */
  prev?: WhenDraft;
}

/**
 * Черновик из задачи. auto — дату человек не выбирал (её дали время или повтор),
 * fresh — повтор ещё нигде не сохранён (быстрый ввод).
 */
export function draftOf(v: Partial<When>, o: { auto?: boolean; fresh?: boolean } = {}): WhenDraft {
  const w = normalizeWhen(fields(v));
  return compact({ ...w, reminders: [...w.reminders], chosen: o.auto ? undefined : w.date, fresh: (o.fresh && !!w.repeat) || undefined });
}

/** Что сохранить: все поля, пустые — undefined (для addTask и updateTask) */
export const draftWhen = (d: WhenDraft): WhenFields => fields(normalizeWhen(d));

/** День по выбранной дате, повтору и времени; undefined — без даты */
function dayOf(d: Partial<WhenDraft>, ctx: WhenCtx): string | undefined {
  if (d.chosen) return d.fresh && d.repeat ? firstFit(d.repeat, d.chosen) : d.chosen;
  if (d.repeat) return firstRepeatDay(d.repeat, ctx.today, !!d.time && minutesOf(d.time) <= ctx.now);
  return d.time ? dayForTime(d.time, ctx) : undefined;
}

/** Черновик с пересчитанным днём; день только что появился — с напоминаниями по умолчанию */
function settle(d: WhenDraft, had: boolean, ctx: WhenCtx): WhenDraft {
  const date = dayOf(d, ctx);
  if (!date) return { reminders: [] };
  const { prev: _prev, ...next } = d;
  return compact({ ...next, date, reminders: had ? d.reminders : remindersFor(ctx, !!d.time) });
}

/** Повтор «по дню задачи» (её день недели, число, «2-й вторник») едет вместе с датой */
function followDate(rule: RepeatRule, from: string, to: string): RepeatRule {
  const a = fromYmd(from);
  const b = fromYmd(to);
  const r = { ...rule };
  const mw = monthWeekOf(from);
  if (r.weekdays?.length === 1 && r.weekdays[0] === a.getDay()) r.weekdays = [b.getDay()];
  if (r.monthWeek && r.monthWeek.n === mw.n && r.monthWeek.wd === mw.wd) r.monthWeek = monthWeekOf(to);
  if (r.day === a.getDate()) r.day = b.getDate();
  if (r.month === a.getMonth()) r.month = b.getMonth();
  return r;
}

/** Выбрать день. Пустая дата — «Без даты», неверная — без изменений */
export function setDate(d: WhenDraft, date: string | undefined, ctx: WhenCtx): WhenDraft {
  if (!date) return clearDate(d);
  const chosen = cleanDate(date);
  if (!chosen) return d;
  const repeat = d.fresh && d.repeat && d.date ? followDate(d.repeat, d.date, chosen) : d.repeat;
  return settle({ ...d, chosen, repeat }, !!d.date, ctx);
}

/** «Без даты»: вместе с ней уходят время, повтор и напоминания. Прежнее вернёт restoreDate */
export function clearDate(d: WhenDraft): WhenDraft {
  if (!d.date) return d;
  const { prev: _prev, ...prev } = d;
  return { reminders: [], prev };
}

/** Вернуть всё, что было до «Без даты» (пока не выбрали новую дату, время или повтор) */
export const restoreDate = (d: WhenDraft): WhenDraft => d.prev ?? d;

/** Касание дня в календаре: повторное касание выбранного дня снимает дату */
export function toggleDate(d: WhenDraft, date: string, ctx: WhenCtx): WhenDraft {
  return d.date === date ? clearDate(d) : setDate(d, date, ctx);
}

/** Напоминания при переходе «весь день» ↔ «со временем» */
function swapReminders(d: WhenDraft, timed: boolean, ctx: WhenCtx): Pick<WhenDraft, 'reminders' | 'otherReminders'> {
  if (d.silent) return { reminders: [] };
  return { reminders: d.otherReminders ?? remindersFor(ctx, timed), otherReminders: d.reminders };
}

/** Будильнику нечем звонить — он выключается */
function keepAlarm(d: WhenDraft): WhenDraft {
  return d.alarm && !d.reminders.length ? compact({ ...d, alarm: undefined }) : d;
}

/** Поставить время. Даты нет — сегодня, а если это время уже прошло, завтра (и дальше она меняется вместе со временем) */
export function setTime(d: WhenDraft, time: string | undefined, ctx: WhenCtx): WhenDraft {
  if (!time) return clearTime(d, ctx);
  const at = cleanTime(time);
  if (!at) return d;
  const on = d.time ? {} : { duration: d.clock?.duration, ...(d.date ? swapReminders(d, true, ctx) : {}) };
  return keepAlarm(settle({ ...d, ...on, time: at }, !!d.date, ctx));
}

/** «Весь день»: снимаются только время и длительность. Дата не меняется и сама не появляется */
export function clearTime(d: WhenDraft, ctx: WhenCtx): WhenDraft {
  if (!d.time) return d;
  const { time, duration, ...rest } = d;
  return keepAlarm(
    compact({
      ...rest,
      ...swapReminders(d, false, ctx),
      clock: compact({ time, duration }),
      // дату поставило время — теперь она держится сама
      chosen: d.chosen ?? (d.repeat ? undefined : d.date),
    }),
  );
}

/** С какого времени начать, когда его включают: прежнее, ближайшие полчаса (сегодня) или 09:00 */
export function suggestTime(d: WhenDraft, ctx: WhenCtx): string {
  if (d.clock) return d.clock.time;
  if (d.date && d.date !== ctx.today) return '09:00';
  const m = Math.ceil((ctx.now + 1) / 30) * 30;
  if (m < 1440) return timeOf(m);
  return d.date ? '23:55' : '09:00';
}

/** Длительность в минутах (любая, до суток); пусто или 0 — без неё */
export function setDuration(d: WhenDraft, min: number | undefined): WhenDraft {
  return d.time ? compact({ ...d, duration: cleanDuration(min) }) : d;
}

/** Конец HH:MM: раньше начала — значит, уже на следующий день; пустой или равен началу — без конца */
export function setEnd(d: WhenDraft, end: string | undefined): WhenDraft {
  if (!d.time) return d;
  if (!end) return setDuration(d, undefined);
  const at = cleanTime(end);
  return at ? setDuration(d, (minutesOf(at) - minutesOf(d.time) + 1440) % 1440) : d;
}

/** Когда закончится; nextDay — уже после полуночи. Нет длительности — undefined */
export function endOf(w: Pick<When, 'time' | 'duration'>): { time: string; nextDay: boolean } | undefined {
  if (!w.time || !w.duration) return undefined;
  const m = minutesOf(w.time) + w.duration;
  return { time: timeOf(m), nextDay: m >= 1440 };
}

export function setReminders(d: WhenDraft, list: number[]): WhenDraft {
  if (!d.date) return d;
  const reminders = [...new Set(list)].sort((a, b) => a - b);
  return keepAlarm(compact({ ...d, reminders, silent: !reminders.length || undefined }));
}

export function toggleReminder(d: WhenDraft, off: number): WhenDraft {
  return setReminders(d, d.reminders.includes(off) ? d.reminders.filter((r) => r !== off) : [...d.reminders, off]);
}

/** «Как будильник»; напоминаний нет — появляется одно, иначе он не зазвонит */
export function setAlarm(d: WhenDraft, on: boolean, ctx: WhenCtx): WhenDraft {
  if (!d.date) return d;
  if (!on) return compact({ ...d, alarm: undefined });
  const own = remindersFor(ctx, !!d.time);
  return { ...(d.reminders.length ? d : setReminders(d, own.length ? own : [d.time ? 0 : 540])), alarm: true };
}

/**
 * «Будильник» одним касанием: дня или времени ещё нет — встаёт ближайшее, его тут же можно поправить.
 * Звенит в само время: обычные «за 10 минут» из настроек здесь не годятся, выбранные руками остаются.
 */
export function alarmNow(d: WhenDraft, ctx: WhenCtx): WhenDraft {
  const at = d.time && d.date ? d : setTime(d, d.time ?? suggestTime(d, ctx), ctx);
  const usual = sameList(at.reminders, remindersFor(ctx, true));
  return { ...(!at.reminders.length || (usual && !at.reminders.includes(0)) ? setReminders(at, [0]) : at), alarm: true };
}

// ---------- Повтор ----------

/** Расписание без окончания и пропусков */
const schedule = (r: RepeatRule) =>
  JSON.stringify([r.freq, atLeast1(r.interval), [...(r.weekdays ?? [])].sort(), r.monthWeek ? [r.monthWeek.n, r.monthWeek.wd] : 0, !!r.lastDay, r.day, r.month, !!r.fromCompletion]);

/** Поля, которые к этой частоте не относятся, не остаются от прежнего правила */
function trimRule(rule: RepeatRule): RepeatRule {
  const { weekdays, monthWeek, lastDay, day, month, ...rest } = rule;
  switch (rule.freq) {
    case 'weekly':
      return compact({ ...rest, weekdays });
    case 'monthly':
      return compact(monthWeek ? { ...rest, monthWeek } : lastDay ? { ...rest, lastDay } : { ...rest, day });
    case 'yearly':
      return compact({ ...rest, day, month });
    default:
      return compact(rest);
  }
}

/**
 * Выбрать или снять повтор. Без даты задача встаёт на первый подходящий день; сняли повтор — уходит и этот день,
 * если человек не выбрал его сам. Выбранный день, который не входит в расписание («по будням» в субботу),
 * сдвигается на ближайший подходящий, а когда повтор снимают — возвращается.
 * Меняется только окончание — дата на месте (задачу могли перенести мимо расписания).
 */
export function setRepeat(d: WhenDraft, rule: RepeatRule | undefined, ctx: WhenCtx): WhenDraft {
  if (!rule) {
    if (!d.repeat) return d;
    const { repeat: _repeat, fresh, ...rest } = d;
    return fresh ? settle(rest, true, ctx) : { ...rest, chosen: d.date };
  }
  const repeat = trimRule(rule);
  // еженедельно без дней — в день самой задачи
  if (repeat.freq === 'weekly' && !repeat.weekdays?.length) repeat.weekdays = [fromYmd(d.chosen ?? d.date ?? ctx.today).getDay()];
  if (d.repeat && schedule(d.repeat) === schedule(repeat)) return { ...d, repeat };
  // расписание новое — пропуски прежнего к нему не относятся
  delete repeat.skip;
  return settle({ ...d, repeat, fresh: true }, !!d.date, ctx);
}

/** Окончание повтора: до даты, после N раз или никогда (null). Пустая дата остаётся в черновике с ошибкой, а не превращается в «никогда» */
export function setRepeatEnd(d: WhenDraft, end: { until: string } | { count: number } | null): WhenDraft {
  if (!d.repeat) return d;
  const { until: _until, count: _count, ...rule } = d.repeat;
  return { ...d, repeat: { ...rule, ...end } };
}

export type WhenError = 'until-empty' | 'until-before-start' | 'count-invalid' | 'interval-invalid';

/** Ошибка в правиле повтора; null — всё верно */
export function repeatError(rule: RepeatRule, date: string): WhenError | null {
  if (!(Number.isInteger(rule.interval) && rule.interval >= 1)) return 'interval-invalid';
  if (rule.count !== undefined && !(Number.isInteger(rule.count) && rule.count >= 1)) return 'count-invalid';
  if (rule.until === undefined) return null;
  const until = cleanDate(rule.until);
  if (!until) return 'until-empty';
  return until < date ? 'until-before-start' : null;
}

export const whenError = (d: Pick<When, 'date' | 'repeat'>): WhenError | null => (d.repeat && d.date ? repeatError(d.repeat, d.date) : null);

// ================= Быстрые варианты =================

export interface QuickDate {
  id: 'today' | 'tomorrow' | 'weekend' | 'week';
  date: string;
  /** эти выходные уже идут, вариант — про следующие (подпись «След. выходные») */
  next?: boolean;
}

/**
 * Сегодня, завтра, выходные, через неделю. Выходные — ближайшая суббота. В субботу и воскресенье
 * выходные уже идут (для них есть «Сегодня» и «Завтра»), поэтому вариант ведёт на следующую субботу.
 */
export function quickDates(today: string): QuickDate[] {
  const wd = fromYmd(today).getDay();
  const saturday = addDaysYmd(today, (6 - wd) % 7 || 7);
  return [
    { id: 'today', date: today },
    { id: 'tomorrow', date: addDaysYmd(today, 1) },
    { id: 'weekend', date: saturday, ...(wd === 0 || wd === 6 ? { next: true } : {}) },
    { id: 'week', date: addDaysYmd(today, 7) },
  ];
}

type DayPart = 'morning' | 'day' | 'evening';
const DAY_PARTS: [DayPart, string][] = [
  ['morning', '09:00'],
  ['day', '14:00'],
  ['evening', '19:00'],
];

export interface QuickTime {
  id: 'hour' | DayPart;
  time: string;
  /** день, на который попадёт это время */
  date: string;
}

/**
 * Через час (до 5 минут вверх), утром, днём, вечером. «Через час» — только для сегодня и без даты
 * (ближе к полуночи это уже завтра). Сегодня прошедшего времени нет, без даты прошедшее — на завтра.
 */
export function quickTimes(d: Pick<WhenDraft, 'date' | 'chosen' | 'repeat'>, ctx: Pick<WhenCtx, 'today' | 'now'>): QuickTime[] {
  // дату дало само время — с новым временем она посчитается заново
  const date = d.chosen || d.repeat ? d.date : undefined;
  const out: QuickTime[] = [];
  if (!date || date === ctx.today) {
    const m = Math.ceil((ctx.now + 60) / 5) * 5;
    out.push({ id: 'hour', time: timeOf(m), date: m >= 1440 ? addDaysYmd(ctx.today, 1) : ctx.today });
  }
  for (const [id, time] of DAY_PARTS) {
    if (date === ctx.today && minutesOf(time) <= ctx.now) continue;
    out.push({ id, time, date: date ?? dayForTime(time, ctx) });
  }
  return out;
}

/** Нажали быстрый вариант времени. «Через час» перед полуночью переносит и выбранный день */
export function pickQuickTime(d: WhenDraft, q: QuickTime, ctx: WhenCtx): WhenDraft {
  return setTime(d.chosen && q.date !== d.date ? setDate(d, q.date, ctx) : d, q.time, ctx);
}

// ================= Итог словами =================

/** «Завтра, 18:30–19:00 · Каждую среду»; без даты — «Без даты» */
export function whenSummary(w: Pick<When, 'date' | 'time' | 'duration' | 'repeat'>, today?: string): string {
  if (!w.date) return t('Без даты');
  return [whenLabel(w, today), w.repeat && repeatLabel(w.repeat, today)].filter(Boolean).join(' · ');
}
