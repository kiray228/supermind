/** 1.64: «Разложить по времени» — свободные окна дня, запись времени и «Вернуть» */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/srcHooks.ts';

const { placeDay, placeFrom, planPlaces } = await import('../src/tasks/placeDay.ts');
const { undoMove } = await import('../src/tasks/reschedule.ts');
const { occurrences } = await import('../src/tasks/model.ts');
type Task = import('../src/tasks/model.ts').TaskItem;

const h = (s: string) => {
  const [a, b] = s.split(':').map(Number);
  return a * 60 + (b || 0);
};
const REM = { timed: [0], allDay: [540] };
const DAY = '2026-12-25'; // пятница
const mk = (p: Partial<Task> = {}): Task => ({
  id: 'a', title: 'Дело', listId: 'inbox', done: false, createdAt: 1, updatedAt: 1, priority: 0, tags: [],
  checklist: [], order: 0, reminders: [540], date: DAY, ...p,
});
const bare = ({ updatedAt: _u, ...x }: Task) => x;

describe('раскладка', () => {
  test('пустой день: одно за другим с передышкой 5 минут', () => {
    const r = placeDay([{ id: 'a', minutes: 60 }, { id: 'b', minutes: 30 }], [], h('10:00'), h('22:00'));
    assert.deepEqual(r.placed, [
      { id: 'a', start: h('10:00'), end: h('11:00') },
      { id: 'b', start: h('11:05'), end: h('11:35') },
    ]);
    assert.deepEqual(r.left, []);
  });

  test('важное раньше, потом закреплённое, потом ручной порядок', () => {
    const r = placeDay(
      [
        { id: 'нет', minutes: 30, priority: 0, order: -9 },
        { id: 'низкий', minutes: 30, priority: 3 },
        { id: 'второй', minutes: 30, priority: 1, order: 2 },
        { id: 'первый', minutes: 30, priority: 1, order: 1 },
        { id: 'закреплён', minutes: 30, priority: 1, order: 5, pinned: true },
      ],
      [],
      h('9:00'),
      h('22:00'),
    );
    assert.deepEqual(r.placed.map((x) => x.id), ['закреплён', 'первый', 'второй', 'низкий', 'нет']);
  });

  test('занятое обходится, короткое дело встаёт в окно перед встречей', () => {
    const busy = [{ start: h('10:30'), end: h('11:50') }, { start: h('11:00'), end: h('12:00') }];
    const r = placeDay([{ id: 'долгое', minutes: 60, priority: 1 }, { id: 'короткое', minutes: 25 }], busy, h('10:00'), h('22:00'));
    assert.deepEqual(r.placed, [
      { id: 'короткое', start: h('10:00'), end: h('10:25') },
      { id: 'долгое', start: h('12:05'), end: h('13:05') },
    ]);
  });

  test('дело ровно по размеру окна: передышка уступает', () => {
    const r = placeDay([{ id: 'a', minutes: 60 }], [{ start: h('9:00'), end: h('10:00') }, { start: h('11:00'), end: h('22:00') }], h('9:00'), h('22:00'));
    assert.deepEqual(r.placed, [{ id: 'a', start: h('10:00'), end: h('11:00') }]);
  });

  test('день занят целиком — всё осталось', () => {
    const r = placeDay([{ id: 'a', minutes: 30 }, { id: 'b', minutes: 5 }], [{ start: 0, end: 1440 }], h('9:00'), h('22:00'));
    assert.deepEqual(r, { placed: [], left: ['a', 'b'] });
  });

  test('дело длиннее любого окна осталось, остальные встали', () => {
    const r = placeDay([{ id: 'большое', minutes: 300, priority: 1 }, { id: 'малое', minutes: 30 }], [{ start: h('12:00'), end: h('13:00') }], h('10:00'), h('17:00'));
    assert.deepEqual(r.left, ['большое']);
    assert.deepEqual(r.placed, [{ id: 'малое', start: h('10:00'), end: h('10:30') }]);
  });

  test('поздний вечер: окна уже нет', () => {
    assert.deepEqual(placeDay([{ id: 'a', minutes: 30 }], [], h('22:15'), h('22:00')).left, ['a']);
  });

  test('«сейчас» — вверх до четверти часа; начало после занятого — на пятиминутке', () => {
    assert.equal(placeFrom(h('9:52'), 480), h('10:00'));
    assert.equal(placeFrom(h('10:00'), 480), h('10:00'));
    assert.equal(placeFrom(null, 480), 480);
    const r = placeDay([{ id: 'a', minutes: 30 }], [{ start: h('9:00'), end: h('10:02') }], h('9:00'), h('22:00'));
    assert.equal(r.placed[0].start, h('10:10'));
  });

  test('ничего не накладывается, даже когда встречи перекрываются', () => {
    const busy = [{ start: 600, end: 700 }, { start: 650, end: 660 }, { start: 690, end: 777 }, { start: 900, end: 901 }];
    const r = placeDay(Array.from({ length: 12 }, (_, i) => ({ id: String(i), minutes: 7 + i * 6, priority: i % 4 })), busy, 543, 1320);
    const all = [...busy, ...r.placed];
    for (const p of r.placed) for (const q of all) if (p !== q) assert.ok(p.end <= q.start || p.start >= q.end, `${JSON.stringify(p)} и ${JSON.stringify(q)}`);
    assert.equal(r.placed.length + r.left.length, 12);
  });
});

