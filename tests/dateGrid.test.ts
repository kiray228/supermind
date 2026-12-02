/** Месяц для выбора даты: 6 рядов, переходы года, високосный год, неделя с понедельника, клавиши, загрузка дня */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import * as g from '../src/ui/kit/date/grid.ts';

const wd = (d: string) => g.weekdayOf(d);

describe('monthCells', () => {
  test('любой месяц — ровно 6 рядов по 7 дней подряд, первый день — понедельник, 1-е число внутри первой недели', () => {
    for (let y = 2023; y <= 2030; y++)
      for (let m = 1; m <= 12; m++) {
        const month = `${y}-${String(m).padStart(2, '0')}-01`;
        const c = g.monthCells(month);
        assert.equal(c.length, 42, month);
        assert.equal(wd(c[0]), 1, `${month} начинается с понедельника`);
        for (let k = 1; k < 42; k++) assert.equal(c[k], g.addDays(c[k - 1], 1), `${month}: дни идут подряд`);
        const first = c.indexOf(month);
        assert.ok(first >= 0 && first < 7, `${month}: 1-е число в первом ряду`);
        // последний день месяца тоже в сетке
        const last = `${month.slice(0, 8)}${String(g.daysInMonth(y, m - 1)).padStart(2, '0')}`;
        assert.ok(c.includes(last), `${month}: есть ${last}`);
      }
  });

  test('месяц, который начинается в понедельник, начинается с первой клетки; февраль 2027 (28 дней с пн) — тоже 6 рядов', () => {
    assert.equal(g.monthCells('2027-02-01')[0], '2027-02-01');
    assert.equal(g.monthCells('2027-02-01').length, 42);
    assert.equal(g.monthCells('2027-02-01')[41], '2027-03-14');
  });

  test('ноябрь 2026: с 26 октября по 6 декабря; любой день месяца даёт ту же сетку', () => {
    const c = g.monthCells('2026-11-25');
    assert.equal(c[0], '2026-10-26');
    assert.equal(c[41], '2026-12-06');
    assert.deepEqual(c, g.monthCells('2026-11-01'));
  });

  test('неделя с воскресенья', () => {
    const c = g.monthCells('2026-11-01', 0);
    assert.equal(c[0], '2026-11-01');
    assert.equal(wd(c[0]), 0);
    assert.deepEqual(g.weekdayOrder(0), [0, 1, 2, 3, 4, 5, 6]);
    assert.deepEqual(g.weekdayOrder(1), [1, 2, 3, 4, 5, 6, 0]);
  });

  test('переход года: январь 2027 начинается с 28 декабря 2026', () => {
    const c = g.monthCells('2027-01-01');
    assert.equal(c[0], '2026-12-28');
    assert.equal(c[4], '2027-01-01');
  });

  test('високосный год: 29 февраля 2028 есть, в 2027 — нет', () => {
    assert.ok(g.monthCells('2028-02-01').includes('2028-02-29'));
    assert.ok(!g.monthCells('2027-02-01').includes('2027-02-29'));
    assert.equal(g.daysInMonth(2028, 1), 29);
    assert.equal(g.daysInMonth(2100, 1), 28);
    assert.equal(g.daysInMonth(2000, 1), 29);
  });
});

describe('месяцы подряд', () => {
  test('номер месяца и обратно, через границу года', () => {
    const i = g.monthIndex('2026-12-15');
    assert.equal(g.monthOf(i), '2026-12-01');
    assert.equal(g.monthOf(i + 1), '2027-01-01');
    assert.equal(g.monthOf(i - 12), '2025-12-01');
    assert.equal(g.monthIndex('2027-01-01') - g.monthIndex('2026-12-31'), 1);
  });

  test('addMonths держит конец месяца: 31 января + 1 → 28/29 февраля', () => {
    assert.equal(g.addMonths('2027-01-31', 1), '2027-02-28');
    assert.equal(g.addMonths('2028-01-31', 1), '2028-02-29');
    assert.equal(g.addMonths('2026-11-25', 2), '2027-01-25');
    assert.equal(g.addMonths('2026-01-15', -1), '2025-12-15');
    assert.equal(g.addMonths('2028-02-29', 12), '2029-02-28');
  });

  test('день не уезжает при переходе на летнее время (считаем без пояса)', () => {
    assert.equal(g.addDays('2027-03-27', 1), '2027-03-28');
    assert.equal(g.addDays('2027-03-28', 1), '2027-03-29');
    assert.equal(g.addDays('2026-10-25', 1), '2026-10-26');
  });

  test('разрешённые месяцы по min/max', () => {
    const i = g.monthIndex('2026-11-01');
    assert.ok(g.monthAllowed(i, '2026-11-20', '2027-01-03'));
    assert.ok(!g.monthAllowed(i - 1, '2026-11-20'));
    assert.ok(g.monthAllowed(i + 2, undefined, '2027-01-03'));
    assert.ok(!g.monthAllowed(i + 3, undefined, '2027-01-03'));
  });
});

