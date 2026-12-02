/** Лента дня: пиксели ↔ минуты, защёлка, каретка 1:1, накладки, первое свободное окно */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import * as tp from '../src/ui/kit/time/tape.ts';

const B = (start: number, end: number, title = 'Дело'): tp.Busy => ({ start, end, title });
const hm = (s: string) => +s.slice(0, 2) * 60 + +s.slice(3);

describe('пиксели и защёлка', () => {
  test('8 px = 5 минут, час — 96 px, сутки — 2304 px', () => {
    assert.equal(tp.xOf(5), 8);
    assert.equal(tp.xOf(60), 96);
    assert.equal(tp.TAPE_W, 2304);
    assert.equal(tp.scrollFor(hm('17:00')), 1632);
  });
  test('под меткой — ближайшие 5 минут; за краями — 00:00 и 24:00', () => {
    assert.equal(tp.minAt(1632), 1020);
    assert.equal(tp.minAt(1635.9), 1020);
    assert.equal(tp.minAt(1636.1), 1025);
    assert.equal(tp.minAt(-40), 0);
    assert.equal(tp.minAt(99999), 1440);
  });
  test('защёлки — на каждой риске: 289 рисок, часы и четверти отмечены', () => {
    assert.equal(tp.TICKS.length, 289);
    assert.equal(tp.tickKind(60), 'h');
    assert.equal(tp.tickKind(45), 'q');
    assert.equal(tp.tickKind(50), '');
  });
});

describe('метка двигает активный конец', () => {
  test('начало: длительность сохраняется', () => {
    assert.deepEqual(tp.moveStart({ start: 1020, dur: 90 }, 1092), { start: 1090, dur: 90 });
  });
  test('на краю суток длительность не сокращается молча', () => {
    assert.deepEqual(tp.moveStart({ start: 1020, dur: 90 }, 1435), { start: 1435, dur: 90 });
    assert.deepEqual(tp.moveStart({ start: 1020, dur: 90 }, 1500), { start: 1435, dur: 90 });
    assert.deepEqual(tp.moveStart({ start: 1435, dur: 90 }, hm('18:10')), { start: hm('18:10'), dur: 90 });
  });
  test('конец: не раньше начала + 5 мин и не позже полуночи', () => {
    assert.deepEqual(tp.moveEnd({ start: 1020, dur: 90 }, 1140), { start: 1020, dur: 120 });
    assert.deepEqual(tp.moveEnd({ start: 1020, dur: 90 }, 900), { start: 1020, dur: 5 });
    assert.deepEqual(tp.moveEnd({ start: 1020, dur: 90 }, 2000), { start: 1020, dur: 420 });
  });
  test('где стоит метка: конец за полночью — у края ленты', () => {
    assert.equal(tp.needleMin({ start: 1400, dur: 90 }, 'end'), 1440);
    assert.equal(tp.needleMin({ start: 1400, dur: 90 }, 'start'), 1400);
  });
  test('стрелки и колёсико', () => {
    assert.deepEqual(tp.nudge({ start: 600, dur: 60 }, 'start', 5), { start: 605, dur: 60 });
    assert.deepEqual(tp.nudge({ start: 600, dur: 60 }, 'end', -60), { start: 600, dur: 5 });
    assert.deepEqual(tp.wheelSteps(0, 100), { steps: 1, acc: 0 });
    assert.deepEqual(tp.wheelSteps(0, -3, true), { steps: -1, acc: 0 });
    const a = tp.wheelSteps(0, 30);
    assert.equal(a.steps, 0);
    assert.deepEqual(tp.wheelSteps(a.acc, 30), { steps: 1, acc: 10 });
  });
});

describe('каретка 1:1', () => {
  test('72 px → +45 мин', () => {
    assert.deepEqual(tp.dragCap({ start: 1020, dur: 90 }, 'start', 72), { start: 1020, dur: 135 });
  });
  test('8 px = 5 мин в обе стороны, не короче 5 мин', () => {
    assert.deepEqual(tp.dragCap({ start: 1020, dur: 90 }, 'start', -8), { start: 1020, dur: 85 });
    assert.deepEqual(tp.dragCap({ start: 1020, dur: 90 }, 'start', -400), { start: 1020, dur: 5 });
    assert.deepEqual(tp.dragCap({ start: 1020, dur: 0 }, 'start', 48), { start: 1020, dur: 30 });
  });
  test('активен конец: каретка у начала двигает начало, конец стоит', () => {
    assert.deepEqual(tp.dragCap({ start: 1020, dur: 90 }, 'end', -72), { start: 975, dur: 135 });
    assert.deepEqual(tp.dragCap({ start: 1020, dur: 90 }, 'end', 400), { start: 1105, dur: 5 });
  });
});

