/** График смен: схемы, ночь через полночь, подмены и отпуска, перевод часов, итоги, напоминания, .ics */
process.env.TZ ??= 'Europe/Berlin';
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/srcHooks.ts';
import type { ShiftBook, ShiftCode, ShiftDay, ShiftPlan } from '../src/shifts/model.ts';

const M = await import('../src/shifts/model.ts');
const T = await import('../src/shifts/text.ts');
const { shiftsIcs } = await import('../src/shifts/ics.ts');
const { addDaysYmd } = await import('../src/utils/mapTasks.ts');

let n = 0;
const uid = () => `r${++n}`;
const plan = (p: Partial<ShiftPlan> = {}): ShiftPlan => ({ id: 'p', name: 'Работа', color: '#3b82f6', cycle: ['d', 'd', 'o', 'o'], start: '2026-06-01', hours: {}, createdAt: 1, updatedAt: 1, ...p });
const book = (p: Partial<ShiftPlan> = {}, days: ShiftDay[] = []): ShiftBook => M.bookOf(plan(p), days);
/** Применить правку дней, как это делает хранилище */
function patched(b: ShiftBook, ...patches: { put: ShiftDay[]; drop: string[] }[]): ShiftBook {
  let days = [...b.byDate.values(), ...b.ranges];
  for (const p of patches) {
    const ids = new Set([...p.drop, ...p.put.map((x) => x.id)]);
    days = [...days.filter((x) => !ids.has(x.id)), ...p.put];
  }
  return M.bookOf(b, days);
}
const line = (b: ShiftBook, from: string, len: number) =>
  Array.from({ length: len }, (_, i) => {
    const s = M.shiftOn(b, addDaysYmd(from, i));
    return s.state === 'work' ? s.code : s.state === 'off' ? 'o' : s.state === 'none' ? '-' : s.state === 'vac' ? 'V' : 'S';
  }).join('');

describe('схема', () => {
  test('2/2, сутки через трое, пятидневка, вахта; раньше первой смены ничего нет', () => {
    assert.equal(line(book(), '2026-05-30', 10), '--ddooddoo');
    assert.equal(line(book({ cycle: ['f', 'o', 'o', 'o'] }), '2026-06-01', 9), 'fooofooof');
    // начало с понедельника 2026-06-01: суббота и воскресенье — выходные
    assert.equal(line(book({ cycle: ['d', 'd', 'd', 'd', 'd', 'o', 'o'] }), '2026-06-05', 4), 'dood');
    const w = book({ cycle: M.block('n', 15, 15) });
    assert.equal(line(w, '2026-06-01', 31), 'n'.repeat(15) + 'o'.repeat(15) + 'n');
    assert.equal(line(book({ until: '2026-06-02' }), '2026-06-01', 3), 'dd-');
  });

  test('далёкие дни считаются без перевода часов: через год цикл не сдвинулся', () => {
    // 2026-06-01 + 400 дней = 2027-07-06, 400 кратно 4 — снова первый день цикла
    assert.equal(addDaysYmd('2026-06-01', 400), '2027-07-06');
    assert.equal(line(book(), '2027-07-06', 4), 'ddoo');
    // каждая неделя перевода часов — подряд, без пропусков
    assert.equal(line(book({ start: '2026-03-27' }), '2026-03-27', 8), 'ddooddoo');
    assert.equal(line(book({ start: '2026-10-23' }), '2026-10-23', 8), 'ddooddoo');
  });

  test('готовые схемы узнаются, вид смены у «2/2» не важен', () => {
    for (const p of M.PRESETS) assert.equal(M.presetOf(p.cycle), p.id);
    assert.equal(M.presetOf(['n', 'n', 'o', 'o']), '2x2');
    assert.equal(M.presetOf(['f', 'o', 'o', 'o']), 'f3');
    assert.equal(M.presetOf(['d', 'o', 'n']), null);
    assert.equal(M.defaultStart(M.block('d', 5, 2), '2026-12-29'), '2026-12-28');
    assert.equal(M.defaultStart(M.block('d', 2, 2), '2026-12-29'), '2026-12-29');
  });

  test('испорченная запись не роняет расчёт', () => {
    const bad = [{ id: 'x', name: 'x' }, { ...plan(), cycle: ['d', 'zzz', 'o'] as ShiftCode[] }] as ShiftPlan[];
    const list = M.shiftBooks({ shifts: bad });
    assert.equal(list.length, 1);
    assert.equal(line(list[0], '2026-06-01', 3), 'doo');
  });
});