describe('запись предложения', () => {
  let n = 0;
  const id = () => 'n' + ++n;

  test('время и длительность встают, напоминание — в момент начала; «Вернуть» снимает всё разом', () => {
    const tasks = [mk(), mk({ id: 'b', title: 'Второе' }), mk({ id: 'c', title: 'Чужое' })];
    const r = planPlaces(tasks, [{ id: 'a', date: DAY, start: h('10:00'), minutes: 60 }, { id: 'b', date: DAY, start: h('11:05') }], REM, 100, id);
    assert.deepEqual([r.tasks[0].time, r.tasks[0].duration, r.tasks[0].reminders], ['10:00', 60, [0]]);
    assert.deepEqual([r.tasks[1].time, 'duration' in r.tasks[1]], ['11:05', false]);
    assert.equal(r.tasks[2], tasks[2]);
    const u = undoMove(r.tasks, r.undo, 200);
    assert.deepEqual(u.tasks.map(bare), tasks.map(bare));
    assert.deepEqual([u.restored, u.kept], [2, 0]);
  });

  test('повтор: время только у сегодняшнего, серия идёт дальше без времени', () => {
    const daily = mk({ repeat: { freq: 'daily', interval: 1 }, checklist: [{ id: 'k', text: 'шаг', done: true, doneAt: 5 }], focusMinutes: 30 });
    const r = planPlaces([daily], [{ id: 'a', date: DAY, start: h('9:00') }], REM, 100, id);
    const [copy, series] = r.tasks;
    assert.equal(r.tasks.length, 2);
    assert.deepEqual([copy.date, copy.time, copy.repeat], [DAY, '09:00', undefined]);
    assert.equal(copy.checklist[0].done, true);
    assert.deepEqual([series.id, series.date, series.time], ['a', '2026-12-26', undefined]);
    assert.equal(series.checklist[0].done, false);
    assert.deepEqual(occurrences(series, DAY, '2026-12-27'), ['2026-12-26', '2026-12-27']);
    const u = undoMove(r.tasks, r.undo, 200);
    assert.deepEqual(u.tasks.map(bare), [bare(daily)]);
    assert.deepEqual(u.gone, [copy.id]);
  });

  test('будущий повтор: серия на месте, этот день у неё пропущен', () => {
    const daily = mk({ repeat: { freq: 'daily', interval: 1 } });
    const r = planPlaces([daily], [{ id: 'a', date: '2026-12-27', start: 600 }], REM, 100, id);
    assert.deepEqual([r.tasks[0].date, r.tasks[0].time], ['2026-12-27', '10:00']);
    assert.deepEqual(occurrences(r.tasks[1], DAY, '2026-12-28'), [DAY, '2026-12-26', '2026-12-28']);
    assert.deepEqual(undoMove(r.tasks, r.undo, 200).tasks.map(bare), [bare(daily)]);
  });

  test('последний повтор серии: копии нет, время у самой задачи', () => {
    const last = mk({ repeat: { freq: 'daily', interval: 1, until: DAY } });
    const r = planPlaces([last], [{ id: 'a', date: DAY, start: 600 }], REM, 100, id);
    assert.equal(r.tasks.length, 1);
    assert.deepEqual([r.tasks[0].time, r.tasks[0].repeat], ['10:00', undefined]);
    assert.deepEqual(undoMove(r.tasks, r.undo, 200).tasks.map(bare), [bare(last)]);
  });

  test('пока смотрели предложение, дело выполнили, перенесли или поставили время — не трогаем', () => {
    const tasks = [mk({ done: true }), mk({ id: 'b', date: '2026-12-26' }), mk({ id: 'c', time: '15:00' }), mk({ id: 'd', kind: 'event' })];
    const r = planPlaces(tasks, tasks.map((x) => ({ id: x.id, date: DAY, start: 600 })), REM, 100, id);
    assert.deepEqual(r.tasks, tasks);
    assert.equal(r.undo.length, 0);
  });

  test('изменили после раскладки — «Вернуть» оставляет эту задачу как есть', () => {
    const r = planPlaces([mk(), mk({ id: 'b' })], [{ id: 'a', date: DAY, start: 600 }, { id: 'b', date: DAY, start: 700 }], REM, 100, id);
    const edited = r.tasks.map((x) => (x.id === 'b' ? { ...x, time: '18:00' } : x));
    const u = undoMove(edited, r.undo, 200);
    assert.deepEqual([u.restored, u.kept, u.tasks[1].time], [1, 1, '18:00']);
  });
});