describe('клавиши', () => {
  test('стрелки — день и неделя, Home/End — края недели, PageUp/PageDown — месяц, с Shift — год', () => {
    const d = '2026-11-25'; // среда
    assert.equal(g.moveKey(d, 'ArrowLeft'), '2026-11-24');
    assert.equal(g.moveKey(d, 'ArrowRight'), '2026-11-26');
    assert.equal(g.moveKey(d, 'ArrowUp'), '2026-11-18');
    assert.equal(g.moveKey(d, 'ArrowDown'), '2026-12-02');
    assert.equal(g.moveKey(d, 'Home'), '2026-11-23');
    assert.equal(g.moveKey(d, 'End'), '2026-11-29');
    assert.equal(g.moveKey(d, 'PageUp'), '2026-10-25');
    assert.equal(g.moveKey(d, 'PageDown'), '2026-12-25');
    assert.equal(g.moveKey(d, 'PageDown', { shift: true }), '2027-11-25');
    assert.equal(g.moveKey('2027-03-31', 'PageUp'), '2027-02-28');
    assert.equal(g.moveKey(d, 'Enter'), null);
  });

  test('за min/max фокус не уходит', () => {
    assert.equal(g.moveKey('2026-11-25', 'ArrowLeft', { min: '2026-11-25' }), '2026-11-25');
    assert.equal(g.moveKey('2026-11-25', 'PageDown', { max: '2026-12-01' }), '2026-12-01');
  });
});

describe('загрузка дня', () => {
  test('0 — ничего, 1–3 — столько же рисок, 4–5 — полоска, 6 и больше — длинная', () => {
    assert.deepEqual(g.loadMark(0), { kind: 'none' });
    assert.deepEqual(g.loadMark(-1), { kind: 'none' });
    assert.deepEqual(g.loadMark(Number.NaN), { kind: 'none' });
    assert.deepEqual(g.loadMark(1), { kind: 'ticks', n: 1 });
    assert.deepEqual(g.loadMark(2), { kind: 'ticks', n: 2 });
    assert.deepEqual(g.loadMark(3), { kind: 'ticks', n: 3 });
    assert.deepEqual(g.loadMark(4), { kind: 'bar' });
    assert.deepEqual(g.loadMark(5), { kind: 'bar' });
    assert.deepEqual(g.loadMark(6), { kind: 'full' });
    assert.deepEqual(g.loadMark(40), { kind: 'full' });
  });
});

describe('листание пальцем', () => {
  test('отпустили без скорости — ближайший месяц; бросок — соседний по направлению, не дальше одного', () => {
    assert.equal(g.pageAfterFling(0.3, 0, 0), 0);
    assert.equal(g.pageAfterFling(0.6, 0, 0), 1);
    assert.equal(g.pageAfterFling(0.1, 0, 3), 1);
    assert.equal(g.pageAfterFling(-0.1, 0, -3), -1);
    assert.equal(g.pageAfterFling(0.2, 0, 40), 1);
    // бросок назад после протяжки вперёд — возвращает
    assert.equal(g.pageAfterFling(0.7, 0, -3), 0);
  });

  test('пойманный на ходу месяц листается от того, где начался жест', () => {
    // поймали между 1 и 2, начало — 2: дальше 3 или назад к 1
    assert.equal(g.pageAfterFling(1.6, 2, -3), 1);
    assert.equal(g.pageAfterFling(1.6, 2, 3), 2);
  });

  test('за разрешённый месяц не уходит', () => {
    assert.equal(g.pageAfterFling(0.2, 0, 5, (i) => i <= 0), 0);
    assert.equal(g.pageAfterFling(-0.4, 0, -5, (i) => i >= 0), 0);
  });
});

test('варианты без повторов по дате: первый остаётся', () => {
  const list = [
    { id: 'today', date: '2026-11-28' },
    { id: 'tomorrow', date: '2026-11-29' },
    { id: 'weekend', date: '2026-12-05' },
    { id: 'week', date: '2026-12-05' },
  ];
  assert.deepEqual(g.uniqueDates(list).map((x) => x.id), ['today', 'tomorrow', 'weekend']);
});
