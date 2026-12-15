// Шаги и сон из «Здоровья»: расчёт сна и привычки, которые отмечаются сами
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { autoMarks, bedtimeGoal, fmtSleep, sleepGoal, sleepMinutes, stepsGoal, fellAsleepAt, type HealthDay } from '../src/health/healthCore.ts';
import en from '../src/i18n/en/index.ts';
import kk from '../src/i18n/kk/index.ts';
import es from '../src/i18n/es/index.ts';
import './tsResolve.ts';
import type { Habit } from '../src/types.ts';

const { HABIT_LIBRARY } = await import('../src/habits/library.ts');

const iso = (y: number, m: number, d: number, h: number, min = 0) => new Date(y, m - 1, d, h, min).toISOString();
const habit = (name: string, extra: Partial<Habit> = {}): Habit => ({ id: name, name, color: '#000', ...extra }) as Habit;
const prev = (ymd: string) => {
  const [y, m, d] = ymd.split('-').map(Number);
  const x = new Date(y, m - 1, d - 1);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
};

test('сон: iPhone и часы пишут одну ночь — не считаем дважды', () => {
  const s = [
    { startDate: iso(2026, 11, 18, 23, 0), endDate: iso(2026, 11, 19, 7, 0), sleepState: 'asleep' },
    { startDate: iso(2026, 11, 19, 1, 0), endDate: iso(2026, 11, 19, 7, 30), sleepState: 'deep' },
    { startDate: iso(2026, 11, 19, 3, 0), endDate: iso(2026, 11, 19, 3, 20), sleepState: 'awake' },
  ];
  assert.equal(sleepMinutes(s, '2026-11-19'), 8 * 60 + 30);
  assert.equal(new Date(fellAsleepAt(s, '2026-11-19')!).getHours(), 23);
  // дневной сон позавчера и сон следующей ночи в окно не попадают
  assert.equal(sleepMinutes(s, '2026-11-18'), 0);
});

test('сон: стадии Health Connect, без сна — время в кровати', () => {
  const stages = [
    { startDate: iso(2026, 11, 18, 23, 30), endDate: iso(2026, 11, 19, 2, 0), stage: 'light' },
    { startDate: iso(2026, 11, 19, 2, 0), endDate: iso(2026, 11, 19, 2, 30), stage: 'awake' },
    { startDate: iso(2026, 11, 19, 2, 30), endDate: iso(2026, 11, 19, 6, 30), stage: 'rem' },
  ];
  assert.equal(sleepMinutes([{ startDate: iso(2026, 11, 18, 23, 30), endDate: iso(2026, 11, 19, 6, 30), stages }], '2026-11-19'), 6 * 60 + 30);
  assert.equal(sleepMinutes([{ startDate: iso(2026, 11, 18, 23, 0), endDate: iso(2026, 11, 19, 6, 0), sleepState: 'inBed' }], '2026-11-19'), 7 * 60);
});

test('какие привычки отмечаются сами', () => {
  assert.equal(stepsGoal(habit('10 000 шагов')), 10000);
  assert.equal(stepsGoal(habit('8к шагов в день')), 8000);
  assert.equal(stepsGoal(habit('Шаги')), 10000);
  assert.equal(stepsGoal(habit('Пробежка')), null);
  assert.equal(sleepGoal(habit('Сон 7,5 часов')), 450);
  assert.equal(sleepGoal(habit('Высыпаться')), 420);
  assert.equal(sleepGoal(habit('Без экранов перед сном')), null);
  assert.equal(sleepGoal(habit('Лечь спать до 23:00')), null);
  assert.equal(bedtimeGoal(habit('Лечь спать до 23:00')), 23 * 60);
  // английское название из библиотеки: «by 11 pm» читалось бы как 11 утра
  assert.equal(bedtimeGoal(habit(en['Лечь спать до 23:00'])), 23 * 60);
  assert.equal(bedtimeGoal(habit('Отбой до 0:30')), 24 * 60 + 30);
  assert.equal(bedtimeGoal(habit('Лечь спать пораньше')), null);
});

