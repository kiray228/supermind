/** «Когда»: правила даты, времени, повтора и напоминаний; черновик окна; быстрые варианты; занятость дней */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/appHooks.ts';

const w = await import('../src/tasks/when.ts');
const { occurrences, repeatLabel, reminderFires, snapToRule } = await import('../src/tasks/model.ts');
const { addDaysYmd, fromYmd } = await import('../src/utils/mapTasks.ts');
type Task = import('../src/tasks/model.ts').TaskItem;
type Draft = import('../src/tasks/when.ts').WhenDraft;

const TODAY = '2026-11-25'; // среда
const TOMORROW = '2026-11-26';
const REM = { timed: [0], allDay: [540] };
/** сейчас — 09:05 */
const ctx = { today: TODAY, now: 545, ...REM };
const at = (hm: string, today = TODAY) => ({ ...ctx, today, now: +hm.slice(0, 2) * 60 + +hm.slice(3) });
const empty: Draft = { reminders: [] };
let seq = 0;
const mk = (p: Partial<Task> = {}): Task => ({
  id: 't' + ++seq, title: 'Дело', listId: 'inbox', done: false, createdAt: 1, updatedAt: 1, priority: 0, tags: [],
  checklist: [], order: 0, reminders: [], date: TODAY, ...p,
});

describe('normalizeWhen', () => {
  test('без даты нет времени, длительности, повтора, напоминаний и будильника; остальное на месте', () => {
    const x = w.normalizeWhen({ title: 'Дело', time: '09:30', duration: 30, repeat: { freq: 'daily' as const, interval: 1 }, reminders: [0], alarm: true });
    assert.deepEqual(x, { title: 'Дело', reminders: [] });
  });

  test('неверная дата — это «без даты», время — «весь день»; ничего не падает', () => {
    for (const date of ['', '2026-02-29', '2026-13-01', '2026-00-10', 'завтра', '2026-04-31']) assert.deepEqual(w.normalizeWhen({ date, time: '10:00' }), {}, date);
    assert.equal(w.cleanDate('2028-02-29'), '2028-02-29');
    assert.equal(w.cleanDate('2026-1-5'), '2026-01-05');
    assert.deepEqual(w.normalizeWhen({ date: TODAY, time: '24:10', duration: 60 }), { date: TODAY });
    assert.equal(w.normalizeWhen({ date: TODAY, time: '9:05' }).time, '09:05');
    assert.equal(w.cleanTime('00:00'), '00:00');
    assert.equal(w.cleanTime('23:59:30'), '23:59');
  });

  test('без времени нет длительности, без напоминаний — будильника; исходный объект не меняется', () => {
    const src = { date: TODAY, duration: 30, reminders: [] as number[], alarm: true };
    assert.deepEqual(w.normalizeWhen(src), { date: TODAY, reminders: [] });
    assert.equal(src.duration, 30);
    assert.equal(w.normalizeWhen({ date: TODAY, time: '10:00', duration: 5000 }).duration, w.MAX_DURATION);
    for (const duration of [0, -5, NaN]) assert.equal(w.normalizeWhen({ date: TODAY, time: '10:00', duration }).duration, undefined);
  });

  test('весь день ↔ со временем: напоминания по умолчанию, 0 не становится полуночью', () => {
    const timed = { date: TODAY, time: '15:00', reminders: [0] };
    assert.deepEqual(w.normalizeWhen({ date: TODAY, reminders: [0] }, { old: timed, rem: REM }).reminders, [540]);
    assert.deepEqual(w.normalizeWhen({ ...timed, reminders: [540] }, { old: { date: TODAY }, rem: REM }).reminders, [0]);
    // вид не менялся — свои остаются
    assert.deepEqual(w.normalizeWhen({ ...timed, reminders: [-30, 0] }, { old: timed, rem: REM }).reminders, [-30, 0]);
  });

  test('окончание повтора раньше самой задачи подтягивается к ней, пустые поля убираются', () => {
    const r = w.normalizeWhen({ date: TODAY, repeat: { freq: 'weekly' as const, interval: 0, weekdays: [], until: '2026-11-01' } }).repeat;
    assert.deepEqual(r, { freq: 'weekly', interval: 1, until: TODAY });
    assert.deepEqual(w.normalizeWhen({ date: TODAY, repeat: { freq: 'daily' as const, interval: 2, until: '', count: 0.5 } }).repeat, { freq: 'daily', interval: 2, count: 1 });
  });
});

