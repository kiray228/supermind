import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cursorAfterPush } from '../src/store/cursor.ts';

test('своё, отправленное подряд, обратно не загружаем', () => {
  assert.equal(cursorAfterPush(10, [11]), 11);
  assert.equal(cursorAfterPush(10, [13, 11, 12]), 13);
  assert.equal(cursorAfterPush(10, []), 10);
});

test('между своими правками писало другое устройство — загружаем всё после прежнего номера', () => {
  assert.equal(cursorAfterPush(10, [12]), 10);
  assert.equal(cursorAfterPush(10, [11, 13]), 10);
  assert.equal(cursorAfterPush(10, [11, undefined]), 10, 'правку не приняли: там новая версия');
  assert.equal(cursorAfterPush(0, [1]), 0, 'первая загрузка ещё не закончена');
});
