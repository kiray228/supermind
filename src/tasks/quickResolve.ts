/**
 * Быстрый ввод: одно место, где решается, что покажут чипы и что сохранится. Чистая логика.
 *
 * Что важнее (сверху вниз), для каждого поля отдельно:
 *   1. выбрано руками (manual);
 *   2. написано в тексте — кроме отклонённых фрагментов (rejected);
 *   3. явный выбор места, где нажали «+»: клетка дня или часа в календаре, раздел-список, тег (preset);
 *   4. дата, которой требует время или повтор («в 18:00» — сегодня или завтра), затем настройка «дата новой задачи».
 * День экрана (preset.hintDate) — только подсказка: он предлагается, но сам в задачу не попадает.
 *
 * Из названия вырезаются только слова, которые действительно сработали; остальные остаются в нём.
 */
import type { MapTarget } from './mapLinkCore';
import type { ID } from '../types';
import { minutesOf, parsedReminder, snapToRule, type Priority, type RepeatRule, type TaskItem, type TaskList, type TaskPrefs } from './model';
import { parseTask, type ParsedPart, type PartKind, type TextRange } from './parse';
import { same } from './reschedule';
import { dayForTime, draftOf, firstRepeatDay, normalizeWhen, remindersFor, whenCtx, type When, type WhenDraft } from './when';

/** Откуда открыли быстрый ввод. date и time — явный выбор, его видно и можно снять */
export interface QuickPreset extends Partial<TaskItem> {
  /** день экрана («Сегодня», открытый день календаря): подсказка, в задачу сама не попадает */
  hintDate?: string;
  /** где запомнить выбор «Задача / Событие» (календарь: CAL_KIND_KEY в quick/draft.ts); в задачу не попадает */
  kindMemo?: string;
}

/**
 * Выбранное руками; нет поля — не трогали. null — сняли: место, где нажали «+», его больше не подставит,
 * но набранное позже сработает (то, что уже было в тексте, отклоняет clearQuick).
 */
export interface QuickManual {
  date?: string;
  /** день человек не выбирал: его дали выбранные руками время или повтор (на следующую задачу не переходит) */
  implied?: boolean;
  /** дату сняли: ни её, ни время и повтор больше не подставят место, подсказка и настройка. Набранное позже сработает */
  noDate?: boolean;
  time?: string | null;
  /** 0 — без длительности, даже если она есть в тексте («с 14 до 16») */
  duration?: number | null;
  repeat?: RepeatRule | null;
  reminders?: number[];
  /** напоминания выбраны для задачи со временем (иначе — на весь день); вид сменился — действуют обычные */
  remindersTimed?: boolean;
  alarm?: boolean;
  priority?: Priority;
  listId?: ID;
  /** раздел выбранного списка; null — без раздела */
  sectionId?: ID | null;
  /** добавленные теги */
  tags?: string[];
  /** снятые теги раздела (preset.tags) */
  tagsOff?: string[];
  /** «И в карту» (по желанию): ветка карты, куда ляжет задача; остаётся для следующей задачи, как список */
  map?: MapTarget | null;
  /** «Задача / Событие» выбрано руками (task — именно задача, даже если «+» нажали в календаре с событием) */
  kind?: 'event' | 'task';
}

export interface QuickOptions {
  rejected?: TextRange[];
  manual?: QuickManual;
  preset?: QuickPreset;
  lists?: Pick<TaskList, 'id' | 'name'>[];
  prefs?: Pick<TaskPrefs, 'timedReminders' | 'allDayReminders' | 'newTaskDate'>;
  now?: Date;
  /** «Узнавать даты» выключено: дата, время, повтор и напоминание из слов не берутся (#тег, ~список и !1 работают) */
  plain?: boolean;
}

/** Виды, которые выключает «Узнавать даты» */
const WHEN_PARTS: PartKind[] = ['date', 'time', 'repeat', 'reminder', 'duration', 'deadline'];

export interface QuickResult {
  /** название, с которым сохранится задача (пусто — сохранять нечего) */
  title: string;
  when: When;
  /** почему стоит эта дата; 'time' и 'repeat' — её потребовали время или повтор, 'default' — настройка */
  dateFrom?: 'manual' | 'text' | 'preset' | 'time' | 'repeat' | 'default';
  /** день экрана, который можно поставить одним касанием (пока даты нет) */
  hint?: string;
  priority: Priority;
  listId?: ID;
  sectionId?: ID;
  tags: string[];
  /** сработавшие фрагменты текста: подсветка, касание — rejectPart */
  parts: ParsedPart[];
  /** крайний срок из слов («срок 15 января») */
  deadline?: string;
  /** узнали, но не применили (выбрано руками, нет такого списка, напоминание без даты): слова остались в названии */
  ignored: ParsedPart[];
  /** готово для addTask */
  task: Partial<TaskItem>;
  /** событие (№13), а не задача: выбрано руками, словом «событие:» в начале или местом «+» */
  event: boolean;
}

