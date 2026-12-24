/** Замок на заметку: где текст скрыт, что он не теряется, и код, общий с замком приложения — поверх настоящих хранилищ */
import { test, describe, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/appHooks.ts';

const notes = await import('../src/notes/store.ts');
const nl = await import('../src/notes/noteLock.ts');
const lock = await import('../src/ui/lock.ts');
const { markdownToBlocks, bodyPlainText } = await import('../src/notes/model.ts');
const { buildSpotlightItems } = await import('../src/native/spotlightCore.ts');
const { loadOnThisDay } = await import('../src/journal/data.ts');
const { reminderTitle } = await import('../src/notes/taskLinkCore.ts');
const { collectItems, itemText } = await import('../src/notes/brain.ts');

const st = () => notes.useNotes.getState();
const meta = (id: string) => st().data!.notes.find((n) => n.id === id)!;
const text = async (id: string) => bodyPlainText(await notes.loadNoteBody(id));
let id = '';

before(async () => void (await notes.ensureNotes()));
beforeEach(async () => {
  await notes.openNote(null);
  nl.closeNotes();
  for (const n of [...st().data!.notes]) await notes.purgeNote(n.id);
  id = notes.createNote({ title: 'Сейф', blocks: markdownToBlocks('Пароль от дачи — ромашка') })!.id;
  await notes.flushNotes();
});

describe('закрытая заметка', () => {
  test('в списке, в поиске и для ИИ текста нет, название ищется; сняли замок — всё вернулось', async () => {
    assert.match(meta(id).preview, /ромашка/);
    await notes.setNoteLocked(id, true);
    assert.equal(meta(id).preview, '');
    const find = async (q: string) => (await notes.searchNotes(q, st().data!.notes)).has(id);
    assert.equal(await find('ромашка'), false);
    assert.equal(await find('сейф'), true);
    assert.ok(!(await collectItems()).some((x) => x.id === id));
    assert.equal(await itemText(id), null);
    await notes.setNoteLocked(id, false);
    assert.equal(meta(id).locked, undefined);
    assert.match(meta(id).preview, /ромашка/);
    assert.equal(await find('ромашка'), true);
  });

  test('старая версия на другом устройстве вернула начало текста в список — его всё равно не показываем', async () => {
    // «Неделю назад» на «Сегодня»: смотрим через семь дней после создания
    const day = new Date(meta(id).createdAt + 7 * 86400000);
    const ymd = [day.getFullYear(), String(day.getMonth() + 1).padStart(2, '0'), String(day.getDate()).padStart(2, '0')].join('-');
    const seen = async () => JSON.stringify([buildSpotlightItems({ maps: [], notes: st().data!.notes, tasks: [] }), await loadOnThisDay(ymd)]);
    assert.match(await seen(), /ромашка/);
    await notes.setNoteLocked(id, true);
    notes.mutateNotes((d) => void (d.notes.find((n) => n.id === id)!.preview = 'Пароль от дачи — ромашка'));
    assert.doesNotMatch(await seen(), /ромашка/);
    assert.equal(reminderTitle({ ...meta(id), title: '' }, 'Заметка'), 'Заметка');
  });

  test('без кода не открывается, с кодом — открывается; закрылась — текст убран с экрана, правки целы', async () => {
    await notes.setNoteLocked(id, true);
    await notes.openNote(id);
    assert.equal(st().openLocked, true);
    assert.equal(st().openBody, null);
    nl.openNotes();
    await new Promise((r) => setTimeout(r, 60));
    assert.equal(st().openLocked, false);
    assert.match(bodyPlainText(st().openBody!), /ромашка/);
    notes.editOpenBody((b) => void (b.blocks = [...b.blocks, ...markdownToBlocks('и ключ под ковриком')]));
    nl.closeNotes();
    assert.equal(st().openBody, null);
    assert.equal(st().openLocked, true);
    await notes.flushNotes();
    assert.match(await text(id), /ромашка[\s\S]*под ковриком/);
    assert.equal(meta(id).preview, '', 'правка не возвращает текст в список');
  });

  test('дописать в закрытую можно — прежний текст на месте; копия тоже закрыта', async () => {
    const { appendToNote } = await import('../src/notes/daily.ts');
    await notes.setNoteLocked(id, true);
    await appendToNote(id, markdownToBlocks('Новая строка'));
    assert.match(await text(id), /ромашка[\s\S]*Новая строка/);
    assert.equal(meta(id).preview, '');
    const copy = (await notes.duplicateNote(id))!;
    assert.equal(meta(copy.id).locked, true);
    assert.equal(meta(copy.id).preview, '');
  });

  test('ушли из приложения с открытой заметкой: закрытие раздела не удаляет её', async () => {
    await notes.setNoteLocked(id, true);
    await notes.openNote(id);
    await notes.openNote(null);
    await notes.flushNotes();
    assert.ok(meta(id) && !meta(id).trashed);
    assert.match(await text(id), /ромашка/);
  });
});

describe('код только для заметок', () => {
  test('приложение при запуске не запирает; им можно запереть и приложение', async () => {
    await lock.setPin('2580', 1, true);
    assert.equal(lock.useLock.getState().enabled, false);
    assert.equal(lock.appLockConfig(), null);
    lock.lockNow();
    assert.equal(lock.useLock.getState().locked, false);
    assert.equal(await lock.tryUnlock('1111'), 'wrong');
    assert.equal(await lock.tryUnlock('2580'), 'ok');
    lock.lockAppToo();
    assert.equal(lock.useLock.getState().enabled, true);
    assert.ok(lock.appLockConfig());
  });

  test('выключили замок приложения, а закрытые заметки есть — код остаётся; нет их — удаляется', async () => {
    await notes.setNoteLocked(id, true);
    assert.equal(await nl.hasLockedNotes(), true);
    await lock.setPin('2580');
    lock.disableLock(true);
    assert.equal(lock.useLock.getState().enabled, false);
    assert.equal(await lock.tryUnlock('1111'), 'wrong');
    assert.equal(await lock.tryUnlock('2580'), 'ok');
    lock.disableLock();
    assert.equal(lock.lockConfig(), null);
  });
});
