/**
 * Поле под доком: высота = запомненная клавиатура (не ниже 318), верх панели стоит на месте на iPhone (меняется
 * только видимая часть) и на Android (короче сама страница); память — только пока курсор в поле
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FIELD_DESK, FIELD_MIN, fieldHeight, guessKb, measuredKb, type FieldInput } from '../src/ui/kit/dock/kbMemory.ts';

const base: FieldInput = { open: false, over: 0, shrink: 0, mem: 0, expect: false, page: false, desk: false, guess: 338 };
const f = (o: Partial<FieldInput>) => fieldHeight({ ...base, ...o });
/** верх панели над низом экрана: поле + постоянная часть (rest), панель стоит низом у края страницы */
const top = (o: Partial<FieldInput>, screen = 844, rest = 200) => {
  const s = { ...base, ...o };
  return screen - s.shrink - (fieldHeight(s).h + rest);
};

test('iPhone 336: клавиатура → страница → клавиатура — верх не двигается', () => {
  const kb = { open: true, over: 336, mem: 336 };
  const atKb = top(kb);
  // нажали «Дата»: курсор ушёл, клавиатура ещё на экране
  assert.equal(top({ ...kb, page: true }), atKb);
  // клавиатура уехала, память держит высоту
  assert.equal(top({ mem: 336, page: true }), atKb);
  // повторное нажатие: фокус в касании, ждём клавиатуру
  assert.equal(top({ mem: 336, expect: true }), atKb);
  assert.equal(top(kb), atKb);
  assert.equal(f({ mem: 336, page: true }).full, 336);
});

test('Android 300: страница короче — поле короче на столько же; ниже 318 — разница одна', () => {
  const kb = { open: true, shrink: 300, mem: 300 };
  const atKb = top(kb);
  assert.equal(f(kb).h, 0, 'клавиатура вне страницы — поле пустое');
  // страница: сразу 318 − 300 = 18 видно, клавиатура ещё сжимает страницу
  const pageWithKb = top({ ...kb, page: true });
  assert.equal(atKb - pageWithKb, FIELD_MIN - 300);
  // клавиатура ушла, страница выросла — верх тот же
  assert.equal(top({ mem: 300, page: true }), pageWithKb);
  assert.equal(f({ mem: 300, page: true }).h, FIELD_MIN);
  // назад к клавиатуре
  assert.equal(top({ mem: 300, expect: true }), atKb);
  assert.equal(top(kb), atKb);
});

test('клавиатуры нет и не ждём — поле пустое с нижним отступом; компьютер — раскрывается под доком', () => {
  assert.deepEqual(f({ mem: 336 }), { h: 0, full: 336, safe: true });
  assert.deepEqual(f({ desk: true }), { h: 0, full: FIELD_DESK, safe: false });
  assert.deepEqual(f({ desk: true, page: true }), { h: FIELD_DESK, full: FIELD_DESK, safe: false });
  // клавиатуру ещё не видели — по догадке
  assert.equal(f({ page: true, guess: 338 }).h, 338);
  assert.equal(f({ page: true, guess: 256 }).h, FIELD_MIN);
  assert.equal(guessKb(844), 338);
});

test('память: только пока курсор в поле, остаток и подсказки — не клавиатура', () => {
  assert.equal(measuredKb({ open: true, over: 336, shrink: 0 }, true), 336);
  assert.equal(measuredKb({ open: true, over: 0, shrink: 300 }, true), 300);
  // blur: клавиатура уходит, промежуточные высоты не запоминаем
  assert.equal(measuredKb({ open: true, over: 200, shrink: 0 }, false), null);
  // «остаток» iOS 26 и панель подсказок над аппаратной клавиатурой
  assert.equal(measuredKb({ open: false, over: 24, shrink: 0 }, true), null);
  assert.equal(measuredKb({ open: true, over: 70, shrink: 0 }, true), null);
});
