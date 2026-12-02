/** Быстрый ввод: фрагменты текста с видом, отказ от распознавания и одно место, где решается, что сохранится */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/appHooks.ts';

const { parseTask } = await import('../src/tasks/parse.ts');
const q = await import('../src/tasks/quickResolve.ts');
const w = await import('../src/tasks/when.ts');
const { snapToRule } = await import('../src/tasks/model.ts');
type State = import('../src/tasks/quickResolve.ts').QuickState;
type Opts = import('../src/tasks/quickResolve.ts').QuickOptions;

/** среда, 25 ноября 2026, 09:05 */
const now = new Date(2026, 10, 25, 9, 5);
const TODAY = '2026-11-25';
const TOMORROW = '2026-11-26';
const FRIDAY = '2026-11-27';
const prefs = { timedReminders: [0], allDayReminders: [540] };
const lists = [{ id: 'inbox', name: 'Входящие' }, { id: 'work2', name: 'Работа и учёба' }, { id: 'work', name: 'Работа' }, { id: 'home', name: 'Мой дом' }];
const run = (st: State, o: Opts = {}) => q.resolveQuick(st.text, { rejected: st.rejected, manual: st.manual, lists, prefs, now, ...o });
const typed = (text: string, st = q.emptyQuick()) => q.typeQuick(st, text);
const one = (text: string, o: Opts = {}) => run(typed(text), o);
const ctx = w.whenCtx(prefs, now);
const parse = (s: string, o = {}) => parseTask(s, now, o);

