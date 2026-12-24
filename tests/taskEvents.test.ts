/**
 * «Событие» рядом с «Задачей» (пожелание №13): без отметки выполнения и просрочки, в календаре и на «Сегодня»,
 * в списках дел и счётчиках его нет; старые версии приложения поле kind просто не знают.
 */
import { test, describe, before } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/appHooks.ts';
import type { TaskItem } from '../src/tasks/model.ts';
import type { LoadItem } from '../src/ritual/load.ts';

const model = await import('../src/tasks/model.ts');
const tasks = await import('../src/tasks/store.ts');
const q = await import('../src/tasks/quickResolve.ts');
const { dayLoad } = await import('../src/ritual/load.ts');
const { briefingFor } = await import('../src/tasks/sync.ts');
const { computeBriefing, formatBriefing } = await import('../src/assistant/briefing.ts');
const { buildItems } = await import('../src/views/Calendar.tsx');

before(async () => {
  await tasks.ensureTasks();
});

const base = (o: Partial<TaskItem>): TaskItem =>
  ({ id: 'x', title: 'Т', done: false, priority: 0, listId: 'inbox', tags: [], checklist: [], reminders: [], order: 0, createdAt: 0, updatedAt: 0, ...o }) as TaskItem;

describe('модель', () => {
  test('событие живое, но не «в работе»: в списки дел и счётчики не идёт', () => {
    const ev = base({ kind: 'event', date: '2026-12-21' });
    assert.equal(model.isEvent(ev), true);
    assert.equal(model.isLive(ev), true);
    assert.equal(model.isActive(ev), false);
    assert.equal(model.isActive(base({ date: '2026-12-21' })), true);
    assert.equal(model.isLive({ ...ev, deleted: 1 }), false);
  });

  test('событие не бывает просроченным', () => {
    const ev = base({ kind: 'event', date: '2026-12-01', time: '10:00' });
    assert.equal(model.isOverdue(ev, '2026-12-21'), false);
    assert.equal(model.isOverdue({ ...ev, kind: undefined }, '2026-12-21'), true);
  });

  test('прошло ли: вчера — да, завтра — нет, сегодня — по концу времени', () => {
    const today = '2026-12-21';
    const now = new Date(2026, 11, 21, 12, 0).getTime();
    const ev = { time: '10:00', duration: 60 };
    assert.equal(model.eventPast(ev, '2026-12-20', today, now), true);
    assert.equal(model.eventPast(ev, '2026-12-22', today, now), false);
    assert.equal(model.eventPast(ev, today, today, now), true); // 10:00–11:00, сейчас 12:00
    assert.equal(model.eventPast({ time: '11:30', duration: 60 }, today, today, now), false); // ещё идёт
    assert.equal(model.eventPast({}, today, today, now), false); // весь день — до конца дня
  });

  test('лечение данных: событие без даты — снова задача; «выполненное» событие от старой версии — нет', () => {
    const noDate = model.healKind(base({ kind: 'event' }));
    assert.equal(noDate.kind, undefined);
    const done = model.healKind(base({ kind: 'event', date: '2026-12-21', done: true, completedAt: 5, wontDo: true }));
    assert.equal(done.kind, 'event');
    assert.equal(done.done, false);
    assert.equal(done.completedAt, undefined);
    assert.equal(done.wontDo, undefined);
    const ok = base({ kind: 'event', date: '2026-12-21' });
    assert.strictEqual(model.healKind(ok), ok);
  });
});

describe('хранилище', () => {
  test('новое событие без даты встаёт на сегодня; отметить его нельзя', () => {
    const ev = tasks.addTask({ title: 'Концерт', kind: 'event' })!;
    assert.equal(ev.kind, 'event');
    assert.equal(ev.date, tasks.getTask(ev.id)!.date);
    assert.ok(ev.date);
    tasks.toggleDone(ev.id);
    assert.equal(tasks.getTask(ev.id)!.done, false);
    tasks.completeOccurrence(ev.id, ev.date!);
    assert.equal(tasks.getTask(ev.id)!.done, false);
    tasks.setWontDo(ev.id);
    assert.ok(!tasks.getTask(ev.id)!.wontDo);
  });

  test('задача ↔ событие: дата появляется, отметка снимается; обратно — снова задача', () => {
    const tk = tasks.addTask({ title: 'Встреча' })!;
    tasks.toggleDone(tk.id, true);
    tasks.setTaskKind(tk.id, 'event');
    const ev = tasks.getTask(tk.id)!;
    assert.equal(ev.kind, 'event');
    assert.equal(ev.done, false);
    assert.equal(ev.completedAt, undefined);
    assert.ok(ev.date);
    tasks.setTaskKind(tk.id, undefined);
    assert.equal(tasks.getTask(tk.id)!.kind, undefined);
    assert.equal(model.isActive(tasks.getTask(tk.id)!), true);
  });

  test('у события убрали дату — оно снова задача (не пропадает со всех экранов)', () => {
    const ev = tasks.addTask({ title: 'Ужин', kind: 'event', date: '2026-12-24' })!;
    tasks.updateTask(ev.id, { date: undefined });
    assert.equal(tasks.getTask(ev.id)!.kind, undefined);
  });

  test('перенос повтора события оставляет его событием', () => {
    const ev = tasks.addTask({ title: 'Йога', kind: 'event', date: '2026-12-21', time: '08:00', repeat: { freq: 'daily' } as TaskItem['repeat'] })!;
    const c = tasks.moveOccurrence(ev.id, '2026-12-23', '2026-12-25');
    assert.ok(c);
    assert.equal(tasks.getTask(c!.id)!.kind, 'event');
  });
});

