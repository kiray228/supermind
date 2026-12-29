/** Календарь iPhone и iPad: запись задач без повторов, чужие события не трогаем, события телефона рядом с задачами */
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/appHooks.ts';
import type { OwnEvent } from '../src/tasks/calendarMatch.ts';

// ---------- поддельный календарь iPad: те же вызовы, что у SmCalendarPlugin.swift ----------
interface Ev {
  id: string;
  uid: string;
  taskId?: string;
  mark: boolean;
  title: string;
  start: number;
  end: number;
  allDay: boolean;
  calendarId: string;
  rrule?: string;
}
let events: Ev[] = [];
let calendars = ['home'];
let access: 'prompt' | 'granted' | 'denied' = 'prompt';
let answer: 'granted' | 'denied' = 'granted';
let asked = 0;
let seq = 0;
let writes = 0;
/** iCloud и Google хранят ссылку по-разному: false — сервер её потерял */
let keepsLink = true;
const listeners: (() => void)[] = [];
const owned = (e: Ev) => !!e.taskId || e.mark;
const native: Record<string, (o: never) => unknown> = {
  checkAccess: () => ({ granted: access === 'granted', state: access }),
  requestAccess: () => {
    if (access === 'prompt') {
      asked++;
      access = answer;
    }
    return { granted: access === 'granted', state: access };
  },
  openSettings: () => undefined,
  listCalendars: () => ({ calendars: calendars.map((id) => ({ id, name: id, account: '', color: '#000000', writable: true, visible: true, primary: false })) }),
  upsertEvent: (o: { id?: string; taskId?: string; calendarId?: string; title: string; description: string; start: number; end: number; allDay: boolean; rrule?: string }) => {
    writes++;
    const old = events.find((e) => e.id === o.id && owned(e));
    const face = { title: o.title, start: o.start, end: o.end, allDay: o.allDay, rrule: o.rrule, mark: o.description.trim().endsWith('— SuperMind'), ...(keepsLink ? { taskId: o.taskId } : {}) };
    if (old) {
      Object.assign(old, face);
      return { id: old.id, calendarId: old.calendarId };
    }
    const id = `e${++seq}`;
    events.push({ id, uid: `u${seq}`, calendarId: o.calendarId || 'home', ...face });
    return { id, calendarId: o.calendarId || 'home' };
  },
  deleteEvents: (o: { ids: string[] }) => {
    const before = events.length;
    events = events.filter((e) => !(o.ids.includes(e.id) && owned(e)));
    return { deleted: before - events.length };
  },
  listEvents: (o: { from: number; to: number }) => ({
    events: events
      .filter((e) => e.start < o.to && e.end > o.from)
      .map((e) => ({ eventId: e.id, title: e.title, begin: e.start, end: e.end, allDay: e.allDay, color: '#000000', calendar: 'Дом', calendarId: e.calendarId, taskId: e.taskId, ...(e.mark ? { mark: true } : {}) })),
  }),
  readEvents: (o: { ids: string[] }) => ({ events: events.filter((e) => o.ids.includes(e.id)).map((e) => ({ id: e.id, title: e.title, begin: e.start, end: e.end, allDay: e.allDay, repeats: !!e.rrule, calendarId: e.calendarId })) }),
  ownEvents: () => ({ events: events.filter(owned).map((e): OwnEvent => ({ id: e.id, uid: e.uid, taskId: e.taskId, title: e.title, begin: e.start, allDay: e.allDay })) }),
};