describe('parseTask: фрагменты', () => {
  test('у каждого фрагмента есть вид, место и текст', () => {
    const s = 'Созвон завтра с 14 до 16 каждую неделю напомнить за 15 минут !1 #дом ~Работа';
    const p = parse(s);
    assert.deepEqual(p.parts.map((x) => [x.kind, x.text]), [
      ['date', 'завтра'], ['time', 'с 14 до 16'], ['repeat', 'каждую неделю'], ['reminder', 'напомнить за 15 минут'],
      ['priority', '!1'], ['tag', '#дом'], ['list', '~Работа'],
    ]);
    for (const x of p.parts) assert.equal(s.slice(x.start, x.end), x.text);
    assert.deepEqual(p.parts[1].sets, ['time', 'duration']);
    assert.deepEqual(p.spans, p.parts.map((x) => [x.start, x.end]));
    assert.equal(p.title, 'Созвон');
  });

  test('фрагмент, который задаёт сразу несколько полей', () => {
    assert.deepEqual(parse('Позвонить через 2 часа').parts.map((x) => [x.kind, x.sets]), [['date', ['date', 'time']]]);
    assert.deepEqual(parse('Аренда каждое 20 число').parts.map((x) => [x.kind, x.sets]), [['repeat', ['date', 'repeat']]]);
  });

  test('действует первое значение, слова второго остаются', () => {
    const p = parse('Созвон в 10:00 или в 15:00 завтра или послезавтра !1 !3');
    assert.deepEqual([p.time, p.date, p.priority], ['10:00', '2026-11-27', 1]);
    assert.equal(p.title, 'Созвон или в 15:00 завтра или !3');
    const a = parse('Оплата 5 числа и 20 числа');
    assert.deepEqual([a.date, a.title], ['2026-12-05', 'Оплата и 20 числа']);
    const b = parse('Звонок в 18:00 через 2 часа');
    assert.deepEqual([b.time, b.title], ['18:00', 'Звонок через 2 часа']);
  });

  test('отклонённое — просто слова: не узнаётся ни целиком, ни частями', () => {
    const s = 'Прочитать Завтра была война';
    const p = parse(s);
    assert.deepEqual([p.date, p.title], [TOMORROW, 'Прочитать была война']);
    const r = parse(s, { rejected: p.parts });
    assert.deepEqual([r.date, r.title, r.parts], [undefined, s, []]);
    // «в 10.12» как время отклонили — датой «10 декабря» оно не станет
    const t = parse('Версия в 10.12 вышла', { rejected: [{ start: 7, end: 14, text: 'в 10.12' }] });
    assert.deepEqual([t.date, t.time, t.title], [undefined, undefined, 'Версия в 10.12 вышла']);
    const wd = 'Отчёт каждый понедельник';
    assert.deepEqual([parse(wd, { rejected: parse(wd).parts }).date, parse(wd, { rejected: parse(wd).parts }).title], [undefined, wd]);
  });

  test('место с другим текстом не считается отклонённым, выход за край не ломает разбор', () => {
    assert.equal(parse('Купить завтра', { rejected: [{ start: 7, end: 13, text: 'вчера!' }] }).date, TOMORROW);
    assert.equal(parse('Купить завтра', { rejected: [{ start: 50, end: 99 }, { start: 5, end: 2 }] }).date, TOMORROW);
  });

  test('в кавычках дата не узнаётся и без отказа', () => {
    for (const s of ['Прочитать «Завтра была война»', 'Прочитать "Завтра была война"']) assert.deepEqual([parse(s).date, parse(s).title], [undefined, s]);
  });

  test('skip: узнали, не применили, слова на месте', () => {
    const p = parse('Созвон завтра в 10.12', { skip: ['time'] });
    assert.deepEqual([p.date, p.time, p.title], [TOMORROW, undefined, 'Созвон в 10.12']);
    assert.deepEqual(p.ignored.map((x) => [x.kind, x.text]), [['time', 'в 10.12']]);
    // момент целиком: без даты время «через 2 часа» не имеет смысла
    const m = parse('Чай через 2 часа', { skip: ['date'] });
    assert.deepEqual([m.date, m.time, m.title], [undefined, undefined, 'Чай через 2 часа']);
  });

  test('откуда дата', () => {
    const from = (s: string) => [parse(s).dateFrom, parse(s).date, !!parse(s).dateImplicit];
    assert.deepEqual(from('Чай завтра'), ['text', TOMORROW, false]);
    assert.deepEqual(from('Чай в 18:00'), ['time', TODAY, true]);
    assert.deepEqual(from('Чай в 8:00'), ['time', TOMORROW, true]);
    assert.deepEqual(from('Чай каждый день в 8:00'), ['repeat', TOMORROW, false]);
    assert.deepEqual(from('Чай'), [undefined, undefined, false]);
  });

  test('границы: полночь, високосный год, воскресенье, переход года, 31 числа', () => {
    const on = (s: string, y: number, m: number, d: number, h = 12, mi = 0) => parseTask(s, new Date(y, m - 1, d, h, mi));
    assert.deepEqual([on('Тест через час', 2026, 12, 31, 23, 30).date, on('Тест через час', 2026, 12, 31, 23, 30).time], ['2027-01-01', '00:30']);
    assert.deepEqual([on('Тест в полночь', 2026, 12, 31).date, on('Тест в полночь', 2026, 12, 31).time], ['2027-01-01', '00:00']);
    assert.equal(on('Тест в 12 ночи', 2028, 2, 28).date, '2028-02-29');
    assert.equal(on('Тест завтра', 2028, 2, 28).date, '2028-02-29');
    assert.equal(on('Тест завтра', 2026, 2, 28).date, '2026-03-01');
    // 29 февраля в обычном году — не дата, слова на месте
    assert.deepEqual([on('Тест 29 февраля', 2026, 1, 10).date, on('Тест 29 февраля', 2026, 1, 10).title], [undefined, 'Тест 29 февраля']);
    assert.equal(on('Тест 29 февраля', 2028, 1, 10).date, '2028-02-29');
    assert.equal(on('Тест 29.02.2028', 2026, 1, 10).date, '2028-02-29');
    assert.equal(on('Тест 5 января', 2026, 12, 30).date, '2027-01-05');
    assert.equal(on('Тест 31 числа', 2026, 2, 10).date, '2026-02-28');
    assert.equal(on('Тест 31 числа', 2028, 2, 10).date, '2028-02-29');
    assert.equal(on('Тест 1 числа', 2026, 12, 31).date, '2027-01-01');
    assert.equal(on('Тест через месяц', 2027, 1, 31).date, '2027-02-28');
    // воскресенье 29 ноября
    assert.equal(on('Тест в воскресенье', 2026, 11, 29).date, '2026-11-29');
    assert.equal(on('Тест в следующее воскресенье', 2026, 11, 29).date, '2026-12-06');
    assert.equal(on('Тест на следующей неделе', 2026, 11, 29).date, '2026-11-30');
    assert.equal(on('Тест на выходных', 2026, 11, 29).date, '2026-12-05');
    assert.equal(on('Бег по воскресеньям в 9:00', 2026, 11, 29, 12).date, '2026-12-06');
    assert.equal(on('Бег по воскресеньям в 19:00', 2026, 11, 29, 12).date, '2026-11-29');
    assert.equal(on('Бег каждый месяц в 9:00', 2027, 1, 31, 12).date, '2027-02-28');
    assert.equal(on('Бег каждые 2 недели в 9:00', 2026, 12, 25, 12).date, '2027-01-08');
  });

  test('казахский и английский: общие знаки понимаются, слова не теряются', () => {
    const kk = one('Анама қоңырау шалу 18:30 #үй ~Работа !2');
    assert.deepEqual([kk.title, kk.when.time, kk.when.date, kk.tags, kk.listId, kk.priority], ['Анама қоңырау шалу', '18:30', TODAY, ['үй'], 'work', 2]);
    const en = one('Call mom 05.12.2026 18:30-19:15 #home !1');
    assert.deepEqual([en.title, en.when.date, en.when.time, en.when.duration, en.priority], ['Call mom', '2026-12-05', '18:30', 45, 1]);
    for (const s of ['Анам кітап оқу', 'Every day is a gift']) {
      const r = one(s);
      assert.deepEqual([r.title, r.when.date, r.parts.length], [s, undefined, 0]);
    }
    // «сегодня/завтра/послезавтра» понимаются и на казахском и английском: иначе время поставило бы задачу на сегодня
    const kk2 = one('Ертең 18:00 жиналыс');
    assert.deepEqual([kk2.title, kk2.when.date, kk2.when.time, kk2.dateFrom], ['жиналыс', TOMORROW, '18:00', 'text']);
    const en2 = one('Call mom tomorrow at 10:00');
    assert.deepEqual([en2.title, en2.when.date, en2.when.time], ['Call mom', TOMORROW, '10:00']);
    assert.equal(one('Бүгін сағат 15:30 дәрігер').title, 'дәрігер');
    assert.equal(one('Pay rent the day after tomorrow').when.date, '2026-11-27');
    assert.equal(one('Бүрсігүні кездесу').when.date, '2026-11-27');
    // название книги — отказ одним касанием, как «Прочитать Завтра была война»
    const st = typed('Read Tomorrow When the War Began');
    const book = run(st);
    assert.equal(book.when.date, TOMORROW);
    const back = run(q.rejectPart(st, book.parts[0]));
    assert.deepEqual([back.title, back.when.date], ['Read Tomorrow When the War Began', undefined]);
  });
});

