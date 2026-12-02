/** «Когда» и быстрый ввод: враждебные случаи проверки (полночь, правка у отклонённого слова, повтор 31-го, окончание раньше даты, будильник в правке нескольких) */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/appHooks.ts';

const { parseTask } = await import('../src/tasks/parse.ts');
const q = await import('../src/tasks/quickResolve.ts');
const w = await import('../src/tasks/when.ts');
const { occurrences, pinRule, snapToRule } = await import('../src/tasks/model.ts');
const { planBulkWhen } = await import('../src/tasks/bulkWhen.ts');
type Task = import('../src/tasks/model.ts').TaskItem;

/** среда, 25 ноября 2026, 09:05 */
const now = new Date(2026, 10, 25, 9, 5);
const late = new Date(2026, 10, 25, 23, 40);
const TODAY = '2026-11-25';
const TOMORROW = '2026-11-26';
const prefs = { timedReminders: [0], allDayReminders: [540] };
const O = { today: TODAY, timed: [0], allDay: [540] };
const mk = (p: Partial<Task>): Task => ({ id: 'a', title: 'A', listId: 'inbox', done: false, createdAt: 1, updatedAt: 1, priority: 0, tags: [], checklist: [], order: 0, reminders: [], ...p });

/** отклонить первый фрагмент и затем заменить текст */
function rejectThenType(first: string, next: string) {
  let st = q.typeQuick(q.emptyQuick(), first);
  st = q.rejectPart(st, q.resolveQuick(st.text, { now, prefs }).parts[0]);
  st = q.typeQuick(st, next);
  return { st, r: q.resolveQuick(st.text, { now, prefs, rejected: st.rejected }) };
}

describe('правка рядом с отклонённым словом', () => {
  test('слово изменили вплотную — оно распознаётся заново', () => {
    assert.equal(rejectThenType('Читать завтра', 'Читать послезавтра').r.when.date, '2026-11-27');
    const t = rejectThenType('Созвон в 10', 'Созвон в 10:30');
    assert.deepEqual([t.st.rejected, t.r.when.time], [[], '10:30']);
    // стёрли пробел — слово слиплось со следующим
    assert.deepEqual(rejectThenType('Читать завтра утро', 'Читать завтраутро').st.rejected, []);
  });

  test('рядом поставили пробел, знак или дописали слово раньше — отказ остаётся на своём слове', () => {
    for (const next of ['Читать завтра ', 'Читать завтра!', 'Ещё читать завтра', 'Читать  завтра', 'Читать завтра книгу']) {
      const { st, r } = rejectThenType('Читать завтра', next);
      assert.equal(st.rejected.length, 1, next);
      assert.equal(next.slice(st.rejected[0].start, st.rejected[0].end), 'завтра', next);
      assert.equal(r.when.date, undefined, next);
    }
  });
});

describe('повтор «каждое 31 число»', () => {
  const n = new Date(2026, 10, 14, 12);
  test('первый раз — 30 ноября, дальше всё равно 31-го', () => {
    for (const s of ['Аренда каждое 31 число', 'Аренда каждый месяц 31 числа']) {
      const p = parseTask(s, n);
      assert.equal(p.date, '2026-11-30', s);
      assert.deepEqual(p.repeat, { freq: 'monthly', interval: 1, day: 31 }, s);
      const task = mk({ date: p.date, repeat: pinRule(p.repeat!, p.date!) });
      assert.deepEqual(occurrences(task, '2026-11-01', '2027-03-31'), ['2026-11-30', '2026-12-31', '2027-01-31', '2027-02-28', '2027-03-31']);
    }
  });
  test('обычное число и разовая дата не меняются', () => {
    assert.deepEqual(parseTask('Оплата каждое 20 число', n).repeat, { freq: 'monthly', interval: 1 });
    assert.equal(parseTask('Отчёт 31 числа', n).repeat, undefined);
  });
});

describe('окончание повтора и сдвиг к расписанию', () => {
  test('дату сдвинули к расписанию за окончание — окончание подтягивается, задача не пропадает', () => {
    const rule = { freq: 'weekly' as const, interval: 1, weekdays: [1], until: TOMORROW };
    const date = snapToRule(rule, TODAY);
    const pinned = pinRule(rule, date);
    assert.equal(pinned.until, date);
    assert.deepEqual(occurrences(mk({ date, repeat: pinned }), TODAY, '2026-12-31'), [date]);
  });
});

describe('полночь', () => {
  test('время после полуночи и «через полчаса» поздно вечером — завтра', () => {
    const p = parseTask('Выйти через полчаса', late);
    assert.deepEqual([p.date, p.time, p.title], [TOMORROW, '00:10', 'Выйти']);
    const s = parseTask('Смена 23:30-00:30', now);
    assert.deepEqual([s.time, s.duration], ['23:30', 60]);
    assert.deepEqual(w.quickTimes({}, { today: TODAY, now: 23 * 60 + 30 })[0], { id: 'hour', time: '00:30', date: TOMORROW });
    assert.deepEqual(w.setTime({ reminders: [] }, '00:15', { ...O, now: 23 * 60 + 50 }).date, TOMORROW);
  });

  test('конец после полуночи и занятость следующего дня', () => {
    const d = w.setEnd(w.draftOf({ date: TODAY, time: '23:00', reminders: [0] }), '01:00');
    assert.deepEqual([d.duration, w.endOf(d)], [120, { time: '01:00', nextDay: true }]);
    const busy = w.busyIntervals([mk({ date: TODAY, time: '23:00', duration: 120 })], TOMORROW, { today: TODAY });
    assert.deepEqual(busy.map((b) => [b.start, b.end]), [[0, 60]]);
  });
});

describe('правка нескольких: будильник', () => {
  test('будильник у задачи без напоминаний — появляется напоминание, иначе он молча не включился бы', () => {
    const { tasks } = planBulkWhen([mk({ date: TODAY }), mk({ id: 'b', date: TODAY, time: '10:00' })], ['a', 'b'], { alarm: true }, O, 5);
    assert.deepEqual(tasks.map((x) => [x.reminders, x.alarm]), [[[540], true], [[0], true]]);
    const none = planBulkWhen([mk({ date: TODAY })], ['a'], { alarm: true }, { ...O, allDay: [] }, 5).tasks[0];
    assert.deepEqual([none.reminders, none.alarm], [[540], true]);
  });
});
