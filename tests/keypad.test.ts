/** Цифровой блок: набор времени, числа и суммы с действиями */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { keyOf, moneyKey, moneyValue, numberKey, timeKey, timeText, type TimeState } from '../src/ui/kit/time/keypadCore.ts';

const typeTime = (keys: string[]) => keys.reduce<TimeState>((s, k) => timeKey(s, k), { digits: '', text: '', done: false });
const typeMoney = (keys: string[]) => keys.reduce((s, k) => moneyKey(s.expr, k), { expr: '', value: 0 });

describe('время', () => {
  test('«9» — это часы: 09:––, ждём минут', () => {
    const s = timeKey({ digits: '' }, '9');
    assert.equal(s.digits, '09');
    assert.equal(s.text, '09:––');
    assert.equal(s.minutes, 540);
    assert.equal(s.done, false);
  });
  test('«1832» → 18:32, точная минута', () => {
    const s = typeTime(['1', '8', '3', '2']);
    assert.equal(s.text, '18:32');
    assert.equal(s.minutes, 18 * 60 + 32);
    assert.equal(s.done, true);
  });
  test('по ходу набора: 1–:––, 18:––, 18:3–', () => {
    assert.equal(typeTime(['1']).text, '1–:––');
    assert.equal(typeTime(['1']).minutes, undefined);
    assert.equal(typeTime(['1', '8']).text, '18:––');
    assert.equal(typeTime(['1', '8']).minutes, 1080);
    assert.equal(typeTime(['1', '8', '3']).text, '18:3–');
    assert.equal(typeTime(['1', '8', '3']).minutes, 1110);
  });
  test('часы 00–23: «24» и «29» не принимаются', () => {
    const s = typeTime(['2', '4']);
    assert.equal(s.bad, true);
    assert.equal(s.digits, '2');
    assert.equal(typeTime(['2', '3']).text, '23:––');
    assert.equal(typeTime(['0', '0', '0', '0']).minutes, 0);
  });
  test('минуты 00–59: «18» + «7» не принимается, «18» + «5» + «9» — 18:59', () => {
    const s = typeTime(['1', '8', '7']);
    assert.equal(s.bad, true);
    assert.equal(s.text, '18:––');
    assert.equal(typeTime(['1', '8', '5', '9']).minutes, 18 * 60 + 59);
  });
  test('«9», «9» — не 09:90: вторая девятка — неверные минуты', () => {
    const s = typeTime(['9', '9']);
    assert.equal(s.bad, true);
    assert.equal(s.text, '09:––');
  });
  test('«:» после одной цифры — это часы: «7:» → 07:––; пустое «:» не принимается', () => {
    assert.equal(typeTime(['7']).text, '07:––');
    assert.equal(typeTime(['1', ':']).text, '01:––');
    assert.equal(typeTime([':']).bad, true);
    assert.equal(typeTime(['1', '2', ':']).text, '12:––');
  });
  test('⌫ стирает по цифре; после четырёх цифр новая цифра начинает заново', () => {
    assert.equal(typeTime(['1', '8', '3', '⌫']).text, '18:––');
    assert.equal(typeTime(['1', '8', 'Backspace', 'Backspace']).text, '––:––');
    assert.equal(typeTime(['⌫']).text, '––:––');
    assert.equal(typeTime(['1', '8', '3', '0', '7']).text, '07:––');
  });
  test('лишние клавиши не принимаются', () => {
    assert.equal(typeTime(['1', '+']).bad, true);
    assert.equal(typeTime(['1', '+']).digits, '1');
  });
  test('timeText', () => {
    assert.equal(timeText(''), '––:––');
    assert.equal(timeText('2'), '2–:––');
  });
});

describe('число', () => {
  test('без ведущих нулей, ⌫, предел', () => {
    assert.equal(['1', '2'].reduce((s, k) => numberKey(s, k), ''), '12');
    assert.equal(['0', '5'].reduce((s, k) => numberKey(s, k), ''), '5');
    assert.equal(numberKey('12', '⌫'), '1');
    assert.equal(numberKey('99', '9', 999), '999');
    assert.equal(numberKey('999', '1', 999), '999');
    assert.equal(numberKey('12', '+'), '12');
  });
});

describe('деньги', () => {
  test('сумма считается сразу, × и ÷ раньше + и −', () => {
    assert.deepEqual(typeMoney(['1', '2', '0', '0', '+', '3', '0', '0']), { expr: '1200+300', value: 1500 });
    assert.equal(typeMoney(['2', '+', '3', '×', '4']).value, 14);
    assert.equal(typeMoney(['1', '0', '0', '−', '2', '0', '÷', '4']).value, 95);
    assert.equal(moneyValue('12+'), 12);
    assert.equal(moneyValue(''), 0);
  });
  test('знак после знака заменяет его; знак в начале не ставится', () => {
    assert.equal(typeMoney(['5', '+', '×']).expr, '5×');
    assert.equal(typeMoney(['+']).expr, '');
    assert.equal(typeMoney(['5', ',', '+']).expr, '5+');
  });
  test('«000» — только после цифр целой части', () => {
    assert.equal(typeMoney(['5', '000']).expr, '5000');
    assert.equal(typeMoney(['5', '000']).value, 5000);
    assert.equal(typeMoney(['000']).expr, '');
    assert.equal(typeMoney(['0', '000']).expr, '0');
    assert.equal(typeMoney(['5', ',', '000']).expr, '5,');
  });
  test('запятая одна, после неё две цифры; «,» в начале — «0,»', () => {
    assert.deepEqual(typeMoney([',', '5']), { expr: '0,5', value: 0.5 });
    assert.equal(typeMoney(['1', ',', '2', '5', '9']).expr, '1,25');
    assert.equal(typeMoney(['1', ',', ',']).expr, '1,');
    assert.equal(typeMoney(['1', ',', '5', '+', '2', ',']).value, 3.5);
  });
  test('ведущий ноль заменяется; ⌫; деление на ноль — 0', () => {
    assert.equal(typeMoney(['0', '7']).expr, '7');
    assert.equal(typeMoney(['1', '2', '⌫']).expr, '1');
    assert.equal(typeMoney(['9', '÷', '0']).value, 0);
  });
  test('клавиши компьютера', () => {
    assert.equal(keyOf('-'), '−');
    assert.equal(keyOf('*'), '×');
    assert.equal(keyOf('/'), '÷');
    assert.equal(keyOf('.'), ',');
    assert.equal(keyOf('Backspace'), '⌫');
    assert.equal(keyOf('a'), '');
    assert.equal(typeMoney(['1', '0', '*', '3']).value, 30);
  });
});
