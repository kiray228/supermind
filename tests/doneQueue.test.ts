/** Отметка «Выполнено» с галочкой: не теряется, не двоится, не снимает чужое выполнение */
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import './tsResolve.ts';

const { createDoneQueue } = await import('../src/tasks/ui/doneQueue.ts');

interface T {
  date?: string;
  repeat?: unknown;
  done: boolean;
  deleted?: number;
}

function setup(tasks: Record<string, T>) {
  const marked: string[] = [];
  const smooth: string[] = [];
  const q = createDoneQueue({
    get: (id) => tasks[id],
    mark: (id) => {
      marked.push(id);
      tasks[id].done = true;
    },
    hold: 240,
    around: (id, apply) => {
      smooth.push(id);
      apply();
    },
  });
  return { q, marked, smooth };
}

test('несколько задач подряд: каждая отмечается в свой срок, повторное нажатие не двоит', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  const { q, marked, smooth } = setup({ a: { done: false }, b: { done: false } });
  assert.equal(q.begin('a'), true);
  mock.timers.tick(100);
  assert.equal(q.begin('b'), true);
  assert.equal(q.begin('a'), false);
  assert.deepEqual([q.has('a'), q.has('b')], [true, true]);
  mock.timers.tick(140);
  assert.deepEqual(marked, ['a']);
  mock.timers.tick(100);
  assert.deepEqual(marked, ['a', 'b']);
  assert.deepEqual(smooth, ['a', 'b']);
  assert.equal(q.has('a') || q.has('b'), false);
  mock.timers.reset();
});

test('приложение сворачивают: отметки записаны сразу, без анимации и один раз', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  const { q, marked, smooth } = setup({ a: { done: false }, b: { done: false } });
  q.begin('a');
  q.begin('b');
  q.flush();
  mock.timers.tick(1000);
  assert.deepEqual(marked, ['a', 'b']);
  assert.deepEqual(smooth, []);
  mock.timers.reset();
});

test('за время галочки задачу отметили, удалили или сдвинули повтор на другом устройстве', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  const tasks: Record<string, T> = {
    done: { done: false },
    gone: { done: false },
    purged: { done: false },
    rep: { done: false, date: '2026-11-30', repeat: {} },
    plain: { done: false, date: '2026-11-30' },
  };
  const { q, marked } = setup(tasks);
  for (const id of Object.keys(tasks)) q.begin(id);
  tasks.done.done = true;
  tasks.gone.deleted = 1;
  delete tasks.purged;
  tasks.rep.date = '2026-12-01';
  tasks.plain.date = '2026-12-01'; // обычную просто перенесли — отметка остаётся в силе
  mock.timers.tick(240);
  assert.deepEqual(marked, ['plain']);
  assert.equal(q.has('rep'), false);
  mock.timers.reset();
});

test('задачу в корзине тоже можно отметить; удалили или вернули за время галочки — отметка пропускается', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  const tasks: Record<string, T> = { trash: { done: false, deleted: 5 }, back: { done: false, deleted: 5 }, cut: { done: false } };
  const { q, marked } = setup(tasks);
  for (const id of Object.keys(tasks)) q.begin(id);
  delete tasks.back.deleted;
  tasks.cut.deleted = 9;
  mock.timers.tick(240);
  assert.deepEqual(marked, ['trash']);
  mock.timers.reset();
});

test('второе касание двойного нажатия после записи не принимается, позже — принимается', () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const { q, marked } = setup({ a: { done: false } });
  assert.equal(q.busy('a'), false);
  q.begin('a');
  assert.equal(q.busy('a'), true);
  mock.timers.tick(240);
  assert.deepEqual(marked, ['a']);
  mock.timers.tick(100);
  assert.equal(q.busy('a'), true);
  mock.timers.tick(140);
  assert.equal(q.busy('a'), false);
  mock.timers.reset();
});

test('следующий повтор можно отметить; строка узнаёт о конце отметки до изменения данных', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  const task: T = { done: false, date: '2026-11-30', repeat: {} };
  const log: string[] = [];
  const q = createDoneQueue({
    get: () => task,
    mark: () => {
      log.push('mark');
      task.date = '2026-12-01';
    },
    hold: 240,
  });
  const off = q.subscribe(() => log.push(q.has('r') ? 'on' : 'off'));
  q.begin('r');
  mock.timers.tick(240);
  assert.deepEqual(log, ['on', 'off', 'mark']);
  assert.equal(q.begin('r'), true);
  off();
  mock.timers.tick(240);
  assert.deepEqual(log, ['on', 'off', 'mark', 'on', 'mark']);
  mock.timers.reset();
});
