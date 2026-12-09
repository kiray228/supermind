/** Привычки «бросить», сила привычки и проценты по месяцам (волна 1: H1, H2, H3) */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/srcHooks.ts';

const hm = await import('../src/habits/model.ts');
const q = await import('../src/habits/quit.ts');
const st = await import('../src/habits/stats.ts');
const lib = await import('../src/habits/library.ts');
const { addDaysYmd } = await import('../src/utils/mapTasks.ts');

type Day = { journal: string; tasks: never[]; habits?: string[]; habitCounts?: Record<string, number>; skipped?: string[]; slips?: string[] };
type Days = Record<string, Day>;
const day = (x: Partial<Day> = {}): Day => ({ journal: '', tasks: [], ...x });

const TODAY = '2026-12-09';
const quit = (extra: object = {}) => ({ id: 'q', name: 'Не курить', color: '#ef4444', kind: 'quit' as const, quitFrom: '2026-11-01', ...extra });
const habit = (extra: object = {}) => ({ id: 'h', name: 'Зарядка', color: '#22c55e', createdAt: Date.parse('2026-01-01T12:00:00'), ...extra });
const as = <T>(x: unknown) => x as T;

describe('«бросить»: дни без, рекорд, вехи', () => {
  test('дни без — от quitFrom до сегодня', () => {
    const s = q.quitStats({} as never, quit() as never, TODAY);
    assert.equal(s.days, 38);
    assert.equal(s.record, 38);
    assert.equal(s.slips, 0);
    assert.equal(s.lastSlip, undefined);
  });

  test('начали сегодня — 0, вчера — 1', () => {
    assert.equal(q.quitStats({} as never, quit({ quitFrom: TODAY }) as never, TODAY).days, 0);
    assert.equal(q.quitStats({} as never, quit({ quitFrom: '2026-12-08' }) as never, TODAY).days, 1);
  });

  test('без quitFrom считаем с дня создания', () => {
    const h = quit({ quitFrom: undefined, createdAt: Date.parse('2026-12-01T12:00:00') });
    assert.equal(q.quitStats({} as never, h as never, TODAY).days, 8);
  });

  test('срыв в прошлом обнуляет счётчик, рекорд остаётся', () => {
    const days: Days = { '2026-11-20': day({ slips: ['q'] }) };
    const s = q.quitStats(days as never, quit() as never, TODAY);
    // 1 ноября — 20 ноября: 19 дней; потом с 21 ноября по 9 декабря: 18 дней
    assert.equal(s.record, 19);
    assert.equal(s.days, 18);
    assert.equal(s.slips, 1);
    assert.equal(s.lastSlip, '2026-11-20');
    assert.equal(s.cleanTotal, 19 + 18);
  });

  test('срыв сегодня и вчера — счётчик 0', () => {
    const t = q.quitStats({ [TODAY]: day({ slips: ['q'] }) } as never, quit() as never, TODAY);
    assert.equal(t.days, 0);
    assert.equal(t.record, 38);
    const y = q.quitStats({ '2026-12-08': day({ slips: ['q'] }) } as never, quit() as never, TODAY);
    assert.equal(y.days, 0);
  });

  test('срыв чужой привычки и срыв до начала не считаются', () => {
    const days: Days = { '2026-11-20': day({ slips: ['other'] }), '2026-10-15': day({ slips: ['q'] }) };
    const s = q.quitStats(days as never, quit() as never, TODAY);
    assert.equal(s.slips, 0);
    assert.equal(s.days, 38);
  });

  test('quitFrom в прошлом: «не курю с 1 ноября»', () => {
    const s = q.quitStats({} as never, quit({ quitFrom: '2026-11-01' }) as never, '2026-11-13');
    assert.equal(s.days, 12);
    assert.deepEqual(s.next, { at: 14, left: 2 });
  });

  test('вехи: 1, 3, 7, 14, 30, 60, 90, 180, 365 и дальше по годам', () => {
    assert.deepEqual(q.nextMilestone(0), { at: 1, left: 1 });
    assert.deepEqual(q.nextMilestone(12), { at: 14, left: 2 });
    assert.deepEqual(q.nextMilestone(14), { at: 30, left: 16 });
    assert.deepEqual(q.nextMilestone(12 + 6), { at: 30, left: 12 });
    assert.deepEqual(q.nextMilestone(364), { at: 365, left: 1 });
    assert.deepEqual(q.nextMilestone(365), { at: 730, left: 365 });
  });

  test('сэкономлено — только если задано «сколько тратили»; срыв-день не экономит', () => {
    assert.equal(q.quitStats({} as never, quit() as never, TODAY).saved, undefined);
    const days: Days = { '2026-11-20': day({ slips: ['q'] }) };
    assert.equal(q.quitStats(days as never, quit({ quitCost: 1500 }) as never, TODAY).saved, 1500 * 37);
  });

  test('срыв: отметить и снять', () => {
    const d = q.withSlip(day(), { id: 'q' }, true);
    assert.deepEqual(d.slips, ['q']);
    assert.equal(q.slipOn(d as never, { id: 'q' }), true);
    const back = q.withSlip(d, { id: 'q' }, false);
    assert.equal(back.slips, undefined);
    assert.equal(q.withSlip(q.withSlip(day(), { id: 'q' }, true), { id: 'q' }, true).slips?.length, 1);
  });

  test('карта дней: до начала, без срыва, срыв, будущее', () => {
    const days: Days = { '2026-12-07': day({ slips: ['q'] }) };
    const cols = q.quitHeat(days as never, quit({ quitFrom: '2026-12-02' }) as never, TODAY, 2);
    const flat = Object.fromEntries(cols.flat().map((c) => [c.ymd, c.state]));
    assert.equal(flat['2026-12-01'], 'before');
    assert.equal(flat['2026-12-02'], 'clean');
    assert.equal(flat['2026-12-07'], 'slip');
    assert.equal(flat[TODAY], 'clean');
    assert.equal(flat['2026-12-10'], 'future');
  });
});

