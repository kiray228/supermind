/** Крайний срок отдельно от даты: метка, «Сегодня», напоминания, слова быстрого ввода, старая версия */
import './fixtures/srcHooks.ts';
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

const { deadlineFires, deadlineLabel, deadlineOf, deadlinesSoon, deadlineTone, pastDeadline } = await import('../src/tasks/deadline.ts');
const { compareTasks } = await import('../src/tasks/model.ts');
const { resolveQuick, clearDeadline, emptyQuick, keepWhenWords, typeQuick } = await import('../src/tasks/quickResolve.ts');
const { parseTask } = await import('../src/tasks/parse.ts');
import type { TaskItem } from '../src/tasks/model.ts';

const today = '2026-12-25';
const task = (p: Partial<TaskItem>): TaskItem => ({ id: 'a', title: 'A', listId: 'inbox', done: false, createdAt: 1, updatedAt: 1, priority: 0, tags: [], reminders: [], checklist: [], order: 0, ...p });
const at = (ymd: string, h = 0, m = 0) => {
  const [y, mo, d] = ymd.split('-').map(Number);
  return new Date(y, mo - 1, d, h, m).getTime();
};

describe('крайний срок: метка', () => {
  test('действует у обычной задачи; у повтора и события его нет', () => {
    assert.equal(deadlineOf(task({ deadline: '2027-01-15' })), '2027-01-15');
    assert.equal(deadlineOf(task({ deadline: '2027-01-15', repeat: { freq: 'daily', interval: 1 } })), undefined);
    assert.equal(deadlineOf(task({ deadline: '2027-01-15', kind: 'event', date: today })), undefined);
  });
  test('серый → жёлтый за три дня → красный в день срока и позже', () => {
    assert.equal(deadlineTone('2026-12-29', today), 'far');
    assert.equal(deadlineTone('2026-12-28', today), 'soon');
    assert.equal(deadlineTone('2026-12-26', today), 'soon');
    assert.equal(deadlineTone(today, today), 'due');
    assert.equal(deadlineTone('2026-12-20', today), 'due');
  });
  test('подпись: сегодня, завтра, число, другой год', () => {
    assert.equal(deadlineLabel(today, today), 'срок сегодня');
    assert.equal(deadlineLabel('2026-12-26', today), 'до завтра');
    assert.equal(deadlineLabel('2026-12-30', today), 'до 30 дек');
    assert.equal(deadlineLabel('2027-01-15', today), 'до 15 янв');
    assert.equal(deadlineLabel('2027-09-15', today), 'до 15 сен 2027');
    assert.equal(deadlineLabel('2026-12-20', today), 'до 20 дек');
  });
  test('работа назначена позже срока', () => {
    assert.equal(pastDeadline(task({ date: '2026-12-31', deadline: '2026-12-30' })), true);
    assert.equal(pastDeadline(task({ date: '2026-12-30', deadline: '2026-12-30' })), false);
    assert.equal(pastDeadline(task({ deadline: '2026-12-30' })), false);
  });
});

describe('крайний срок: на «Сегодня» и в порядке списка', () => {
  test('без даты — за три дня; с датой до срока, выполненные и дальние — нет', () => {
    const list = [
      task({ id: 'far', deadline: '2026-12-29' }),
      task({ id: 'later', deadline: '2026-12-28' }),
      task({ id: 'gone', deadline: '2026-12-20' }),
      task({ id: 'planned', deadline: '2026-12-27', date: '2026-12-26' }),
      task({ id: 'moved', deadline: '2026-12-27', date: '2026-12-30' }),
      task({ id: 'done', deadline: '2026-12-26', done: true }),
      task({ id: 'trash', deadline: '2026-12-26', deleted: 5 }),
    ];
    assert.deepEqual(deadlinesSoon(list, today).map((x) => x.id), ['gone', 'moved', 'later']);
  });
  test('«По дате»: в один день выше та, у которой ближе крайний срок', () => {
    const list = [task({ id: 'none', date: today, priority: 1 }), task({ id: 'far', date: today, deadline: '2027-02-01' }), task({ id: 'near', date: today, deadline: '2026-12-26' })];
    assert.deepEqual(list.sort((a, b) => compareTasks(a, b, 'date')).map((x) => x.id), ['near', 'far', 'none']);
  });
});