describe('resolveQuick: что откуда берётся', () => {
  test('просто название — без даты, напоминаний и всего прочего', () => {
    const r = one('Купить хлеб');
    assert.deepEqual(r.when, { reminders: [] });
    assert.deepEqual(r.task, { title: 'Купить хлеб', reminders: [], priority: 0, tags: [] });
    assert.equal(one('').title, '');
    assert.equal(one('   ').title, '');
  });

  test('день экрана — подсказка, а не значение', () => {
    const r = one('Купить хлеб', { preset: { hintDate: TODAY, listId: 'work' } });
    assert.deepEqual([r.when.date, r.hint, r.listId, 'hintDate' in r.task, 'date' in r.task], [undefined, TODAY, 'work', false, false]);
    // дата написана — подсказка не нужна
    assert.equal(one('Хлеб завтра', { preset: { hintDate: TODAY } }).hint, undefined);
    // время требует дня: на экране «Завтра» — завтра, на «Сегодня» с прошедшим временем — тоже завтра
    assert.equal(one('Созвон в 15:00', { preset: { hintDate: FRIDAY } }).when.date, FRIDAY);
    assert.equal(one('Созвон в 15:00', { preset: { hintDate: TODAY } }).when.date, TODAY);
    assert.equal(one('Созвон в 8:00', { preset: { hintDate: TODAY } }).when.date, TOMORROW);
    assert.equal(one('Созвон в 15:00', { preset: { hintDate: '2026-11-01' } }).when.date, TODAY, 'прошлый день не подставляется');
    // подсказка нажата
    const st = typed('Купить хлеб');
    const on = run(q.setQuickDate(st, r, TODAY), { preset: { hintDate: TODAY } });
    assert.deepEqual([on.when.date, on.dateFrom, on.hint, on.when.reminders], [TODAY, 'manual', undefined, [540]]);
  });

  test('клетка календаря — значение: видно, меняется текстом, снимается', () => {
    const preset = { date: FRIDAY, time: '14:00' };
    const r = one('Встреча', { preset });
    assert.deepEqual([r.when.date, r.when.time, r.dateFrom, r.when.reminders], [FRIDAY, '14:00', 'preset', [0]]);
    assert.deepEqual([one('Встреча в 16:00', { preset }).when.date, one('Встреча в 16:00', { preset }).when.time], [FRIDAY, '16:00']);
    assert.deepEqual([one('Встреча завтра', { preset }).when.date, one('Встреча завтра', { preset }).when.time], [TOMORROW, '14:00']);
    assert.equal(one('Бег каждый день', { preset: { date: FRIDAY } }).when.date, FRIDAY);
    const noTime = q.clearQuick(typed('Встреча'), r, 'time');
    assert.deepEqual([run(noTime, { preset }).when.date, run(noTime, { preset }).when.time, run(noTime, { preset }).when.reminders], [FRIDAY, undefined, [540]]);
    const off = run(q.clearQuick(typed('Встреча'), r, 'date'), { preset });
    assert.deepEqual(off.when, { reminders: [] });
    for (const k of ['date', 'time', 'duration', 'repeat', 'alarm']) assert.ok(!(k in off.task), k);
  });

  test('настройка «дата новой задачи»: сегодня, но слабее всего остального', () => {
    const today = { ...prefs, newTaskDate: 'today' as const };
    const r = one('Хлеб', { prefs: today });
    assert.deepEqual([r.when.date, r.dateFrom, r.when.reminders], [TODAY, 'default', [540]]);
    assert.equal(one('Хлеб завтра', { prefs: today }).when.date, TOMORROW);
    assert.equal(one('Хлеб', { prefs: today, preset: { date: FRIDAY } }).when.date, FRIDAY);
    assert.equal(one('Хлеб в 8:00', { prefs: today }).when.date, TOMORROW);
    assert.equal(run(q.clearQuick(typed('Хлеб'), r, 'date'), { prefs: today }).when.date, undefined);
    assert.equal(one('Хлеб', { prefs: { ...prefs, newTaskDate: 'none' } }).when.date, undefined);
  });

  test('показанная дата повтора — та, что запишет addTask', () => {
    const r = one('Купить подарок завтра в 18:30 каждый понедельник');
    assert.equal(r.when.date, snapToRule(r.when.repeat!, TOMORROW));
    assert.equal(r.when.date, '2026-11-30');
  });

  test('напоминание: со временем, на весь день, без даты — слова остаются', () => {
    assert.deepEqual(one('Созвон в 15:00 напомнить за 15 минут').when.reminders, [-15]);
    assert.deepEqual(one('Отчёт завтра напомнить за 1 день').when.reminders, [-900]);
    const r = one('Фильм «Напоминание» напомнить за 15 минут');
    assert.deepEqual([r.title, r.when.reminders, r.ignored.map((x) => x.kind)], ['Фильм «Напоминание» напомнить за 15 минут', [], ['reminder']]);
  });

  test('список: точное имя важнее начала, с пробелом через «_», неизвестный остаётся словами', () => {
    assert.equal(one('Отчёт ~работа').listId, 'work');
    assert.equal(one('Отчёт ~раб').listId, 'work2');
    assert.equal(one('Полка ~Мой_дом').listId, 'home');
    const r = one('Список ~5 гостей', { preset: { listId: 'home' } });
    assert.deepEqual([r.title, r.listId], ['Список ~5 гостей', 'home']);
  });

  test('теги раздела, текста и добавленные; снятый тег раздела не возвращается', () => {
    const r = one('Хлеб #дом', { preset: { tags: ['еда', 'дом'] }, manual: { tags: ['срочно'], tagsOff: ['еда'] } });
    assert.deepEqual(r.task.tags, ['дом', 'срочно']);
  });

  test('остальные поля места сохраняются', () => {
    const r = one('Шаг', { preset: { parentId: 'p', notes: 'текст', pinned: true, hintDate: TODAY } });
    assert.deepEqual([r.task.parentId, r.task.notes, r.task.pinned], ['p', 'текст', true]);
  });

  test('одни только слова-команды: название не пустое', () => {
    assert.deepEqual([one('завтра в 18:00').title, one('завтра в 18:00').when.date], ['завтра в 18:00', TOMORROW]);
  });
});

