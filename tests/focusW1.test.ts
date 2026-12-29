// Волна 1, фокус: «Куда ушло время», оценка дня, расписание фокуса, фазы дыхания
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/srcHooks.ts';

const m = await import('../src/focus/focusStats.ts');
const MIN = 60_000;
const at = (day: string, h = 10) => new Date(`${day}T${String(h).padStart(2, '0')}:00:00`).getTime();
let n = 0;
const sess = (day: string, minutes: number, extra: Record<string, unknown> = {}) => ({ id: `s${n++}`, start: at(day), minutes, kind: 'pomo' as const, ...extra });
const TODAY = '2026-12-09';

describe('куда ушло время', () => {
  const lists = [
    { id: 'work', name: 'Работа', color: '#f97316', emoji: '💼' },
    { id: 'home', name: 'Дом', color: '#22c55e' },
  ];
  const tasks = [
    { id: 't1', listId: 'work' },
    { id: 't2', listId: 'home' },
  ];

  test('задача — её список, без задачи — метка, иначе «Без метки»', () => {
    const r = m.timeReport(
      [sess(TODAY, 50, { taskId: 't1' }), sess(TODAY, 30, { taskId: 't2' }), sess(TODAY, 20, { label: 'Чтение' }), sess(TODAY, 10)],
      tasks,
      lists,
      TODAY,
      'week',
    );
    assert.equal(r.total, 110);
    assert.deepEqual(r.slices.map((s) => [s.name, s.minutes]), [['💼 Работа', 50], ['Дом', 30], ['Чтение', 20], ['Без метки', 10]]);
    assert.equal(r.slices[0].color, '#f97316');
    assert.equal(r.slices[3].none, true);
    assert.ok(Math.abs(r.slices.reduce((a, s) => a + s.share, 0) - 1) < 1e-9);
  });

  test('метка с названием списка складывается со списком', () => {
    const r = m.timeReport([sess(TODAY, 40, { taskId: 't1' }), sess(TODAY, 20, { label: 'работа' })], tasks, lists, TODAY, 'week');
    assert.equal(r.slices.length, 1);
    assert.equal(r.slices[0].minutes, 60);
  });

  test('неделя — 7 дней включая сегодня, месяц — 30; будущее и чужие дни не считаются', () => {
    const s = [sess('2026-12-03', 10), sess('2026-12-02', 20), sess('2026-11-10', 30), sess('2026-11-09', 40), sess('2026-12-10', 99)];
    assert.equal(m.timeReport(s, [], [], TODAY, 'week').total, 10);
    assert.equal(m.timeReport(s, [], [], TODAY, 'month').total, 60);
  });

  test('сорвавшиеся сессии тоже считаются; удалённая задача — как без задачи; пусто', () => {
    const r = m.timeReport([sess(TODAY, 15, { broken: true, label: 'Спорт' }), sess(TODAY, 5, { taskId: 'gone' })], tasks, lists, TODAY, 'week');
    assert.deepEqual(r.slices.map((s) => s.name), ['Спорт', 'Без метки']);
    assert.deepEqual(m.timeReport([], tasks, lists, TODAY, 'week'), { total: 0, slices: [] });
  });

  test('длинный хвост сворачивается в «Другое»', () => {
    const s = Array.from({ length: 10 }, (_, i) => sess(TODAY, 100 - i, { label: `м${i}` }));
    const r = m.timeReport(s, [], [], TODAY, 'week', 4);
    assert.equal(r.slices.length, 4);
    assert.equal(r.slices[3].key, 'rest');
    assert.equal(r.slices.reduce((a, x) => a + x.minutes, 0), r.total);
  });

  test('свои метки: последние первыми, без готовых и повторов', () => {
    const s = [sess('2026-12-01', 10, { label: 'Блог' }), sess('2026-12-05', 10, { label: 'Шахматы' }), sess('2026-12-06', 10, { label: 'Работа' }), sess('2026-12-07', 10, { label: 'блог' })];
    assert.deepEqual(m.recentLabels(s), ['блог', 'Шахматы']);
    assert.equal(m.cleanLabel('  а   б  '), 'а б');
  });
});

