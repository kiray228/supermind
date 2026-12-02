/** Быстрый ввод, четвёртая волна: длительность словами, отдельное «пт», «до конца месяца» (ru/en/kk); итог повтора без лишнего года */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/appHooks.ts';

const { parseTask } = await import('../src/tasks/parse.ts');
const q = await import('../src/tasks/quickResolve.ts');
const w = await import('../src/tasks/when.ts');

/** среда, 25 ноября 2026, 09:05 */
const now = new Date(2026, 10, 25, 9, 5);
const TODAY = '2026-11-25';
const FRIDAY = '2026-11-27';
const prefs = { timedReminders: [0], allDayReminders: [540] };
const parse = (s: string, o = {}) => parseTask(s, now, o);
const one = (text: string, o: import('../src/tasks/quickResolve.ts').QuickOptions = {}) => q.resolveQuick(text, { prefs, now, ...o });
const dur = (s: string) => {
  const p = parse(s);
  return [p.time, p.duration, p.title];
};

describe('длительность словами', () => {
  test('ru: «на 1,5 часа», «на полтора часа», «на 90 минут», «на час»', () => {
    assert.deepEqual(dur('Встреча завтра в 15 на 1,5 часа'), ['15:00', 90, 'Встреча']);
    assert.deepEqual(dur('Встреча в 15:00 на 1.5 часа'), ['15:00', 90, 'Встреча']);
    assert.deepEqual(dur('Созвон в 10:00 на полтора часа'), ['10:00', 90, 'Созвон']);
    assert.deepEqual(dur('Тренировка в 18:00 на 90 минут'), ['18:00', 90, 'Тренировка']);
    assert.deepEqual(dur('Обед в 13:00 на час'), ['13:00', 60, 'Обед']);
    assert.deepEqual(dur('Йога в 7:00 на полчаса'), ['07:00', 30, 'Йога']);
    assert.deepEqual(dur('Лекция в 9:00 на 1 час 30 минут'), ['09:00', 90, 'Лекция']);
    assert.deepEqual(dur('Сон в 23:00 на два часа'), ['23:00', 120, 'Сон']);
    const p = parse('Обед в 13:00 на час');
    assert.deepEqual(p.parts.map((x) => [x.kind, x.text]), [['time', 'в 13:00'], ['duration', 'на час']]);
  });

  test('en и kk: «for 1.5 hours», «for an hour», «1,5 сағатқа», «бір сағатқа»', () => {
    assert.deepEqual(dur('Meeting tomorrow at 15:00 for 1.5 hours'), ['15:00', 90, 'Meeting']);
    assert.deepEqual(dur('Gym at 18:00 for 90 minutes'), ['18:00', 90, 'Gym']);
    assert.deepEqual(dur('Lunch at 13:00 for an hour'), ['13:00', 60, 'Lunch']);
    assert.deepEqual(dur('Call at 10:00 for half an hour'), ['10:00', 30, 'Call']);
    assert.deepEqual(dur('Call at 10:00 for an hour and a half'), ['10:00', 90, 'Call']);
    assert.deepEqual(dur('Кездесу ертең 15:00 1,5 сағатқа'), ['15:00', 90, 'Кездесу']);
    assert.deepEqual(dur('Жаттығу 18:00 90 минутқа'), ['18:00', 90, 'Жаттығу']);
    assert.deepEqual(dur('Түскі ас 13:00 бір сағатқа'), ['13:00', 60, 'Түскі ас']);
    assert.deepEqual(dur('Сабақ 9:00 бір жарым сағатқа'), ['09:00', 90, 'Сабақ']);
    assert.deepEqual(dur('Сабақ 9:00 жарты сағатқа'), ['09:00', 30, 'Сабақ']);
    assert.deepEqual(dur('Сабақ 9:00 1 сағат 30 минутқа'), ['09:00', 90, 'Сабақ']);
  });

  test('не длительность: время суток, «раньше», без числа, «в 5 офисов»', () => {
    for (const s of ['Встреча на 2 часа дня', 'Выйти на 5 минут раньше', 'Waited for hours', 'Заказать пиццу в 5 офисов', 'Отложить на ч']) {
      const p = parse(s);
      assert.deepEqual([p.duration, p.title], [undefined, s], s);
    }
    // интервал уже задал длительность — второе значение остаётся словами
    assert.deepEqual(dur('Созвон с 14 до 16 на час'), ['14:00', 120, 'Созвон на час']);
  });

  test('без времени длительность не сохранить — слова остаются в названии; время выбрано иначе — действует', () => {
    const p = parse('Пробежка на час');
    assert.deepEqual([p.duration, p.title, p.parts, p.ignored.map((x) => x.kind)], [undefined, 'Пробежка на час', [], ['duration']]);
    const k = parse('Пробежка на час', { timeKnown: true });
    assert.deepEqual([k.duration, k.title], [60, 'Пробежка']);
    // «+» в слоте календаря: время места, длительность из слов
    const slot = one('Встреча на 1,5 часа', { preset: { date: FRIDAY, time: '14:00' } });
    assert.deepEqual([slot.title, slot.when.date, slot.when.time, slot.when.duration], ['Встреча', FRIDAY, '14:00', 90]);
    // время выбрано руками
    const man = one('Встреча на полтора часа', { manual: { date: FRIDAY, time: '10:00' } });
    assert.deepEqual([man.title, man.when.time, man.when.duration], ['Встреча', '10:00', 90]);
    // длительность выбрана руками — слова не действуют и остаются
    const own = one('Встреча в 10:00 на час', { manual: { duration: 45 } });
    assert.deepEqual([own.title, own.when.duration], ['Встреча на час', 45]);
    // без времени вообще — «на час» остаётся названием и дату не ставит
    const none = one('Пробежка на час');
    assert.deepEqual([none.title, none.when.date, none.when.duration], ['Пробежка на час', undefined, undefined]);
  });
});