/** «событие: …» / «event: …» / «evento: …» / «оқиға: …» в начале текста — это событие, слово в название не идёт */
const EVENT_WORD = /^\s*(?:событие|event|evento|оқиға)\s*[:：]\s*/i;

/** Текст начинается со слова «событие:» */
export const saysEvent = (text: string) => EVENT_WORD.test(text);

const bare = (s: string) => s.toLowerCase().replace(/_/g, ' ');

/** Список по «~Имя»: точное имя, иначе первое, которое так начинается */
export function findList<T extends { name: string }>(lists: T[], name: string): T | undefined {
  const want = bare(name);
  return lists.find((l) => bare(l.name) === want) ?? lists.find((l) => bare(l.name).startsWith(want));
}

/** Выбрано руками → написано → от места; null — место не в счёт */
function first<T>(manual: T | null | undefined, text: T | undefined, preset: T | undefined): T | undefined {
  return manual ?? text ?? (manual === null ? undefined : preset);
}

export function resolveQuick(text: string, o: QuickOptions = {}): QuickResult {
  const manual = o.manual ?? {};
  const { hintDate, kindMemo: _memo, ...preset } = o.preset ?? {};
  // событие: выбрано руками → «событие:» в тексте → место «+» (календарь, где выбирали событие)
  const event = (manual.kind ?? (saysEvent(text) ? 'event' : undefined) ?? (preset.kind === 'event' ? 'event' : 'task')) === 'event';
  // дату сняли — время и повтор места ушли вместе с ней и с новой датой не вернутся
  const place: Partial<When> = manual.noDate ? {} : preset;
  const ctx = whenCtx(o.prefs, o.now);

  // выбранное руками важнее текста: такие слова не применяются и остаются в названии
  const skip: PartKind[] = o.plain ? [...WHEN_PARTS] : [];
  if (manual.date) skip.push('date');
  if (manual.time) skip.push('time');
  if (manual.repeat) skip.push('repeat', 'deadline');
  if (manual.reminders) skip.push('reminder');
  if (manual.priority !== undefined) skip.push('priority');
  if (manual.listId) skip.push('list');
  if (manual.duration != null) skip.push('duration');
  // время выбрано руками или местом «+» (слот календаря): «на час» в тексте — его длительность
  const timeKnown = !!manual.time || (manual.time !== null && !!place.time);
  const parse = () => parseTask(text, o.now, { rejected: o.rejected, skip, timeKnown, deadline: !event });
  let p = parse();
  const list = p.list ? findList(o.lists ?? [], p.list) : undefined;
  if (p.list && !list) {
    skip.push('list');
    p = parse();
  }

  const time = first(manual.time, p.time, place.time);
  let repeat = first(manual.repeat, p.repeat, place.repeat);
  let said = p.dateFrom === 'text' ? p.date : undefined;
  // «по будням до 30 ноября»: «до …» при повторе из текста — его окончание, а не день задачи
  if (said && repeat && repeat === p.repeat && !repeat.until && !repeat.count && p.parts.some((x) => x.kind === 'date' && /^до\s/i.test(x.text))) {
    repeat = { ...repeat, until: said };
    said = undefined;
  }
  let date: string | undefined;
  let dateFrom: QuickResult['dateFrom'];
  if (manual.date) [date, dateFrom] = [manual.date, 'manual'];
  else if (said) [date, dateFrom] = [said, 'text'];
  else if (place.date) [date, dateFrom] = [place.date, 'preset'];
  else if (repeat) [date, dateFrom] = [firstRepeatDay(repeat, ctx.today, !!time && minutesOf(time) <= ctx.now), 'repeat'];
  // «в 15:00» на экране «Завтра» — на завтра: раз без даты нельзя, подсказка лучше, чем «сегодня»
  else if (time) [date, dateFrom] = [hintDate && hintDate > ctx.today && !manual.noDate ? hintDate : dayForTime(time, ctx), 'time'];
  // у события дата есть всегда: день экрана, иначе сегодня
  else if (event && !manual.noDate) [date, dateFrom] = [hintDate ?? ctx.today, 'default'];
  else if (o.prefs?.newTaskDate === 'today' && !manual.noDate) [date, dateFrom] = [ctx.today, 'default'];
  // «завтра каждый понедельник»: задача встанет на понедельник (как в addTask) — показываем сразу его
  if (date && repeat) date = snapToRule(repeat, date);

  // без даты напоминать не о чем: слова не пропадают, а остаются в названии
  if (!date && p.reminder !== undefined) {
    skip.push('reminder');
    p = parse();
  }

  const timed = !!time;
  const own = manual.reminders;
  const chosen = own && (!own.length || (manual.remindersTimed ?? timed) === timed) ? own : undefined;
  const usual = preset.reminders && !!preset.time === timed ? preset.reminders : remindersFor(ctx, timed);
  const when = normalizeWhen<When>({
    date,
    time,
    duration: first(manual.duration, p.duration, place.duration),
    repeat,
    reminders: [...(chosen ?? (p.reminder !== undefined ? [parsedReminder(p.reminder, timed)] : usual))],
    alarm: manual.alarm ?? preset.alarm,
  });
  const title = event ? p.title.replace(EVENT_WORD, '') : p.title;
  // у повторов крайнего срока нет
  const deadline = when.repeat ? undefined : p.deadline;
  const priority = manual.priority ?? p.priority ?? preset.priority ?? 0;
  const listId = manual.listId ?? list?.id ?? preset.listId;
  // «+» раздела: пока список тот же, задача ложится в этот раздел
  const { sectionId: here, ...place0 } = preset;
  const sectionId = (manual.sectionId !== undefined ? manual.sectionId : listId === preset.listId ? here : undefined) ?? undefined;
  const tags = [...new Set([...(preset.tags ?? []).filter((g) => !manual.tagsOff?.includes(g)), ...p.tags, ...(manual.tags ?? [])])];
  return {
    title,
    when,
    dateFrom: when.date ? dateFrom : undefined,
    hint: when.date ? undefined : hintDate,
    priority,
    listId,
    sectionId,
    tags,
    parts: p.parts,
    deadline,
    ignored: p.ignored,
    // всё «когда» — только из when: снятое не возвращается из preset
    task: withKind({ ...normalizeWhen({ ...place0, date: undefined }), title, ...when, priority, tags, ...(listId ? { listId } : {}), ...(sectionId ? { sectionId } : {}), ...(deadline ? { deadline } : {}) }, event),
    event,
  };
}

