/**
 * Звук выполнения задачи (пожелание №24): звучит, когда задачу отмечают сами; молчит при снятии отметки,
 * массовой отметке, отметке из виджета или уведомления и когда выключен в настройках.
 * Web Audio — поддельный: считаем созданные генераторы.
 */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/appHooks.ts';

let oscillators = 0;
class FakeAudioContext {
  state = 'running';
  currentTime = 0;
  destination = {};
  createOscillator() {
    oscillators++;
    return { type: '', frequency: { value: 0 }, connect: (x: unknown) => x, start() {}, stop() {} };
  }
  createGain() {
    return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect: (x: unknown) => x };
  }
  resume() {
    return Promise.resolve();
  }
}
(globalThis as Record<string, unknown>).window ??= { AudioContext: FakeAudioContext };

const tasks = await import('../src/tasks/store.ts');
const bulk = await import('../src/tasks/bulk.ts');
const sound = await import('../src/tasks/doneSound.ts');
const gen = await import('../src/focus/soundGen.ts');

/** Сколько генераторов создали за время fn (звук грузится не сразу; между звуками — пауза больше 150 мс) */
async function heard(fn: () => void): Promise<number> {
  await new Promise((r) => setTimeout(r, 170));
  const before = oscillators;
  fn();
  await new Promise((r) => setTimeout(r, 120));
  return oscillators - before;
}

before(async () => {
  await tasks.ensureTasks();
});

test('звук: короткий (меньше секунды) и тихий', () => {
  const tones = gen.doneTones();
  assert.ok(tones.length >= 1);
  assert.ok(Math.max(...tones.map((x) => x.at + x.decay)) < 1);
  assert.ok(tones.every((x) => x.amp <= 0.2));
});

test('отметили задачу — звук; сняли отметку — тихо', async () => {
  const a = tasks.addTask({ title: 'Позвонить маме' })!;
  assert.ok((await heard(() => tasks.toggleDone(a.id))) > 0);
  assert.equal(tasks.getTask(a.id)?.done, true);
  assert.equal(await heard(() => tasks.toggleDone(a.id)), 0);
  assert.equal(tasks.getTask(a.id)?.done, false);
});

test('массовая отметка, виджет и уведомление — без звука', async () => {
  const a = tasks.addTask({ title: 'Первая' })!;
  const b = tasks.addTask({ title: 'Вторая' })!;
  const c = tasks.addTask({ title: 'Из виджета' })!;
  assert.equal(await heard(() => bulk.bulkComplete([a.id, b.id])), 0);
  assert.equal(tasks.getTask(a.id)?.done, true);
  assert.equal(await heard(() => tasks.completeOccurrence(c.id)), 0);
  assert.equal(tasks.getTask(c.id)?.done, true);
  // отметка после галочки в списке (doneMotion) — звук уже прозвучал при касании
  const d = tasks.addTask({ title: 'Из списка' })!;
  assert.equal(await heard(() => tasks.toggleDone(d.id, true)), 0);
});

test('выключен в настройках — тихо; проба из настроек звучит', async () => {
  tasks.setPrefs({ doneSound: false });
  assert.equal(sound.doneSoundOn(), false);
  const a = tasks.addTask({ title: 'Тихая' })!;
  assert.equal(await heard(() => tasks.toggleDone(a.id)), 0);
  assert.ok((await heard(() => sound.playDoneSound(true))) > 0);
  tasks.setPrefs({ doneSound: true });
  assert.equal(sound.doneSoundOn(), true);
});

test('по умолчанию звук включён (старые данные без поля)', () => {
  tasks.setPrefs({ doneSound: undefined });
  assert.equal(sound.doneSoundOn(), true);
});

test('двойное нажатие — один звук', async () => {
  const a = tasks.addTask({ title: 'Раз' })!;
  const b = tasks.addTask({ title: 'Два' })!;
  const n = await heard(() => {
    tasks.toggleDone(a.id);
    tasks.toggleDone(b.id);
  });
  assert.equal(n, gen.doneTones().reduce((s, x) => s + x.partials.length, 0));
});
