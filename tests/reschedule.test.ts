/** Разбор просроченного: перенос нескольких задач, повторы серии и отмена; кто считается новичком */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import './fixtures/appHooks.ts';

const { planMove, undoMove } = await import('../src/tasks/reschedule.ts');
const { occurrences, reminderFires } = await import('../src/tasks/model.ts');
const { addDaysYmd, todayYmd } = await import('../src/utils/mapTasks.ts');
const { hasHistory, SHOW_DAYS } = await import('../src/onboarding/checklist.ts');
const store = await import('../src/tasks/store.ts');
const sync = await import('../src/tasks/sync.ts');
const { useApp } = await import('../src/store/appStore.ts');
type Task = import('../src/tasks/model.ts').TaskItem;

const TODAY = '2026-11-30'; // понедельник
const TOMORROW = addDaysYmd(TODAY, 1);
let seq = 0;
const newId = () => 'n' + ++seq;
const mk = (p: Partial<Task> = {}): Task => ({
  id: 'a', title: 'Дело', listId: 'inbox', done: false, createdAt: 1, updatedAt: 1, priority: 2, tags: ['дом'],
  checklist: [], order: -5, reminders: [0, -30], date: '2026-11-20', ...p,
});
const move = (tasks: Task[], to: string | null, ids = tasks.map((x) => x.id)) => planMove(tasks, ids, to, TODAY, 100, newId);
const bare = ({ updatedAt: _u, ...x }: Task) => x;

describe('обычные задачи', () => {
  const full = mk({
    time: '09:30', duration: 45, alarm: true, notes: 'текст', pinned: true,
    checklist: [{ id: 'c1', text: 'раз', done: true, doneAt: 7 }, { id: 'c2', text: 'два', done: false }],
  });

  test('завтра — календарный день: конец месяца, года, февраль', () => {
    assert.equal(TOMORROW, '2026-12-01');
    assert.equal(addDaysYmd('2026-12-31', 1), '2027-01-01');
    assert.equal(addDaysYmd('2028-02-28', 1), '2028-02-29');
    assert.equal(addDaysYmd('2027-03-27', 1), '2027-03-28');
  });

  test('меняется только дата; исходная задача не тронута', () => {
    const r = move([full], TOMORROW);
    assert.deepEqual(bare(r.tasks[0]), bare({ ...full, date: TOMORROW }));
    assert.equal(full.date, '2026-11-20');
  });

  test('отмена возвращает задачу в точности, и без даты тоже', () => {
    for (const to of [TODAY, TOMORROW, null]) {
      const r = move([full], to);
      const u = undoMove(r.tasks, r.undo, 200);
      assert.deepEqual(bare(u.tasks[0]), bare(full));
      assert.ok(u.tasks[0].updatedAt > r.tasks[0].updatedAt, 'свежая отметка — отмена победит при слиянии');
      assert.deepEqual([u.restored, u.kept], [1, 0]);
    }
  });

  test('без даты нет времени, длительности, напоминаний и будильника, остальное на месте', () => {
    const x = move([full], null).tasks[0];
    for (const k of ['date', 'time', 'duration', 'alarm']) assert.ok(!(k in x), k);
    assert.deepEqual(x.reminders, []);
    assert.equal(x.checklist.length, 2);
  });

  test('только выбранные; выполненные и удалённые не трогаются', () => {
    const list = [mk({ id: 'a' }), mk({ id: 'b' }), mk({ id: 'c', done: true }), mk({ id: 'd', deleted: 5 })];
    const r = move(list, TODAY, ['a', 'c', 'd', 'нет такой']);
    assert.equal(r.undo.length, 1);
    assert.deepEqual(r.tasks.map((x) => x.date), [TODAY, '2026-11-20', '2026-11-20', '2026-11-20']);
    assert.equal(r.tasks[1], list[1], 'остальные — те же объекты');
  });

  test('отмена не затирает изменённое после переноса, остальные возвращает', () => {
    const r = move([mk({ id: 'a' }), mk({ id: 'b' }), mk({ id: 'c' }), mk({ id: 'd' }), mk({ id: 'e' })], TODAY);
    const now = r.tasks.flatMap((x): Task[] =>
      x.id === 'a' ? [{ ...x, date: '2026-12-05' }]
      : x.id === 'b' ? [{ ...x, time: '18:00' }]
      : x.id === 'c' ? [{ ...x, done: true, completedAt: 9 }]
      : x.id === 'd' ? []
      : [{ ...x, title: 'Новое имя', reminders: [-60] }],
    );
    const u = undoMove(now, r.undo, 200);
    const by = Object.fromEntries(u.tasks.map((x) => [x.id, x]));
    assert.equal(by.a.date, '2026-12-05');
    assert.deepEqual([by.b.date, by.b.time], [TODAY, '18:00']);
    assert.deepEqual([by.c.date, by.c.done], [TODAY, true]);
    assert.equal(by.d, undefined, 'удалённая не возвращается');
    assert.deepEqual([by.e.date, by.e.title, by.e.reminders], ['2026-11-20', 'Новое имя', [-60]]);
    assert.deepEqual([u.restored, u.kept], [1, 4]);
  });
});

