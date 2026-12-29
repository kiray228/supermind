/**
 * График смен в данных задач: слияние двух устройств, прежняя версия приложения, «Вернуть»,
 * занятое время, перегрузка дня, напоминания и строка ассистента.
 */
import { test, describe, before } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/appHooks.ts';
import type { ShiftDay, ShiftPlan } from '../src/shifts/model.ts';
import type { TasksData, TaskItem } from '../src/tasks/model.ts';

const kv = await import('../src/store/kv.ts');
const { mergeValues } = await import('../src/store/merge.ts');
const { stampChanged } = await import('../src/store/blobSync.ts');
const store = await import('../src/tasks/store.ts');
const { emptyTasksData } = await import('../src/tasks/model.ts');
const M = await import('../src/shifts/model.ts');
const S = await import('../src/shifts/store.ts');
const { busyIntervals } = await import('../src/tasks/busy.ts');
const { placeDay } = await import('../src/tasks/placeDay.ts');
const { dayLoad, isOverloaded, suggestUnload } = await import('../src/ritual/load.ts');
const { planShifts, briefingFor } = await import('../src/tasks/sync.ts');
const { shiftsBlock } = await import('../src/assistant/context.ts');
const { useApp } = await import('../src/store/appStore.ts');

type O = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));
const plan = (p: Partial<ShiftPlan> = {}): ShiftPlan => ({ id: 'p', name: 'Работа', color: '#3b82f6', cycle: ['d', 'd', 'o', 'o'], start: '2026-06-01', hours: {}, createdAt: 1, updatedAt: 1, ...p });
const day = (date: string, kind: ShiftDay['kind'], o: Partial<ShiftDay> = {}): ShiftDay => ({ id: `p:${date}`, plan: 'p', date, kind, updatedAt: 1, ...o });
const base = (): O => ({ ...emptyTasksData(), shifts: [plan()], shiftDays: [day('2026-06-02', 'o')], gone: {} });
/** «Устройство» правит данные в момент at — запись ставит отметки времени */
function edit(from: O, fn: (d: O) => void, at: number): O {
  const next = clone(from);
  fn(next);
  const real = Date.now;
  Date.now = () => at;
  try {
    return stampChanged(next, from).value;
  } finally {
    Date.now = real;
  }
}
function both(a: O, b: O, check: (m: O) => void) {
  check(mergeValues('tasks', a, b) as O);
  check(mergeValues('tasks', b, a) as O);
}
const kinds = (m: O) => Object.fromEntries((m.shiftDays as ShiftDay[]).map((x) => [x.date, x.kind]));
const T0 = Date.now() - 86400000;

describe('два устройства', () => {
  test('на одном подмена, на другом отпуск и новая ставка — остаётся всё', () => {
    const b0 = base();
    const a = edit(b0, (d) => d.shiftDays.push(day('2026-06-05', 'n')), T0 + 1000);
    const b = edit(b0, (d) => {
      d.shiftDays.push({ ...day('2026-07-01', 'vac', { to: '2026-07-14' }), id: 'r1' });
      d.shifts[0].rate = { v: 100, per: 'h', cur: 'KZT' };
    }, T0 + 500);
    both(a, b, (m) => {
      assert.deepEqual(kinds(m), { '2026-06-02': 'o', '2026-06-05': 'n', '2026-07-01': 'vac' });
      assert.equal(m.shifts[0].rate.v, 100, 'правка графика не потеряна, хотя день на другом устройстве изменили позже');
    });
  });

  test('один и тот же день — побеждает более поздняя правка, без двойников', () => {
    const b0 = base();
    const a = edit(b0, (d) => d.shiftDays.push(day('2026-06-05', 'n')), T0 + 1000);
    const b = edit(b0, (d) => d.shiftDays.push(day('2026-06-05', 'sick')), T0 + 2000);
    both(a, b, (m) => {
      assert.equal(m.shiftDays.filter((x: ShiftDay) => x.date === '2026-06-05').length, 1);
      assert.equal(kinds(m)['2026-06-05'], 'sick');
    });
  });

  test('вернули «По графику» — подмена не воскресает со второго устройства', () => {
    const b0 = base();
    const a = clone(b0);
    a.shiftDays = [];
    a.gone = { 'p:2026-06-02': T0 };
    both(a, b0, (m) => assert.deepEqual(m.shiftDays, []));
  });
});