describe('быстрый ввод', () => {
  const now = new Date(2026, 11, 21, 9, 0);
  const prefs = { timedReminders: [0], allDayReminders: [540] };
  const run = (text: string, o: import('../src/tasks/quickResolve.ts').QuickOptions = {}) => q.resolveQuick(text, { prefs, now, ...o });

  test('слово «событие:» в начале — событие, слово в название не идёт, дата — сегодня', () => {
    for (const w of ['событие: ', 'Event: ', 'evento: ', 'оқиға: ']) {
      const r = run(w + 'Концерт');
      assert.equal(r.event, true, w);
      assert.equal(r.title, 'Концерт', w);
      assert.equal(r.task.kind, 'event', w);
      assert.equal(r.task.date, '2026-12-21', w);
    }
  });

  test('обычный текст — задача без даты, как раньше', () => {
    const r = run('Купить хлеб');
    assert.equal(r.event, false);
    assert.equal(r.task.kind, undefined);
    assert.equal(r.task.date, undefined);
  });

  test('выбор руками важнее слова; место «+» календаря помнит выбор', () => {
    assert.equal(run('событие: Концерт', { manual: { kind: 'task' } }).event, false);
    assert.equal(run('Концерт', { manual: { kind: 'event' } }).event, true);
    const fromCal = run('Концерт', { preset: { kind: 'event', hintDate: '2026-12-25', kindMemo: 'sm-cal-kind' } });
    assert.equal(fromCal.event, true);
    assert.equal(fromCal.task.date, '2026-12-25');
    assert.equal('kindMemo' in fromCal.task, false);
  });

  test('событие с «Без даты» — задача без даты', () => {
    const r = run('Концерт', { manual: { kind: 'event', noDate: true } });
    assert.equal(r.task.date, undefined);
  });
});

describe('день, брифинг, календарь', () => {
  test('«день не помещается»: событие со временем занимает время, без времени — нет', () => {
    const it = (o: Partial<LoadItem>): LoadItem => ({ kind: 'event', dur: 60, done: false, ...o });
    const timed = dayLoad([it({ start: 14 * 60 })], 9 * 60, '22:00');
    assert.equal(timed.planned, 60);
    const allDay = dayLoad([it({})], 9 * 60, '22:00');
    assert.equal(allDay.planned, 0);
  });

  test('уведомление-брифинг: события отдельным счётом, задачи не считают событие', () => {
    const day = '2026-12-21';
    const list = [base({ id: 'e1', kind: 'event', date: day, time: '19:00', title: 'Концерт' }), base({ id: 'e2', kind: 'event', date: '2026-12-14', repeat: { freq: 'weekly' } as TaskItem['repeat'], title: 'Бассейн' })];
    const b = briefingFor(list, undefined, day);
    assert.match(b.body, /Задач на сегодня нет/);
    assert.match(b.body, /событий: 2/);
    // первым — событие со временем; еженедельный «Бассейн» (серия с 14-го) тоже в счёте
    assert.match(b.body, /Событие: Концерт в 19:00/);
  });

  test('утренний брифинг ассистента: «События: …», первая задача — не событие', () => {
    const now = new Date(2026, 11, 21, 8, 0);
    const day = '2026-12-21';
    const data = computeBriefing({
      tasks: { tasks: [base({ id: 'e1', kind: 'event', date: day, time: '09:00', title: 'Созвон' }), base({ id: 't1', date: day, time: '11:00', title: 'Отчёт' })] } as never,
      goals: null,
      finance: null,
      planner: null,
      now,
    } as never);
    assert.equal(data.events.length, 1);
    assert.equal(data.todayTasks.length, 1);
    const { body } = formatBriefing(data);
    assert.match(body, /Событие: Созвон в 09:00/);
    assert.doesNotMatch(body, /Первая задача в 09:00/);
  });

  test('календарь: событие без отметки и просрочки, прошедшее — бледное, повторы видны и в прошлом', () => {
    const today = '2026-12-21';
    const now = new Date(2026, 11, 21, 12, 0).getTime();
    const data = {
      tasks: [base({ id: 'e1', kind: 'event', date: '2026-12-15', time: '10:00', repeat: { freq: 'daily' } as TaskItem['repeat'], title: 'Зарядка' })],
      lists: [{ id: 'inbox', name: 'Входящие', color: '#3b82f6' }],
    } as never;
    const by = buildItems(data, [], [], '2026-12-19', '2026-12-22', today, now, null, [], new Map());
    assert.deepEqual(Object.keys(by).sort(), ['2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22']);
    const t21 = by['2026-12-21'][0];
    assert.equal(t21.kind, 'event');
    assert.equal(t21.done, false);
    assert.equal(t21.overdue, false);
    assert.equal(t21.past, true); // 10:00–10:30 уже прошло
    assert.equal(by['2026-12-22'][0].past, false);
    assert.equal(by['2026-12-19'][0].past, true);
  });
});
