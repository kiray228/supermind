/** Свайп строки: место под пальцем и чем кончается жест */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import './tsResolve.ts';

const { swipeArmed, swipeEnd, swipePos, swipeRaw, SWIPE_OPEN, SWIPE_RIGHT } = await import('../src/ui/swipeCore.ts');

const both = { w: 360, left: true, right: true };
const onlyLeft = { w: 360, left: true, right: false };
const onlyRight = { w: 360, left: false, right: true };

describe('место строки под пальцем', () => {
  test('в разрешённую сторону 1:1', () => {
    assert.equal(swipePos(-150, both), -150);
    assert.equal(swipePos(60, both), 60);
    assert.equal(swipePos(-500, both), -360, 'дальше своей ширины не уезжает');
  });
  test('запрещённая сторона и ход за порогом — с сопротивлением', () => {
    const shut = swipePos(100, onlyLeft);
    assert.ok(shut > 0 && shut < 48, String(shut));
    const shutLeft = swipePos(-100, onlyRight);
    assert.ok(shutLeft < 0 && shutLeft > -48, String(shutLeft));
    const far = swipePos(SWIPE_RIGHT + 100, both);
    assert.ok(far > SWIPE_RIGHT && far < SWIPE_RIGHT + 100, String(far));
  });
  test('схватили на ходу — строка не прыгает', () => {
    for (const ways of [both, onlyLeft, onlyRight])
      for (const x of [-200, -96, -20, 0, 20, 84, 110]) {
        if ((x > 40 && !ways.right) || (x < -40 && !ways.left)) continue;
        assert.ok(Math.abs(swipePos(swipeRaw(x, ways), ways) - x) < 0.01, `${x}`);
      }
  });
});

describe('чем кончается жест', () => {
  test('медленно: закрыть, открыть кнопку, удалить за половиной', () => {
    assert.equal(swipeEnd(-20, 0, -30, both), 'close');
    assert.equal(swipeEnd(-70, 0, -80, both), 'open');
    assert.equal(swipeEnd(-175, 0, -185, both), 'open');
    assert.equal(swipeEnd(-185, 0, -195, both), 'delete');
  });
  test('случайный рывок влево не удаляет — только открывает кнопку', () => {
    assert.equal(swipeEnd(-90, -2000, -100, both), 'open');
    assert.equal(swipeEnd(-120, -4000, -130, both), 'open');
  });
  test('рывок после трети ширины удаляет', () => {
    assert.equal(swipeEnd(-140, -1500, -150, both), 'delete');
    assert.equal(swipeEnd(-140, -200, -150, both), 'open', 'медленно — нет');
  });
  test('вправо: за порогом или уверенным рывком', () => {
    assert.equal(swipeEnd(SWIPE_RIGHT, 0, 95, both), 'right');
    assert.equal(swipeEnd(60, 1000, 70, both), 'right');
    assert.equal(swipeEnd(60, 100, 70, both), 'close');
    assert.equal(swipeEnd(25, 3000, 35, both), 'close', 'короткое касание на скорости — не жест');
  });
  test('движение назад отменяет действие даже за порогом', () => {
    assert.equal(swipeEnd(-200, 800, -210, both), 'open', 'остаётся кнопка');
    assert.equal(swipeEnd(-200, 2000, -210, both), 'close');
    assert.equal(swipeEnd(95, -800, 130, both), 'close');
  });
  test('действия нет — ничего не выполняется', () => {
    assert.equal(swipeEnd(40, 3000, 400, onlyLeft), 'close');
    assert.equal(swipeEnd(-40, -3000, -400, onlyRight), 'close');
  });
  test('почти не двигали: открытая остаётся открытой, закрытая — закрытой', () => {
    assert.equal(swipeEnd(-SWIPE_OPEN - 5, -900, -5, both), 'open');
    assert.equal(swipeEnd(-12, -900, -12, both), 'close');
  });
});

test('порог: отклик ровно там, где сработает медленное отпускание', () => {
  for (const ways of [both, onlyLeft, onlyRight])
    for (let x = -360; x <= 150; x += 5) {
      const end = swipeEnd(x, 0, x, ways);
      assert.equal(swipeArmed(x, ways), end === 'delete' || end === 'right', `${x} ${end}`);
    }
});
