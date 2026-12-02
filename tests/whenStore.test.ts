/** Правила «когда» в хранилище: запись, загрузка старых записей, настройка даты, правка нескольких задач; опасные селекторы */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import './fixtures/appHooks.ts';

const kv = await import('../src/store/kv.ts');
const store = await import('../src/tasks/store.ts');
const bulk = await import('../src/tasks/bulk.ts');
const { commonWhen, planBulkWhen } = await import('../src/tasks/bulkWhen.ts');
const { undoMove } = await import('../src/tasks/reschedule.ts');
const { occurrences, reminderFires } = await import('../src/tasks/model.ts');
const { addDaysYmd, fromYmd, todayYmd } = await import('../src/utils/mapTasks.ts');
const { useApp } = await import('../src/store/appStore.ts');
type Task = import('../src/tasks/model.ts').TaskItem;

const day = todayYmd();
const tomorrow = addDaysYmd(day, 1);
const bare = ({ updatedAt: _u, ...x }: Task) => x;
const get = (id: string) => store.getTask(id)!;

describe('загрузка старых записей', () => {
  test('время без даты убирается, отметка времени и остальные задачи не меняются, на диск ничего не пишется', async () => {
    const base = { title: 'Дело', listId: 'inbox', done: false, createdAt: 1, updatedAt: 5, priority: 0, tags: [], checklist: [], order: 0 };
    const broken = { ...base, id: 'broken', time: '09:30', duration: 30, reminders: [0], alarm: true };
    const fine = { ...base, id: 'fine', date: '2026-11-20', time: '09:30', reminders: [0], updatedAt: 6 };
    const midnight = { ...base, id: 'midnight', date: '2026-11-20', reminders: [0], updatedAt: 7 };
    const disk = { version: 1, tasks: [broken, fine, midnight], lists: [], log: [], focus: [], prefs: { notify: true } };
    await kv.set('tasks', disk);
    const d = await store.ensureTasks();
    const x = d.tasks[0];
    assert.deepEqual([x.time, x.duration, x.alarm, x.reminders, x.updatedAt], [undefined, undefined, undefined, [], 5]);
    assert.deepEqual([d.tasks[1].time, d.tasks[1].reminders, d.tasks[1].updatedAt], ['09:30', [0], 6]);
    // у задачи с датой 00:00 мог выбрать сам человек — не трогаем
    assert.deepEqual(d.tasks[2].reminders, [0]);
    assert.equal(reminderFires([x], 0, Date.now() + 1e12).length, 0);
    await store.flushTasks();
    assert.deepEqual(await kv.get('tasks'), disk);
  });

  test('правка другой задачи не делает исправленную «изменённой» (слияние не собьётся)', async () => {
    store.updateTask('fine', { title: 'Новое' });
    await store.flushTasks();
    const saved = (await kv.get('tasks')) as { tasks: Task[] };
    const by = Object.fromEntries(saved.tasks.map((t) => [t.id, t]));
    assert.equal(by.broken.updatedAt, 5);
    assert.ok(!('time' in by.broken));
    assert.ok(by.fine.updatedAt > 6);
  });

  test('пришло с другого устройства: испорченная запись чинится и после слияния', async () => {
    const saved = structuredClone(await kv.get('tasks')) as { tasks: Task[] };
    saved.tasks[0] = { ...saved.tasks[0], time: '11:00', reminders: [0], updatedAt: 50 };
    await kv.setFromSync('tasks', saved);
    await store.reloadTasksFromSync();
    const x = get('broken');
    assert.deepEqual([x.time, x.reminders, x.updatedAt], [undefined, [], 50]);
  });

  test('дата новой задачи: по умолчанию «без даты», настройка сохраняется', async () => {
    assert.equal(store.tasksData()!.prefs.newTaskDate, 'none');
    store.setPrefs({ newTaskDate: 'today' });
    await store.flushTasks();
    await store.reloadTasks();
    assert.equal(store.tasksData()!.prefs.newTaskDate, 'today');
    store.setPrefs({ newTaskDate: 'none' });
  });
});