describe('editWhen', () => {
  const old = { date: TODAY, time: '15:00', duration: 30, reminders: [0], alarm: true };
  const edit = (patch: object, from: object = old) => w.editWhen(from, { ...from, ...patch }, patch, REM);

  test('вся задача передана целиком без времени: прежний 0 не считается выбором', () => {
    const r = edit({ time: undefined, reminders: [0] });
    assert.deepEqual([r.time, r.duration, r.reminders, r.alarm], [undefined, undefined, [540], true]);
  });
  test('заданные в правке напоминания остаются, в том числе пустые', () => {
    assert.deepEqual(edit({ time: undefined, reminders: [-900] }).reminders, [-900]);
    const none = edit({ time: undefined, reminders: [] });
    assert.deepEqual([none.reminders, none.alarm], [[], undefined]);
  });
  test('сняли дату и вернули: на весь день с обычным напоминанием, а не с 00:00', () => {
    const off = edit({ date: undefined });
    assert.deepEqual(off, { date: undefined, time: undefined, duration: undefined, reminders: [], repeat: undefined, alarm: undefined });
    assert.deepEqual(edit({ date: TODAY }, off).reminders, [540]);
  });
  test('правка длительности напоминания не трогает', () => {
    assert.deepEqual(edit({ duration: 45 }, { ...old, reminders: [-10] }).reminders, [-10]);
  });
});

test('healWhen: только записи без даты, остальные — тот же объект', () => {
  const ok = mk({ time: '10:00', reminders: [0] });
  assert.equal(w.healWhen(ok), ok);
  const clean = mk({ date: undefined });
  assert.equal(w.healWhen(clean), clean);
  const bad = mk({ date: undefined, time: '09:30', reminders: [0], alarm: true, updatedAt: 77 });
  const x = w.healWhen(bad);
  assert.deepEqual([x.time, x.reminders, x.alarm, x.updatedAt, x.title], [undefined, [], undefined, 77, 'Дело']);
  assert.equal(reminderFires([x, bad], 0, Date.now() + 1e12).length, 0);
});

describe('черновик: дата', () => {
  test('выбор даты ставит напоминание по умолчанию, повторное касание того же дня её снимает', () => {
    const a = w.setDate(empty, TOMORROW, ctx);
    assert.deepEqual(w.draftWhen(a), { date: TOMORROW, time: undefined, duration: undefined, reminders: [540], repeat: undefined, alarm: undefined });
    assert.equal(w.toggleDate(a, TODAY, ctx).date, TODAY);
    assert.equal(w.toggleDate(a, TOMORROW, ctx).date, undefined);
  });

  test('«Без даты» снимает всё, «Вернуть» — возвращает точно как было', () => {
    const full = w.draftOf({ date: TODAY, time: '15:00', duration: 90, reminders: [-15, 0], alarm: true, repeat: { freq: 'weekly', interval: 1, weekdays: [3] } });
    const off = w.clearDate(full);
    assert.deepEqual(w.draftWhen(off), { date: undefined, time: undefined, duration: undefined, reminders: [], repeat: undefined, alarm: undefined });
    assert.deepEqual(w.restoreDate(off), full);
    // второе «Без даты» подряд прежнее не теряет
    assert.equal(w.clearDate(off), off);
    assert.deepEqual(w.restoreDate(w.setDate(off, '', ctx)), full);
    // выбрали новый день — это уже новое, вид «весь день», напоминание обычное
    const on = w.setDate(off, TODAY, ctx);
    assert.deepEqual([on.time, on.reminders, on.prev], [undefined, [540], undefined]);
    assert.equal(w.restoreDate(on), on);
  });

  test('неверная дата ничего не меняет', () => {
    const a = w.setDate(empty, TODAY, ctx);
    assert.equal(w.setDate(a, '2026-02-30', ctx), a);
  });

  test('смена дня не трогает время, длительность и свои напоминания', () => {
    const a = w.setDate(w.draftOf({ date: TODAY, time: '10:00', duration: 45, reminders: [-30] }), '2026-12-31', ctx);
    assert.deepEqual([a.date, a.time, a.duration, a.reminders], ['2026-12-31', '10:00', 45, [-30]]);
  });

  test('снятое не оживает: без даты нельзя поставить напоминание, будильник, длительность', () => {
    assert.equal(w.setReminders(empty, [-900]), empty);
    assert.equal(w.setAlarm(empty, true, ctx), empty);
    assert.equal(w.setDuration(empty, 30), empty);
    assert.equal(w.setEnd(empty, '10:00'), empty);
  });
});

