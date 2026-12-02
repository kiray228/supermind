/** Очередь диалогов и вопрос о несохранённом. Само окно — в sheet.test.ts */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import './tsResolve.ts';

const { askChoice, useDialogs, pushDialog, settleDialog } = await import('../src/ui/dialogQueue.ts');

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

  test('вопрос с выбором: сразу поверх очереди, ответ — id кнопки, закрыли — null', async () => {
    const options = [{ id: 'save', label: 'Сохранить' }, { id: 'drop', label: 'Не сохранять' }] as const;
    const name = pushDialog({ kind: 'prompt', title: 'Название' });
    const choice = askChoice('Сохранить изменения?', undefined, [...options]);
    const req = useDialogs.getState().queue[1];
    assert.equal(req.over, true);
    settleDialog(req, 'drop');
    assert.equal(await choice, 'drop');
    assert.equal(first().title, 'Название', 'диалог под вопросом на месте');
    const again = askChoice('Сохранить изменения?', undefined, [...options]);
    settleDialog(useDialogs.getState().queue[1], null);
    assert.equal(await again, null);
    settleDialog(first(), null);
    assert.equal(await name, null);
  });
});

describe('вопрос о закрытом окне уходит вместе с окном', () => {
  test('signal: окно убрали программно — вопрос «Сохранить изменения?» снят с ответом null', async () => {
    const stop = new AbortController();
    const choice = askChoice('Сохранить изменения?', undefined, [{ id: 'save', label: 'Сохранить' }], { signal: stop.signal });
    assert.equal(useDialogs.getState().queue.length, 1);
    stop.abort();
    assert.equal(await choice, null);
    assert.equal(useDialogs.getState().queue.length, 0);
  });

  test('уже отменённый signal — вопрос даже не встаёт в очередь', async () => {
    const stop = new AbortController();
    stop.abort();
    assert.equal(await askChoice('Сохранить изменения?', undefined, [{ id: 'save', label: 'Сохранить' }], { signal: stop.signal }), null);
    assert.equal(useDialogs.getState().queue.length, 0);
  });

  test('окно отменяет вопрос и при уходе, и при размонтировании', () => {
    const src = readFileSync(new URL('../src/ui/sheet/panel.ts', import.meta.url), 'utf8');
    assert.equal(src.match(/asking\?\.abort\(\)/g)?.length, 2);
  });
});

describe('несохранённый ввод случайным смахиванием не теряется', () => {
  const read = (p: string) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');

  test('окно операции и ввод текста спрашивают, а не закрываются', () => {
    const tx = read('finance/ui/TxSheet.tsx');
    assert.match(tx, /const dirty = form !== firstForm;/);
    assert.match(tx, /dirty=\{dirty\}/);
    assert.match(read('finance/ui/common.tsx'), /dirty=\{held\}/);
    assert.match(read('ui/dialogs.tsx'), /dirty=/);
    assert.match(read('ui/sheet/panel.ts'), /else if \(dirty\) \{/);
  });
});