describe('крайний срок: напоминания', () => {
  const week = [at('2026-12-25'), at('2026-12-31')] as const;
  test('накануне и в сам день, в 9:00', () => {
    const f = deadlineFires([task({ deadline: '2026-12-28' })], ...week);
    assert.deepEqual(f.map((x) => [x.before, x.at]), [[1, at('2026-12-27', 9)], [0, at('2026-12-28', 9)]]);
  });
  test('задача стоит на день срока и напомнит сама — в этот день второго напоминания нет', () => {
    const f = deadlineFires([task({ deadline: '2026-12-28', date: '2026-12-28', time: '15:00', reminders: [-10] })], ...week);
    assert.deepEqual(f.map((x) => x.before), [1]);
    // а без своих напоминаний — есть
    assert.equal(deadlineFires([task({ deadline: '2026-12-28', date: '2026-12-28' })], ...week).length, 2);
  });
  test('выключено, выполнена, повтор, прошедшее время — молчим', () => {
    for (const p of [{ deadlineQuiet: true }, { done: true }, { wontDo: true }, { deleted: 1 }, { repeat: { freq: 'daily' as const, interval: 1 } }])
      assert.equal(deadlineFires([task({ deadline: '2026-12-28', ...p })], ...week).length, 0);
    assert.equal(deadlineFires([task({ deadline: '2026-12-25' })], at('2026-12-25', 10), week[1]).length, 0);
  });
});

describe('крайний срок: слова быстрого ввода', () => {
  const now = new Date(2026, 11, 25, 12, 0);
  const q = (text: string) => {
    const r = resolveQuick(text, { now });
    return { title: r.title, date: r.when.date, deadline: r.task.deadline };
  };
  test('«срок …», «крайний срок …», «дедлайн …» уходят из названия', () => {
    assert.deepEqual(q('Отчёт срок 15 января'), { title: 'Отчёт', date: undefined, deadline: '2027-01-15' });
    assert.deepEqual(q('Отчёт, крайний срок: 30.12'), { title: 'Отчёт,', date: undefined, deadline: '2026-12-30' });
    assert.deepEqual(q('дедлайн до пятницы курсовая'), { title: 'курсовая', date: undefined, deadline: '2026-12-25' });
    assert.deepEqual(q('Налоги срок завтра'), { title: 'Налоги', date: undefined, deadline: '2026-12-26' });
  });
  test('вместе с днём работы: день отдельно, срок отдельно', () => {
    assert.deepEqual(q('Отчёт завтра срок 15 января'), { title: 'Отчёт', date: '2026-12-26', deadline: '2027-01-15' });
    assert.deepEqual(q('Отчёт срок 15 января, начать завтра'), { title: 'Отчёт , начать', date: '2026-12-26', deadline: '2027-01-15' });
  });
  test('«сдать … до …» — слово «сдать» остаётся', () => {
    assert.deepEqual(q('Сдать отчёт до 15 января'), { title: 'Сдать отчёт', date: undefined, deadline: '2027-01-15' });
    assert.deepEqual(q('Сдать отчёт до 18:00'), { title: 'Сдать отчёт до', date: '2026-12-25', deadline: undefined });
  });
  test('простое «до пятницы» — по-прежнему дата; «срок годности» — просто слова; повтор до даты — его конец', () => {
    assert.deepEqual(q('Купить билеты до 15 января'), { title: 'Купить билеты', date: '2027-01-15', deadline: undefined });
    assert.deepEqual(q('Проверить срок годности'), { title: 'Проверить срок годности', date: undefined, deadline: undefined });
    assert.equal(q('Сдать показания каждый месяц до 1 марта').deadline, undefined);
  });
  test('на английском, казахском и испанском', () => {
    assert.deepEqual(q('Report due friday'), { title: 'Report', date: undefined, deadline: '2026-12-25' });
    assert.deepEqual(q('Report deadline tomorrow'), { title: 'Report', date: undefined, deadline: '2026-12-26' });
    assert.deepEqual(q('Есеп мерзімі ертең'), { title: 'Есеп', date: undefined, deadline: '2026-12-26' });
    assert.deepEqual(q('Informe fecha límite el lunes'), { title: 'Informe', date: undefined, deadline: '2026-12-28' });
  });
  test('«×» и «Оставить словами» возвращают слова в название', () => {
    const st = typeQuick(emptyQuick(), 'Отчёт срок завтра');
    const r = resolveQuick(st.text, { now });
    for (const back of [clearDeadline(st, r), keepWhenWords(st, r)]) {
      const n = resolveQuick(back.text, { now, rejected: back.rejected, manual: back.manual });
      assert.equal(n.title, 'Отчёт срок завтра');
      assert.equal(n.task.deadline, undefined);
      assert.equal(n.when.date, undefined);
    }
  });
  test('событие и другие места разбора — как раньше', () => {
    assert.equal(resolveQuick('событие: встреча срок завтра', { now }).task.deadline, undefined);
    const p = parseTask('Сдать отчёт до 15 января', now);
    assert.equal(p.date, '2027-01-15');
    assert.equal(p.deadline, undefined);
  });
});