describe('часы и полночь', () => {
  test('ночная смена занимает вечер одного дня и утро следующего', () => {
    const b = book({ cycle: ['n', 'o', 'o', 'o'] });
    assert.deepEqual(M.piecesOn(b, '2026-06-01'), [{ date: '2026-06-01', code: 'n', start: 1200, end: 1440, tail: false }]);
    assert.deepEqual(M.piecesOn(b, '2026-06-02'), [{ date: '2026-06-01', code: 'n', start: 0, end: 480, tail: true }]);
    assert.deepEqual(M.piecesOn(b, '2026-06-03'), []);
  });

  test('две ночи подряд: во второй день — и хвост, и новая смена', () => {
    const b = book({ cycle: ['n', 'n', 'o', 'o'] });
    assert.deepEqual(M.piecesOn(b, '2026-06-02').map((p) => [p.start, p.end, p.tail]), [[0, 480, true], [1200, 1440, false]]);
  });

  test('сутки — 24 часа, вечер до полуночи не даёт хвоста', () => {
    assert.deepEqual(M.spanOf({ from: '08:00', to: '08:00' }), { start: 480, dur: 1440 });
    assert.deepEqual(M.spanOf({ from: '16:00', to: '00:00' }), { start: 960, dur: 480 });
    const b = book({ cycle: ['e', 'o'] });
    assert.deepEqual(M.piecesOn(b, '2026-06-02'), []);
  });

  test('какая смена идёт сейчас', () => {
    const b = book({ cycle: ['n', 'o', 'o', 'o'] });
    assert.equal(M.runningShift(b, '2026-06-02', 479)?.tail, true);
    assert.equal(M.runningShift(b, '2026-06-02', 480), undefined);
    assert.equal(M.runningShift(b, '2026-06-01', 1199), undefined);
    assert.equal(M.runningShift(b, '2026-06-01', 1200)?.tail, false);
  });
});

describe('изменить день', () => {
  test('подмена и лишняя смена: схема дальше не сдвигается', () => {
    const b = patched(book(), M.setDayPatch(book(), '2026-06-02', 'o'), M.setDayPatch(book(), '2026-06-03', 'n'));
    assert.equal(line(b, '2026-06-01', 8), 'donoddoo');
  });

  test('выбрали то же, что по графику, — исключения нет; вернули «По графику» — запись ушла', () => {
    const b = book();
    assert.deepEqual(M.setDayPatch(b, '2026-06-01', 'd'), { put: [], drop: [] });
    assert.deepEqual(M.setDayPatch(b, '2026-06-03', 'o'), { put: [], drop: [] });
    const c = patched(b, M.setDayPatch(b, '2026-06-01', 'n'));
    assert.deepEqual(M.setDayPatch(c, '2026-06-01', 'plan').drop, ['p:2026-06-01']);
    // другие часы — уже исключение
    assert.equal(M.setDayPatch(b, '2026-06-01', 'd', { from: '10:00', to: '20:00' }).put[0].hours?.from, '10:00');
  });

  test('поменялся сменой: выходной здесь, такая же смена — там', () => {
    const b0 = book({ cycle: ['n', 'n', 'o', 'o'], hours: { n: { from: '21:00', to: '09:00' } } });
    const b = patched(b0, M.swapPatch(b0, '2026-06-02', '2026-06-04'));
    assert.equal(line(b, '2026-06-01', 6), 'noonnn');
    assert.equal(M.shiftOn(b, '2026-06-04').hours!.from, '21:00');
  });

  test('отпуск промежутком: внутри один день можно вернуть по графику', () => {
    const b0 = book();
    let b = patched(b0, M.rangePatch(b0, 'vac', '2026-06-02', '2026-06-06', uid));
    assert.equal(line(b, '2026-06-01', 8), 'dVVVVVoo');
    b = patched(b, M.setDayPatch(b, '2026-06-05', 'plan'));
    assert.equal(line(b, '2026-06-01', 8), 'dVVVdVoo');
  });

  test('отпуск поверх старой подмены убирает её; соседние отпуска сливаются', () => {
    const b0 = book();
    let b = patched(b0, M.setDayPatch(b0, '2026-06-03', 'n'));
    b = patched(b, M.rangePatch(b, 'vac', '2026-06-04', '2026-06-02', uid));
    assert.equal(line(b, '2026-06-01', 5), 'dVVVd');
    b = patched(b, M.rangePatch(b, 'vac', '2026-06-04', '2026-06-06', uid));
    assert.equal(b.ranges.length, 1);
    assert.deepEqual([b.ranges[0].date, b.ranges[0].to], ['2026-06-02', '2026-06-06']);
  });

  test('больничный внутри отпуска виден поверх, отпуск вокруг цел; отпуск поверх больничного его обрезает', () => {
    const b0 = book();
    let b = patched(b0, M.rangePatch(b0, 'vac', '2026-06-01', '2026-06-08', uid));
    b = patched(b, M.rangePatch(b, 'sick', '2026-06-03', '2026-06-04', uid));
    assert.equal(line(b, '2026-06-01', 8), 'VVSSVVVV');
    let c = patched(b0, M.rangePatch(b0, 'sick', '2026-06-01', '2026-06-08', uid));
    c = patched(c, M.rangePatch(c, 'vac', '2026-06-04', '2026-06-05', uid));
    assert.equal(line(c, '2026-06-01', 8), 'SSSVVSSS');
  });

  test('правка промежутка сохраняет запись, один день превращает её в обычное исключение', () => {
    const b0 = book();
    const b = patched(b0, M.rangePatch(b0, 'vac', '2026-06-02', '2026-06-06', uid));
    const id = b.ranges[0].id;
    const longer = M.rangePatch(b, 'vac', '2026-06-02', '2026-06-10', uid, id);
    assert.deepEqual([longer.put[0].id, longer.drop], [id, []]);
    const one = M.rangePatch(b, 'vac', '2026-06-03', '2026-06-03', uid, id);
    assert.equal(line(patched(b, one), '2026-06-01', 5), 'ddVod');
  });

  test('новая схема с сегодняшнего дня не переписывает прошлое, даже дважды', () => {
    const p1 = M.changeScheme(plan(), { cycle: ['n', 'o'], start: '2026-06-05', hours: {} }, '2026-06-05', uid);
    const b1 = M.bookOf(p1, []);
    assert.equal(line(b1, '2026-06-01', 8), 'ddoonono');
    const p2 = M.changeScheme(p1, { cycle: ['f', 'o', 'o'], start: '2026-06-08', hours: {} }, '2026-06-08', uid);
    assert.equal(line(M.bookOf(p2, []), '2026-06-01', 10), 'ddoonon' + 'foo');
  });
});