describe('повторяющиеся задачи', () => {
  const ck = [{ id: 'c1', text: 'раз', done: true, doneAt: 7 }, { id: 'c2', text: 'два', done: false }];

  test('без даты — нельзя', () => {
    const x = mk({ repeat: { freq: 'daily', interval: 1 } });
    const r = move([x], null);
    assert.equal(r.undo.length, 0);
    assert.equal(r.tasks[0], x);
  });

  test('раз в 3 дня: повтор — отдельной задачей, серия остаётся на своей сетке', () => {
    // 20, 23, 26, 29, дальше 2 декабря
    const x = mk({ time: '09:30', duration: 45, alarm: true, checklist: ck, repeat: { freq: 'daily', interval: 3 }, repeatDone: 4, cal: { id: 'ev', sig: 's' }, focusMinutes: 25, source: { docId: 'd', topicId: 't' } });
    const r = move([x], TOMORROW);
    assert.equal(r.tasks.length, 2);
    const [copy, series] = r.tasks;
    assert.equal(series.id, 'a');
    assert.deepEqual(occurrences(series, TODAY, '2026-12-10'), ['2026-12-02', '2026-12-05', '2026-12-08']);
    assert.equal(series.repeatDone, 5);
    assert.ok(series.checklist.every((c) => !c.done && !c.doneAt));
    assert.deepEqual([copy.date, copy.time, copy.duration, copy.alarm, copy.order, copy.priority], [TOMORROW, '09:30', 45, true, -5, 2]);
    assert.deepEqual(copy.reminders, [0, -30]);
    assert.deepEqual(copy.checklist.map((c) => [c.text, c.done, c.doneAt]), [['раз', true, 7], ['два', false, undefined]]);
    assert.ok(copy.checklist.every((c) => !ck.some((o) => o.id === c.id)), 'у пунктов копии свои id');
    for (const k of ['repeat', 'repeatDone', 'cal', 'source', 'focusMinutes']) assert.ok(!(k in copy), k);

    const u = undoMove(r.tasks, r.undo, 200);
    assert.deepEqual(u.tasks.map(bare), [bare(x)]);
    assert.deepEqual(u.gone, [copy.id]);
  });

  test('раз в 2 недели, каждый месяц, каждый год — расписание не сдвигается', () => {
    const week = move([mk({ date: '2026-11-19', repeat: { freq: 'weekly', interval: 2, weekdays: [4] } })], TODAY).tasks;
    assert.deepEqual(occurrences(week[1], TODAY, '2026-12-31'), ['2026-12-03', '2026-12-17', '2026-12-31']);
    // последний день месяца переносим на 1 декабря — декабрьский повтор не пропадает
    const month = move([mk({ date: '2026-10-31', repeat: { freq: 'monthly', interval: 1, day: 31 } })], TOMORROW).tasks;
    assert.deepEqual([month[0].date, month[1].date], [TOMORROW, TODAY]);
    assert.deepEqual(occurrences(month[1], TODAY, '2027-01-31'), ['2026-11-30', '2026-12-31', '2027-01-31']);
    const year = move([mk({ date: '2026-11-29', repeat: { freq: 'yearly', interval: 1, day: 29, month: 10 } })], TODAY).tasks;
    assert.deepEqual([year[0].date, year[1].date], [TODAY, '2027-11-29']);
  });

  test('новый день — следующий повтор: без дубля, подзадачи на месте, счётчик не растёт', () => {
    const x = mk({ checklist: ck, repeat: { freq: 'daily', interval: 1, count: 10 }, repeatDone: 3 });
    const r = move([x], TODAY);
    assert.equal(r.tasks.length, 1);
    assert.deepEqual([r.tasks[0].date, r.tasks[0].repeatDone], [TODAY, 3]);
    assert.deepEqual(r.tasks[0].checklist, ck);
    assert.deepEqual(undoMove(r.tasks, r.undo).tasks.map(bare), [bare(x)]);
  });

  test('на завтра, а завтра у серии и так есть повтор: без двойника, сегодняшний повтор не теряется', () => {
    for (const x of [
      mk({ checklist: ck, repeat: { freq: 'daily', interval: 1 } }),
      mk({ date: '2026-11-27', checklist: ck, repeat: { freq: 'weekly', interval: 1, weekdays: [1, 2, 3, 4, 5] } }),
    ]) {
      const r = move([x], TOMORROW);
      assert.equal(r.tasks.length, 1);
      assert.deepEqual(occurrences(r.tasks[0], TODAY, TOMORROW), [TODAY, TOMORROW]);
      assert.deepEqual(r.tasks[0].checklist, ck);
      assert.deepEqual(undoMove(r.tasks, r.undo).tasks.map(bare), [bare(x)]);
    }
  });

  test('на завтра, а завтрашний повтор пропущен или серия уже закончится: повтор — отдельной задачей', () => {
    for (const repeat of [
      { freq: 'daily', interval: 1, skip: [TOMORROW] },
      { freq: 'daily', interval: 1, until: TODAY },
      { freq: 'daily', interval: 2 },
    ] as Task['repeat'][]) {
      const [copy, series] = move([mk({ repeat })], TOMORROW).tasks;
      assert.deepEqual([copy.date, series.date], [TOMORROW, TODAY]);
    }
  });

  test('«повторить N раз»: сколько дел было впереди, столько и осталось', () => {
    const [x] = move([mk({ date: '2026-11-29', repeat: { freq: 'daily', interval: 1, count: 2 } })], TOMORROW).tasks;
    assert.deepEqual(occurrences(x, TODAY, '2026-12-31'), [TODAY, TOMORROW]);
  });

  test('пропущенные заранее повторы: остаются пропущенными, отмена возвращает и их', () => {
    const x = mk({ date: '2026-11-28', repeat: { freq: 'daily', interval: 1, skip: ['2026-11-30', '2026-12-03'] } });
    const r = move([x], TODAY);
    assert.deepEqual([r.tasks[0].date, r.tasks[1].date, r.tasks[1].repeatDone], [TODAY, TOMORROW, 2]);
    assert.deepEqual(r.tasks[1].repeat!.skip, ['2026-12-03']);
    assert.deepEqual(undoMove(r.tasks, r.undo).tasks.map(bare), [bare(x)]);
  });

  test('последний повтор остаётся обычной задачей и напоминает', () => {
    for (const repeat of [
      { freq: 'weekly', interval: 1, weekdays: [5], until: '2026-11-25' },
      { freq: 'daily', interval: 2, count: 1 },
      { freq: 'daily', interval: 2, until: '2026-11-25', fromCompletion: true },
    ] as Task['repeat'][]) {
      const x = mk({ time: '10:00', repeat });
      const r = move([x], TOMORROW);
      assert.equal(r.tasks.length, 1);
      assert.ok(!r.tasks[0].repeat);
      const from = new Date(2026, 11, 1).getTime();
      assert.equal(reminderFires(r.tasks, from, from + 86400000 - 1).length, 2);
      assert.deepEqual(undoMove(r.tasks, r.undo).tasks.map(bare), [bare(x)]);
    }
  });

  test('«от даты выполнения»: сетки нет — меняется только дата', () => {
    const x = mk({ repeat: { freq: 'daily', interval: 5, fromCompletion: true } });
    const r = move([x], TODAY);
    assert.deepEqual(r.tasks.map(bare), [bare({ ...x, date: TODAY })]);
  });

  test('копию или серию изменили — отмена оставляет обе; отметки времени и черновик ИИ не в счёт', () => {
    const x = mk({ checklist: ck, repeat: { freq: 'daily', interval: 3 } });
    const r = move([x], TODAY);
    const [copy, series] = r.tasks;
    const edited = [{ ...copy, notes: 'моё' }, series];
    assert.deepEqual(undoMove(edited, r.undo).tasks, edited);
    const moved = [copy, { ...series, date: '2026-12-09' }];
    assert.equal(undoMove(moved, r.undo).kept, 1);
    assert.equal(undoMove([series], r.undo).kept, 1, 'копию удалили — серия не откатывается');
    const stamped = [
      { ...copy, updatedAt: 999, aiNoteId: 'note', cal: { id: 'e', sig: 's' }, checklist: copy.checklist.map((c) => ({ ...c, updatedAt: 999 })) },
      { ...series, updatedAt: 999, checklist: series.checklist.map((c) => ({ ...c, updatedAt: 999 })) },
    ];
    const u = undoMove(stamped, r.undo);
    assert.deepEqual(u.tasks.map(bare), [{ ...bare(x), aiNoteId: 'note' }]);
  });
});

