/** Дневник: «В этот день», «Год в пикселях», вопросы для записи дня и благодарности */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/srcHooks.ts';

const otd = await import('../src/journal/yearsAgo.ts');
const px = await import('../src/journal/pixels.ts');
const pr = await import('../src/journal/prompts.ts');

type Days = Parameters<typeof otd.onThisDay>[0]['days'];
const day = (o: Partial<Days[string]> = {}): Days[string] => ({ journal: '', tasks: [], ...o });
const at = (ymd: string, h = 12) => {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, m - 1, d, h).getTime();
};

describe('«В этот день»', () => {
  test('тот же месяц и число в прошлые годы, пустые годы пропускаются', () => {
    const days: Days = {
      '2025-05-12': day({ mood: '🙂', journal: '  Хороший день, гуляли\nв парке  ' }),
      '2024-05-12': day(), // пустой день
      '2023-05-12': day({ habits: ['h1', 'h2'] }),
      '2023-05-13': day({ mood: '😡' }), // другой день
    };
    const list = otd.onThisDay({ days }, '2026-05-12');
    assert.deepEqual(list.map((e) => e.years), [1, 3]);
    assert.equal(list[0].mood, '🙂');
    assert.equal(list[0].journal, 'Хороший день, гуляли\nв парке');
    assert.equal(list[1].habitCount, 2);
    assert.equal(list[1].ymd, '2023-05-12');
  });

  test('привычки считаются по списку: удалённые и чужие отметки не в счёт', () => {
    const days: Days = { '2025-05-12': day({ habits: ['a', 'gone'] }) };
    const habits = [
      { id: 'a', name: 'Вода', deleted: undefined },
      { id: 'gone', name: 'Старая', deleted: 5 },
    ] as unknown as NonNullable<Parameters<typeof otd.onThisDay>[0]['habits']>;
    assert.equal(otd.onThisDay({ days, habits }, '2026-05-12')[0].habitCount, 1);
  });

  test('записи к отметкам привычек и метки настроения видны; удалённых привычек и стёртых записей нет', () => {
    const days: Days = { '2025-05-12': day({ mood: '😄', factors: ['f:sport'], habitNotes: { a: '40 кг', b: '', gone: 'старое' } }), '2024-05-12': day({ habitNotes: { a: '35 кг' } }) };
    const habits = [
      { id: 'a', name: 'Зал', icon: '🏋️' },
      { id: 'b', name: 'Вода' },
      { id: 'gone', name: 'Старая', deleted: 5 },
    ] as unknown as NonNullable<Parameters<typeof otd.onThisDay>[0]['habits']>;
    const [x, y] = otd.onThisDay({ days, habits }, '2026-05-12');
    assert.deepEqual(x.habitNotes, [{ name: 'Зал', icon: '🏋️', text: '40 кг' }]);
    assert.deepEqual(x.factors, ['f:sport']);
    assert.equal(y.habitNotes?.[0].text, '35 кг', 'день только с записью — тоже день');
  });

  test('сделанные задачи: сколько и три названия; одна задача в день — одна', () => {
    const done = [
      { id: '1', title: 'Отчёт', at: at('2025-05-12', 9) },
      { id: '2', title: 'Звонок', at: at('2025-05-12', 10) },
      { id: '3', title: 'Спорт', at: at('2025-05-12', 11) },
      { id: '4', title: 'Покупки', at: at('2025-05-12', 12) },
      { id: '4', title: 'Покупки', at: at('2025-05-12', 13) },
      { id: '5', title: 'Другой день', at: at('2025-05-13') },
    ];
    const [e] = otd.onThisDay({ days: {}, done }, '2026-05-12');
    assert.equal(e.taskCount, 4);
    assert.deepEqual(e.tasks, ['Отчёт', 'Звонок', 'Спорт']);
  });

  test('заметка дня и итоги архива журнала считаются данными дня', () => {
    const list = otd.onThisDay({ days: {}, notes: { '2024-05-12': 'Встреча с друзьями' }, archive: { '2025-05-12': 7 } }, '2026-05-12');
    assert.deepEqual(list.map((e) => [e.years, e.taskCount, e.note]), [[1, 7, undefined], [2, 0, 'Встреча с друзьями']]);
  });

  test('29 февраля: только високосные годы', () => {
    const days: Days = { '2024-02-29': day({ mood: '😄' }), '2023-02-28': day({ mood: '😐' }), '2020-02-29': day({ journal: 'Високосный' }) };
    assert.deepEqual(otd.onThisDay({ days }, '2028-02-29').map((e) => e.ymd), ['2024-02-29', '2020-02-29']);
    assert.equal(otd.sameDayYearsAgo('2028-02-29', 1), null);
    assert.equal(otd.sameDayYearsAgo('2028-02-29', 4), '2024-02-29');
    assert.equal(otd.sameDayYearsAgo('2026-03-01', 1), '2025-03-01');
  });

  test('ничего нет — пустой список; неверная дата не ломает', () => {
    assert.deepEqual(otd.onThisDay({ days: {} }, '2026-05-12'), []);
    assert.equal(otd.sameDayYearsAgo('вчера', 1), null);
  });

  test('месяц и неделю назад: только то, что написано; 31-го в коротком месяце нет', () => {
    const days: Days = { '2026-04-12': day({ journal: 'Месяц как открылись' }), '2026-05-05': day({ mood: '🙂' }) };
    const done = [{ id: '1', title: 'Дело', at: new Date(2026, 4, 5, 10).getTime() }];
    assert.deepEqual(otd.lately({ days, done }, '2026-05-12').map((e) => [e.near, e.ymd]), [['month', '2026-04-12']]);
    const written = { '2026-05-05': [{ id: 'n', title: 'Идея меню', text: 'завтраки' }] };
    assert.deepEqual(otd.lately({ days, done, written }, '2026-05-12').map((e) => e.near), ['month', 'week']);
    assert.equal(otd.sameDayMonthAgo('2026-05-31'), null);
    assert.equal(otd.sameDayMonthAgo('2026-01-15'), '2025-12-15');
    assert.equal(otd.weekAgo('2026-01-03'), '2025-12-27');
  });

  test('на «Сегодня»: сначала прошлые годы, потом месяц, потом неделя; заметка — если нет записи дня', () => {
    const e = (p: object) => ({ years: 0, ymd: '', journal: '', taskCount: 0, tasks: [], habitCount: 0, ...p }) as Parameters<typeof otd.agoForToday>[0][number];
    const [week, month, year] = [e({ near: 'week' }), e({ near: 'month' }), e({ years: 1 })];
    assert.equal(otd.agoForToday([week, month, year]), year);
    assert.equal(otd.agoForToday([week, month]), month);
    assert.equal(otd.agoForToday([week]), week);
    assert.equal(otd.agoForToday([]), undefined);
    const written = [{ id: 'n', title: 'Идея', text: '' }];
    assert.equal(otd.soleNote(e({ written }))?.id, 'n');
    assert.equal(otd.soleNote(e({ written, journal: 'День' })), undefined);
  });

  test('отрывок: пробелы сжаты, обрезка по слову с «…»', () => {
    assert.equal(otd.snippet('  коротко \n  и ясно '), 'коротко и ясно');
    const s = otd.snippet('слово '.repeat(40), 30);
    assert.ok(s.endsWith('…') && s.length <= 31, s);
    assert.ok(!s.includes('сл…'));
  });

  test('текст заметки дня: без дня недели и раздела задач', () => {
    const blocks = [
      { type: 'p', text: 'Среда' },
      { type: 'h2', text: 'Задачи на день' },
      { type: 'bullet', text: '[[Отчёт]]' },
      { type: 'h2', text: 'Мысли' },
      { type: 'p', text: 'Думал о море' },
      { type: 'p', text: '' },
      { type: 'h2', text: 'Итоги дня' },
      { type: 'p', text: 'Всё успел' },
    ];
    assert.equal(otd.dailyNoteText(blocks, ['задачи на день']), 'Думал о море Всё успел');
  });
});

