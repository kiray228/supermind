/** Прошлые версии заметки: что хранится, сколько места занимает, как возвращается; заметка, которую стёрли, — в корзине */
import { before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/appHooks.ts';

const core = await import('../src/notes/historyCore.ts');
const hist = await import('../src/notes/history.ts');
const notes = await import('../src/notes/store.ts');
const { get, set } = await import('../src/store/kv.ts');
type Block = import('../src/notes/model.ts').Block;

const HOUR = 3600_000;
const T = new Date(2026, 11, 25, 12, 0).getTime();
const p = (id: string, text: string, x: Partial<Block> = {}): Block => ({ id, type: 'p', text, ...x });
const img = (id: string, size: number): Block => ({ id, type: 'image', src: 'data:' + id + 'x'.repeat(size) });
const body = (title: string, ...blocks: Block[]) => ({ title, blocks, updatedAt: 0 });
const add = (h: ReturnType<typeof core.emptyHistory>, b: ReturnType<typeof body>, at: number, max?: number) => core.addVersion(h, b, at, max) ?? h;

describe('что хранится', () => {
  test('без правок новой версии нет; необязательные «нет» и «пусто» — одно и то же', () => {
    const h = add(core.emptyHistory(), body('А', p('1', 'раз')), T);
    assert.equal(core.addVersion(h, body('А', p('1', 'раз', { checked: false })), T + 1), null);
    assert.equal(add(h, body('А', p('1', 'два')), T + 1).versions.length, 2);
  });
  test('фото лежит один раз на все версии и уходит с последней версией, где было', () => {
    let h = core.emptyHistory();
    for (let i = 0; i < 20; i++) h = add(h, body('А', p('1', 'правка ' + i), img('f', 1000)), T + i);
    assert.equal(h.versions.length, 20);
    assert.equal(Object.keys(h.media).length, 1);
    assert.ok(JSON.stringify(h).length < 6000);
    for (let i = 0; i < 3; i++) h = add(h, body('А', p('1', 'без фото ' + i)), T + (i + 3) * 24 * HOUR);
    h = core.trimHistory({ ...h, versions: h.versions.filter((v) => v.at > T + HOUR) }, T + 6 * 24 * HOUR);
    assert.deepEqual(h.media, {});
  });
  test('старые версии реже: день — одна, час — одна, последние два часа — все', () => {
    // 5,2 и 5,9 ч назад — один и тот же час (06:48 и 06:06); 80 и 81 ч назад — один и тот же день
    const at = [0, 0.5, 1, 5, 5.2, 5.9, 30, 80, 81, 200].map((x) => ({ at: T - x * HOUR }));
    assert.deepEqual(core.thinTimes(at, T).map((v) => (T - v.at) / HOUR), [0, 0.5, 1, 5, 5.2, 30, 80, 200]);
  });
  test('место ограничено: старые уходят первыми, текст самой свежей остаётся всегда', () => {
    let h = core.emptyHistory();
    for (let i = 0; i < 30; i++) h = add(h, body('А', p('1', String(i).padEnd(500, 'ю'))), T + i, 5000);
    assert.ok(JSON.stringify(h).length <= 5600, String(JSON.stringify(h).length));
    assert.ok(h.versions[0].blocks[0].text!.startsWith('29'));
    h = add(h, body('А', p('1', 'текст'), img('big', 9000)), T + 100, 5000);
    assert.equal(h.versions[0].blocks[0].text, 'текст');
    assert.deepEqual(h.media, {});
  });
});

describe('возврат', () => {
  const was = body('Было', p('1', 'раз'), p('2', 'удалят'), img('f', 50));
  const h = add(core.emptyHistory(), was, T);
  test('текст, порядок и удалённое фото возвращаются', () => {
    const b = core.bodyOfVersion(h.versions[0], h.media, body('Стало', p('1', 'раз!')));
    assert.deepEqual([b.title, b.blocks, b.lost], ['Было', was.blocks, 0]);
  });
  test('фото нет нигде — остальное возвращается, пропажа посчитана', () => {
    const b = core.bodyOfVersion(h.versions[0], {}, body('Стало'));
    assert.equal(b.lost, 1);
    assert.equal(b.blocks.length, 2);
  });
  test('нынешнее фото, не поместившееся в историю, не пропадает', () => {
    const fresh = img('new', 70);
    assert.equal(core.bodyOfVersion(h.versions[0], h.media, body('', fresh), { kept: {} }).blocks.at(-1)!.id, 'new');
  });
  test('пункт, ставший задачей, остаётся с отметкой задачи', () => {
    const v = add(core.emptyHistory(), body('', { id: 't', type: 'todo', text: 'x', checked: false }), T).versions[0];
    assert.equal(core.bodyOfVersion(v, {}, body(''), { done: new Map([['t', true]]) }).blocks[0].checked, true);
  });
  test('чем отличается: вернётся, пропадёт, изменится; пустые строки не в счёт', () => {
    assert.deepEqual(core.diffNote(h.versions[0], body('', p('1', 'иначе'), p('9', 'новая'), p('0', ''))), { back: 2, gone: 1, changed: 1 });
  });
});

describe('в приложении', () => {
  const wait = async () => {
    await notes.flushNotes();
    await hist.keepVersion('-', body('')); // очередь
    await new Promise((r) => setTimeout(r, 30));
  };
  before(() => notes.ensureNotes().then(() => undefined));

  test('открыли, поправили, закрыли — прежний текст в истории; удалили навсегда — истории нет', async () => {
    const id = notes.createNote({ title: 'План', blocks: [p('1', 'раз')] })!.id;
    await notes.flushNotes();
    await notes.openNote(id);
    notes.editOpenBody((b) => void (b.blocks = [p('1', 'два')]));
    await notes.openNote(null);
    await wait();
    assert.deepEqual((await hist.noteHistory(id)).versions.map((v) => v.blocks[0].text).sort(), ['два', 'раз']);
    notes.purgeNote(id);
    await wait();
    assert.equal(await get('hist:note:' + id), undefined);
  });

  test('с другого устройства пришёл другой текст в открытую заметку — тот, что был на экране, в истории', async () => {
    const id = notes.createNote({ title: 'Общая', blocks: [p('1', 'моё')] })!.id;
    await notes.flushNotes();
    await notes.openNote(id);
    await wait();
    await set('note:' + id, { title: 'Общая', blocks: [p('1', 'чужое')], updatedAt: Date.now() + 1000 });
    await notes.reloadNotes();
    assert.equal(notes.useNotes.getState().openBody!.blocks[0].text, 'чужое');
    await wait();
    assert.ok((await hist.noteHistory(id)).versions.some((v) => v.blocks[0].text === 'моё'));
    await notes.openNote(null);
  });

  test('стёрли весь текст и закрыли — заметка в корзине с прежним текстом; пустая новая — без следа', async () => {
    const id = notes.createNote({ title: 'Важное', blocks: [p('1', 'адрес')] })!.id;
    await notes.flushNotes();
    await notes.openNote(id);
    notes.editOpenBody(() => ({ title: '', blocks: [p('z', '')], updatedAt: 0 }));
    await notes.openNote(null);
    await wait();
    const m = notes.notesData()!.notes.find((n) => n.id === id)!;
    assert.ok(m.trashed);
    assert.equal(m.title, 'Важное');
    assert.equal((await notes.loadNoteBody(id)).blocks[0].text, 'адрес');
    const empty = notes.createNote()!.id;
    await notes.openNote(empty);
    await notes.openNote(null);
    assert.equal(notes.notesData()!.notes.some((n) => n.id === empty), false);
  });
});
