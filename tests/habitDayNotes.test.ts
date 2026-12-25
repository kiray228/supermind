/** Запись к отметке привычки: хранение, числа, удаление с возвратом, слияние двух устройств */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/appHooks.ts';
import type { Habit, PlannerData, PlannerDay } from '../src/types.ts';

const N = await import('../src/habits/dayNotes.ts');
const M = await import('../src/habits/model.ts');
const { mergeValues } = await import('../src/store/merge.ts');

const day = (x: Partial<PlannerDay> = {}): PlannerDay => ({ journal: '', tasks: [], ...x });
const gym: Habit = { id: 'gym', name: 'Тренировка', color: '#000' };

describe('запись', () => {
  test('чистится, стирается пустой строкой, без изменений — тот же день', () => {
    const d = N.withDayNote(day(), 'gym', '  3 × 15,  40 кг \r\n\n легко ');
    assert.equal(d.habitNotes?.gym, '3 × 15, 40 кг\nлегко');
    assert.equal(N.withDayNote(d, 'gym', '3 × 15, 40 кг\nлегко'), d);
    assert.equal(N.withDayNote(d, 'gym', ' ').habitNotes?.gym, '');
    const e = day();
    assert.equal(N.withDayNote(e, 'gym', ''), e, 'пустое в пустом дне следа не оставляет');
    assert.equal(N.withDayNote(day(), 'gym', 'я'.repeat(900)).habitNotes!.gym.length, N.DAY_NOTE_MAX);
  });
  test('лента: новые сверху, стёртых нет', () => {
    const days = { '2026-12-01': day({ habitNotes: { gym: 'раз' } }), '2026-12-03': day({ habitNotes: { gym: '' } }), '2026-12-05': day({ habitNotes: { gym: 'три', x: '…' } }) };
    assert.deepEqual(N.noteLog(days, 'gym'), [{ ymd: '2026-12-05', text: 'три' }, { ymd: '2026-12-01', text: 'раз' }]);
  });
});

describe('число в записи', () => {
  const cases: [string, number | null, string?][] = [
    ['5,2 км', 5.2, 'км'],
    ['пробежал 5.2км за 31:20', 5.2, 'км'],
    ['3 × 15, 40 кг', 40, 'кг'],
    ['3х15 40кг', 40, 'кг'],
    ['10 000 шагов', 10000, 'шагов'],
    ['10,000 steps', 10000, 'steps'],
    ['сегодня 12', 12, ''],
    ['3 × 15', null],
    ['31:20', null],
    ['легко', null],
    ['75%', 75, '%'],
  ];
  for (const [text, v, unit] of cases)
    test(text, () => assert.deepEqual(N.noteNumber(text), v === null ? null : { v, unit }));

  test('линия: одна единица, от старых к новым; «минут» и «мин» — одно и то же', () => {
    const days: PlannerData['days'] = {
      '2026-12-05': day({ habitNotes: { gym: '12 минут' } }),
      '2026-12-01': day({ habitNotes: { gym: '10 мин' } }),
      '2026-12-02': day({ habitNotes: { gym: '3 км' } }),
      '2026-12-03': day({ habitNotes: { gym: 'лень' } }),
    };
    assert.deepEqual(N.noteSeries(days, 'gym'), { unit: 'мин', points: [{ ymd: '2026-12-01', v: 10 }, { ymd: '2026-12-05', v: 12 }] });
    assert.equal(N.noteSeries({ '2026-12-01': day({ habitNotes: { gym: '10 мин' } }) }, 'gym'), null);
  });
});

describe('вместе с отметками', () => {
  const full = day({ habits: ['gym'], habitNotes: { gym: '40 кг', x: 'чужое' } });
  test('сняли отметку или пропустили — запись на месте', () => {
    assert.equal(M.withDone(full, gym, false).habitNotes?.gym, '40 кг');
    assert.equal(M.withSkip(full, gym, true).habitNotes?.gym, '40 кг');
  });
  test('удаление привычки убирает запись, «Вернуть» возвращает', () => {
    const gone = M.withoutHabit(full, 'gym');
    assert.deepEqual(gone.habitNotes, { gym: '', x: 'чужое' });
    assert.deepEqual(M.withHabitBack(gone, full, 'gym').habitNotes, full.habitNotes);
    assert.deepEqual(M.withHabitBack(gone, full, 'gym').habits, ['gym']);
    assert.equal(M.touchedOn(day({ habitNotes: { gym: '40 кг' } }), 'gym'), true);
    assert.equal(M.touchedOn(gone, 'gym'), false);
  });
  test('старая версия приложения отмечает привычку — записи и метки дня целы', () => {
    // 1.63 копирует день целиком и меняет только своё
    const old = (d: PlannerDay): PlannerDay => ({ ...d, habits: [...(d.habits ?? []), 'y'], mood: '🙂' });
    const d = old({ ...full, factors: ['f:sport'] });
    assert.deepEqual([d.habitNotes, d.factors], [full.habitNotes, ['f:sport']]);
  });
});

describe('слияние двух устройств', () => {
  const wrap = (d: PlannerDay): PlannerData => ({ days: { '2026-12-25': d }, habits: [] });
  const merge = (a: PlannerDay, b: PlannerDay) => (mergeValues('planner', wrap(a), wrap(b)) as PlannerData).days['2026-12-25'];
  const phone = day({ updatedAt: 100, habits: ['gym'], habitNotes: { gym: '40 кг' }, factors: ['f:sport'] });

  test('более свежий день с другого устройства не теряет записи и метки', () => {
    const web = day({ updatedAt: 200, mood: '🙂', habitNotes: { read: '20 страниц' } });
    for (const m of [merge(phone, web), merge(web, phone)]) {
      assert.deepEqual(m.habitNotes, { gym: '40 кг', read: '20 страниц' });
      assert.deepEqual(m.factors, ['f:sport']);
      assert.equal(m.mood, '🙂');
      assert.equal(m.updatedAt, 200);
    }
  });
  test('стёртое и снятое не возвращается', () => {
    const m = merge(phone, day({ updatedAt: 200, habitNotes: { gym: '' }, factors: [] }));
    assert.deepEqual([m.habitNotes, m.factors], [{ gym: '' }, []]);
  });
  test('своя правка новее чужой', () => {
    assert.equal(merge(phone, day({ updatedAt: 200, habitNotes: { gym: '45 кг' } })).habitNotes?.gym, '45 кг');
  });
  test('добавить нечего — тот же объект: лишней отправки в облако нет', () => {
    const web = day({ updatedAt: 200, habitNotes: { gym: '45 кг' }, factors: [] });
    assert.equal(merge(phone, web), web);
    const plain = day({ updatedAt: 200 });
    assert.equal(merge(day({ updatedAt: 100 }), plain), plain);
  });
});