describe('«бросить» не входит в «сделать сегодня»', () => {
  const days: Days = {};
  const list = [habit(), quit(), quit({ id: 'q2', archived: true })] as never[];

  test('activeHabits не отдаёт «бросить», activeQuitHabits — отдаёт', () => {
    assert.deepEqual(hm.activeHabits(list).map((h: { id: string }) => h.id), ['h']);
    assert.deepEqual(hm.activeQuitHabits(list).map((h: { id: string }) => h.id), ['q']);
    assert.deepEqual(hm.allActiveHabits(list).map((h: { id: string }) => h.id), ['h', 'q']);
  });

  test('dueOn для «бросить» — всегда нет', () => {
    assert.equal(hm.dueOn(days as never, quit() as never, TODAY), false);
    assert.equal(hm.dueOn(days as never, habit() as never, TODAY), true);
  });

  test('ручной порядок видит привычки обоих видов', () => {
    const moved = hm.moveHabitOrder(list, 'q', -1);
    assert.ok(moved.length > 0);
  });

  test('cleanHabit: у «бросить» нет частоты, цели, времени и части дня', () => {
    const h = hm.cleanHabit(as({ ...habit(), kind: 'quit', freq: 'weekly', perWeek: 3, target: 4, unit: 'шт', time: '08:00', duration: 10, part: 'morning', times: ['08:00', '09:00'], quitCost: 0 }));
    assert.equal(h.kind, 'quit');
    assert.equal(h.freq, undefined);
    assert.equal(h.target, undefined);
    assert.equal(h.time, undefined);
    assert.equal(h.part, undefined);
    assert.equal(h.times, undefined);
    assert.equal(h.quitCost, undefined);
    assert.equal(h.quitFrom, '2026-01-01');
    assert.equal(hm.cleanHabit(as({ ...habit(), quitFrom: '2026-02-02', quitCost: 700 })).quitFrom, undefined);
  });

  test('cleanHabit: поддержка — только своё время; без него напоминаний нет', () => {
    assert.equal(hm.reminderTimesOf(hm.cleanHabit(quit() as never)).length, 0);
    assert.deepEqual(hm.reminderTimesOf(hm.cleanHabit(quit({ remind: '20:00' }) as never)), ['20:00']);
  });

  test('отметки habits для «бросить» не дают серию', () => {
    const d: Days = { '2026-12-08': day({ habits: ['q'] }) };
    assert.equal(hm.currentStreak(d as never, quit() as never, TODAY).n >= 0, true);
    assert.equal(q.quitStats(d as never, quit() as never, TODAY).days, 38);
  });

  test('withoutHabit убирает и срывы; историю со срывами видно', () => {
    const d = day({ slips: ['q', 'x'] });
    assert.deepEqual(hm.withoutHabit(d, 'q').slips, ['x']);
    assert.equal(hm.withoutHabit(day({ slips: ['q'] }), 'q').slips, undefined);
    assert.equal(hm.historyDays({ a: day({ slips: ['q'] }) } as never, quit() as never), 1);
  });

  test('библиотека: категория «Бросить» с готовыми привычками', () => {
    const presets = lib.HABIT_LIBRARY.filter((p: { cat: string }) => p.cat === 'quit');
    assert.ok(presets.length >= 5);
    assert.ok(lib.HABIT_CATEGORIES.some((c: { id: string }) => c.id === 'quit'));
    const h = lib.habitFromPreset(presets[0]);
    assert.equal(h.kind, 'quit');
    assert.ok(h.quitFrom);
  });
});