function withKind(task: Partial<TaskItem>, event: boolean): Partial<TaskItem> {
  const { kind: _k, ...rest } = task;
  return event ? { ...rest, kind: 'event' } : rest;
}

// ================= Состояние поля ввода =================

/** Всё, что помнит поле быстрого ввода. Функции ниже возвращают новое состояние */
export interface QuickState {
  text: string;
  rejected: Required<TextRange>[];
  manual: QuickManual;
}

export const emptyQuick = (): QuickState => ({ text: '', rejected: [], manual: {} });

/** Текст изменили: отклонённые места едут вместе со своими словами, а исправленные слова снова распознаются */
export function typeQuick(st: QuickState, text: string): QuickState {
  const was = st.text;
  const short = Math.min(was.length, text.length);
  let head = 0;
  while (head < short && was[head] === text[head]) head++;
  let tail = 0;
  while (tail < short - head && was[was.length - 1 - tail] === text[text.length - 1 - tail]) tail++;
  const shift = text.length - was.length;
  const cut = was.length - tail;
  const added = text.slice(head, text.length - tail);
  // буквы или цифры вплотную к слову меняют само слово («завтра» → «послезавтра», «в 10» → «в 10:30»)
  const glued = (c: string | undefined) => !!c && /[\p{L}\p{N}:]/u.test(c);
  const rejected = st.rejected.flatMap((r) => {
    if (r.end < head || (r.end === head && !glued(added ? added[0] : text[head]))) return [r];
    const after = r.start > cut || (r.start === cut && !glued(added ? added[added.length - 1] : text[head - 1]));
    return after ? [{ ...r, start: r.start + shift, end: r.end + shift }] : [];
  });
  return { ...st, text, rejected };
}

const samePlace = (a: TextRange, b: TextRange) => a.start === b.start && a.end === b.end;

/** Фрагмент — просто слова названия (касание подсветки). Вернуть — acceptPart */
export function rejectPart(st: QuickState, part: Required<TextRange>): QuickState {
  if (st.rejected.some((r) => samePlace(r, part))) return st;
  return { ...st, rejected: [...st.rejected, { start: part.start, end: part.end, text: part.text }] };
}