describe('черновик: время', () => {
  test('снятие времени никогда не ставит дату и не снимает её', () => {
    assert.equal(w.clearTime(empty, ctx), empty);
    assert.equal(w.setTime(empty, undefined, ctx), empty);
    assert.equal(w.setTime(w.clearDate(w.draftOf({ date: TODAY, time: '15:00' })), '', ctx).date, undefined);
    const a = w.clearTime(w.draftOf({ date: '2026-12-01', time: '10:00', duration: 30, reminders: [0] }), ctx);
    assert.deepEqual([a.date, a.time, a.duration, a.reminders], ['2026-12-01', undefined, undefined, [540]]);
    // дату поставило время — после «весь день» она остаётся
    assert.equal(w.clearTime(w.setTime(empty, '08:00', ctx), ctx).date, TOMORROW);
  });

  test('время без даты: сегодня, а прошедшее — завтра; пока дату не выбрали, она меняется вместе со временем', () => {
    const a = w.setTime(empty, '18:00', ctx);
    assert.deepEqual([a.date, a.time, a.reminders], [TODAY, '18:00', [0]]);
    const b = w.setTime(a, '08:00', ctx);
    assert.equal(b.date, TOMORROW);
    assert.equal(w.setTime(b, '09:06', ctx).date, TODAY);
    assert.equal(w.setTime(b, '09:05', ctx).date, TOMORROW, 'эта минута уже идёт');
    // выбранный день остаётся, даже если время прошло
    assert.equal(w.setTime(w.setDate(a, TODAY, ctx), '08:00', ctx).date, TODAY);
  });

  test('полночь и переход года', () => {
    assert.equal(w.setTime(empty, '00:00', ctx).date, TOMORROW);
    assert.equal(w.setTime(empty, '00:00', at('00:00')).date, TOMORROW);
    assert.equal(w.setTime(empty, '00:01', at('00:00')).date, TODAY);
    assert.equal(w.setTime(empty, '10:00', at('23:59', '2026-12-31')).date, '2027-01-01');
    assert.equal(w.setTime(empty, '10:00', at('23:59', '2028-02-28')).date, '2028-02-29');
    assert.equal(w.setTime(empty, '10:00', at('23:59', '2026-02-28')).date, '2026-03-01');
  });

  test('весь день и обратно: время, длительность и свои напоминания возвращаются', () => {
    const a = w.setReminders(w.draftOf({ date: TODAY, time: '15:00', duration: 45, reminders: [0] }), [-30, -5]);
    const day = w.clearTime(a, ctx);
    assert.deepEqual(day.reminders, [540]);
    assert.equal(w.suggestTime(day, ctx), '15:00');
    const back = w.setTime(day, w.suggestTime(day, ctx), ctx);
    assert.deepEqual([back.time, back.duration, back.reminders], ['15:00', 45, [-30, -5]]);
  });

  test('напоминания убраны руками — при смене вида не появляются сами, будильник выключается', () => {
    const a = w.setReminders(w.draftOf({ date: TODAY, time: '15:00', reminders: [0], alarm: true }), []);
    assert.equal(a.alarm, undefined);
    assert.deepEqual(w.clearTime(a, ctx).reminders, []);
    assert.deepEqual(w.setTime(w.clearTime(a, ctx), '10:00', ctx).reminders, []);
  });

  test('неверное время ничего не меняет', () => {
    const a = w.draftOf({ date: TODAY, time: '15:00' });
    assert.equal(w.setTime(a, '25:00', ctx), a);
  });

  test('с какого времени начать', () => {
    assert.equal(w.suggestTime(empty, ctx), '09:30');
    assert.equal(w.suggestTime(empty, at('09:30')), '10:00');
    assert.equal(w.suggestTime(w.setDate(empty, TOMORROW, ctx), ctx), '09:00');
    assert.equal(w.suggestTime(empty, at('23:45')), '09:00');
    assert.equal(w.suggestTime(w.setDate(empty, TODAY, ctx), at('23:45')), '23:55');
  });
});