test('отметки: шаги в день шагов, сон — в день пробуждения, «лечь до» — вечером накануне', () => {
  const hs = [habit('10 000 шагов'), habit('Сон 8 часов'), habit('Лечь спать до 23:00'), habit('Читать')];
  const data: HealthDay = {
    steps: { '2026-11-18': 12000, '2026-11-19': 4000 },
    sleep: { '2026-11-19': 8 * 60 + 5 },
    asleepAt: { '2026-11-19': new Date(2026, 10, 18, 22, 50).getTime() },
  };
  const marks = autoMarks(hs, data, '2026-11-19', prev).map(([h, d]) => `${h.name}@${d}`);
  assert.deepEqual(marks.sort(), ['10 000 шагов@2026-11-18', 'Лечь спать до 23:00@2026-11-18', 'Сон 8 часов@2026-11-19']);
  // уснул в 23:40 — «до 23:00» не отмечается
  const late = autoMarks(hs, { ...data, asleepAt: { '2026-11-19': new Date(2026, 10, 18, 23, 40).getTime() } }, '2026-11-19', prev);
  assert.ok(!late.some(([h]) => h.name.startsWith('Лечь')));
  assert.equal(fmtSleep(445), '7 ч 25 мин');
});

test('казахские названия: шаги', () => {
  const steps: [string, number | null][] = [
    ['10 000 қадам', 10000],
    ['Күніне 8000 қадам жүру', 8000],
    ['Қадам саны: 12.500', 12500],
    ['10 мың қадам', 10000],
    ['Күніне кемінде 7500 қадам', 7500],
    ['6000-8000 қадам жүру', 6000],
    ['8-10 мың қадам', 8000],
    ['Он мың қадам', 10000],
    ['10 мын кадам журу', 10000],
    ['8к қадам', 8000],
    ['30 күн бойы 8000 қадам', 8000],
    ['👣 Қадамдар', 10000],
    ['Күнделікті қадам', 10000],
    ['Мақсатқа бір қадам', null],
    ['Күн сайын мақсатқа бір қадам', null],
    ['Күнделікті қадам жасау', null],
    ['Серуен', null],
  ];
  for (const [name, want] of steps) assert.equal(stepsGoal(habit(name)), want, name);
});

test('казахские названия: лечь до … и сколько спать не путаются', () => {
  // [название, лечь до (мин), спать (мин)]
  const list: [string, number | null, number | null][] = [
    ['23:00-ге дейін ұйықтау', 23 * 60, null],
    ['23.30-ға дейін ұйықтау', 23 * 60 + 30, null],
    ['Ұйықтау 22:30-ға дейін', 22 * 60 + 30, null],
    ['Сағат 23-ке дейін ұйқыға жату', 23 * 60, null],
    ['Сағат 23-тен кешіктірмей жату', 23 * 60, null],
    ['23:00-ден кеш жатпау', 23 * 60, null],
    ['Түнгі он бір жарымға дейін ұйықтау', 23 * 60 + 30, null],
    ['Түн ортасына дейін ұйықтау', 24 * 60, null],
    ['23:00-ге дейин уйыктау', 23 * 60, null],
    ['Кешкі сағат 11-де жату', 23 * 60, null],
    ['Кешкі 10:30-ға дейін төсекке жату', 22 * 60 + 30, null],
    ['Түнгі 12-ге дейін ұйықтау', 24 * 60, null],
    ['Отбой кешкі 10:30-да', 22 * 60 + 30, null],
    ['00:30-ға дейін ұйықтау', 24 * 60 + 30, null],
    ['8 сағат ұйқы', null, 480],
    ['Күніне 7,5 сағат ұйықтау', null, 450],
    ['Ұйқы 7 сағат 30 минут', null, 450],
    ['8 сағаттан кем ұйықтамау', null, 480],
    ['Түнде 8 сағат ұйықтау', null, 480],
    ['7 жарым сағат ұйықтау', null, 450],
    ['7–8 сағат ұйықтау', null, 420],
    ['30 күн бойы 8 сағат ұйықтау', null, 480],
    ['Ұйқыны қандыру', null, 420],
    ['Жақсы ұйықтау', null, 420],
    ['😴 Ұйқы', null, 420],
  ];
  for (const [name, bed, sleep] of list) {
    assert.equal(bedtimeGoal(habit(name)), bed, name);
    assert.equal(sleepGoal(habit(name)), sleep, name);
  }
});

