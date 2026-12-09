/** 1.60: ритуал дня (когда предлагать, отметки) и план недели (3 главных результата) */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/srcHooks.ts';
import type { PlannerDay, WeekGoal } from '../src/types.ts';

const m = await import('../src/ritual/model.ts');
const { computeWeek, journalText, statLines } = await import('../src/review/weekly.ts');

const at = (h: number) => new Date(2026, 11, 9, h, 30);

describe('ритуал дня', () => {
  test('утро 4–12, вечер с 18, днём и ночью — нет', () => {
    assert.equal(m.ritualPart(at(3)), null);
    assert.equal(m.ritualPart(at(4)), 'am');
    assert.equal(m.ritualPart(at(11)), 'am');
    assert.equal(m.ritualPart(at(12)), null);
    assert.equal(m.ritualPart(at(17)), null);
    assert.equal(m.ritualPart(at(18)), 'pm');
    assert.equal(m.ritualPart(at(23)), 'pm');
  });

  test('отметка ритуала не трогает остальное', () => {
    const d: PlannerDay = { journal: 'x', tasks: [], mood: '🙂', ritual: { am: 1 } };
    const out = m.withRitual(d, 'pm', 5);
    assert.deepEqual(out.ritual, { am: 1, pm: 5 });
    assert.equal(out.journal, 'x');
    assert.ok(m.ritualDone(out, 'am') && m.ritualDone(out, 'pm'));
    assert.ok(!m.ritualDone(undefined, 'am'));
  });

  test('дописать в дневник: с пустой строкой, без повтора', () => {
    assert.equal(m.appendText('', 'Вопрос\nответ'), 'Вопрос\nответ');
    assert.equal(m.appendText('было', 'новое'), 'было\n\nновое');
    assert.equal(m.appendText('было\n\nновое', 'новое'), 'было\n\nновое');
    assert.equal(m.appendText('было', '   '), 'было');
  });
});

describe('план недели', () => {
  test('понедельник недели', () => {
    assert.equal(m.mondayOfYmd('2026-12-09'), '2026-12-07');
    assert.equal(m.mondayOfYmd('2026-12-13'), '2026-12-07');
    assert.equal(m.mondayOfYmd('2026-12-07'), '2026-12-07');
  });

  test('из строк: пустые прочь, без повторов, не больше трёх; старые строки сохраняют отметку', () => {
    const prev: WeekGoal[] = [{ id: 'a', text: 'Сдать отчёт', done: true }];
    const out = m.planFromTexts(['  сдать   отчёт ', '', '3 тренировки', '3 тренировки', 'Книга', 'Лишнее'], prev);
    assert.equal(out.length, 3);
    assert.deepEqual(out[0], { id: 'a', text: 'сдать отчёт', done: true });
    assert.deepEqual(
      out.map((g) => g.text),
      ['сдать отчёт', '3 тренировки', 'Книга'],
    );
  });

  test('план берётся из понедельника любой даты недели; мусор отбрасывается', () => {
    const days = { '2026-12-07': { journal: '', tasks: [], week: [{ id: 'a', text: 'Отчёт' }, { id: 'b', text: '  ' }] } } as Record<string, PlannerDay>;
    assert.deepEqual(
      m.weekPlanOf(days, '2026-12-11').map((g) => g.id),
      ['a'],
    );
    assert.deepEqual(m.weekPlanOf(days, '2026-12-14'), []);
    assert.deepEqual(m.weekPlanOf(undefined, '2026-12-14'), []);
  });

  test('отметка «получилось» и счёт', () => {
    const list: WeekGoal[] = [
      { id: 'a', text: 'A' },
      { id: 'b', text: 'B', done: true },
    ];
    const on = m.withWeekGoalDone(list, 'a', true);
    assert.deepEqual(m.weekPlanScore(on), { done: 2, total: 2 });
    const off = m.withWeekGoalDone(on, 'b', false);
    assert.deepEqual(off[1], { id: 'b', text: 'B' });
  });

  test('итоги недели показывают план и что получилось', () => {
    const planner = {
      days: { '2026-11-30': { journal: '', tasks: [], week: [{ id: 'a', text: 'Сдать отчёт', done: true }, { id: 'b', text: 'Три тренировки' }] } },
      habits: [],
    };
    const s = computeWeek({ tasks: null, planner, finance: null }, '2026-11-30', new Date(2026, 11, 9));
    assert.equal(s.plan.length, 2);
    assert.ok(statLines(s, String).includes('План недели: 1 из 2'));
    const j = journalText(s, { good: '', bad: '', next: '' }, String);
    assert.match(j, /План недели:\n✓ Сдать отчёт\n— Три тренировки/);
  });
});
