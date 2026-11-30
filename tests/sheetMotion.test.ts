/** Смахивание листа вниз (когда закрыть, когда вернуть) и ответы диалогов */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import './tsResolve.ts';

const { dragIntent, releaseSpeed, sheetRelease, closeDistance, GRAB_H } = await import('../src/ui/sheetMotionCore.ts');
const { useDialogs, pushDialog, settleDialog } = await import('../src/ui/dialogQueue.ts');

describe('лист: начало жеста', () => {
  test('дрожание пальца — ещё не жест', () => {
    assert.equal(dragIntent(0, 0), 'wait');
    assert.equal(dragIntent(5, 7), 'wait');
  });
  test('вниз — тянем лист', () => {
    assert.equal(dragIntent(0, 8), 'drag');
    assert.equal(dragIntent(10, 30), 'drag');
  });
  test('вверх, вбок и по диагонали — не наш жест', () => {
    assert.equal(dragIntent(0, -12), 'skip');
    assert.equal(dragIntent(20, 3), 'skip');
    assert.equal(dragIntent(20, 20), 'skip');
  });
  test('полоса ручки — не меньше 40 px', () => assert.ok(GRAB_H >= 40));
});

describe('лист: скорость отпускания', () => {
  test('быстро вниз и быстро вверх', () => {
    const down = [0, 16, 32, 48].map((t) => ({ t, y: t * 1.5 }));
    assert.ok(releaseSpeed(down, 50) > 1);
    const up = [0, 16, 32, 48].map((t) => ({ t, y: -t }));
    assert.ok(releaseSpeed(up, 50) < -0.5);
  });
  test('задержал палец перед отпусканием — рывка нет', () => {
    const pts = [0, 16, 32, 48].map((t) => ({ t, y: t * 2 }));
    assert.equal(releaseSpeed(pts, 400), 0);
    assert.equal(releaseSpeed([...pts, { t: 390, y: 97 }], 400), 0);
  });
  test('мало точек или одинаковое время — не бесконечность', () => {
    assert.equal(releaseSpeed([], 10), 0);
    assert.equal(releaseSpeed([{ t: 5, y: 5 }], 10), 0);
    assert.equal(releaseSpeed([{ t: 10, y: 0 }, { t: 10, y: 8 }], 10), 0.5);
  });
});

describe('лист: закрыть или вернуть', () => {
  test('не дотянул — возвращается, дотянул — закрывается', () => {
    assert.equal(closeDistance(600), 180);
    assert.equal(sheetRelease({ offset: 179, speed: 0, height: 600 }), 'back');
    assert.equal(sheetRelease({ offset: 180, speed: 0, height: 600 }), 'close');
  });
  test('порог: у маленького листа не меньше 72 px, у большого не больше 220 px', () => {
    assert.equal(closeDistance(120), 72);
    assert.equal(closeDistance(1000), 220);
  });
  test('короткий рывок вниз закрывает, случайное касание — нет', () => {
    assert.equal(sheetRelease({ offset: 30, speed: 0.9, height: 600 }), 'close');
    assert.equal(sheetRelease({ offset: 10, speed: 2, height: 600 }), 'back');
    assert.equal(sheetRelease({ offset: 30, speed: 0.2, height: 600 }), 'back');
  });
  test('повёл обратно вверх — передумал, даже если утянул далеко', () => {
    assert.equal(sheetRelease({ offset: 400, speed: -0.6, height: 600 }), 'back');
    assert.equal(sheetRelease({ offset: 0, speed: 3, height: 600 }), 'back');
  });
});

describe('диалоги: ответ ровно один раз', () => {
  const first = () => useDialogs.getState().queue[0];

  test('повторный ответ не отвечает за следующий диалог', async () => {
    const a = pushDialog({ kind: 'confirm', title: 'Удалить?' });
    const b = pushDialog({ kind: 'confirm', title: 'Удалить?' });
    const req = first();
    settleDialog(req, true);
    settleDialog(req, false);
    assert.equal(await a, true);
    assert.equal(useDialogs.getState().queue.length, 1);
    settleDialog(first(), false);
    assert.equal(await b, false);
    assert.equal(useDialogs.getState().queue.length, 0);
  });

  test('новый диалог с тем же заголовком сразу после старого — новое окно (другой id)', async () => {
    const a = pushDialog({ kind: 'prompt', title: 'Название' });
    const idA = first().id;
    const next = a.then(() => pushDialog({ kind: 'prompt', title: 'Название' }));
    settleDialog(first(), 'первое');
    assert.equal(await a, 'первое');
    await Promise.resolve();
    assert.notEqual(first().id, idA);
    settleDialog(first(), null);
    assert.equal(await next, null);
  });
});

describe('снимок закрытого окна', () => {
  const read = (p: string) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');

  test('не считается открытым окном и не ловит нажатия', () => {
    const src = read('ui/sheetMotion.ts');
    assert.match(src, /classList\.remove\('modal-backdrop'\)/);
    assert.match(src, /setTimeout\(remove/, 'есть запасной таймер');
    assert.match(read('ui/sheetMotion.css'), /\.shm-ghost, \.shm-ghost \*[^{]*\{\s*pointer-events: none !important/);
  });

  test('движение подключено только к частым окнам, общий лист финансов — по желанию', () => {
    assert.match(read('finance/ui/common.tsx'), /useSheetMotion<HTMLDivElement>\(onClose, !motion, held\)/);
    for (const f of ['ui/dialogs.tsx', 'tasks/ui/TaskDetail.tsx']) assert.match(read(f), /useSheetMotion<HTMLDivElement>/);
    assert.match(read('tasks/ui/QuickAdd.tsx'), /playExit\(box\.current, 'drop'\)/);
  });

  test('несохранённый ввод случайным смахиванием не теряется: операция и окно ввода текста', () => {
    assert.match(read('ui/sheetMotion.ts'), /verdict === 'back' \|\| held\(\)/);
    assert.match(read('finance/ui/TxSheet.tsx'), /held=\{form !== firstForm\}/);
    assert.match(read('ui/dialogs.tsx'), /useSheetMotion<HTMLDivElement>\(cancel, false, req\.kind !== 'confirm' && value !== /);
  });
});