describe('addTask и updateTask', () => {
  test('a1-04, a2-01: задача без даты сохраняется без времени, напоминаний и всего остального', () => {
    const x = store.addTask({ title: 'Дело', date: undefined, time: '14:00', duration: 30, reminders: [0], alarm: true, repeat: { freq: 'daily', interval: 1 } })!;
    assert.deepEqual(get(x.id).reminders, []);
    for (const k of ['date', 'time', 'duration', 'alarm', 'repeat']) assert.ok(!(k in get(x.id)), k);
    assert.equal(store.addTask({ title: 'Дело', date: '2026-02-30', time: '10:00' })!.date, undefined);
  });

  test('с датой всё на месте, напоминания по умолчанию', () => {
    assert.deepEqual(store.addTask({ title: 'Дело', date: day, time: '14:00', duration: 30 })!.reminders, [0]);
    assert.deepEqual(store.addTask({ title: 'Дело', date: day })!.reminders, [540]);
    assert.deepEqual(store.addTask({ title: 'Дело', date: day, time: '14:00', reminders: [] })!.reminders, []);
  });

  test('a1-05: сняли дату и поставили снова — не в 00:00; будильник сам не возвращается', () => {
    const { id } = store.addTask({ title: 'Дело', date: day, time: '15:00', reminders: [0], alarm: true })!;
    store.updateTask(id, { date: undefined });
    assert.deepEqual([get(id).reminders, 'alarm' in get(id), 'time' in get(id)], [[], false, false]);
    store.updateTask(id, { date: day });
    assert.deepEqual([get(id).reminders, get(id).time, get(id).alarm], [[540], undefined, undefined]);
    store.updateTask(id, { date: day, time: '10:00' });
    assert.deepEqual(get(id).reminders, [0]);
    // весь набор полей без времени, напоминания прежние
    store.updateTask(id, { date: day, time: undefined, reminders: [0] });
    assert.deepEqual(get(id).reminders, [540]);
  });

  test('правка названия не трогает дату и напоминания', () => {
    const { id } = store.addTask({ title: 'Дело', date: day, reminders: [0] })!;
    store.updateTask(id, { title: 'Другое' });
    assert.deepEqual([get(id).title, get(id).date, get(id).reminders], ['Другое', day, [0]]);
  });

  test('последний повтор перенесли за окончание — задача остаётся в календаре', () => {
    const { id } = store.addTask({ title: 'Дело', date: day, repeat: { freq: 'daily', interval: 1, until: day } })!;
    store.updateTask(id, { date: addDaysYmd(day, 3) });
    assert.deepEqual(occurrences(get(id), day, addDaysYmd(day, 9)), [addDaysYmd(day, 3)]);
  });
});