describe('«Год в пикселях»', () => {
  const days: Days = {
    '2026-01-01': day({ mood: '🤩' }),
    '2026-01-02': day({ mood: '🙂' }),
    '2026-01-03': day({ mood: '🙂' }),
    '2026-02-01': day({ mood: '😡' }),
    '2026-02-02': day({ mood: '😢' }),
    '2026-02-03': day({ mood: '😢' }),
    '2026-02-10': day({ mood: '\u{1F642}️' }), // со служебным знаком
    '2026-03-15': day({ mood: '🦄' }), // незнакомое настроение
    '2025-12-31': day({ mood: '😄' }), // другой год
  };
  const d = px.yearPixels(days, 2026, '2026-03-20');

  test('12 месяцев × 31 строка, несуществующих дней нет', () => {
    assert.equal(d.cells.length, 12);
    assert.ok(d.cells.every((c) => c.length === 31));
    assert.equal(d.cells[1][28], null); // 29 февраля 2026
    assert.equal(d.cells[1][27]?.ymd, '2026-02-28');
    assert.equal(d.cells[3][30], null); // 31 апреля
    assert.equal(d.cells[0][30]?.ymd, '2026-01-31');
    assert.equal(px.yearPixels({}, 2028).cells[1][28]?.ymd, '2028-02-29');
  });

  test('цвет и оценка по настроению; пустые и будущие дни без цвета', () => {
    assert.equal(d.cells[0][0]?.color, px.MOOD_COLORS['🤩']);
    assert.equal(d.cells[0][0]?.score, 5);
    assert.equal(d.cells[1][9]?.mood, '🙂');
    assert.equal(d.cells[2][14]?.color, px.MOOD_OTHER);
    assert.equal(d.cells[2][14]?.score, null);
    assert.equal(d.cells[0][10]?.color, null);
    assert.equal(d.cells[3][0]?.future, true);
    assert.equal(d.cells[2][19]?.future, false);
  });

  test('статистика: отмечено дней, чаще всего, лучший месяц', () => {
    assert.equal(d.marked, 8);
    assert.equal(d.elapsed, 31 + 28 + 20);
    assert.deepEqual(d.top, { mood: '🙂', n: 3 });
    assert.deepEqual(d.counts.map((c) => c.mood), ['🤩', '🙂', '😢', '😡', '🦄']);
    // январь: (5+4+4)/3 — единственный месяц, где не меньше 3 дней с оценкой, и февраль хуже
    assert.equal(d.best?.month, 0);
  });

  test('лучший месяц не определяется по паре дней; пустой год — без цифр', () => {
    const few = px.yearPixels({ '2026-05-01': day({ mood: '🤩' }), '2026-05-02': day({ mood: '🤩' }) }, 2026);
    assert.equal(few.best, null);
    const empty = px.yearPixels({}, 2026);
    assert.equal(empty.marked, 0);
    assert.equal(empty.top, null);
  });

  test('при равенстве «чаще всего» выигрывает настроение получше', () => {
    const t = px.yearPixels({ '2026-05-01': day({ mood: '😢' }), '2026-05-02': day({ mood: '🙂' }) }, 2026);
    assert.equal(t.top?.mood, '🙂');
  });

  test('годы с отметками и подпись дня', () => {
    assert.deepEqual(px.moodYears(days), [2025, 2026]);
    const cell = d.cells[0][0]!;
    const withText = { ...days, '2026-01-01': day({ mood: '🤩', journal: 'Новый   год,\nвстретили дома' }) };
    assert.equal(px.cellCaption(cell, withText).text, 'Новый год, встретили дома');
  });
});

