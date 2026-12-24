/** 1.64: «Разбить на шаги» — запрос к ИИ и разбор ответа */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/appHooks.ts';
import { aiAnswers, aiRequests } from './fixtures/aiStub.ts';

const { aiSteps, parseSteps, stepsPrompt } = await import('../src/goals/ai.ts');
const { normalizeGoal } = await import('../src/goals/model.ts');

describe('разбор ответа', () => {
  test('JSON: чистый, в ```, с пояснением вокруг', () => {
    const want = ['Купить кроссовки', 'Пробежать 2 км'];
    assert.deepEqual(parseSteps('{"steps":["Купить кроссовки","Пробежать 2 км"]}'), want);
    assert.deepEqual(parseSteps('```json\n{"steps":["Купить кроссовки","Пробежать 2 км"]}\n```'), want);
    assert.deepEqual(parseSteps('Вот шаги: ["Купить кроссовки", "Пробежать 2 км"] Удачи!'), want);
  });
  test('объекты и этапы с шагами — берём сами шаги', () => {
    assert.deepEqual(parseSteps('{"steps":[{"title":"А"},{"step":"Б"}]}'), ['А', 'Б']);
    assert.deepEqual(parseSteps('{"stages":[{"title":"Этап","steps":["А","Б"]},{"title":"В"}]}'), ['А', 'Б', 'В']);
  });
  test('список строками: номера, точки и повторы убираются, вступление не шаг', () => {
    assert.deepEqual(parseSteps('Конечно! Вот план:\n1. Купить кроссовки.\n2) **Пробежать** 2 км\n- купить кроссовки'), ['Купить кроссовки', 'Пробежать 2 км']);
  });
  test('мусор — пусто', () => {
    assert.deepEqual(parseSteps('Не могу помочь'), []);
    assert.deepEqual(parseSteps('{"steps":[null,"",{}]}'), []);
    assert.deepEqual(parseSteps(''), []);
  });
});

describe('запрос', () => {
  test('новой цели хватает названия; известные шаги просим не повторять', () => {
    assert.equal(stepsPrompt({ title: 'Полумарафон' }, undefined, [], '2026-12-25'), 'Цель: Полумарафон\nСрок не задан\nСегодня: 2026-12-25');
    const g = normalizeGoal({ id: 'g', title: 'Полумарафон', deadline: '2027-01-04', stages: [{ id: 's', title: 'Старт', taskIds: [], steps: [{ id: 'a', title: 'Кроссовки', done: true }] }] });
    const p = stepsPrompt(g, undefined, ['Своё'], '2026-12-25');
    assert.match(p, /осталось дней: 10/);
    assert.match(p, /Кроссовки \(сделано\); Своё/);
  });

  test('не больше семи шагов и без тех, что уже есть', async () => {
    aiAnswers.push(JSON.stringify({ steps: ['своё', ...Array.from({ length: 12 }, (_, i) => `Шаг ${i}`)] }));
    const out = await aiSteps({ title: 'Цель' }, undefined, ['Своё']);
    assert.deepEqual(out, Array.from({ length: 7 }, (_, i) => `Шаг ${i}`));
    assert.match(aiRequests.at(-1)!.messages[0].content, /Цель: Цель/);
  });

  test('ответ не разобран или ИИ недоступен — понятная ошибка, а не пустой список', async () => {
    aiAnswers.push('Извините');
    await assert.rejects(aiSteps({ title: 'Цель' }, undefined), /Не удалось разобрать ответ/);
    aiAnswers.push(new Error('Войдите в аккаунт, чтобы пользоваться ИИ.'));
    await assert.rejects(aiSteps({ title: 'Цель' }, undefined), /Войдите в аккаунт/);
  });
});