describe('правка нескольких задач', () => {
  const make = () => [
    store.addTask({ title: 'Созвон', date: day, time: '10:00', duration: 45, reminders: [-15], alarm: true })!,
    store.addTask({ title: 'Питч', date: tomorrow, time: '15:00', duration: 120 })!,
    store.addTask({ title: 'Уборка', date: day })!,
    store.addTask({ title: 'Идея' })!,
  ].map((x) => x.id);
  const toast = () => useApp.getState();

  test('a1-06: новый день не стирает время, длительность, напоминания и будильник; отмена возвращает всё', () => {
    const ids = make();
    const before = ids.map((id) => bare(get(id)));
    const to = addDaysYmd(day, 5);
    assert.equal(bulk.bulkWhen(ids, { date: to }, 'Новая дата').changed, 4);
    for (const [i, id] of ids.entries()) {
      const { date, reminders, ...rest } = bare(get(id));
      const { date: _d, reminders: was, ...old } = before[i];
      assert.equal(date, to);
      assert.deepEqual(rest, old);
      assert.deepEqual(reminders, i === 3 ? [540] : was);
    }
    assert.match(toast().toast ?? '', /^Новая дата: 4/);
    const undo = toast().toastAction!;
    undo.run();
    undo.run();
    assert.deepEqual(ids.map((id) => bare(get(id))), before);
  });

  test('только время: день прежний, задача без даты остаётся без даты', () => {
    const ids = make();
    const r = bulk.bulkWhen(ids, { time: '18:00' }, 'Время');
    assert.deepEqual([r.changed, r.skipped], [3, { repeating: 0, noDate: 1, noTime: 0 }]);
    assert.deepEqual(ids.map((id) => [get(id).date, get(id).time, get(id).duration, get(id).reminders]), [
      [day, '18:00', 45, [-15]], [tomorrow, '18:00', 120, [0]], [day, '18:00', undefined, [0]], [undefined, undefined, undefined, []],
    ]);
    assert.equal(bulk.bulkWhen([ids[2], ids[3]], { time: null }, 'Весь день').changed, 1);
    assert.deepEqual(get(ids[2]).reminders, [540]);
  });

  test('длительность — только у задач со временем; день и время вместе — у всех', () => {
    const ids = make();
    assert.deepEqual(bulk.bulkWhen(ids, { duration: 30 }, '30 мин'), { changed: 2, skipped: { repeating: 0, noDate: 1, noTime: 1 } });
    assert.equal(bulk.bulkWhen(ids, { date: tomorrow, time: '08:00' }, 'Утро').changed, 4);
    assert.ok(ids.every((id) => get(id).date === tomorrow && get(id).time === '08:00'));
    assert.equal(bulk.bulkWhen(ids, { date: tomorrow, time: '08:00' }, 'Утро').changed, 0, 'ничего не изменилось');
  });

  test('напоминания — отдельно для задач со временем и на весь день', () => {
    const ids = make();
    bulk.bulkWhen(ids, { reminders: { timed: [0, -60] } }, 'Напоминания');
    assert.deepEqual(ids.map((id) => get(id).reminders), [[0, -60], [0, -60], [540], []]);
    bulk.bulkWhen(ids, { reminders: { timed: [], allDay: [-900] } }, 'Напоминания');
    assert.deepEqual(ids.map((id) => get(id).reminders), [[], [], [-900], []]);
    assert.equal(get(ids[0]).alarm, undefined);
  });

  test('«без даты»: обычные — без даты, повторяющиеся — как были, с объяснением', () => {
    const ids = make();
    const series = store.addTask({ title: 'Зарядка', date: day, time: '07:00', repeat: { freq: 'daily', interval: 1 } })!;
    const before = bare(get(series.id));
    const r = bulk.bulkWhen([...ids, series.id], { date: null }, 'Без даты');
    assert.deepEqual([r.changed, r.skipped.repeating], [3, 1]);
    assert.deepEqual(bare(get(series.id)), before);
    assert.deepEqual([get(ids[0]).date, get(ids[0]).time, get(ids[0]).reminders, get(ids[0]).alarm], [undefined, undefined, [], undefined]);
    toast().toastAction!.run();
    assert.deepEqual([get(ids[0]).date, get(ids[0]).time, get(ids[0]).duration, get(ids[0]).reminders, get(ids[0]).alarm], [day, '10:00', 45, [-15], true]);
    // одни повторяющиеся: не молчим; старый путь через bulkUpdate — те же правила
    assert.equal(bulk.bulkUpdate([series.id], { date: undefined }, 'Без даты'), 0);
    assert.match(toast().toast ?? '', /«Без даты» для них недоступно/);
    assert.deepEqual(bare(get(series.id)), before);
    // повтор снимают вместе с датой — можно
    assert.equal(bulk.bulkWhen([series.id], { date: null, repeat: null }, 'Без даты').changed, 1);
    assert.ok(!('repeat' in get(series.id)) && !('date' in get(series.id)));
  });

  test('серия: новый день и время — только у этого повтора, расписание прежнее; отмена убирает копию', () => {
    const wd = fromYmd(day).getDay();
    const series = store.addTask({ title: 'Отчёт', date: day, time: '10:00', checklist: [{ id: 'c', text: 'раз', done: true }], repeat: { freq: 'weekly', interval: 1, weekdays: [wd] } })!;
    const before = bare(get(series.id));
    const count = store.tasksData()!.tasks.length;
    assert.equal(bulk.bulkWhen([series.id], { date: addDaysYmd(day, 2), time: '12:00' }, 'Новая дата').changed, 1);
    const copy = store.tasksData()!.tasks.find((x) => x.title === 'Отчёт' && x.id !== series.id)!;
    assert.deepEqual([copy.date, copy.time, copy.repeat], [addDaysYmd(day, 2), '12:00', undefined]);
    assert.deepEqual([get(series.id).date, get(series.id).time, get(series.id).checklist[0].done], [addDaysYmd(day, 7), '10:00', false]);
    toast().toastAction!.run();
    assert.equal(store.tasksData()!.tasks.length, count);
    assert.ok(store.tasksData()!.gone![copy.id]);
    assert.deepEqual(bare(get(series.id)), before);
  });

  test('новое правило — для всей серии, «по будням» встаёт на будний день; выполненные не трогаются', () => {
    const mk = (p: Partial<Task>): Task => ({
      id: 'a', title: 'Дело', listId: 'inbox', done: false, createdAt: 1, updatedAt: 1, priority: 0, tags: [], checklist: [], order: 0, reminders: [], date: '2026-11-28', ...p,
    });
    const list = [
      mk({ id: 'a', repeat: { freq: 'daily', interval: 1 }, repeatDone: 4 }), mk({ id: 'b', date: undefined }),
      mk({ id: 'c', done: true }), mk({ id: 'd', deleted: 1 }), mk({ id: 'e' }),
    ];
    const o = { today: '2026-11-25', timed: [0], allDay: [540] };
    const ids = list.map((x) => x.id).filter((x) => x !== 'e');
    const r = planBulkWhen(list, ids, { repeat: { freq: 'weekly', interval: 1, weekdays: [1, 2, 3, 4, 5] } }, o, 9);
    assert.deepEqual([r.tasks[0].date, r.tasks[0].repeatDone, r.skipped.noDate, r.undo.length], ['2026-11-30', undefined, 1, 1]);
    for (const i of [1, 2, 3, 4]) assert.equal(r.tasks[i], list[i]);
    assert.deepEqual(undoMove(r.tasks, r.undo).tasks.map(bare), list.map(bare));
    // еженедельно без дней — у каждой свой день недели
    const each = planBulkWhen([mk({ id: 'a' }), mk({ id: 'b', date: '2026-11-29' })], ['a', 'b'], { repeat: { freq: 'weekly', interval: 1 } }, o).tasks;
    assert.deepEqual(each.map((x) => x.repeat?.weekdays), [[6], [0]]);
  });

  test('общие значения: одинаковые, разные, ни у кого', () => {
    const [a, b] = make().map(get);
    assert.deepEqual(commonWhen([a, { ...b, date: a.date }]), { date: day, time: undefined, duration: undefined, repeat: null });
  });
});