describe('накладки и свободное время', () => {
  const day = [B(600, 645, 'Созвон'), B(hm('18:30'), hm('19:25'), 'Тренировка'), B(hm('19:00'), hm('20:00'), 'Ужин')];
  test('пересечения отрезка обрезаны по нему', () => {
    assert.deepEqual(tp.overlaps(day, hm('18:00'), hm('19:10')).map((b) => [b.start, b.end, b.title]), [
      [hm('18:30'), hm('19:10'), 'Тренировка'],
      [hm('19:00'), hm('19:10'), 'Ужин'],
    ]);
    assert.deepEqual(tp.overlaps(day, 700, 700), []);
  });
  test('минуты накладки не считаются дважды', () => {
    assert.equal(tp.clashMinutes(day, hm('18:00'), hm('19:10')), 40);
    assert.equal(tp.clashMinutes(day, hm('17:00'), hm('18:00')), 0);
    assert.equal(tp.clashMinutes(day, hm('18:00'), hm('19:25')), 55);
  });
  test('свободно до: первое дело после конца', () => {
    assert.equal(tp.nextBusy(day, hm('17:30'))?.title, 'Тренировка');
    assert.equal(tp.nextBusy(day, hm('20:30')), undefined);
  });
  test('свободные промежутки', () => {
    assert.deepEqual(tp.freeGaps(day, 540, 1440), [
      [540, 600],
      [645, hm('18:30')],
      [hm('20:00'), 1440],
    ]);
  });
  test('первое свободное окно нужной длины, кратно 5', () => {
    assert.equal(tp.freeSlot(day, 30, 545), 545);
    assert.equal(tp.freeSlot(day, 60, 545), 645, 'до созвона только 55 мин');
    assert.equal(tp.freeSlot([B(600, 647)], 30, 590), 650);
    assert.equal(tp.freeSlot(day, 120, hm('17:00')), hm('20:00'));
    assert.equal(tp.freeSlot([B(0, 1440)], 30, 0), undefined);
  });
  test('«Сдвинуть на …»: ближайшее к желаемому, при равенстве — позже, не раньше min', () => {
    // хотели 18:30 на час: раньше — 17:30 (окно до 18:30), позже — 20:00: ближе 17:30
    assert.equal(tp.freeNear(day, hm('18:30'), 60, 545), hm('17:30'));
    // хотели 18:45 на 1,5 ч: раньше — 17:00 (1 ч 45 до), позже — 20:00 (1 ч 15 после)
    assert.equal(tp.freeNear(day, hm('18:45'), 90, 545), hm('20:00'));
    assert.equal(tp.freeNear([B(600, 660)], 600, 60, 0), 660, 'одинаково близко — позже');
    assert.equal(tp.freeNear(day, 590, 30, 600), 645, 'не в прошлом');
  });
  test('«Указать время»: сегодня — не в прошлом, в другой день — с 9:00', () => {
    assert.equal(tp.searchFrom(true, 545), 550);
    assert.equal(tp.searchFrom(true, 540), 545);
    assert.equal(tp.searchFrom(false, 545), 540);
    assert.equal(tp.firstFreeTime(day, 30, true, 545), 550);
    assert.equal(tp.firstFreeTime(day, 60, true, 545), 645);
    assert.equal(tp.firstFreeTime(day, 60, true, 580), 645);
    assert.equal(tp.firstFreeTime(day, 60, false, 900), 540);
    assert.equal(tp.firstFreeTime([B(0, 1440)], 60, true, 545), 550, 'занято всё — просто ближайшее');
    assert.equal(tp.firstFreeTime([], 60, true, 1439), 1435);
  });
  test('занятость из busyIntervals', () => {
    const out = tp.busyOf([{ id: 'a', title: 'X', start: 1, end: 2 }], () => '#f00');
    assert.deepEqual(out, [{ start: 1, end: 2, title: 'X', color: '#f00' }]);
  });
});

test('«колокол»: путь замкнут и начинается с закрытого верха', () => {
  const p = tp.bellPath(190, 27);
  assert.match(p, /^M0 0H190V27C/);
  assert.match(p, /Z$/);
});

describe('busyLanes: пересекающиеся дела — двумя рядами', () => {
  const b = (start: number, end: number) => B(start, end);
  test('одиночные дела — во всю высоту', () => {
    assert.deepEqual(tp.busyLanes([b(600, 660), b(700, 760)]), [-1, -1]);
  });
  test('пара пересекающихся — верхний и нижний ряд, соседнее одиночное — во всю высоту', () => {
    assert.deepEqual(tp.busyLanes([b(600, 700), b(650, 720), b(800, 830)]), [0, 1, -1]);
  });
  test('третье одновременное встаёт в ряд, который освободился раньше', () => {
    assert.deepEqual(tp.busyLanes([b(600, 700), b(610, 640), b(650, 690)]), [0, 1, 1]);
  });
  test('порядок входа не важен', () => {
    assert.deepEqual(tp.busyLanes([b(650, 720), b(600, 700)]), [1, 0]);
  });
});