// Capacitor считает, что запущен на iPad, а плагин — наш поддельный
(globalThis as Record<string, unknown>).CapacitorCustomPlatform = { name: 'ios', plugins: {} };
const { Capacitor } = await import('@capacitor/core');
const C = Capacitor as unknown as { PluginHeaders: unknown[]; nativePromise: (p: string, m: string, o: never) => Promise<unknown>; nativeCallback: (p: string, m: string, o: unknown, cb: () => void) => Promise<string> };
C.PluginHeaders = [{ name: 'SmCalendar', methods: [...Object.keys(native).map((name) => ({ name, rtype: 'promise' })), { name: 'addListener', rtype: 'callback' }, { name: 'removeListener' }] }];
C.nativePromise = async (p, m, o) => {
  if (p !== 'SmCalendar' || !native[m]) throw new Error(`${p}.${m}() is not implemented on ios`);
  if (!['checkAccess', 'requestAccess', 'openSettings'].includes(m) && access !== 'granted') throw new Error('no-permission');
  return structuredClone(native[m](o ?? ({} as never)));
};
C.nativeCallback = async (_p, _m, _o, cb) => {
  listeners.push(cb);
  return '1';
};

const tasks = await import('../src/tasks/store.ts');
const sync = await import('../src/tasks/sync.ts');
const kv = await import('../src/store/kv.ts');
const { reconcile, isTaskEvent } = await import('../src/tasks/calendarMatch.ts');
const { useDialogs, settleDialog } = await import('../src/ui/dialogQueue.ts');
const { todayYmd, addDaysYmd, fromYmd } = await import('../src/utils/mapTasks.ts');

const day = (n: number) => addDaysYmd(todayYmd(), n);
const ms = (d: string) => fromYmd(d).getTime();
/** Другое устройство человека: задачи те же, а список записанных событий и отметка «пишу здесь» — свои */
const otherDevice = async () => {
  await kv.set('calsync', {});
  localStorage.setItem('sm-cal-write', '1');
};

beforeEach(async () => {
  await tasks.ensureTasks();
  for (const t of tasks.tasksData()!.tasks) tasks.updateTask(t.id, { date: undefined });
  events = [];
  calendars = ['home'];
  access = 'prompt';
  answer = 'granted';
  asked = 0;
  writes = 0;
  keepsLink = true;
  await kv.set('calsync', {});
  localStorage.removeItem('sm-cal-write');
  localStorage.removeItem('sm-cal-id');
  tasks.setPrefs({ calendarSync: false, showPhoneEvents: true, calendarId: undefined });
});

describe('доступ', () => {
  test('спрашиваем только по переключателю; без доступа ничего не читаем и не пишем', async () => {
    tasks.addTask({ title: 'Созвон', date: day(1), time: '10:00' });
    await sync.syncCalendar();
    assert.deepEqual(await sync.phoneEvents(ms(day(0)), ms(day(3))), []);
    assert.deepEqual(await sync.calendarAccess(), { granted: false, writing: false, showing: false });
    assert.equal(asked, 0);

    assert.equal(await sync.enableCalendarSync(), true);
    await sync.syncCalendar();
    assert.equal(asked, 1);
    assert.deepEqual(await sync.calendarAccess(), { granted: true, writing: true, showing: true });
    assert.deepEqual(events.map((e) => e.title), ['Созвон']);
  });

  test('отказ: переключатель остаётся выключенным, окно объясняет, где разрешить', async () => {
    answer = 'denied';
    const done = sync.enableCalendarSync();
    const until = Date.now() + 3000;
    while (!useDialogs.getState().queue.length && Date.now() < until) await new Promise((r) => setTimeout(r, 10));
    const q = useDialogs.getState().queue[0];
    assert.match(q.title, /Нет доступа к календарю/);
    assert.match(String(q.message), /Календари.*полный доступ/);
    settleDialog(q, false);
    assert.equal(await done, false);
    assert.equal(tasks.tasksData()!.prefs.calendarSync, false);
    assert.equal((await sync.calendarAccess()).writing, false);
  });

  test('запись включена на другом устройстве, а здесь разрешили только показ — сюда не пишем', async () => {
    tasks.setPrefs({ calendarSync: true });
    tasks.addTask({ title: 'Созвон', date: day(1), time: '10:00' });
    assert.equal(await sync.enablePhoneEvents(), true);
    await sync.syncCalendar();
    assert.equal(events.length, 0);
    assert.deepEqual(await sync.calendarAccess(), { granted: true, writing: false, showing: true });
  });
});