describe('итоги', () => {
  test('месяц: смены, часы, ночные, отпуск; смена относится ко дню начала', () => {
    const b0 = book({ cycle: ['d', 'n', 'o', 'o'], rate: { v: 1000, per: 'h', cur: 'KZT' } });
    const t = M.shiftTotals(b0, '2026-06-01', '2026-06-30');
    assert.deepEqual(t, { shifts: 16, minutes: 16 * 720, nights: 8, vac: 0, sick: 0, pay: 16 * 12 * 1000 });
    const b = patched(b0, M.rangePatch(b0, 'vac', '2026-06-01', '2026-06-04', uid));
    assert.deepEqual([M.shiftTotals(b, '2026-06-01', '2026-06-30').shifts, M.shiftTotals(b, '2026-06-01', '2026-06-30').vac], [14, 4]);
  });

  test('ночь перевода часов — те же 12 часов по стенным часам; ставка за смену', () => {
    const b = book({ cycle: ['n'], start: '2026-03-28', until: '2026-03-28', rate: { v: 50, per: 's', cur: 'EUR' } });
    const t = M.shiftTotals(b, '2026-03-01', '2026-03-31');
    assert.deepEqual([t.minutes, t.pay], [720, 50]);
  });
});

describe('напоминания', () => {
  const at = (s: string) => new Date(s).getTime();
  test('за час и накануне вечером; в отпуске и выходной молчат', () => {
    const b0 = book({ remind: [60], eve: '20:00' });
    const all = M.shiftAlerts(b0, at('2026-06-01T00:00'), at('2026-06-05T23:59'));
    assert.deepEqual(all.map((x) => [x.date, x.before, new Date(x.at).toTimeString().slice(0, 5)]), [
      ['2026-06-01', 60, '07:00'],
      ['2026-06-02', 'eve', '20:00'],
      ['2026-06-02', 60, '07:00'],
      ['2026-06-05', 'eve', '20:00'],
      ['2026-06-05', 60, '07:00'],
      ['2026-06-06', 'eve', '20:00'],
    ]);
    const vac = patched(b0, M.rangePatch(b0, 'vac', '2026-06-01', '2026-06-06', uid));
    assert.deepEqual(M.shiftAlerts(vac, at('2026-06-01T00:00'), at('2026-06-05T23:59')), []);
    assert.deepEqual(M.shiftAlerts({ ...b0, off: true }, at('2026-06-01T00:00'), at('2026-06-05T23:59')), []);
  });

  test('ранняя смена: «за 2 часа» приходит накануне и не теряется на краю окна', () => {
    const b = book({ hours: { d: { from: '01:00', to: '09:00' } }, remind: [120] });
    const all = M.shiftAlerts(b, at('2026-06-01T00:00'), at('2026-06-01T23:59'));
    assert.deepEqual(all.map((x) => [x.date, new Date(x.at).toTimeString().slice(0, 5)]), [['2026-06-02', '23:00']]);
  });

  test('обращение №26: 2/2, 3/3, сутки через трое, день-ночь-48 — дни и напоминание за час до каждой смены', () => {
    const want = {
      '2x2': ['ddooddooddoo', ['07:00', '07:00', '07:00', '07:00', '07:00', '07:00']],
      '3x3': ['dddooodddooo', ['07:00', '07:00', '07:00', '07:00', '07:00', '07:00']],
      f3: ['fooofooofooo', ['07:00', '07:00', '07:00']],
      dn: ['dnoodnoodnoo', ['07:00', '19:00', '07:00', '19:00', '07:00', '19:00']],
    } as const;
    for (const [id, [days, times]] of Object.entries(want)) {
      const b = book({ cycle: M.PRESETS.find((p) => p.id === id)!.cycle, remind: [60] });
      assert.equal(line(b, '2026-06-01', 12), days, id);
      const all = M.shiftAlerts(b, at('2026-06-01T00:00'), at('2026-06-12T23:59'));
      assert.deepEqual(all.map((x) => new Date(x.at).toTimeString().slice(0, 5)), times, id);
      assert.deepEqual(all.map((x) => x.date), [...days].flatMap((c, i) => (c === 'o' ? [] : [addDaysYmd('2026-06-01', i)])), id);
    }
    // «48» — от конца ночной до следующей дневной ровно двое суток
    const b = book({ cycle: M.PRESETS.find((p) => p.id === 'dn')!.cycle });
    const night = M.shiftOn(b, '2026-06-02');
    const day = M.shiftOn(b, '2026-06-05');
    assert.equal(M.momentOf(day.date, day.start!) - M.momentOf(night.date, night.start! + night.dur!), 48 * 3600e3);
  });

  test('тексты: что за смена и когда', () => {
    const b = book({ cycle: ['d', 'n', 'o', 'o'], remind: [60], eve: '20:00' });
    const all = M.shiftAlerts(b, at('2026-06-01T00:00'), at('2026-06-02T23:59'));
    assert.deepEqual(all.map(T.alertTitle), ['Смена в 08:00', 'Завтра в ночь', 'Ночная смена в 20:00']);
    assert.equal(T.alertBody(b, all[0]), 'Работа · 08:00–20:00');
  });
});