export function acceptPart(st: QuickState, part: TextRange): QuickState {
  return { ...st, rejected: st.rejected.filter((r) => !samePlace(r, part)) };
}

/** Отклонить все фрагменты, которые задают одно из полей (и те, что сейчас закрыты ручным выбором) */
function rejectAll(st: QuickState, r: QuickResult, kinds: PartKind[]): QuickState {
  return [...r.parts, ...r.ignored].filter((x) => x.sets.some((k) => kinds.includes(k))).reduce(rejectPart, st);
}

/** «Когда» взято из слов: дата, время, повтор, напоминание или длительность (чип с полоской, «Оставить словами») */
export const saidWhen = (r: QuickResult): boolean => r.parts.some((x) => x.sets.some((k) => WHEN_PARTS.includes(k)));

/** «×» у крайнего срока: его слова остаются в названии */
export const clearDeadline = (st: QuickState, r: QuickResult): QuickState => rejectAll(st, r, ['deadline']);

/** «Оставить словами»: распознанное «когда» остаётся словами названия и при допечатке не вернётся */
export const keepWhenWords = (st: QuickState, r: QuickResult): QuickState => rejectAll(st, r, WHEN_PARTS);

/**
 * «×» на чипе. Слова, которые задавали это поле, остаются в названии; набранные позже снова сработают.
 * Вместе с датой уходят время, повтор, напоминания и будильник.
 */
export function clearQuick(st: QuickState, r: QuickResult, what: 'date' | 'time' | 'repeat' | 'reminders'): QuickState {
  if (what === 'reminders') return { ...st, manual: { ...st.manual, reminders: [] } };
  if (what === 'repeat') return { ...rejectAll(st, r, ['repeat']), manual: { ...st.manual, repeat: null } };
  if (what === 'time') return { ...rejectAll(st, r, ['time']), manual: { ...st.manual, time: null, duration: null } };
  const { priority, listId, sectionId, tags, tagsOff, kind } = st.manual;
  return { ...rejectAll(st, r, ['date', 'time', 'repeat']), manual: defined({ priority, listId, sectionId, tags, tagsOff, kind, noDate: true }) };
}

const defined = (x: QuickManual): QuickManual => Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined));

/** Черновик для окна выбора даты (функции над ним — в when.ts); назад — applyWhen */
export function quickDraft(r: QuickResult): WhenDraft {
  return draftOf(r.when, { auto: r.dateFrom === 'time' || r.dateFrom === 'repeat', fresh: true });
}

/**
 * Выбрали день, время, повтор… (в окне или быстрым вариантом): v — черновик целиком, r — что было до этого.
 * Ручным выбором становится только изменённое, остальное по-прежнему берётся из текста.
 */
export function applyWhen(st: QuickState, r: QuickResult, v: WhenDraft, prefs?: QuickOptions['prefs']): QuickState {
  const was = r.when;
  const next = normalizeWhen<When>(v);
  if (!next.date) return was.date ? clearQuick(st, r, 'date') : st;

  const changed = new Set<PartKind>((['date', 'time', 'duration', 'repeat'] as const).filter((k) => !same(was[k], next[k])));
  // день дали время или повтор, а их сменили: остаётся тот, который человек видел
  if ((r.dateFrom === 'time' || r.dateFrom === 'repeat') && changed.has(r.dateFrom)) changed.add('date');
  // слова больше не действуют: всё, что они задавали, тоже становится выбором человека
  const gone: ParsedPart[] = [];
  for (const part of r.parts) {
    const moment = part.sets.includes('date') && part.sets.includes('time');
    if (!changed.has(part.kind) && !(moment && (changed.has('date') || changed.has('time')))) continue;
    for (const k of part.sets) changed.add(k);
    gone.push(part);
  }

  const manual: QuickManual = { ...st.manual };
  let out = st;
  if (changed.has('date')) {
    manual.date = next.date;
    if (v.chosen) delete manual.implied;
    else manual.implied = true;
  }
  if (changed.has('time')) manual.time = next.time ?? null;
  if (changed.has('repeat')) manual.repeat = next.repeat ?? null;
  if (changed.has('duration')) manual.duration = next.duration ?? 0;
  if (changed.has('time') && !next.time) out = rejectAll(out, r, ['time']);
  if (changed.has('repeat') && !next.repeat) out = rejectAll(out, r, ['repeat']);

  const timed = !!next.time;
  const renewed = !was.date || !!was.time !== timed;
  if (renewed && !r.parts.some((x) => x.kind === 'reminder') && same(next.reminders, remindersFor(whenCtx(prefs), timed))) {
    // такие напоминания встали бы и сами — это не выбор человека
    delete manual.reminders;
    delete manual.remindersTimed;
  } else if (!same(next.reminders, was.reminders)) Object.assign(manual, { reminders: next.reminders, remindersTimed: timed });
  if (!!next.alarm !== !!was.alarm) manual.alarm = !!next.alarm;
  // значение сменили руками — слова описывали прежнее и уходят из названия (снятое время — нет: его слова остались)
  const cut = gone.filter((x) => !x.sets.some((k) => (k === 'time' && !next.time) || (k === 'repeat' && !next.repeat)));
  return { ...cutParts(out, cut), manual };
}