describe('день недели', () => {
  test('ru: «пт», «в пт», «в пятницу» — ближайшая пятница', () => {
    for (const s of ['Отчёт пт', 'Отчёт в пт', 'Отчёт в пятницу', 'Отчёт Пт', 'пт Отчёт']) {
      const p = parse(s);
      assert.deepEqual([p.date, p.title, p.dateFrom], [FRIDAY, 'Отчёт', 'text'], s);
    }
    assert.deepEqual([parse('Отчёт пт 15:00').date, parse('Отчёт пт 15:00').time], [FRIDAY, '15:00']);
    assert.equal(parse('Отчёт ср').date, TODAY);
    assert.equal(parse('Отчёт пн').date, '2026-11-30');
  });

  test('не день недели: «100 вт», «окружающая среда», полное название без предлога', () => {
    for (const s of ['Лампа 100 вт', 'Окружающая среда', 'Чёрная пятница']) {
      const p = parse(s);
      assert.deepEqual([p.date, p.title], [undefined, s], s);
    }
  });

  test('en и kk: «friday», «on fri», «next monday», «жұмада», «келесі дүйсенбі»', () => {
    for (const s of ['Report friday', 'Report on fri', 'Report fri', 'Report on Friday']) assert.deepEqual([parse(s).date, parse(s).title], [FRIDAY, 'Report'], s);
    assert.equal(parse('Lunch next monday').date, '2026-12-07');
    for (const s of ['Sun cream', 'Sat down', 'Wed plans']) assert.deepEqual([parse(s).date, parse(s).title], [undefined, s], s);
    for (const s of ['Есеп жұмада', 'Есеп жұма', 'Есеп жм']) assert.deepEqual([parse(s).date, parse(s).title], [FRIDAY, 'Есеп'], s);
    const kk = parse('Кездесу жұма 15:00');
    assert.deepEqual([kk.date, kk.time, kk.title], [FRIDAY, '15:00', 'Кездесу']);
    assert.equal(parse('Жиналыс келесі дүйсенбі').date, '2026-12-07');
    assert.equal(parse('Жиналыс сенбіде').date, '2026-11-28');
    assert.equal(parse('Жиналыс жексенбіде').date, '2026-11-29');
  });
});

