/** Тактильный отклик: чем воспроизводится каждое имя и ограничение частоты */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import './tsResolve.ts';

const { nativePlan, vibratePlan, gapPassed, hapticGap, kindForMs, HAPTIC_GAP_MS } = await import('../src/ui/hapticsCore.ts');

describe('haptics', () => {
  test('плагин: касание и выбор — удар, выполнено и ошибка — уведомление', () => {
    assert.deepEqual(nativePlan('tick'), { type: 'impact', style: 'Light' });
    assert.deepEqual(nativePlan('select'), { type: 'impact', style: 'Medium' });
    assert.deepEqual(nativePlan('success'), { type: 'notification', style: 'Success' });
    assert.deepEqual(nativePlan('warn'), { type: 'notification', style: 'Error' });
  });

  test('щелчок выбора и барабан — свой тихий отклик, барабан реже', () => {
    assert.deepEqual(nativePlan('selection'), { type: 'selection' });
    assert.deepEqual(nativePlan('wheel'), { type: 'selection' });
    const ms = (k: 'wheel' | 'selection' | 'tick') => vibratePlan(k) as number;
    assert.ok(ms('wheel') < ms('selection') && ms('selection') < ms('tick'));
    assert.ok(hapticGap('wheel') > hapticGap('selection'));
    assert.equal(gapPassed(1000, 1050, hapticGap('wheel')), false);
    assert.equal(gapPassed(1000, 1050, hapticGap('selection')), true);
  });

  test('запасной vibrate: короткие значения, рисунки для success и warn', () => {
    assert.equal(vibratePlan('tick'), 6);
    assert.equal(vibratePlan('select'), 12);
    assert.ok(Array.isArray(vibratePlan('success')));
    assert.ok(Array.isArray(vibratePlan('warn')));
  });

  test('не чаще одного раза за ~40 мс', () => {
    assert.equal(HAPTIC_GAP_MS, 40);
    assert.equal(gapPassed(0, 1000), true);
    assert.equal(gapPassed(1000, 1020), false);
    assert.equal(gapPassed(1000, 1040), true);
    assert.equal(gapPassed(1000, 500), true, 'часы ушли назад — не залипаем');
  });

  test('старый haptic(ms) отображается на имена', () => {
    assert.equal(kindForMs(8), 'tick');
    assert.equal(kindForMs(12), 'select');
  });
});

describe('где отклик есть и когда молчит', () => {
  const buzz: unknown[] = [];
  const store = new Map<string, string>();
  let coarse = true;
  const device = (o: { coarse: boolean; vibrate: boolean }) => {
    coarse = o.coarse;
    buzz.length = 0;
    const nav = o.vibrate ? { vibrate: (p: unknown) => buzz.push(p) } : {};
    Object.defineProperty(globalThis, 'navigator', { value: nav, configurable: true });
  };
  const g = globalThis as Record<string, unknown>;
  g.window ??= globalThis;
  g.matchMedia = () => ({ matches: coarse });
  g.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) };
  const pause = () => new Promise((r) => setTimeout(r, HAPTIC_GAP_MS + 10));

  test('компьютер и Safari на iPhone: отклика и выключателя нет, ошибок тоже', async () => {
    const { haptic, hapticsSupported } = await import('../src/ui/haptics.ts');
    device({ coarse: false, vibrate: true });
    assert.equal(hapticsSupported(), false);
    haptic('success');
    assert.equal(buzz.length, 0);
    device({ coarse: true, vibrate: false });
    assert.equal(hapticsSupported(), false);
    haptic('warn');
  });

  test('телефон без плагина (сайт, старая сборка): vibrate, не чаще раза за 40 мс', async () => {
    const { haptic, hapticsSupported } = await import('../src/ui/haptics.ts');
    device({ coarse: true, vibrate: true });
    assert.equal(hapticsSupported(), true);
    await pause();
    haptic('tick');
    haptic('select');
    assert.deepEqual(buzz, [6]);
  });

  test('выключатель действует сразу; пример в настройках — всё равно', async () => {
    const { haptic, hapticsOn, setHaptics } = await import('../src/ui/haptics.ts');
    device({ coarse: true, vibrate: true });
    setHaptics(false);
    assert.equal(hapticsOn(), false);
    await pause();
    haptic('tick');
    assert.equal(buzz.length, 0);
    haptic('select', true);
    assert.deepEqual(buzz, [12]);
    setHaptics(true);
    assert.equal(hapticsOn(), true);
  });
});