describe('оценка фокуса', () => {
  test('0 минут — 0', () => {
    assert.equal(m.focusScore([], TODAY, 60), 0);
    assert.equal(m.focusScore([sess('2026-12-08', 90)], TODAY, 60), 0);
  });

  test('цель выполнена одной сессией — 85 + 3; цели нет — норма 120 минут', () => {
    assert.equal(m.focusScore([sess(TODAY, 60)], TODAY, 60), 88);
    assert.equal(m.focusScore([sess(TODAY, 60)], TODAY, undefined), 43 + 3);
    assert.equal(m.focusScore([sess(TODAY, 60)], TODAY, 0), 46);
  });

  test('больше цели не растёт сверх бонуса и не выходит за 100', () => {
    const many = Array.from({ length: 12 }, () => sess(TODAY, 50));
    assert.equal(m.focusScore(many, TODAY, 60), 100);
    assert.equal(m.focusScore([sess(TODAY, 600)], TODAY, 60), 88);
  });

  test('сорванные: половина минут и штраф; короткие сессии бонуса не дают', () => {
    const good = m.focusScore([sess(TODAY, 30), sess(TODAY, 30)], TODAY, 60);
    const bad = m.focusScore([sess(TODAY, 30), sess(TODAY, 30, { broken: true })], TODAY, 60);
    assert.ok(bad < good);
    assert.deepEqual(m.scoreOfDay([sess(TODAY, 30), sess(TODAY, 30, { broken: true })], TODAY, 60), { score: 64, minutes: 60, done: 1, broken: 1 });
    assert.equal(m.focusScore([sess(TODAY, 3)], TODAY, 60), Math.round(85 * (3 / 60)));
    assert.equal(m.focusScore([sess(TODAY, 1, { broken: true })], TODAY, 60), 0);
  });

  test('история за 14 дней: последний — сегодня', () => {
    const h = m.scoreHistory([sess(TODAY, 60), sess('2026-11-26', 60)], TODAY, 60, 14);
    assert.equal(h.length, 14);
    assert.equal(h[13].day, TODAY);
    assert.equal(h[13].score, 88);
    assert.equal(h[0].day, '2026-11-26');
    assert.equal(h[0].score, 88);
    assert.equal(h[5].score, 0);
  });

  test('история за год: средняя по дням с фокусом, пустые месяцы — 0', () => {
    const list = [sess(TODAY, 60), sess('2026-12-01', 30), sess('2026-10-05', 60), sess('2025-12-31', 60), sess('2026-01-01', 60)];
    const y = m.scoreMonths(list, TODAY, 60);
    assert.equal(y.length, 12);
    assert.deepEqual([y[0].month, y[0].days, y[0].score], ['2026-01', 1, 88]);
    assert.deepEqual([y[11].month, y[11].days, y[11].score], ['2026-12', 2, Math.round((88 + m.focusScore([sess('2026-12-01', 30)], '2026-12-01', 60)) / 2)]);
    assert.deepEqual([y[10].days, y[10].score], [0, 0]);
    assert.equal(y[9].days, 1);
    assert.equal(m.meanScore([{ score: 80, minutes: 5 }, { score: 0, minutes: 0 }, { score: 60, minutes: 9 }]), 70);
    assert.equal(m.meanScore([{ score: 0, minutes: 0 }]), null);
  });

  test('сессии в календаре: по времени дня, через полночь — двумя частями', () => {
    const late = { ...sess('2026-12-08', 90), start: at('2026-12-08', 23), id: 'late' };
    const noon = { ...sess(TODAY, 25), start: at(TODAY, 12), id: 'noon', label: 'Работа' };
    assert.deepEqual(m.focusPieces([noon, late, { ...noon, id: 'x', minutes: 0.4 }], TODAY).map((p: { id: string; start: number; end: number }) => [p.id, p.start, p.end]), [['late', 0, 30], ['noon', 720, 745]]);
    assert.deepEqual(m.focusPieces([noon, late], '2026-12-08').map((p: { start: number; end: number }) => [p.start, p.end]), [[1380, 1440]]);
    assert.deepEqual(m.focusPieces([noon, late], '2026-12-10'), []);
  });
});