test('a1-01: селекторы хранилищ не создают новый массив или объект (бесконечная перерисовка раздела)', () => {
  const bad: string[] = [];
  for (const f of readdirSync(new URL('../src/', import.meta.url), { recursive: true }) as string[]) {
    if (!/\.tsx?$/.test(f)) continue;
    const src = readFileSync(new URL('../src/' + f.replaceAll('\\', '/'), import.meta.url), 'utf8');
    // useX((s) => …) до закрывающей скобки вызова: «?? []», «|| {}», сразу массив/объект, filter/map на верхнем уровне
    for (const m of src.matchAll(/\buse[A-Z]\w*\(\((?:s|st|state)\) => ([^\n]*)/g)) {
      let depth = 1;
      let end = 0;
      for (; end < m[1].length && depth > 0; end++) depth += m[1][end] === '(' ? 1 : m[1][end] === ')' ? -1 : 0;
      const body = m[1].slice(0, end);
      if (/(\?\?|\|\|)\s*(\[|\{)/.test(body) || /^(\[|\(\{)/.test(body) || /\.(filter|map|slice|sort|flatMap|concat)\((?!.*\.(length|some|find|includes|join))/.test(body)) bad.push(`${f}: ${m[0]}`);
    }
  }
  assert.deepEqual(bad, []);
});