describe('ручной выбор и отказ от распознавания', () => {
  test('ручной выбор важнее текста, а слова, которые не сработали, остаются', () => {
    const r = one('Подарок завтра в 18:00 !3 ~Работа', { manual: { date: FRIDAY, priority: 1, listId: 'home' } });
    assert.deepEqual([r.when.date, r.when.time, r.priority, r.listId], [FRIDAY, '18:00', 1, 'home']);
    assert.equal(r.title, 'Подарок завтра !3 ~Работа');
    assert.deepEqual(r.parts.map((x) => x.kind), ['time']);
    assert.deepEqual(r.ignored.map((x) => x.kind), ['date', 'priority', 'list']);
    const t = one('Созвон с 14 до 16', { manual: { time: '10:00' } });
    assert.deepEqual([t.when.time, t.when.duration, t.title], ['10:00', undefined, 'Созвон с 14 до 16']);
  });

  test('a1-08: дату сняли, потом набрали — она снова работает и слова не пропадают', () => {
    const preset = { date: TODAY };
    let st = typed('Купить подарок');
    st = q.clearQuick(st, run(st, { preset }), 'date');
    assert.equal(run(st, { preset }).when.date, undefined);
    st = q.typeQuick(st, 'Купить подарок завтра в 18:00');
    const r = run(st, { preset });
    assert.deepEqual([r.title, r.when.date, r.when.time], ['Купить подарок', TOMORROW, '18:00']);
    // стёрли — снова без даты, а не сегодняшняя из места
    assert.equal(run(q.typeQuick(st, 'Купить подарок'), { preset }).when.date, undefined);
  });

  test('дату сняли, когда она уже набрана: все её слова вернулись в название; новая — сработает', () => {
    let st = typed('Подарок завтра в 18:00 каждую неделю напомнить за 15 минут #дом');
    st = q.clearQuick(st, run(st), 'date');
    const r = run(st);
    assert.deepEqual([r.title, r.when], ['Подарок завтра в 18:00 каждую неделю напомнить за 15 минут', { reminders: [] }]);
    assert.deepEqual(r.tags, ['дом']);
    const again = run(q.typeQuick(st, st.text + ' послезавтра'));
    assert.deepEqual([again.when.date, again.when.time], [FRIDAY, undefined]);
    assert.deepEqual(again.when.reminders, [540], 'напоминание снова действует вместе с датой');
  });

  test('«Прочитать Завтра была война»: отказ одним касанием, правка текста вокруг его не сбивает', () => {
    let st = typed('Прочитать Завтра была война');
    st = q.rejectPart(st, run(st).parts[0]);
    st = q.rejectPart(st, st.rejected[0]);
    assert.equal(st.rejected.length, 1);
    assert.deepEqual([run(st).title, run(st).when.date], ['Прочитать Завтра была война', undefined]);
    st = q.typeQuick(st, 'Обязательно прочитать Завтра была война');
    assert.deepEqual([run(st).title, run(st).when.date], ['Обязательно прочитать Завтра была война', undefined]);
    // вторая дата, набранная дальше, работает
    st = q.typeQuick(st, st.text + ' завтра');
    assert.deepEqual([run(st).title, run(st).when.date], ['Обязательно прочитать Завтра была война', TOMORROW]);
    // передумали — снова дата
    const back = q.acceptPart(st, st.rejected[0]);
    assert.equal(run(back).title, 'Обязательно прочитать была война завтра');
  });

  test('слово стёрли и набрали заново — распознаётся снова', () => {
    let st = typed('Хлеб завтра');
    st = q.rejectPart(st, run(st).parts[0]);
    st = q.typeQuick(q.typeQuick(st, 'Хлеб '), 'Хлеб завтра');
    assert.equal(run(st).when.date, TOMORROW);
  });

  test('«×» у времени и повтора снимает только их', () => {
    let st = typed('Бег завтра в 7:00 каждый день');
    st = q.clearQuick(st, run(st), 'time');
    assert.deepEqual([run(st).title, run(st).when.date, run(st).when.time, !!run(st).when.repeat], ['Бег в 7:00', TOMORROW, undefined, true]);
    st = q.clearQuick(st, run(st), 'repeat');
    assert.deepEqual([run(st).title, run(st).when.date, run(st).when.repeat], ['Бег в 7:00 каждый день', TOMORROW, undefined]);
    st = q.clearQuick(st, run(st), 'reminders');
    assert.deepEqual(run(st).when.reminders, []);
    // дату давало только время — ушла вместе с ним
    const only = typed('Бег в 7:00');
    assert.deepEqual(run(q.clearQuick(only, run(only), 'time')).when, { reminders: [] });
  });

  test('ручную дату сняли — закрытое ею слово не срабатывает само', () => {
    let st: State = { ...typed('Хлеб завтра'), manual: { date: FRIDAY } };
    st = q.clearQuick(st, run(st), 'date');
    assert.deepEqual([run(st).title, run(st).when.date], ['Хлеб завтра', undefined]);
  });

  test('напоминания выбраны для времени, а время убрали — полуночного напоминания нет', () => {
    const manual = { reminders: [0], remindersTimed: true };
    assert.deepEqual(one('Бег завтра в 7:00', { manual }).when.reminders, [0]);
    assert.deepEqual(one('Бег завтра', { manual }).when.reminders, [540]);
    assert.deepEqual(one('Бег завтра', { manual: { reminders: [], remindersTimed: true } }).when.reminders, []);
  });
});