describe('строка дня', () => {
  const b = book({ cycle: ['d', 'n', 'o', 'o'] });
  const text = (date: string, now: number | null) => {
    const l = T.dayLine(b, date, now);
    return l && [l.main, l.next].filter(Boolean).join(' · ');
  };
  test('смена, ночь, утро после ночи, выходной', () => {
    assert.equal(text('2026-06-01', 600), 'Смена 08:00–20:00 · завтра в ночь');
    assert.equal(text('2026-06-02', 600), 'Ночная смена 20:00–08:00 · завтра выходной');
    assert.equal(text('2026-06-03', 300), 'Ночная смена до 08:00 · следующая смена — пт, 5 июн');
    assert.equal(text('2026-06-03', 600), 'Выходной · следующая смена — пт, 5 июн');
    assert.equal(text('2026-06-04', 600), 'Выходной · завтра смена с 08:00');
  });
  test('до начала графика и после конца, отпуск', () => {
    assert.equal(text('2026-05-28', 600), 'График начнётся пн, 1 июн');
    assert.equal(T.dayLine(book({ start: '2026-09-01' }), '2026-06-01', 600), null);
    assert.equal(T.dayLine(book({ until: '2026-06-10' }), '2026-06-20', 600), null);
    const v = patched(b, M.rangePatch(b, 'vac', '2026-06-01', '2026-06-14', uid));
    assert.equal(T.dayLine(v, '2026-06-03', 600)?.main, 'Отпуск по 14 июн');
  });
});

describe('.ics', () => {
  test('каждая смена — событие, ночь кончается на следующий день, отпуск — одно событие на весь день', () => {
    const b0 = book({ cycle: ['n', 'o', 'o', 'o'], start: '2026-03-28' });
    const b = patched(b0, M.rangePatch(b0, 'vac', '2026-04-01', '2026-04-03', uid));
    const { text, count } = shiftsIcs([b], '2026-03-28', 9);
    assert.equal(count, 3);
    // 28 марта 20:00 в Берлине — 19:00 UTC, а конец — уже летнее время: 08:00 = 06:00 UTC
    if (process.env.TZ === 'Europe/Berlin') assert.match(text, /DTSTART:20260328T190000Z\r\nDTEND:20260329T060000Z/);
    assert.match(text, /SUMMARY:Работа · Отпуск\r\nDTSTART;VALUE=DATE:20260401\r\nDTEND;VALUE=DATE:20260404/);
    assert.match(text, /UID:shift-p-2026-04-05@supermind/);
  });
});