describe('черновик: длительность, напоминания, будильник', () => {
  const a = w.draftOf({ date: TODAY, time: '23:30', reminders: [0] });

  test('конец через полночь, равный началу — без конца, свой размер', () => {
    const b = w.setEnd(a, '00:45');
    assert.equal(b.duration, 75);
    assert.deepEqual(w.endOf(b), { time: '00:45', nextDay: true });
    assert.deepEqual(w.endOf(w.setEnd(a, '23:50')), { time: '23:50', nextDay: false });
    assert.deepEqual(w.endOf(w.setEnd(a, '00:00')), { time: '00:00', nextDay: true });
    assert.equal(w.setEnd(b, '23:30').duration, undefined);
    assert.equal(w.setEnd(b, undefined).duration, undefined);
    assert.equal(w.setEnd(b, '99:99'), b);
    assert.equal(w.setDuration(a, 37).duration, 37);
    assert.equal(w.setDuration(a, 99999).duration, 1440);
    assert.equal(w.setDuration(b, 0).duration, undefined);
    assert.equal(w.endOf(a), undefined);
  });

  test('новое начало сдвигает и конец', () => {
    const b = w.setTime(w.setEnd(w.setTime(a, '14:00', ctx), '15:00'), '16:00', ctx);
    assert.deepEqual(w.endOf(b), { time: '17:00', nextDay: false });
  });

  test('напоминания без повторов и по порядку; у будильника всегда есть чем звонить', () => {
    assert.deepEqual(w.toggleReminder(w.toggleReminder(a, -30), -60).reminders, [-60, -30, 0]);
    assert.deepEqual(w.toggleReminder(a, 0).reminders, []);
    const ring = w.setAlarm(w.setReminders(a, []), true, ctx);
    assert.deepEqual([ring.reminders, ring.alarm], [[0], true]);
    assert.deepEqual(w.setAlarm(w.draftOf({ date: TODAY }), true, { ...ctx, allDay: [] }).reminders, [540]);
    assert.equal(w.setAlarm(ring, false, ctx).alarm, undefined);
  });
});