describe('окно выбора даты и обратно', () => {
  /** открыть окно, сделать шаги, «Готово» */
  const pick = (st: State, fn: (d: ReturnType<typeof q.quickDraft>) => ReturnType<typeof q.quickDraft>, o: Opts = {}) => {
    const r = run(st, o);
    const draft = fn(q.quickDraft(r));
    const next = q.applyWhen(st, r, draft, prefs);
    const { date, time, duration, reminders, repeat, alarm } = run(next, o).when;
    assert.deepEqual({ date, time, duration, reminders, repeat, alarm }, w.draftWhen(draft), 'сохранится ровно то, что было в окне');
    return next;
  };

  test('ничего не изменили — ничего и не закрепилось', () => {
    for (const text of ['Хлеб', 'Созвон завтра с 14 до 16 каждую неделю напомнить за 15 минут', 'Чай через 2 часа', 'Бег каждое 20 число'])
      assert.deepEqual(pick(typed(text), (d) => d).manual, {}, text);
  });

  test('меняется только изменённое: остальные слова по-прежнему работают', () => {
    const st = pick(typed('Созвон завтра в 15:00'), (d) => w.setDuration(d, 45));
    assert.deepEqual([st.manual, run(st).title], [{ duration: 45 }, 'Созвон']);
    // день сменили руками — слово «завтра» описывало прежний и ушло из текста; время по-прежнему из слов
    const day = pick(typed('Созвон завтра в 15:00'), (d) => w.setDate(d, FRIDAY, ctx));
    assert.deepEqual([day.manual, day.text, run(day).title, run(day).when.time], [{ date: FRIDAY }, 'Созвон в 15:00', 'Созвон', '15:00']);
  });

  test('слова перестали действовать — остальное, что они задавали, не теряется', () => {
    const a = pick(typed('Созвон с 14 до 16'), (d) => w.setTime(d, '15:00', ctx));
    assert.deepEqual([run(a).when.duration, run(a).title, a.text], [120, 'Созвон', 'Созвон']);
    const b = pick(typed('Созвон с 14 до 16'), (d) => w.setDuration(d, undefined));
    assert.deepEqual([run(b).when.time, run(b).title], ['14:00', 'Созвон']);
    const c = pick(typed('Чай через 2 часа'), (d) => w.setTime(d, '13:00', ctx));
    assert.deepEqual([run(c).when.date, run(c).title], [TODAY, 'Чай']);
    pick(typed('Аренда каждое 20 число'), (d) => w.setRepeat(d, undefined, ctx));
    pick(typed('Аренда каждое 20 число'), (d) => w.setDate(d, '2026-12-25', ctx));
    pick(typed('Бег завтра в 7:00 напомнить за 15 минут'), (d) => w.clearTime(d, ctx));
    pick(typed('Бег завтра в 7:00'), (d) => w.setReminders(d, []));
    pick(typed('Бег завтра в 7:00'), (d) => w.setAlarm(d, true, ctx));
  });

  test('«Без даты» в окне — слова возвращаются в название, место дату не подставит', () => {
    const o = { preset: { date: TODAY, time: '14:00' } };
    const st = pick(typed('Созвон завтра'), (d) => w.clearDate(d), o);
    assert.deepEqual([run(st, o).title, st.manual], ['Созвон завтра', { noDate: true }]);
    // и снова выбрали
    const back = pick(st, (d) => w.setDate(d, FRIDAY, ctx), o);
    assert.deepEqual([run(back, o).when.date, run(back, o).when.time], [FRIDAY, undefined]);
  });

  test('время без даты на экране другого дня: сохранится тот день, что был в окне', () => {
    const o = { preset: { hintDate: FRIDAY } };
    const st = pick(typed('Созвон'), (d) => w.setTime(d, '18:00', ctx), o);
    assert.deepEqual([run(st, o).when.date, st.manual.implied], [TODAY, true]);
    const late = pick(typed('Созвон'), (d) => w.setTime(d, '08:00', ctx), o);
    assert.equal(run(late, o).when.date, TOMORROW);
    // повтор поставил день, повтор сняли — снова без даты
    const rep = pick(typed('Созвон'), (d) => w.setRepeat(d, { freq: 'daily', interval: 1 }, ctx), o);
    assert.equal(run(rep, o).when.date, TODAY);
  });

  test('написанную дату нажали ещё раз — слово по-прежнему вырезано', () => {
    const st = typed('Хлеб завтра');
    assert.equal(q.setQuickDate(st, run(st), TOMORROW), st);
    const friday = q.setQuickDate(st, run(st), FRIDAY);
    assert.deepEqual([friday.text, run(friday).title, run(friday).when.date], ['Хлеб', 'Хлеб', FRIDAY]);
    // напоминание из текста оживает вместе с датой
    const rem = typed('Отчёт напомнить за 1 день');
    const on = run(q.setQuickDate(rem, run(rem), FRIDAY));
    assert.deepEqual([on.title, on.when.reminders], ['Отчёт', [-900]]);
  });
});