describe('расписание фокуса', () => {
  // 2026-12-09 — среда
  const weekdays = { id: 'a', days: [1, 2, 3, 4, 5], time: '09:00', minutes: 50 };
  const from = at(TODAY, 8);

  test('будни в 09:00: на ближайшие дни, без выходных', () => {
    const r = m.planFocusSlots([weekdays], from, from + 8 * 86_400_000);
    assert.deepEqual(r.map((x) => x.day), ['2026-12-09', '2026-12-10', '2026-12-11', '2026-12-14', '2026-12-15', '2026-12-16']);
    assert.ok(r.every((x) => x.minutes === 50 && x.slotId === 'a'));
  });

  test('прошлое не планируем: сегодняшнее 09:00 уже прошло', () => {
    const r = m.planFocusSlots([weekdays], at(TODAY, 9) + MIN, at(TODAY, 9) + 3 * 86_400_000);
    assert.equal(r[0].day, '2026-12-10');
    assert.ok(r.every((x) => x.at >= at(TODAY, 9) + MIN));
  });

  test('несколько записей, выключенные и пустые пропускаются, не больше пяти', () => {
    const slots = [
      weekdays,
      { id: 'b', days: [6, 0], time: '11:30', minutes: 25 },
      { id: 'c', days: [3], time: '18:00', minutes: 25, on: false },
      { id: 'd', days: [], time: '10:00', minutes: 25 },
      { id: 'e', days: [3], time: 'xx', minutes: 25 },
    ];
    const r = m.planFocusSlots(slots, from, from + 4 * 86_400_000);
    assert.deepEqual(r.map((x) => x.slotId), ['a', 'a', 'a', 'b']);
    assert.equal(m.planFocusSlots([], from, from + 86_400_000).length, 0);
    assert.equal(m.planFocusSlots(undefined, from, from + 86_400_000).length, 0);
  });

  test('горизонт — две недели', () => {
    const daily = { id: 'x', days: [0, 1, 2, 3, 4, 5, 6], time: '07:00', minutes: 10 };
    assert.equal(m.planFocusSlots([daily], from, from + 60 * 86_400_000).length, 14);
  });

  test('подпись дней', () => {
    const names = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
    assert.equal(m.daysLabel([1, 2, 3, 4, 5], names, 'каждый день', 'по будням'), 'по будням');
    assert.equal(m.daysLabel([0, 1, 2, 3, 4, 5, 6], names, 'каждый день', 'по будням'), 'каждый день');
    assert.equal(m.daysLabel([0, 6], names, 'x', 'y'), 'Сб, Вс');
  });
});

describe('дыхание', () => {
  test('таблицы шагов: квадрат 4-4-4-4 и 4-7-8', () => {
    assert.deepEqual(m.BREATH_PATTERNS.box.map((s) => [s.phase, s.sec]), [['in', 4], ['hold', 4], ['out', 4], ['hold', 4]]);
    assert.deepEqual(m.BREATH_PATTERNS['478'].map((s) => [s.phase, s.sec]), [['in', 4], ['hold', 7], ['out', 8]]);
    assert.equal(m.breathCycleSec('box'), 16);
    assert.equal(m.breathCycleSec('478'), 19);
  });

  test('квадрат: фазы, размер круга и отсчёт по секундам', () => {
    const at = (s: number) => m.breathAt('box', s);
    assert.deepEqual([at(0).phase, at(0).left, at(0).size], ['in', 4, 0]);
    assert.equal(at(2).size, 0.5);
    assert.deepEqual([at(4).phase, at(4).size], ['hold', 1]);
    assert.deepEqual([at(8).phase, at(8).size], ['out', 1]);
    assert.equal(at(10).size, 0.5);
    assert.deepEqual([at(12).phase, at(12).size], ['hold', 0]);
    assert.equal(at(16).phase, 'in');
    assert.equal(at(16).step, 4);
    assert.equal(at(3.2).left, 1);
  });

  test('4-7-8: выдох сжимает круг, шаги нумеруются подряд', () => {
    const at = (s: number) => m.breathAt('478', s);
    assert.equal(at(4).phase, 'hold');
    assert.equal(at(11).phase, 'out');
    assert.equal(at(15).size, 0.5);
    assert.equal(at(19).phase, 'in');
    assert.equal(at(19).step, 3);
  });

  test('минута: на 60-й секунде — готово', () => {
    assert.equal(m.breathAt('box', 59.9).done, false);
    assert.equal(m.breathAt('box', 60).done, true);
    assert.equal(m.breathAt('478', 75).done, true);
  });
});