describe('запись задач', () => {
  test('повторный проход ничего не пишет; изменение, перенос и удаление доходят до события', async () => {
    const a = tasks.addTask({ title: 'Врач', date: day(2), time: '09:00' })!;
    tasks.addTask({ title: 'Без даты' });
    await sync.enableCalendarSync();
    await sync.syncCalendar();
    await sync.syncCalendar();
    assert.equal(writes, 1, 'одна задача с датой — одна запись');
    const id = events[0].id;

    tasks.updateTask(a.id, { date: day(3), title: 'Врач в 9' });
    await sync.syncCalendar();
    assert.deepEqual(events.map((e) => [e.id, e.title, e.start]), [[id, 'Врач в 9', ms(day(3)) + 9 * 3600000]]);

    tasks.updateTask(a.id, { date: undefined });
    await sync.syncCalendar();
    assert.equal(events.length, 0);
  });

  test('выключили — исчезают только события SuperMind', async () => {
    access = 'granted';
    events.push({ id: 'x', uid: 'x', title: 'День рождения', mark: false, start: ms(day(1)), end: ms(day(1)) + 3600000, allDay: false, calendarId: 'home' });
    tasks.addTask({ title: 'Отчёт', date: day(1) });
    await sync.enableCalendarSync();
    await sync.syncCalendar();
    assert.equal(events.length, 2);
    await sync.disableCalendarSync();
    await sync.syncCalendar();
    assert.deepEqual(events.map((e) => e.title), ['День рождения']);
  });

  test('отметка устройства пропала, а записанные события есть — они не удаляются', async () => {
    tasks.addTask({ title: 'Отчёт', date: day(1) });
    await sync.enableCalendarSync();
    await sync.syncCalendar();
    localStorage.removeItem('sm-cal-write');
    await sync.syncCalendar();
    assert.equal(events.length, 1);
  });
});

describe('iPhone и iPad с одним iCloud', () => {
  test('второе устройство берёт событие первого, а не создаёт своё', async () => {
    const a = tasks.addTask({ title: 'Созвон', date: day(1), time: '10:00' })!;
    await sync.enableCalendarSync();
    await sync.syncCalendar();
    await otherDevice();
    await sync.enableCalendarSync();
    await sync.syncCalendar();
    assert.equal(events.length, 1);
    // и дальше ведёт его же, даже если задачу перенесли до первой сверки
    await otherDevice();
    tasks.updateTask(a.id, { date: day(5) });
    await sync.enableCalendarSync();
    await sync.syncCalendar();
    assert.deepEqual(events.map((e) => e.start), [ms(day(5)) + 10 * 3600000]);
  });

  test('сервер не сохранил ссылку на задачу — узнаём по подписи, названию и времени', async () => {
    keepsLink = false;
    tasks.addTask({ title: 'Созвон', date: day(1), time: '10:00' });
    tasks.addTask({ title: 'Созвон', date: day(1), time: '12:00' });
    await sync.enableCalendarSync();
    await sync.syncCalendar();
    await otherDevice();
    await sync.enableCalendarSync();
    await sync.syncCalendar();
    assert.equal(events.length, 2);
    assert.deepEqual(await sync.phoneEvents(ms(day(0)), ms(day(3))), []);
  });

  test('создали одновременно — лишняя копия убирается, и оба устройства оставляют одну и ту же', () => {
    const twins: OwnEvent[] = [
      { id: 'b', uid: '2', taskId: 't', title: 'Созвон', begin: 5, allDay: false },
      { id: 'a', uid: '1', taskId: 't', title: 'Созвон', begin: 5, allDay: false },
    ];
    const faces = new Map([['t', { title: 'Созвон', start: 5, allDay: false }]]);
    const sig = JSON.stringify([{ title: 'Созвон', start: 5, allDay: false }, '']);
    for (const mine of ['a', 'b']) {
      const idx = { t: { id: mine, sig, cal: '' } };
      assert.deepEqual(reconcile(idx, [...twins], faces, ''), ['b']);
      assert.deepEqual(idx.t, { id: 'a', sig, cal: '' }, 'содержимое то же — переписывать не нужно');
    }
  });

  test('копию на другой день и события чужих задач в общем календаре не трогаем', () => {
    const own: OwnEvent[] = [
      { id: 'a', uid: '1', taskId: 't', title: 'Зал', begin: 5, allDay: false },
      { id: 'copy', uid: '0', taskId: 't', title: 'Зал', begin: 900, allDay: false },
      { id: 'wife', uid: '3', taskId: 'чужая', title: 'Зал', begin: 5, allDay: false },
    ];
    const faces = new Map([['t', { title: 'Зал', start: 5, allDay: false }]]);
    const sig = JSON.stringify([{ title: 'Зал', start: 5, allDay: false }, '']);
    const idx = { t: { id: 'a', sig, cal: '' } };
    assert.deepEqual(reconcile(idx, own, faces, ''), []);
    assert.equal(idx.t.id, 'a');
    // событие убрали руками: копия на другой день им не становится
    assert.deepEqual(reconcile(idx, own.slice(1), faces, ''), []);
    assert.equal(idx.t.id, 'a');
  });
});

