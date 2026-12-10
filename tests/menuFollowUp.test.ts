// Пункт меню открывает следующее меню в том же состоянии (редактор карты: «⋯ → Экспорт…», «Уровни…», «Уровни ветви…»).
// Тот же щелчок закрывает старое меню (Menu.tsx: usePick → onClose). Раньше onClose={() => setMenu(null)} стирал
// только что открытое меню — «Экспорт…» в 1.59 ничего не показывал.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { closeIf, menuKey } from '../src/ui/menu/followUp.ts';

type Upd<T> = T | ((cur: T) => T);
/** Обновления одного щелчка — как их сложит React: по очереди, в одном рендере */
const batch = <T>(state: T, ...updates: Upd<T>[]): T =>
  updates.reduce<T>((s, u) => (typeof u === 'function' ? (u as (cur: T) => T)(s) : u), state);

interface M {
  title: string;
}

describe('следующее меню из пункта меню', () => {
  const more: M = { title: 'Ещё' };
  const exp: M = { title: 'Экспорт и отправка' };

  test('«Экспорт…»: пункт открыл следующее, закрытие «Ещё» его не стирает', () => {
    // пункт: setMenu(exp); затем выбор закрывает меню: setMenu(closeIf(more))
    assert.equal(batch<M | null>(more, exp, closeIf(more)), exp);
  });

  test('обычный пункт закрывает своё меню', () => {
    assert.equal(batch<M | null>(more, closeIf(more)), null);
  });

  test('следующее меню закрывается само (Escape, выбор формата)', () => {
    assert.equal(batch<M | null>(exp, closeIf(exp)), null);
  });

  test('позднее закрытие старого меню (уход листа) новое не трогает', () => {
    const later = batch<M | null>(more, exp);
    assert.equal(batch(later, closeIf(more)), exp);
  });

  test('у каждого меню свой key: следующее монтируется заново', () => {
    assert.equal(menuKey(more), menuKey(more));
    assert.notEqual(menuKey(more), menuKey(exp));
    assert.notEqual(menuKey(exp), menuKey({ ...exp }));
  });

  test('редактор карты закрывает меню через closeIf и даёт ему key', () => {
    const src = readFileSync('src/editor/Editor.tsx', 'utf8');
    const line = src.split('\n').find((l) => l.includes('<ContextMenu '));
    assert.ok(line, 'нет <ContextMenu> в Editor.tsx');
    assert.match(line, /key=\{menuKey\(menu\)\}/);
    assert.match(line, /onClose=\{\(\) => setMenu\(closeIf\(menu\)\)\}/);
  });
});
