/** 1.60: шаблоны целей и «системы жизни» — данные целые, привычки находятся, дубли не создаются */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/srcHooks.ts';
import type { Habit } from '../src/types.ts';

const { GOAL_TEMPLATES, presetFromTemplate } = await import('../src/goals/templates.ts');
const { LIFE_SYSTEMS, systemGoal, systemHabits, newHabitsOnly } = await import('../src/systems/systems.ts');
const { defaultAreas } = await import('../src/goals/model.ts');

const areaIds = defaultAreas().map((a) => a.id);

describe('шаблоны целей', () => {
  test('у каждого шаблона — понятный способ счёта и данные для него', () => {
    const ids = new Set<string>();
    for (const g of GOAL_TEMPLATES) {
      assert.ok(!ids.has(g.id), `повтор id ${g.id}`);
      ids.add(g.id);
      assert.ok(g.title && g.why && g.emoji, g.id);
      assert.ok(areaIds.includes(g.areaId), `${g.id}: сфера ${g.areaId}`);
      if (g.mode === 'target') assert.ok(g.target && g.target.target !== g.target.start && g.target.step > 0, g.id);
      if (g.mode === 'stages') assert.ok(g.stages?.length && g.stages.every((s) => s.title && s.steps.length), g.id);
    }
  });

  test('заготовка: этапы с новыми id, шаги не выполнены, сфера — только существующая', () => {
    const run = GOAL_TEMPLATES.find((g) => g.id === 'run10k')!;
    const a = presetFromTemplate(run, areaIds);
    const b = presetFromTemplate(run, areaIds);
    assert.equal(a.areaId, 'area-health');
    assert.equal(a.stages!.length, 3);
    assert.notEqual(a.stages![0].id, b.stages![0].id);
    assert.ok(a.stages!.every((s) => s.steps.every((x) => !x.done) && s.taskIds.length === 0));
    assert.equal(presetFromTemplate(run, []).areaId, undefined);
    const books = presetFromTemplate(GOAL_TEMPLATES.find((g) => g.id === 'books12')!, areaIds);
    assert.deepEqual(books.target, { start: 0, target: 12, unit: 'книг', step: 1, current: 0 });
  });
});

describe('системы жизни', () => {
  test('цель находится, привычки из библиотеки — все на месте, копилок нет (им нужен счёт)', () => {
    for (const s of LIFE_SYSTEMS) {
      const g = systemGoal(s);
      assert.ok(g, `${s.id}: цель`);
      assert.notEqual(g!.mode, 'savings', s.id);
      const hs = systemHabits(s);
      assert.equal(hs.length, s.habits.length, `${s.id}: привычки из библиотеки`);
      assert.ok(hs.every((h) => h.id && h.name && h.color), s.id);
      assert.ok(s.tasks.length > 0, s.id);
    }
  });

  test('привычки, которые уже есть, не создаются второй раз', () => {
    const sport = LIFE_SYSTEMS.find((s) => s.id === 'sport')!;
    const hs = systemHabits(sport);
    const existing = [{ id: 'x', name: hs[0].name.toUpperCase(), color: '#000' }] as Habit[];
    assert.deepEqual(
      newHabitsOnly(hs, existing).map((h) => h.name),
      hs.slice(1).map((h) => h.name),
    );
    // удалённая привычка не мешает создать снова
    assert.equal(newHabitsOnly(hs, [{ ...existing[0], deleted: true }]).length, hs.length);
  });
});