describe('«до конца месяца»', () => {
  test('ru: окончание повтора — последний день месяца', () => {
    const p = parse('Планёрка по будням до конца месяца');
    assert.deepEqual([p.title, p.repeat?.until, p.repeat?.weekdays, p.date], ['Планёрка', '2026-11-30', [1, 2, 3, 4, 5], TODAY]);
    assert.deepEqual(p.parts.map((x) => [x.kind, x.text]), [['repeat', 'по будням'], ['repeat', 'до конца месяца']]);
    assert.equal(parse('Зарядка каждый день до конца этого месяца').repeat?.until, '2026-11-30');
    // повтор начинается в следующем месяце — конец того месяца
    assert.equal(parseTask('Отчёт каждое 5 число до конца месяца', new Date(2026, 10, 30, 9)).repeat?.until, '2026-12-31');
    const r = one('Планёрка по будням до конца месяца');
    assert.deepEqual([r.title, r.when.repeat?.until, r.when.date], ['Планёрка', '2026-11-30', TODAY]);
  });

  test('без повтора в словах — просто слова названия', () => {
    for (const s of ['Отчёт до конца месяца', 'Finish report until the end of the month', 'Есеп ай соңына дейін']) {
      const p = parse(s);
      assert.deepEqual([p.title, p.repeat, p.date], [s, undefined, undefined], s);
    }
    // повтор выбран руками (не словами) — слова остаются
    const r = one('Отчёт до конца месяца', { manual: { date: TODAY, repeat: { freq: 'daily', interval: 1 } } });
    assert.deepEqual([r.title, r.when.repeat?.until], ['Отчёт до конца месяца', undefined]);
  });

  test('en и kk', () => {
    const en = parse('Standup every monday until the end of the month');
    assert.deepEqual([en.title, en.repeat?.freq, en.repeat?.weekdays, en.repeat?.until, en.date], ['Standup', 'weekly', [1], '2026-11-30', '2026-11-30']);
    const kk = parse('Жаттығу күн сайын ай соңына дейін');
    assert.deepEqual([kk.title, kk.repeat?.freq, kk.repeat?.until], ['Жаттығу', 'daily', '2026-11-30']);
    assert.deepEqual([parse('Жиналыс әр жұма').repeat?.weekdays, parse('Төлем ай сайын').repeat?.freq], [[5], 'monthly']);
    // «every day» — не повтор (название книги/фразы)
    assert.deepEqual(parse('Every day is a gift').parts, []);
  });

  test('отклонили повтор — «до конца месяца» тоже остаётся словами', () => {
    const st = q.typeQuick(q.emptyQuick(), 'Планёрка по будням до конца месяца');
    const r = q.resolveQuick(st.text, { prefs, now });
    const off = q.resolveQuick(st.text, { prefs, now, rejected: [r.parts[0]] });
    assert.deepEqual([off.title, off.when.repeat], ['Планёрка по будням до конца месяца', undefined]);
  });
});

describe('итог «когда»: год окончания повтора — только если он не текущий', () => {
  test('«до 30 ноя», а не «до 30.11.2026»', () => {
    const s = w.whenSummary({ date: TODAY, repeat: { freq: 'daily', interval: 1, until: '2026-11-30' } }, TODAY);
    assert.equal(s, 'Сегодня · Каждый день, до 30 ноя');
    const y = w.whenSummary({ date: TODAY, repeat: { freq: 'daily', interval: 1, until: '2027-01-15' } }, TODAY);
    assert.equal(y, 'Сегодня · Каждый день, до 15 янв 2027');
  });
});