describe('события телефона', () => {
  test('показываем события календаря, но не свои задачи второй раз', async () => {
    access = 'granted';
    events.push({ id: 'x', uid: 'x', title: 'Родительское собрание', mark: false, start: ms(day(1)), end: ms(day(1)) + 3600000, allDay: false, calendarId: 'home' });
    tasks.addTask({ title: 'Отчёт', date: day(1) });
    await sync.enableCalendarSync();
    await sync.syncCalendar();
    assert.deepEqual((await sync.phoneEvents(ms(day(0)), ms(day(3)))).map((e) => e.title), ['Родительское собрание']);
    tasks.setPrefs({ showPhoneEvents: false });
    assert.deepEqual(await sync.phoneEvents(ms(day(0)), ms(day(3))), []);
  });

  test('копия на другой день и чужая задача видны; повторяющаяся своя — нет', () => {
    const face = (id: string) => (id === 't' ? { title: 'Зал', start: 5, allDay: false, repeats: false } : id === 'r' ? { title: 'Бег', start: 5, allDay: false, repeats: true } : null);
    const own = (e: Partial<Parameters<typeof isTaskEvent>[0]>) => isTaskEvent({ eventId: 'e', title: 'Зал', begin: 5, allDay: false, ...e }, new Set(['known']), face, () => []);
    assert.equal(own({ eventId: 'known' }), true);
    assert.equal(own({ taskId: 't' }), true);
    assert.equal(own({ taskId: 't', begin: 900 }), false);
    assert.equal(own({ taskId: 'чужая' }), false);
    assert.equal(own({ taskId: 'r', title: 'Бег', begin: 900 }), true);
    assert.equal(own({}), false);
  });
});