describe('вопросы для дневника', () => {
  test('часть дня: утро до 12:00, вечер с 17:00', () => {
    const h = (x: number) => new Date(2026, 4, 12, x, 0);
    assert.equal(pr.partOfDay(h(6)), 'morning');
    assert.equal(pr.partOfDay(h(11)), 'morning');
    assert.equal(pr.partOfDay(h(12)), 'day');
    assert.equal(pr.partOfDay(h(16)), 'day');
    assert.equal(pr.partOfDay(h(17)), 'evening');
    assert.equal(pr.partOfDay(h(23)), 'evening');
  });

  test('наборы: 8–12 вопросов, без повторов', () => {
    for (const part of ['morning', 'day', 'evening'] as const) {
      const set = pr.promptSet(part);
      assert.ok(set.length >= 8 && set.length <= 12, `${part}: ${set.length}`);
      assert.equal(new Set(set).size, set.length);
      assert.ok(set.every((q) => q.trim().length > 5));
    }
  });

  test('выбор зависит только от даты и не повторяется внутри набора', () => {
    for (const part of ['morning', 'day', 'evening'] as const) {
      for (let i = 1; i <= 40; i++) {
        const ymd = `2026-05-${String((i % 28) + 1).padStart(2, '0')}`;
        const a = pr.promptsFor(part, ymd, 3);
        assert.deepEqual(a, pr.promptsFor(part, ymd, 3));
        assert.equal(new Set(a).size, 3);
      }
    }
    assert.notDeepEqual(pr.promptsFor('evening', '2026-05-12', 3), pr.promptsFor('evening', '2026-05-13', 3));
    assert.equal(pr.promptsFor('evening', '2026-05-12', 99).length, pr.promptSet('evening').length);
    assert.equal(new Set(pr.promptsFor('evening', '2026-05-12', 99)).size, pr.promptSet('evening').length);
  });

  test('утренние и вечерние вопросы разные', () => {
    const m = new Set(pr.promptSet('morning'));
    assert.ok(pr.promptSet('evening').every((q) => !m.has(q)));
  });

  test('вставка вопроса: с новой строки, пустая строка перед, курсор в конце', () => {
    const q = 'Что сегодня получилось?';
    assert.deepEqual(pr.insertPrompt('', q), { text: `${q}\n`, caret: q.length + 1 });
    const r = pr.insertPrompt('Был длинный день.  \n', q);
    assert.equal(r.text, `Был длинный день.\n\n${q}\n`);
    assert.equal(r.caret, r.text.length);
  });

  test('«3 благодарности»: заголовок и три пункта, курсор после «1. »', () => {
    const r = pr.insertGratitude('Утро');
    assert.equal(r.text, `Утро\n\n${pr.gratitudeTitle()}\n1. \n2. \n3. `);
    assert.equal(r.text.slice(0, r.caret).endsWith('\n1. '), true);
    assert.equal(pr.insertGratitude('').text, pr.gratitudeText());
  });

  test('чипы: вопрос, который уже в тексте, не предлагается', () => {
    const first = pr.promptChips('evening', '2026-05-12', '', 2);
    assert.equal(first.length, 2);
    const after = pr.promptChips('evening', '2026-05-12', `текст ${first[0]} ещё`, 2);
    assert.ok(!after.includes(first[0]));
    assert.equal(after.length, 2);
  });
});
