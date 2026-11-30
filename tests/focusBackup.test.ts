/** Копия состояния таймера: приложение закрыли раньше, чем localStorage попал на диск */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/appHooks.ts';

const { isStamped, readCopy, saveCopy } = await import('../src/focus/backup.ts');
type Timer = typeof import('../src/tasks/focusTimer.ts');

const MIN = 60_000;
const now = Date.now();
const saved = () => JSON.parse(localStorage.getItem('sm-focus') ?? '{}') as Record<string, unknown>;
const session = { mode: 'pomo', phase: 'work', running: true, strict: true, endAt: now + 20 * MIN, remaining: null, total: 25 * MIN, startedAt: null, acc: 0, sessionStart: now - 5 * MIN, planet: 'oasis', completedPomos: 1, noise: 'none', volume: 0.5 };
const old = { mode: 'pomo', phase: 'short', running: false, endAt: null, remaining: null, total: 5 * MIN, startedAt: null, acc: 0, sessionStart: null, completedPomos: 1, noise: 'rain', volume: 0.5, graceAt: now };

let n = 0;
/** Новый «запуск приложения» с такой записью в localStorage */
async function launch(local: object): Promise<Timer> {
  localStorage.setItem('sm-focus', JSON.stringify(local));
  return (await import(`../src/tasks/focusTimer.ts?launch=${++n}`)) as Timer;
}

describe('копия состояния таймера', () => {
  test('копия новее — сессия возвращается, лишние поля старого состояния исчезают', async () => {
    const m = await launch({ ...old, rev: 3 });
    assert.equal(m.useFocus.getState().phase, 'short');
    m.applyCopy({ rev: 5, data: session });
    const s = m.useFocus.getState();
    assert.equal(m.isStrictWork(s), true);
    assert.equal(s.sessionStart, session.sessionStart);
    assert.equal(s.graceAt, undefined);
    assert.equal(s.noise, 'none');
    assert.equal(typeof s.start, 'function');
    assert.equal(saved().rev, 6);
    assert.equal(saved().strict, true);
  });

  test('копия старее или такая же — остаётся состояние из localStorage', async () => {
    for (const rev of [2, 3]) {
      const m = await launch({ ...old, rev: 3 });
      m.applyCopy({ rev, data: session });
      assert.equal(m.useFocus.getState().sessionStart, null);
    }
  });

  test('после запуска человек уже что-то сделал — копия этого не перебивает, но следующая запись новее её', async () => {
    const m = await launch({ ...old, rev: 3 });
    m.setVolume(0.9);
    m.applyCopy({ rev: 50, data: session });
    assert.equal(m.useFocus.getState().sessionStart, null);
    assert.equal(m.useFocus.getState().volume, 0.9);
    assert.ok((saved().rev as number) > 50);
  });

  test('запись прошлой версии (без номера) читается, номер не попадает в состояние', async () => {
    const m = await launch(old);
    assert.equal(m.useFocus.getState().noise, 'rain');
    m.applyCopy(null);
    assert.equal('rev' in m.useFocus.getState(), false);
    m.setVolume(0.7);
    assert.equal(saved().rev, 1);
    assert.equal((await launch(saved())).useFocus.getState().volume, 0.7);
    assert.equal('rev' in m.useFocus.getState(), false);
  });

  test('повреждённая сессия в копии не запирает человека', async () => {
    const m = await launch({ ...old, rev: 1 });
    m.applyCopy({ rev: 9, data: { ...session, endAt: 'скоро' } });
    assert.equal(m.isStrictWork(m.useFocus.getState()), false);
    assert.equal(m.useFocus.getState().sessionStart, null);
  });

  test('копия записывается и читается; мусор не принимается', async () => {
    assert.equal(await readCopy(), null);
    await saveCopy({ rev: 4, data: session });
    assert.deepEqual(await readCopy(), { rev: 4, data: session });
    for (const bad of [null, 1, {}, { rev: 0, data: {} }, { rev: 1.5, data: {} }, { rev: 2, data: [] }, { rev: 2, data: null }]) assert.equal(isStamped(bad), false);
  });
});