describe('повторы в календаре — те же дни, что в SuperMind', () => {
  test('«31-го» перенесли на раньше: закреплённого числа в этом месяце нет, сколько раз повторить — прежнее', async () => {
    const { seriesOf, buildIcs } = await import('../src/tasks/ics.ts');
    const moved = { repeat: { freq: 'monthly' as const, interval: 1, day: 31, count: 4 }, repeatDone: 1, time: undefined, done: false };
    const s = seriesOf(moved, '2026-12-14')!;
    assert.deepEqual(s.skip, ['2026-12-31']);
    assert.match(s.rrule, /COUNT=4$/, 'осталось 3 и исключённое');
    assert.deepEqual(seriesOf(moved, '2026-12-31')!.skip, [], 'не переносили — исключать нечего');
    assert.deepEqual(seriesOf({ ...moved, repeat: { freq: 'monthly', interval: 1, lastDay: true } }, '2027-02-10')!.skip, ['2027-02-28']);
    assert.deepEqual(seriesOf({ ...moved, repeat: { freq: 'monthly', interval: 1, day: 5 } }, '2026-12-14')!.skip, [], 'число уже прошло');
    assert.deepEqual(seriesOf({ ...moved, repeat: { freq: 'yearly', interval: 1, month: 11, day: 20 } }, '2026-12-14')!.skip, [], 'раз в год — и в SuperMind в этом же году');
    assert.deepEqual(seriesOf({ ...moved, repeat: { freq: 'monthly', interval: 1, day: 31, until: '2026-12-20' } }, '2026-12-14')!.skip, []);
    // раз в год: перенесли один раз — остальные в прежний день, и у 29–31-го тоже (в том числе через Новый год)
    const year = (month: number, day: number, date: string) => seriesOf({ ...moved, repeat: { freq: 'yearly', interval: 1, month, day } }, date, 'android')!.rrule;
    assert.equal(year(11, 29, '2027-01-01'), 'FREQ=YEARLY;BYMONTH=12;BYMONTHDAY=29');
    assert.equal(year(11, 31, '2026-12-26'), 'FREQ=YEARLY;BYMONTH=12;BYMONTHDAY=31');
    assert.equal(year(11, 29, '2026-12-29'), 'FREQ=YEARLY', 'не переносили');
    // 29 февраля в обычный год — 28-е; Android от 29-го сам считает только високосные (проверено на эмуляторе)
    for (const d of ['2028-02-29', '2027-02-28']) assert.equal(year(1, 29, d), 'FREQ=MONTHLY;INTERVAL=12;BYMONTHDAY=-1');
    assert.equal(year(1, 29, '2027-03-03'), 'FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=-1');
    for (const target of ['ics', 'ios'] as const) assert.equal(seriesOf({ ...moved, repeat: { freq: 'yearly', interval: 2, month: 1, day: 29 } }, '2028-02-29', target)!.rrule, 'FREQ=YEARLY;INTERVAL=2;BYMONTH=2;BYMONTHDAY=-1');
    // 29–31-е: каждому календарю — правило, которое он понимает (проверено на симуляторах)
    const rule = (day: number, date: string, target: 'ics' | 'android' | 'ios') => seriesOf({ ...moved, repeat: { freq: 'monthly', interval: 1, day } }, date, target)!.rrule;
    for (const target of ['ics', 'android', 'ios'] as const) assert.equal(rule(31, '2026-12-14', target), 'FREQ=MONTHLY;BYMONTHDAY=-1');
    assert.equal(rule(30, '2026-12-30', 'ios'), 'FREQ=MONTHLY;BYMONTHDAY=28,29,30;BYSETPOS=-1');
    assert.equal(rule(30, '2027-02-28', 'ios'), 'FREQ=MONTHLY;BYMONTHDAY=28,29,30;BYSETPOS=-1');
    assert.equal(rule(30, '2026-12-14', 'ios'), 'FREQ=MONTHLY;BYMONTHDAY=30');
    assert.equal(rule(30, '2026-12-30', 'android'), 'FREQ=MONTHLY;BYMONTHDAY=30');
    assert.equal(rule(30, '2026-12-14', 'ics'), 'FREQ=MONTHLY;BYMONTHDAY=28,29,30;BYSETPOS=-1');
    const t = tasks.addTask({ title: 'Отчёт', date: '2026-12-31', repeat: { freq: 'monthly', interval: 1, day: 31 } })!;
    tasks.updateTask(t.id, { date: '2026-12-14' });
    assert.match(buildIcs([tasks.getTask(t.id)!]), /EXDATE;VALUE=DATE:20261231/);
  });
});