describe('сила привычки', () => {
  const run = (from: string, n: number, id = 'h'): Days => {
    const d: Days = {};
    for (let i = 0; i < n; i++) d[addDaysYmd(from, i)] = day({ habits: [id] });
    return d;
  };
  const h = habit();

  test('без отметок — 0; растёт с каждой отметкой', () => {
    assert.equal(st.habitStrength({} as never, h as never, TODAY), 0);
    const s5 = st.habitStrength(run('2026-12-04', 5) as never, h as never, TODAY);
    const s20 = st.habitStrength(run('2026-11-19', 20) as never, h as never, TODAY);
    assert.ok(s5 > 0 && s5 < s20 && s20 < 1, `${s5} ${s20}`);
  });

  test('формула Loop: после одного дня 1 − m', () => {
    const d: Days = { [TODAY]: day({ habits: ['h'] }) };
    const m = st.strengthDecay(1);
    assert.ok(Math.abs(st.habitStrength(d as never, h as never, TODAY) - (1 - m)) < 1e-9);
    assert.ok(Math.abs(m - Math.pow(0.5, 1 / 13)) < 1e-12);
  });

  test('один пропуск после месяца отметок снижает силу плавно, не обнуляет', () => {
    const days = run('2026-10-20', 31); // по 19 ноября включительно
    const before = st.habitStrength(days as never, h as never, '2026-11-19');
    // 20 ноября не отмечено; 21-е (сегодня) ещё не отмечено и силу не меняет
    const after = st.habitStrength(days as never, h as never, '2026-11-21');
    assert.ok(after < before);
    assert.ok(after > before * 0.9, `${before} → ${after}`);
    assert.ok(after > 0.5);
  });

  test('отметки возвращают силу вверх', () => {
    const days = run('2026-10-20', 31);
    const dip = st.habitStrength(days as never, h as never, '2026-11-21');
    for (let i = 21; i <= 25; i++) days[`2026-11-${i}`] = day({ habits: ['h'] });
    assert.ok(st.habitStrength(days as never, h as never, '2026-11-26') > dip);
  });

  test('сегодняшний неотмеченный день силу не меняет', () => {
    const days = run('2026-11-09', 30); // по 8 декабря
    const y = st.habitStrength(days as never, h as never, '2026-12-08');
    assert.equal(st.habitStrength(days as never, h as never, TODAY), y);
  });

  test('заморозка (пропуск, пауза) силу не меняет', () => {
    const base = run('2026-11-01', 30); // по 30 ноября
    const skipped: Days = { ...base, '2026-12-01': day({ skipped: ['h'] }), '2026-12-02': day({ skipped: ['h'] }) };
    const plain = st.habitStrength(base as never, h as never, '2026-11-30');
    assert.equal(st.habitStrength(skipped as never, h as never, '2026-12-02'), plain);
    const paused = habit({ pauses: [{ from: '2026-12-01', to: '2026-12-05' }] });
    assert.equal(st.habitStrength(base as never, paused as never, '2026-12-05'), st.habitStrength(base as never, habit({ pauses: [{ from: '2026-12-01', to: '2026-12-05' }] }) as never, '2026-12-05'));
    assert.equal(st.habitStrength(base as never, paused as never, '2026-12-05'), plain);
  });

  test('«N раз в неделю»: медленнее падает, чем ежедневная', () => {
    const days = run('2026-10-01', 40); // по 9 ноября
    const daily = habit();
    const weekly = habit({ id: 'w', freq: 'weekly', perWeek: 3 });
    const wd: Days = {};
    for (const [k, v] of Object.entries(days)) wd[k] = day({ habits: ['w'] });
    const to = '2026-11-20';
    const dropDaily = st.habitStrength(days as never, daily as never, '2026-11-09') - st.habitStrength(days as never, daily as never, to);
    const dropWeekly = st.habitStrength(wd as never, weekly as never, '2026-11-09') - st.habitStrength(wd as never, weekly as never, to);
    assert.ok(dropWeekly < dropDaily, `${dropWeekly} < ${dropDaily}`);
    assert.ok(st.strengthDecay(3 / 7) > st.strengthDecay(1));
  });

  test('«по дням недели»: шагаем только по запланированным дням', () => {
    // пн, ср, пт; отмечены все три в течение двух недель, потом тишина в воскресенье — ничего не падает
    const wd = habit({ freq: 'weekdays', days: [1, 3, 5] });
    const days: Days = { '2026-11-30': day({ habits: ['h'] }), '2026-12-02': day({ habits: ['h'] }), '2026-12-04': day({ habits: ['h'] }) };
    const fri = st.habitStrength(days as never, wd as never, '2026-12-04');
    assert.equal(st.habitStrength(days as never, wd as never, '2026-12-06'), fri); // сб и вс не по плану
    assert.ok(st.habitStrength(days as never, wd as never, '2026-12-07') === fri); // сегодняшний пн ещё не отмечен
    assert.ok(st.habitStrength(days as never, wd as never, '2026-12-08') < fri); // пн пропущен
  });

  test('счётчик: частичный день даёт часть', () => {
    const c = habit({ target: 4, unit: 'шт' });
    const full: Days = { '2026-12-08': day({ habits: ['h'] }) };
    const half: Days = { '2026-12-08': day({ habitCounts: { h: 2 } }) };
    const a = st.habitStrength(full as never, c as never, TODAY);
    const b = st.habitStrength(half as never, c as never, TODAY);
    assert.ok(b > 0 && b < a);
  });

  test('ряд для графика: длина n, последний — сегодняшняя сила, монотонно растёт при отметках', () => {
    const days = run('2026-09-10', 90);
    const s = st.strengthSeries(days as never, h as never, '2026-12-08', 90);
    assert.equal(s.length, 90);
    assert.equal(s[89], st.habitStrength(days as never, h as never, '2026-12-08'));
    for (let i = 1; i < s.length; i++) assert.ok(s[i] >= s[i - 1] - 1e-12);
    assert.ok(s[89] <= 1);
  });

  test('«бросить» — силы нет', () => {
    assert.equal(st.habitStrength({} as never, quit() as never, TODAY), 0);
  });

  test('память: тот же объект — тот же ряд', () => {
    const days = run('2026-11-01', 20);
    assert.equal(st.strengthSeries(days as never, h as never, TODAY, 30), st.strengthSeries(days as never, h as never, TODAY, 30));
  });
});