test('казахские названия: похожее, но не про свой ночной сон — не отмечается', () => {
  for (const name of [
    'Ұйықтар алдында экранға қарамау',
    'Ұйқы алдында 22:00-де кітап оқу',
    'Ұйықтамас бұрын 22:00-де кітап оқу',
    'Жатар алдында телефон ұстамау',
    'Ұйқыдан 3 сағат бұрын тамақ ішпеу',
    'Ұйықтардан 3 сағат бұрын тамақтанбау',
    'Ұйқыға 3 сағат қалғанда тамақ ішпеу',
    'Ұйқыдан кейін су ішу',
    'Баланы 21:00-ге дейін ұйықтату',
    'Күндіз ұйықтамау',
    'Күндіз 3 сағат ұйықтау',
    '8 сағаттан артық ұйықтамау',
    'Жақсы ұйықтау үшін серуендеу',
    'Ұйқы күнделігі',
    'Ерте ұйықтау',
    'Ерте жату',
    '7:00-ге дейін ұйықтау',
    'Сағат 8-ге дейін ұйықтау',
    '7:00-де ояну',
    'Жаттығу 21:00',
    '21:00-де жаттығу',
    '22:00-де жатып кітап оқу',
    'Тамақтан кейін 1000 қадам',
    'Кешке 3000 қадам жүру',
    'Әр сағат сайын 1500 қадам',
    'Аптасына 70 000 қадам',
    '+2000 қадам',
    '10 000 қадамнан аспау',
    'Жаңа 2026 жылға қадам',
    '10 000 қадам жүріп, 2 литр су ішу',
    '8 сағат ұйқы + 10 000 қадам',
    '22:00-де ұйқыға дайындалу',
    'Ұйқыға шейін 22:00-де кітап оқу',
    'Бала 21:00-де ұйықтауы керек',
    'Бөбектің ұйқысы 10 сағат',
    '21:00-де телефонды өшіріп, 23:00-де ұйықтау',
    '23:00-ден 7:00-ге дейін ұйықтау',
    '23:00-ден кейін ұйықтау',
    '4:00-ге дейін ұйықтау',
    '01.12-ден бастап ерте ұйықтау',
    'Еденде 22:00-де 10 минут жату',
    'Ұйқы 8 сағаттан аспау',
    'Ұйқыны 7 сағатқа азайту',
    'Түсте 3 сағат ұйықтау',
    'Жұмыстан кейін 3 сағат ұйықтау',
    'Ұйқым қанша болды?',
    'Жақсы ұйқы туралы кітап оқу',
    'Түскі сон',
    'Тамақтан сон серуендеу',
    'Ұшагымды жинау',
  ]) {
    assert.deepEqual([stepsGoal(habit(name)), bedtimeGoal(habit(name)), sleepGoal(habit(name))], [null, null, null], name);
  }
});

test('библиотека привычек: на всех языках отмечаются одни и те же', () => {
  const goals = (name: string) => [stepsGoal(habit(name)), bedtimeGoal(habit(name)), sleepGoal(habit(name))];
  const auto: string[] = [];
  for (const { name } of HABIT_LIBRARY) {
    const ru = goals(name);
    assert.ok(en[name] && kk[name] && es[name], name);
    assert.deepEqual(goals(en[name]), ru, en[name]);
    assert.deepEqual(goals(kk[name]), ru, kk[name]);
    assert.deepEqual(goals(es[name]), ru, es[name]);
    if (ru.some((x) => x != null)) auto.push(name);
  }
  assert.deepEqual(auto, ['Лечь спать до 23:00', '10 000 шагов']);
});