describe('обратно: правки из календаря — в задачи', () => {
  const at = (d: string, h: number, m = 0) => ms(d) + (h * 60 + m) * 60000;
  /** Вернулись в приложение: сверить с календарём */
  const check = async () => {
    sync.recheckCalendar(0);
    await new Promise((r) => setTimeout(r, 20));
    await sync.syncCalendar();
  };
  /** Прошла минута с первой пропажи события */
  const minuteLater = async () => {
    const idx = (await kv.get('calsync')) as Record<string, { gone?: number }>;
    for (const e of Object.values(idx)) if (e.gone) e.gone -= 61_000;
    await kv.set('calsync', idx);
  };
  const start = async (...list: Parameters<typeof tasks.addTask>[0][]) => {
    const made = list.map((x) => tasks.addTask(x)!);
    await sync.enableCalendarSync();
    await sync.syncCalendar();
    return made;
  };

  test('перенесли и переименовали событие — задача поменялась, лишних событий нет', async () => {
    const [t] = await start({ title: 'Врач', date: day(1), time: '10:00' });
    Object.assign(events[0], { title: 'Стоматолог', start: at(day(2), 15, 30), end: at(day(2), 16, 30) });
    await check();
    const now = tasks.getTask(t.id)!;
    assert.deepEqual([now.title, now.date, now.time, now.duration], ['Стоматолог', day(2), '15:30', 60]);
    assert.equal(events.length, 1);
    assert.equal(events[0].start, at(day(2), 15, 30));
  });

  test('удалили событие — задача в корзине, но только после повторной проверки', async () => {
    const [t, other] = await start({ title: 'Лишнее', date: day(1), time: '10:00' }, { title: 'Нужное', date: day(1), time: '12:00' });
    events = events.filter((e) => e.title !== 'Лишнее');
    await check();
    assert.equal(tasks.getTask(t.id)!.deleted, undefined, 'сразу не удаляем');
    await minuteLater();
    await check();
    assert.ok(tasks.getTask(t.id)!.deleted);
    assert.equal(tasks.getTask(other.id)!.deleted, undefined);
  });

  test('отключили аккаунт или пропал весь календарь — задачи целы', async () => {
    const list = await start(...[1, 2, 3, 4, 5].map((n) => ({ title: `Дело ${n}`, date: day(1), time: `1${n}:00` })));
    const saved = events;
    events = [];
    await check();
    await minuteLater();
    await check();
    assert.ok(list.every((t) => !tasks.getTask(t.id)!.deleted), 'пропали все события сразу');
    events = saved.slice(1);
    calendars = [];
    await check();
    await minuteLater();
    await check();
    assert.ok(list.every((t) => !tasks.getTask(t.id)!.deleted), 'календаря больше нет');
  });

  test('поменяли и в SuperMind — остаётся правка SuperMind', async () => {
    const [t] = await start({ title: 'Встреча', date: day(1), time: '10:00' });
    events[0].start = at(day(1), 12);
    events[0].end = at(day(1), 12, 30);
    tasks.updateTask(t.id, { time: '18:00' });
    await check();
    assert.equal(tasks.getTask(t.id)!.time, '18:00');
    assert.equal(events[0].start, at(day(1), 18));
  });

  test('«Событие» (не задача): пишется, правка возвращается, удаление — в корзину; остаётся событием', async () => {
    const [ev] = await start({ kind: 'event', title: 'Концерт', date: day(1), time: '19:00' }, { title: 'Дело', date: day(1), time: '12:00' });
    const own = events.find((e) => e.title === 'Концерт')!;
    assert.equal(own.start, at(day(1), 19));
    Object.assign(own, { start: at(day(4), 20), end: at(day(4), 22) });
    await check();
    const now = tasks.getTask(ev.id)!;
    assert.deepEqual([now.kind, now.done, now.date, now.time, now.duration], ['event', false, day(4), '20:00', 120]);
    events = events.filter((e) => e.title !== 'Концерт');
    await check();
    await minuteLater();
    await check();
    assert.ok(tasks.getTask(ev.id)!.deleted);
    assert.equal(tasks.getTask(ev.id)!.kind, 'event');
  });

  test('событие в календаре не менялось — задачу не трогаем', async () => {
    const [t] = await start({ title: 'На весь день', date: day(3) });
    const before = tasks.getTask(t.id)!.updatedAt;
    const n = writes;
    await check();
    assert.equal(tasks.getTask(t.id)!.updatedAt, before);
    assert.equal(writes, n);
  });
});