describe('прежняя версия приложения', () => {
  // о сменах она не знает: загрузка, правка задачи и запись должны оставить их на месте
  test('загрузка, правка задачи и слияние не выбрасывают незнакомые поля', async () => {
    await kv.set('tasks', { ...base(), later: [{ id: 'z', x: 1 }], laterOne: { a: 1 } } as unknown as TasksData);
    await store.reloadTasks();
    store.addTask({ title: 'Дело' });
    await store.flushTasks();
    const saved = (await kv.get<O>('tasks'))!;
    assert.equal(saved.tasks.length, 1);
    assert.equal(saved.shifts[0].id, 'p');
    assert.equal(saved.shiftDays.length, 1);
    assert.deepEqual(saved.later, [{ id: 'z', x: 1 }], 'так же переживёт старую версию и любое новое поле');
    assert.deepEqual(saved.laterOne, { a: 1 });
    // на сервере лежит версия без смен (её записал телефон, где графика ещё нет)
    both(saved, { ...emptyTasksData(), gone: {} }, (m) => assert.equal(m.shifts?.length, 1));
  });
});

describe('правки и «Вернуть»', () => {
  before(async () => {
    await kv.set('tasks', base() as unknown as TasksData);
    await store.reloadTasks();
  });
  const undo = () => useApp.getState().toastAction!.run();
  const data = () => store.tasksData()!;

  test('подмена записывается, «Вернуть» убирает её и не оставляет следа для слияния', () => {
    const b = S.bookById('p')!;
    S.applyDays(M.setDayPatch(b, '2026-06-06', 'n'), 'Готово');
    assert.equal(M.shiftOn(S.bookById('p')!, '2026-06-06').code, 'n');
    undo();
    assert.equal(M.shiftOn(S.bookById('p')!, '2026-06-06').code, 'd');
    assert.ok(data().gone!['p:2026-06-06'], 'отметка об удалении — чтобы запись не вернулась с другого устройства');
    // отметили снова — отметка об удалении снята
    S.applyDays(M.setDayPatch(S.bookById('p')!, '2026-06-06', 'n'));
    assert.equal(data().gone!['p:2026-06-06'], undefined);
  });

  test('удаление графика уносит подмены, «Вернуть» возвращает всё', () => {
    const n = data().shiftDays!.length;
    S.removePlan('p');
    assert.equal(M.shiftBooks(data()).length, 0);
    assert.equal(data().shiftDays!.length, 0);
    undo();
    assert.equal(data().shiftDays!.length, n);
    assert.equal(M.shiftBooks(data()).length, 1);
    assert.equal(data().gone!.p, undefined);
  });
});