test('примеры из подсказки «Здоровья» на казахском отмечаются сами', () => {
  const hint = Object.entries(kk).find(([k]) => k.startsWith('Шаги и сон читаются из {name}'))![1];
  const names = [...hint.matchAll(/«([^»]+)»/g)].map((m) => m[1]);
  const hs = names.map((n) => habit(n));
  assert.equal(hs.length, 3);
  const data: HealthDay = {
    steps: { '2026-11-19': 12000 },
    sleep: { '2026-11-19': 8 * 60 + 5 },
    asleepAt: { '2026-11-19': new Date(2026, 10, 18, 22, 50).getTime() },
  };
  assert.deepEqual(autoMarks(hs, data, '2026-11-19', prev).map(([h]) => h.name).sort(), [...names].sort());
  const bad: HealthDay = { steps: { '2026-11-19': 9000 }, sleep: { '2026-11-19': 7 * 60 }, asleepAt: { '2026-11-19': new Date(2026, 10, 18, 23, 40).getTime() } };
  assert.deepEqual(autoMarks(hs, bad, '2026-11-19', prev), []);
});

test('примеры из подсказки «Здоровья» на испанском отмечаются сами', () => {
  const hint = Object.entries(es).find(([k]) => k.startsWith('Шаги и сон читаются из {name}'))![1];
  const names = [...hint.matchAll(/“([^”]+)”/g)].map((m) => m[1]);
  const hs = names.map((n) => habit(n));
  assert.equal(hs.length, 3);
  const data: HealthDay = {
    steps: { '2026-11-19': 12000 },
    sleep: { '2026-11-19': 8 * 60 + 5 },
    asleepAt: { '2026-11-19': new Date(2026, 10, 18, 22, 50).getTime() },
  };
  assert.deepEqual(autoMarks(hs, data, '2026-11-19', prev).map(([h]) => h.name).sort(), [...names].sort());
});

test('испанские названия: шаги, сон и «лечь до…»', () => {
  const list: [string, number | null, number | null, number | null][] = [
    ['10 000 pasos', 10000, null, null],
    ['8k pasos al día', 8000, null, null],
    ['Dormir 8 horas', null, null, 480],
    ['Dormir bien', null, null, 420],
    ['Dormir antes de las 23:00', null, 23 * 60, null],
    ['Acostarse a las 23:30', null, 23 * 60 + 30, null],
    ['Leer antes de dormir', null, null, null],
    ['Pasear al perro', null, null, null],
  ];
  for (const [name, steps, bed, sleep] of list) assert.deepEqual([stepsGoal(habit(name)), bedtimeGoal(habit(name)), sleepGoal(habit(name))], [steps, bed, sleep], name);
});

test('русские и английские названия — по прежним правилам, украинское «і» им не мешает', () => {
  const list: [string, number | null, number | null, number | null][] = [
    ['8к шагов в день', 8000, null, null],
    ['500 шагов', 500, null, null],
    ['10,000 steps', 10000, null, null],
    ['Сон 8 часов', null, null, 480],
    ['Sleep 8 hours', null, null, 480],
    ['Отбой в 23:15', null, 23 * 60 + 15, null],
    ['Asleep by 23', null, 23 * 60, 420],
    ['Сон 8 годин і спокій', null, null, 480],
  ];
  for (const [name, steps, bed, sleep] of list) assert.deepEqual([stepsGoal(habit(name)), bedtimeGoal(habit(name)), sleepGoal(habit(name))], [steps, bed, sleep], name);
});

test('очень длинное название не подвешивает приложение', () => {
  for (const part of ['жат', 'ұйқы ', '1', '1.', '1 000 ', '8 сағат ', '23:00-ге ', 'күн сайын ']) {
    const h = habit('ұйқы ' + part.repeat(5000).slice(0, 5000));
    const t0 = performance.now();
    stepsGoal(h);
    bedtimeGoal(h);
    sleepGoal(h);
    assert.ok(performance.now() - t0 < 500, part);
  }
});