describe('проценты по месяцам', () => {
  const h = habit();

  test('12 месяцев, последний — текущий; будущие дни месяца не в счёт', () => {
    const days: Days = {};
    for (let d = '2026-12-01'; d <= '2026-12-08'; d = addDaysYmd(d, 1)) days[d] = day({ habits: ['h'] });
    const m = st.monthlyRates(days as never, h as never, TODAY, 12);
    assert.equal(m.length, 12);
    assert.equal(m[11].ym, '2026-12');
    assert.equal(m[0].ym, '2026-01');
    // 1..8 декабря выполнены, 9-е (сегодня) не отмечено и не считается пропуском
    assert.equal(m[11].expected, 8);
    assert.equal(m[11].rate, 1);
  });

  test('месяц до создания привычки — без данных; пропуски снижают процент', () => {
    const days: Days = {};
    for (let d = '2026-11-01'; d <= '2026-11-30'; d = addDaysYmd(d, 1)) if (d.slice(8) <= '15') days[d] = day({ habits: ['h'] });
    const m = st.monthlyRates(days as never, habit({ createdAt: Date.parse('2026-10-20T12:00:00') }) as never, TODAY, 3);
    assert.equal(m[0].ym, '2026-10');
    assert.equal(m[0].expected, 12); // 20..31 октября, отметок нет
    assert.equal(m[0].rate, 0);
    assert.equal(m[1].rate, 0.5);
    const early = st.monthlyRates(days as never, h as never, '2026-03-05', 12);
    assert.equal(early[0].ym, '2025-04');
    assert.equal(early[0].rate, null);
  });

  test('незапланированные и замороженные дни не в счёт', () => {
    // пн, ср, пт: в ноябре 2026 — по плану 13 дней; выполнили все, кроме двух, один из них — пропуск по причине
    const wd = habit({ freq: 'weekdays', days: [1, 3, 5] });
    const days: Days = {};
    let planned = 0;
    for (let d = '2026-11-01'; d <= '2026-11-30'; d = addDaysYmd(d, 1)) {
      const wdn = new Date(d + 'T12:00:00').getDay();
      if ([1, 3, 5].includes(wdn)) planned++;
    }
    for (let d = '2026-11-01'; d <= '2026-11-30'; d = addDaysYmd(d, 1)) {
      const wdn = new Date(d + 'T12:00:00').getDay();
      if ([1, 3, 5].includes(wdn)) days[d] = day({ habits: ['h'] });
    }
    delete days['2026-11-02'];
    days['2026-11-04'] = day({ skipped: ['h'] });
    delete (days['2026-11-04'] as Day).habits;
    const m = st.monthlyRates(days as never, wd as never, TODAY, 2);
    const nov = m[0];
    assert.equal(nov.ym, '2026-11');
    assert.equal(nov.expected, planned - 1); // пропуск по причине не в счёт
    assert.equal(nov.rate, (planned - 2) / (planned - 1)); // 2 ноября не сделано
  });

  test('«N раз в неделю»: ожидание пропорционально дням', () => {
    const w = habit({ freq: 'weekly', perWeek: 7 });
    const days: Days = {};
    for (let d = '2026-11-01'; d <= '2026-11-30'; d = addDaysYmd(d, 1)) if (d <= '2026-11-15') days[d] = day({ habits: ['h'] });
    const nov = st.monthlyRates(days as never, w as never, TODAY, 2)[0];
    assert.equal(nov.expected, 30);
    assert.equal(nov.rate, 0.5);
  });

  test('«бросить»: доля дней без срыва', () => {
    const days: Days = { '2026-11-10': day({ slips: ['q'] }), '2026-11-11': day({ slips: ['q'] }) };
    const m = st.monthlyRates(days as never, quit({ quitFrom: '2026-11-11' }) as never, TODAY, 3);
    assert.equal(m[0].rate, null); // октябрь — до начала
    // с 11 ноября: срыв 11-го; 20 дней, один срыв
    assert.equal(m[1].expected, 20);
    assert.equal(m[1].done, 19);
    assert.equal(m[2].expected, 9);
    assert.equal(m[2].rate, 1);
  });
});

describe('отметка дня на карте', () => {
  test('canMarkDay: будущее нельзя, «бросить» — и до начала нельзя', () => {
    const qa = q;
    assert.equal(qa.canMarkDay(habit() as never, '2026-12-10', TODAY), false);
    assert.equal(qa.canMarkDay(habit() as never, '2026-05-01', TODAY), true);
    assert.equal(qa.canMarkDay(quit() as never, '2026-10-31', TODAY), false);
    assert.equal(qa.canMarkDay(quit() as never, '2026-11-01', TODAY), true);
    const d = qa.toggleHeatDay(day(), quit() as never, '2026-11-05');
    assert.deepEqual(d.slips, ['q']);
    assert.equal(qa.toggleHeatDay(d, quit() as never, '2026-11-05').slips, undefined);
    assert.deepEqual(qa.toggleHeatDay(day(), habit() as never, '2026-11-05').habits, ['h']);
  });
});