describe('серия задач подряд', () => {
  test('после отправки «когда» снова без даты; список и теги остаются на всю серию', () => {
    let st: State = { ...typed('Раз'), manual: { listId: 'home', tags: ['срочно'], tagsOff: ['еда'], priority: 1 } };
    st = q.setQuickDate(st, run(st), FRIDAY);
    const r = run(st);
    st = q.applyWhen(st, r, w.setRepeat(w.setReminders(w.setTime(q.quickDraft(r), '18:00', ctx), [-30]), { freq: 'daily', interval: 1 }, ctx), prefs);
    assert.equal(run(st).when.time, '18:00');
    st = q.afterAdd(st);
    assert.deepEqual(st, { text: '', rejected: [], manual: { listId: 'home', tags: ['срочно'], tagsOff: ['еда'] } });
    const two = run(q.typeQuick(st, 'Два'), { preset: { tags: ['еда', 'дом'] } });
    assert.deepEqual([two.when, two.listId, two.tags, two.priority], [{ reminders: [] }, 'home', ['дом', 'срочно'], 0]);
  });

  test('место «+» после первой задачи только подсказывает свой день', () => {
    const preset = { date: FRIDAY, time: '14:00', duration: 30, reminders: [0], listId: 'work', tags: ['дом'] };
    const next = q.nextPreset(preset);
    assert.deepEqual(next, { listId: 'work', tags: ['дом'], hintDate: FRIDAY });
    const two = run(q.typeQuick(q.afterAdd(typed('Раз')), 'Два'), { preset: next });
    assert.deepEqual([two.when.date, two.hint, two.listId], [undefined, FRIDAY, 'work']);
    // подсказка остаётся своей, «без места» — пусто
    assert.deepEqual(q.nextPreset({ hintDate: TODAY }), { hintDate: TODAY });
    assert.deepEqual(q.nextPreset({}), {});
  });

  test('«+» на экране дня: день — подсказка', () => {
    assert.deepEqual(q.asHint({ date: TODAY, listId: 'work' }), { listId: 'work', hintDate: TODAY });
    assert.deepEqual(q.asHint({ tags: ['дом'] }), { tags: ['дом'] });
  });

  test('слова одной задачи не переходят в другую', () => {
    let st = typed('Хлеб завтра');
    st = q.rejectPart(st, run(st).parts[0]);
    assert.deepEqual(q.afterAdd(st), q.emptyQuick());
  });
});