describe('черновик: повтор', () => {
  const weekly = { freq: 'weekly' as const, interval: 1 };
  const daily = { freq: 'daily' as const, interval: 1 };
  const workdays = { ...weekly, weekdays: [1, 2, 3, 4, 5] };

  test('дата, поставленная повтором, уходит вместе с ним', () => {
    const a = w.setRepeat(empty, daily, ctx);
    assert.deepEqual([a.date, a.reminders], [TODAY, [540]]);
    assert.deepEqual(w.draftWhen(w.setRepeat(a, undefined, ctx)), w.draftWhen(empty));
  });

  test('…но остаётся, если её выбрал человек или поставил время', () => {
    const chosen = w.setDate(w.setRepeat(empty, daily, ctx), '2026-12-01', ctx);
    assert.equal(w.setRepeat(chosen, undefined, ctx).date, '2026-12-01');
    const before = w.setRepeat(w.setDate(empty, TOMORROW, ctx), daily, ctx);
    assert.equal(w.setRepeat(before, undefined, ctx).date, TOMORROW);
    const timed = w.setRepeat(w.setTime(w.setRepeat(empty, daily, ctx), '18:00', ctx), undefined, ctx);
    assert.deepEqual([timed.date, timed.time], [TODAY, '18:00']);
  });

  test('еженедельно без дней недели — день даты; без даты — сегодняшний', () => {
    assert.deepEqual(w.setRepeat(w.setDate(empty, '2026-11-29', ctx), weekly, ctx).repeat?.weekdays, [0], 'воскресенье');
    const a = w.setRepeat(empty, weekly, ctx);
    assert.deepEqual([a.repeat?.weekdays, a.date], [[3], TODAY]);
    // потом выбрали другой день — повтор едет за ним
    assert.deepEqual(w.setDate(a, '2026-11-27', ctx).repeat?.weekdays, [5]);
    // несколько дней выбраны нарочно — остаются, а задача встаёт на ближайший
    const b = w.setDate(w.setRepeat(empty, { ...weekly, weekdays: [1, 3] }, ctx), '2026-11-27', ctx);
    assert.deepEqual([b.repeat?.weekdays, b.date], [[1, 3], '2026-11-30']);
  });

  test('«по будням» в субботу — понедельник; сняли повтор — снова суббота', () => {
    const sat = w.setDate(empty, '2026-11-28', ctx);
    const a = w.setRepeat(sat, workdays, ctx);
    assert.equal(a.date, '2026-11-30');
    assert.equal(a.date, snapToRule(workdays, '2026-11-28'), 'то же запишет addTask');
    assert.equal(w.setRepeat(a, undefined, ctx).date, '2026-11-28');
    // дни недели переключают по одному: каждый раз считается от выбранной даты
    const b = w.setRepeat(w.setRepeat(sat, { ...weekly, weekdays: [5] }, ctx), { ...weekly, weekdays: [5, 6] }, ctx);
    assert.equal(b.date, '2026-11-28');
  });

  test('первый день: последний день месяца, «2-й вторник», время уже прошло', () => {
    assert.equal(w.setRepeat(empty, { freq: 'monthly', interval: 1, lastDay: true }, ctx).date, '2026-11-30');
    assert.equal(w.firstRepeatDay({ freq: 'monthly', interval: 1, lastDay: true }, '2028-02-10'), '2028-02-29');
    assert.equal(w.firstRepeatDay({ freq: 'monthly', interval: 1, monthWeek: { n: 2, wd: 2 } }, TODAY), '2026-12-08');
    assert.equal(w.firstRepeatDay({ freq: 'monthly', interval: 1, monthWeek: { n: -1, wd: 0 } }, TODAY), '2026-11-29');
    assert.equal(w.firstRepeatDay({ freq: 'monthly', interval: 1, lastDay: true }, '2026-12-31', true), '2027-01-31');
    const late = w.setTime(w.setRepeat(empty, daily, ctx), '08:00', ctx);
    assert.equal(late.date, TOMORROW);
    assert.equal(w.setTime(w.setRepeat(empty, weekly, ctx), '08:00', ctx).date, '2026-12-02');
    assert.equal(w.firstRepeatDay({ freq: 'monthly', interval: 1 }, '2026-01-31', true), '2026-02-28');
    assert.equal(w.firstRepeatDay({ freq: 'yearly', interval: 1 }, '2028-02-29', true), '2029-02-28');
  });

  test('«2-й вторник» и число едут за датой, последний день месяца — нет', () => {
    const tue = w.setDate(empty, '2026-12-08', ctx);
    assert.deepEqual(w.monthWeekOf('2026-12-08'), { n: 2, wd: 2 });
    assert.deepEqual(w.monthWeekOf('2026-11-30'), { n: -1, wd: 1 });
    assert.deepEqual(w.monthWeekOf('2026-03-29'), { n: -1, wd: 0 }, '5-е воскресенье — последнее');
    const a = w.setDate(w.setRepeat(tue, { freq: 'monthly', interval: 1, monthWeek: w.monthWeekOf('2026-12-08') }, ctx), '2026-12-16', ctx);
    assert.deepEqual([a.date, a.repeat?.monthWeek], ['2026-12-16', { n: 3, wd: 3 }]);
    const b = w.setDate(w.setRepeat(tue, { freq: 'monthly', interval: 1, lastDay: true }, ctx), '2027-02-10', ctx);
    assert.equal(b.date, '2027-02-28');
  });

  test('сохранённая серия: перенос дня не меняет расписание, окончание не меняет день', () => {
    // «каждый понедельник», но этот раз перенесён на вторник
    const saved = w.draftOf({ date: '2026-12-01', repeat: { ...weekly, weekdays: [1], skip: ['2026-12-14'] } });
    const moved = w.setDate(saved, '2026-12-03', ctx);
    assert.deepEqual([moved.date, moved.repeat?.weekdays], ['2026-12-03', [1]]);
    const until = w.setRepeatEnd(saved, { until: '2027-01-01' });
    assert.deepEqual([until.date, until.repeat?.skip], ['2026-12-01', ['2026-12-14']]);
    assert.equal(w.setRepeat(saved, { ...saved.repeat!, count: 5 }, ctx).date, '2026-12-01');
    // новое расписание: пропуски прежнего не нужны, лишние поля другой частоты — тоже
    const monthly = w.setRepeat(saved, { ...saved.repeat!, freq: 'monthly' }, ctx);
    assert.deepEqual([monthly.repeat, monthly.date], [{ freq: 'monthly', interval: 1 }, '2026-12-01']);
    // повтор сняли — день остаётся
    assert.deepEqual([w.setRepeat(saved, undefined, ctx).date, w.setRepeat(saved, undefined, ctx).repeat], ['2026-12-01', undefined]);
    assert.equal(w.setRepeat(empty, undefined, ctx), empty);
  });

  test('ошибки: окончание раньше начала, пустая дата, неверные числа', () => {
    const a = w.setRepeat(w.setDate(empty, '2026-11-27', ctx), daily, ctx);
    assert.equal(w.whenError(a), null);
    assert.equal(w.whenError(w.setRepeatEnd(a, { until: '2026-11-01' })), 'until-before-start');
    assert.equal(w.whenError(w.setRepeatEnd(a, { until: '2026-11-27' })), null, 'в тот же день можно');
    const blank = w.setRepeatEnd(a, { until: '' });
    assert.equal(w.whenError(blank), 'until-empty');
    assert.equal(blank.repeat?.until, '', 'режим «до даты» не превращается в «никогда»');
    assert.equal(w.whenError(w.setRepeatEnd(a, { until: '2026-02-30' })), 'until-empty');
    for (const count of [0, -1, NaN, 1.5]) assert.equal(w.whenError(w.setRepeatEnd(a, { count })), 'count-invalid', String(count));
    assert.equal(w.repeatError({ ...daily, interval: 0 }, TODAY), 'interval-invalid');
    assert.deepEqual(w.setRepeatEnd(w.setRepeatEnd(a, { count: 3 }), { until: '2026-12-31' }).repeat, { ...daily, until: '2026-12-31' });
    assert.deepEqual(w.setRepeatEnd(w.setRepeatEnd(a, { count: 3 }), null).repeat, daily);
    // дату сдвинули за окончание — ошибка появилась
    assert.equal(w.whenError(w.setDate(w.setRepeatEnd(a, { until: '2026-11-30' }), '2026-12-05', ctx)), 'until-before-start');
  });

  test('что бы ни нажимали подряд, черновик остаётся правильным', () => {
    const acts: ((d: Draft) => Draft)[] = [
      (d) => w.setDate(d, '2026-11-28', ctx), (d) => w.clearDate(d), (d) => w.restoreDate(d), (d) => w.setTime(d, '08:00', ctx),
      (d) => w.setTime(d, '23:50', ctx), (d) => w.clearTime(d, ctx), (d) => w.setEnd(d, '00:10'), (d) => w.setRepeat(d, weekly, ctx),
      (d) => w.setRepeat(d, workdays, ctx), (d) => w.setRepeat(d, undefined, ctx), (d) => w.setAlarm(d, true, ctx), (d) => w.setReminders(d, []),
      (d) => w.toggleReminder(d, -900), (d) => w.toggleDate(d, TODAY, ctx),
    ];
    let rnd = 7;
    let d = empty;
    for (let i = 0; i < 4000; i++) {
      rnd = (rnd * 1103515245 + 12345) % 2147483648;
      const frozen = structuredClone(d);
      const next = acts[(rnd >> 8) % acts.length](d);
      assert.deepEqual(d, frozen, 'прежний черновик не изменён');
      d = next;
      const { date, time, duration, reminders, repeat, alarm } = d;
      assert.deepEqual(w.draftWhen(d), { date, time, duration, reminders, repeat, alarm });
      if (!date) assert.deepEqual(Object.keys(d).filter((k) => k !== 'prev'), ['reminders']);
      if (date && repeat) assert.equal(snapToRule(repeat, date), date);
      if (!time && date) assert.ok(!reminders.includes(0), 'напоминания в полночь нет');
    }
  });
});