/** Вырезать слова фрагментов из текста (с пробелом перед ними); отклонённые места едут вместе с текстом */
function cutParts(st: QuickState, parts: Required<TextRange>[]): QuickState {
  let out = st;
  for (const p of [...parts].sort((a, b) => b.start - a.start)) {
    if (out.text.slice(p.start, p.end) !== p.text) continue;
    const from = p.start > 0 && /\s/.test(out.text[p.start - 1]) ? p.start - 1 : p.start;
    const to = from === p.start && /\s/.test(out.text[p.end] ?? '') ? p.end + 1 : p.end;
    out = typeQuick(out, out.text.slice(0, from) + out.text.slice(to));
  }
  return out;
}

/** Поставить день одним касанием: подсказка, «Сегодня», «Завтра»… */
export function setQuickDate(st: QuickState, r: QuickResult, date: string): QuickState {
  // этот день уже написан словами
  if (r.dateFrom === 'text' && r.when.date === date) return st;
  const next = applyWhen(st, r, { ...r.when, date, chosen: date });
  // выбор человека, даже если этот день уже стоял сам
  const { implied: _implied, ...manual } = next.manual;
  return { ...next, manual: { ...manual, date } };
}

/**
 * Теги выбрали на странице «Теги» (next — все отмеченные). #тег из текста сняли — его слова остаются словами названия;
 * включили снова — это опять тег, а слова уходят из названия. Тег из текста выбором человека не становится (стёрли
 * слово — тег ушёл). Тег места (own, preset.tags) снимается пометкой tagsOff.
 */
export function setQuickTags(st: QuickState, r: QuickResult, next: string[], own: readonly string[] = []): QuickState {
  const name = (s: string) => s.replace(/^#/, '');
  const off = r.parts.filter((p) => p.kind === 'tag' && !next.includes(name(p.text)));
  const back = st.rejected.filter((x) => x.text.startsWith('#') && next.includes(name(x.text)));
  const out = back.reduce(acceptPart, off.reduce(rejectPart, st));
  const said = new Set([...r.parts.filter((p) => p.kind === 'tag'), ...back].map((p) => name(p.text)));
  const tags = next.filter((g) => !own.includes(g) && !said.has(g));
  const tagsOff = own.filter((g) => !next.includes(g));
  const { tags: _tags, tagsOff: _off, ...manual } = out.manual;
  return { ...out, manual: { ...manual, ...(tags.length ? { tags } : {}), ...(tagsOff.length ? { tagsOff } : {}) } };
}

/**
 * Задача добавлена, ввод продолжается: текст пустой, «когда» (дата, время, напоминания, повтор) — снова «без даты»,
 * а список и теги остаются на всю серию. Место, где нажали «+», дальше только подсказывает свой день (nextPreset).
 */
export function afterAdd(st: QuickState): QuickState {
  const { listId, sectionId, tags, tagsOff, map, kind } = st.manual;
  return { text: '', rejected: [], manual: defined({ listId, sectionId, tags, tagsOff, map, kind }) };
}

/** Место после первой задачи серии: его день, час и повтор становятся подсказкой, список и теги остаются */
export function nextPreset(p: QuickPreset): QuickPreset {
  const { date, time: _time, duration: _duration, repeat: _repeat, reminders: _reminders, alarm: _alarm, hintDate, ...rest } = p;
  const hint = hintDate ?? date;
  return hint ? { ...rest, hintDate: hint } : rest;
}

/** «+» на экране дня («Сегодня», «Завтра» в задачах): его день — подсказка, а не дата задачи */
export function asHint(p: Partial<TaskItem>): QuickPreset {
  const { date, ...rest } = p;
  return date ? { ...rest, hintDate: date } : rest;
}