test('перенос и отмена в хранилище: одно нажатие на всех, напоминания считаются заново', async () => {
  await store.ensureTasks();
  store.setPrefs({ notify: true, nag: 0 });
  const day = addDaysYmd(todayYmd(), 1);
  const late = addDaysYmd(todayYmd(), -4);
  const a = store.addTask({ title: 'Раз', date: late, time: '10:00', reminders: [0], alarm: true })!;
  const b = store.addTask({ title: 'Серия', date: late, time: '11:00', reminders: [-10], repeat: { freq: 'daily', interval: 7 } })!;
  const before = structuredClone([store.getTask(a.id)!, store.getTask(b.id)!]);
  const from = new Date(`${day}T00:00:00`).getTime();
  const plan = async () => (await sync.planReminders(from, from + 86400000 - 1)).filter((p) => ['Раз', 'Серия'].some((s) => p.title.includes(s)));
  assert.equal((await plan()).length, 0);

  assert.equal(store.rescheduleTasks([a.id, b.id], 'tomorrow'), 2);
  assert.deepEqual((await plan()).map((p) => [new Date(p.at).getHours(), new Date(p.at).getMinutes()]), [[10, 0], [10, 50]]);
  await store.flushTasks();
  const count = store.tasksData()!.tasks.length;

  const undo = useApp.getState().toastAction!;
  undo.run();
  undo.run();
  assert.equal((await plan()).length, 0);
  assert.deepEqual([store.getTask(a.id)!, store.getTask(b.id)!].map(bare), before.map(bare));
  assert.equal(store.tasksData()!.tasks.length, count - 1);
  await store.flushTasks();
});