describe('занятое время', () => {
  const task = (o: Partial<TaskItem> = {}): TaskItem => ({ id: 'a', title: 'Дело', listId: 'inbox', done: false, createdAt: 1, updatedAt: 1, priority: 0, tags: [], checklist: [], order: 0, reminders: [], ...o }) as TaskItem;

  test('ночная смена занимает вечер и следующее утро; выключили «занимает время» — нет', () => {
    const data = { shifts: [plan({ cycle: ['n', 'o', 'o', 'o'] })] };
    const spans = (d: string, sh: object) => busyIntervals([], d, { today: d, shifts: sh }).map((x) => [x.start, x.end, x.title]);
    assert.deepEqual(spans('2026-06-01', data), [[1200, 1440, 'Работа']]);
    assert.deepEqual(spans('2026-06-02', data), [[0, 480, 'Работа']]);
    assert.deepEqual(spans('2026-06-01', { shifts: [plan({ cycle: ['n', 'o'], busy: false })] }), []);
    assert.deepEqual(spans('2026-06-01', { shifts: [plan({ cycle: ['n', 'o'], off: true })] }), []);
    assert.deepEqual(busyIntervals([], '2026-06-01', { today: '2026-06-01' }), []);
  });

  test('«Разложить по времени» ставит дела после смены', () => {
    const busy = busyIntervals([], '2026-06-01', { today: '2026-06-01', shifts: { shifts: [plan()] } });
    const r = placeDay([{ id: 'a', minutes: 60 }, { id: 'b', minutes: 45 }, { id: 'c', minutes: 60 }], busy, 8 * 60, 22 * 60);
    assert.deepEqual(r.placed.map((p) => p.start >= 20 * 60), [true, true]);
    assert.deepEqual(r.left.length, 1);
  });

  test('перегрузка: смена съедает свободное время, а дело внутри смены не считается дважды', () => {
    const items = Array.from({ length: 10 }, (_, i) => ({ kind: 'task', dur: 30, done: false, task: task({ id: `t${i}` }) }));
    const shift = [{ start: 480, end: 1200 }];
    assert.equal(isOverloaded(dayLoad(items, null, '22:00')), false);
    const l = dayLoad(items, null, '22:00', shift);
    assert.deepEqual([l.planned, l.free, l.over], [300, 120, 180]);
    // встреча 10:00–11:00 посреди смены и дело 19:30–20:30 наполовину
    const timed = [
      { kind: 'task', start: 600, dur: 60, done: false, task: task({ id: 'x' }) },
      { kind: 'task', start: 1170, dur: 60, done: false, task: task({ id: 'y' }) },
    ];
    assert.equal(dayLoad(timed, null, '22:00', shift).planned, 30);
    assert.deepEqual(suggestUnload(timed, 60, null, shift), [{ id: 'y', minutes: 30 }], 'дело посреди смены переносить незачем');
    // вечером, когда смена уже кончилась, она больше ни на что не влияет
    assert.deepEqual(dayLoad(items, 1201, '22:00', shift).shifts, []);
  });
});

describe('напоминания и ассистент', () => {
  const at = (s: string) => new Date(s).getTime();
  test('за час — будильником, накануне — обычным уведомлением; id устойчивы', () => {
    const d = { shifts: [plan({ remind: [60], eve: '20:00', alarm: true })] };
    const out: O[] = [];
    planShifts(d, at('2026-06-01T00:00'), at('2026-06-02T12:00'), out as never);
    assert.deepEqual(out.map((x) => [x.title, x.extra.alarm ?? 0]), [['⏰ Смена в 08:00', 1], ['💼 Завтра смена', 0], ['⏰ Смена в 08:00', 1]]);
    assert.equal(new Set(out.map((x) => x.id)).size, 3);
    const again: O[] = [];
    planShifts(clone(d), at('2026-06-01T00:00'), at('2026-06-02T12:00'), again as never);
    assert.deepEqual(again.map((x) => x.id), out.map((x) => x.id));
    assert.deepEqual(out[0].extra, { shift: 'p', date: '2026-06-01', sm: 1, alarm: 1 });
  });

  test('утренний брифинг начинается со смены', () => {
    assert.match(briefingFor([], undefined, '2026-06-01', 'Смена 08:00–20:00').body, /^Смена 08:00–20:00 · /);
    assert.doesNotMatch(briefingFor([], undefined, '2026-06-01').body, /Смена/);
  });

  test('ассистент видит смены ближайших дней', () => {
    const d = { ...emptyTasksData(), shifts: [plan(), plan({ id: 'w', name: 'Смены жены', cycle: ['n', 'o'], busy: false }), plan({ id: 'h', off: true })] } as TasksData;
    const s = shiftsBlock(d, '2026-06-01');
    assert.match(s, /^График смен «Работа»: 2026-06-01 день 08:00–20:00; 2026-06-02 день 08:00–20:00; 2026-06-03 выходной/);
    assert.match(s, /«Смены жены» \(чужой/);
    assert.equal(s.split('\n').length, 2, 'скрытый график ассистенту не показываем');
    assert.equal(shiftsBlock(emptyTasksData(), '2026-06-01'), '');
  });
});