describe('страница «Теги»', () => {
  test('сняли #тег из текста — слова остались; включили снова — опять тег, без слов в названии и без двойника', () => {
    let st = typed('Купить подарок #дом');
    st = q.setQuickTags(st, run(st), []);
    let r = run(st);
    assert.deepEqual([r.title, r.tags, st.manual.tags], ['Купить подарок #дом', [], undefined]);
    st = q.setQuickTags(st, r, ['дом']);
    r = run(st);
    assert.deepEqual([r.title, r.tags, st.rejected, st.manual.tags], ['Купить подарок', ['дом'], [], undefined]);
  });

  test('тег из текста не становится выбором человека: стёрли слово — тег ушёл; свои и теги места — как выбрали', () => {
    let st = typed('Хлеб #дом');
    st = q.setQuickTags(st, run(st, { preset: { tags: ['еда'] } }), ['дом', 'срочно'], ['еда']);
    assert.deepEqual([st.manual.tags, st.manual.tagsOff], [['срочно'], ['еда']]);
    st = q.typeQuick(st, 'Хлеб');
    assert.deepEqual(run(st, { preset: { tags: ['еда'] } }).tags, ['срочно']);
  });
});

describe('ручная правка после распознавания', () => {
  test('время сменили руками — слова времени ушли, отклонённые слова сдвинулись вместе с текстом', () => {
    let st = typed('Читать Завтра была война завтра в 18:00');
    st = q.rejectPart(st, run(st).parts.find((x) => x.text === 'Завтра')!);
    const r = run(st);
    assert.deepEqual([r.when.date, r.when.time], [TOMORROW, '18:00']);
    st = q.applyWhen(st, r, w.setTime(q.quickDraft(r), '19:30', ctx), prefs);
    assert.equal(st.text, 'Читать Завтра была война завтра');
    assert.deepEqual([run(st).title, run(st).when.date, run(st).when.time], ['Читать Завтра была война', TOMORROW, '19:30']);
    assert.deepEqual(st.rejected.map((x) => x.text), ['Завтра']);
  });

  test('«×» и «Весь день» слова не стирают: они остаются в названии', () => {
    const st = typed('Бег завтра в 7:00');
    const r = run(st);
    const allDay = q.applyWhen(st, r, w.clearTime(q.quickDraft(r), ctx), prefs);
    assert.deepEqual([allDay.text, run(allDay).title, run(allDay).when.time], ['Бег завтра в 7:00', 'Бег в 7:00', undefined]);
    assert.equal(q.clearQuick(st, r, 'date').text, 'Бег завтра в 7:00');
  });

  test('ручной выбор раньше текста: набранное потом остаётся словами', () => {
    let st = typed('Созвон');
    st = q.setQuickDate(st, run(st), FRIDAY);
    st = q.typeQuick(st, 'Созвон завтра в 18:00');
    const r = run(st);
    assert.deepEqual([r.when.date, r.when.time, r.title], [FRIDAY, '18:00', 'Созвон завтра']);
  });

  test('«Узнавать даты» выключено: слова «когда» остаются, #тег, ~список и !1 работают', () => {
    const r = one('Созвон завтра в 18:00 каждый день #дом ~Работа !1', { plain: true });
    assert.deepEqual([r.title, r.when, r.tags, r.listId, r.priority], ['Созвон завтра в 18:00 каждый день', { reminders: [] }, ['дом'], 'work', 1]);
    assert.deepEqual(r.parts.map((x) => x.kind).sort(), ['list', 'priority', 'tag']);
  });

  test('«в 5 офисов» — не время; «ертең 18:00» и «tomorrow at 10:00» — дата и время', () => {
    assert.deepEqual(one('Заказать пиццу в 5 офисов').when, { reminders: [] });
    const kk = one('Кездесу ертең 18:00');
    assert.deepEqual([kk.title, kk.when.date, kk.when.time], ['Кездесу', TOMORROW, '18:00']);
    const en = one('Call Anna tomorrow at 10:00');
    assert.deepEqual([en.title, en.when.date, en.when.time], ['Call Anna', TOMORROW, '10:00']);
  });
  test('«по будням до 30 ноября» — повтор до 30-го с ближайшего буднего дня, а не задача на 30-е', () => {
    const r = one('Планёрка по будням до 30 ноября');
    assert.equal(r.title, 'Планёрка');
    assert.deepEqual([r.when.date, r.dateFrom, r.when.repeat?.until, r.when.repeat?.weekdays], [TODAY, 'repeat', '2026-11-30', [1, 2, 3, 4, 5]]);
    // без повтора «до 30 ноября» — срок
    assert.equal(one('Отчёт до 30 ноября').when.date, '2026-11-30');
    // отклонили «по будням» — «до 30 ноября» снова день задачи
    const st = typed('Планёрка по будням до 30 ноября');
    const off = run(q.rejectPart(st, run(st).parts.find((x) => x.kind === 'repeat')!));
    assert.deepEqual([off.when.date, off.when.repeat], ['2026-11-30', undefined]);
  });
});