describe('быстрые варианты', () => {
  const dates = (today: string) => Object.fromEntries(w.quickDates(today).map((x) => [x.id, x.date]));

  test('даты: выходные — ближайшая суббота, в сб и вс — следующая', () => {
    assert.deepEqual(dates(TODAY), { today: TODAY, tomorrow: TOMORROW, weekend: '2026-11-28', week: '2026-12-02' });
    const weekend = (d: string) => w.quickDates(d)[2];
    assert.deepEqual(weekend('2026-11-27'), { id: 'weekend', date: '2026-11-28' });
    assert.deepEqual(weekend('2026-11-28'), { id: 'weekend', date: '2026-12-05', next: true });
    assert.deepEqual(weekend('2026-11-29'), { id: 'weekend', date: '2026-12-05', next: true });
    assert.deepEqual(weekend('2026-11-30'), { id: 'weekend', date: '2026-12-05' });
    for (let i = 0; i < 14; i++) assert.equal(fromYmd(weekend(addDaysYmd(TODAY, i)).date).getDay(), 6);
    assert.deepEqual(dates('2026-12-31'), { today: '2026-12-31', tomorrow: '2027-01-01', weekend: '2027-01-02', week: '2027-01-07' });
    assert.equal(dates('2028-02-28').tomorrow, '2028-02-29');
  });

  const times = (d: Draft, c = ctx) => w.quickTimes(d, c).map((x) => `${x.id} ${x.date === c.today ? '' : x.date + ' '}${x.time}`);

  test('время: для сегодня — только будущее, «через час» до 5 минут вверх', () => {
    const today = w.setDate(empty, TODAY, ctx);
    assert.deepEqual(times(today), ['hour 10:05', 'day 14:00', 'evening 19:00']);
    assert.deepEqual(times(today, at('09:06')), ['hour 10:10', 'day 14:00', 'evening 19:00']);
    assert.deepEqual(times(today, at('19:00')), ['hour 20:00']);
    assert.deepEqual(times(w.setDate(empty, TOMORROW, ctx)).map((x) => x.split(' ')[0]), ['morning', 'day', 'evening']);
  });

  test('без даты прошедшее — на завтра; перед полуночью «через час» — уже завтра', () => {
    assert.deepEqual(times(empty), ['hour 10:05', `morning ${TOMORROW} 09:00`, 'day 14:00', 'evening 19:00']);
    const late = at('23:30', '2026-12-31');
    assert.equal(times(empty, late)[0], 'hour 2027-01-01 00:30');
    assert.equal(times(empty, at('22:58'))[0], `hour ${TOMORROW} 00:00`);
    // вариант даёт ровно ту дату, которую обещал
    for (const now of ['00:00', '08:59', '09:00', '14:01', '22:56', '23:59']) {
      const c = at(now);
      for (const start of [empty, w.setDate(empty, TODAY, c), w.setDate(empty, '2026-12-05', c), w.setTime(empty, '08:00', c)]) {
        for (const q of w.quickTimes(start, c)) {
          const r = w.pickQuickTime(start, q, c);
          assert.deepEqual([r.date, r.time], [q.date, q.time], `${now} ${q.id}`);
        }
      }
    }
  });
});

