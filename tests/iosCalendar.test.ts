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
  listCalendars: () => ({ calendars: [] }),
  upsertEvent: (o: { id?: string; taskId?: string; calendarId?: string; title: string; description: string; start: number; end: number; allDay: boolean; rrule?: string }) => {
    writes++;
    const old = events.find((e) => e.id === o.id && owned(e));
    const face = { title: o.title, start: o.start, end: o.end, allDay: o.allDay, rrule: o.rrule, mark: o.description.trim().endsWith('— SuperMind'), ...(keepsLink ? { taskId: o.taskId } : {}) };
    if (old) {
      Object.assign(old, face);
      return { id: old.id };
    }
    const id = `e${++seq}`;
    events.push({ id, uid: `u${seq}`, calendarId: o.calendarId || 'home', ...face });
    return { id };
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