test('новичок или нет: записи старше первых дней — уже не новичок', () => {
  const now = Date.now();
  const oldAt = now - (SHOW_DAYS + 1) * 86400000;
  const tasks = { ...store.tasksData()!, log: [] };
  const none = { tasks: { ...tasks, tasks: [] }, planner: { days: {}, habits: [] }, docs: [] };
  const doc = { id: 'd', title: 'План', createdAt: oldAt, updatedAt: now };
  const day = (ymd: string) => ({ days: { [ymd]: { journal: '', tasks: [], habits: ['h'] } }, habits: [] });
  assert.equal(hasHistory(none, now), false);
  assert.equal(hasHistory({ ...none, tasks: { ...tasks, tasks: [mk({ createdAt: now })] } }, now), false);
  assert.equal(hasHistory({ ...none, tasks: { ...tasks, tasks: [mk({ createdAt: oldAt })] } }, now), true);
  assert.equal(hasHistory({ ...none, docs: [doc] }, now), true);
  assert.equal(hasHistory({ ...none, docs: [{ ...doc, title: 'Добро пожаловать' }] }, now), false);
  assert.equal(hasHistory({ ...none, planner: day(addDaysYmd(todayYmd(), -(SHOW_DAYS + 2))) }, now), true);
  assert.equal(hasHistory({ ...none, planner: day(addDaysYmd(todayYmd(), -2)) }, now), false);
});

test('все массовые переносы — через rescheduleTasks: цикл updateTask сдвинул бы серию, а его отмена затёрла бы правки', () => {
  for (const f of ['views/Tasks.tsx', 'views/today/OverdueSheet.tsx', 'onboarding/WelcomeBack.tsx', 'assistant/BriefingCard.tsx']) {
    const src = readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
    assert.ok(src.includes('rescheduleTasks('), f);
    assert.doesNotMatch(src, /for \([^)]*\)\s*\{?\s*updateTask\([^;]*date:/, f);
  }
});