test('итог словами', () => {
  assert.equal(w.whenSummary({}, TODAY), 'Без даты');
  assert.equal(w.whenSummary({ date: TOMORROW, time: '23:30', duration: 60 }, TODAY), 'Завтра, 23:30–00:30');
  const repeat = { freq: 'weekly' as const, interval: 1, weekdays: [3] };
  assert.equal(w.whenSummary({ date: TODAY, repeat }, TODAY), `Сегодня · ${repeatLabel(repeat)}`);
});

describe('занятость', () => {
  const o = { today: TODAY };

  test('дела по дням: повторы, пропуски, окончание; выполненные и удалённые не считаются', () => {
    const load = w.dayLoad(
      [
        mk(), mk({ done: true }), mk({ deleted: 1 }), mk({ wontDo: true }), mk({ date: undefined }),
        mk({ repeat: { freq: 'daily', interval: 1, skip: ['2026-11-27'], until: '2026-11-29' } }),
        mk({ date: '2026-11-30', time: '10:00' }),
        mk({ repeat: { freq: 'daily', interval: 1, fromCompletion: true } }),
      ],
      TODAY, '2026-12-05', o,
    );
    assert.deepEqual([...load].sort(), [[TODAY, 3], [TOMORROW, 1], ['2026-11-28', 1], ['2026-11-29', 1], ['2026-11-30', 1]]);
  });

  test('просроченная серия: сам срок и дни с сегодняшнего, прошедшие между ними не копятся (как в календаре)', () => {
    const x = mk({ date: '2026-11-20', repeat: { freq: 'daily', interval: 1 } });
    assert.deepEqual(w.taskDays(x, '2026-11-18', '2026-11-27', TODAY), ['2026-11-20', TODAY, TOMORROW, '2026-11-27']);
    assert.deepEqual(w.taskDays(x, '2026-11-21', '2026-11-24', TODAY), []);
  });

  test('давняя серия считается с ближайшего шага — с тем же ответом', () => {
    const rules: NonNullable<Task['repeat']>[] = [
      { freq: 'daily', interval: 3 }, { freq: 'weekly', interval: 2, weekdays: [1, 4] }, { freq: 'weekly', interval: 1, weekdays: [0] },
      { freq: 'monthly', interval: 1, day: 31 }, { freq: 'yearly', interval: 1, day: 29, month: 1 }, { freq: 'daily', interval: 2, count: 2000 },
    ];
    for (const repeat of rules) {
      // срок — вторник, мимо расписания недельных правил
      const x = mk({ date: '2025-12-02', repeat });
      const to = addDaysYmd(TODAY, 99);
      assert.deepEqual(w.taskDays(x, TODAY, to, TODAY), occurrences(x, TODAY, to), JSON.stringify(repeat));
    }
  });

  test('31-е число в коротких месяцах и високосный февраль', () => {
    const x = mk({ date: '2027-12-31', repeat: { freq: 'monthly', interval: 1, day: 31 } });
    assert.deepEqual(w.taskDays(x, '2027-12-01', '2028-04-30', TODAY), ['2027-12-31', '2028-01-31', '2028-02-29', '2028-03-31', '2028-04-30']);
  });

  test('промежутки дня: по порядку, без самой задачи, с переходом через полночь', () => {
    const night = mk({ id: 'night', title: 'Смена', time: '23:00', duration: 120 });
    const a = mk({ id: 'a', time: '10:00', duration: 45 });
    const b = mk({ id: 'b', time: '09:00' });
    const all = [night, a, b, mk(), mk({ time: '12:00', done: true })];
    assert.deepEqual(w.busyIntervals(all, TODAY, o).map((x) => [x.id, x.start, x.end]), [['b', 540, 570], ['a', 600, 645], ['night', 1380, 1440]]);
    assert.deepEqual(w.busyIntervals(all, TOMORROW, o), [{ id: 'night', title: 'Смена', start: 0, end: 60 }]);
    assert.equal(w.busyIntervals(all, TOMORROW, { ...o, exclude: 'night' }).length, 0);
    assert.deepEqual(w.clashes(w.busyIntervals(all, TODAY, o), '10:30', 30).map((x) => x.id), ['a']);
    assert.deepEqual(w.clashes(w.busyIntervals(all, TODAY, o), '09:30', 30), [], 'встык — не пересечение');
  });

  test('вчерашний ночной повтор ещё идёт сегодня', () => {
    const x = mk({ id: 'n', date: '2026-11-20', time: '23:00', duration: 180, repeat: { freq: 'daily', interval: 1 } });
    assert.deepEqual(w.busyIntervals([x], TODAY, o).map((i) => [i.start, i.end]), [[0, 120], [1380, 1440]]);
  });

  test('2000 задач, из них 100 серий (половина начата пять лет назад) — быстро', () => {
    const list = Array.from({ length: 2000 }, (_, i) => {
      if (i % 20) return mk({ date: addDaysYmd(TODAY, (i % 90) - 45) });
      return mk({ date: i % 40 ? '2021-01-01' : TODAY, repeat: { freq: i % 3 ? 'daily' : 'weekly', interval: 1 } });
    });
    const t0 = performance.now();
    const load = w.dayLoad(list, TODAY, addDaysYmd(TODAY, 41), o);
    const ms = performance.now() - t0;
    assert.ok(load.get(TODAY)! > 60);
    assert.ok(ms < 800, `${ms} мс`);
  });
});
