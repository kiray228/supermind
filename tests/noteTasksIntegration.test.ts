/** Связь «пункт заметки — задача» и напоминание о заметке на настоящих хранилищах: своё устройство, чужое, старая версия */
import { before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/appHooks.ts';

const notes = await import('../src/notes/store.ts');
const tasks = await import('../src/tasks/store.ts');
const link = await import('../src/notes/taskLink.ts');
const core = await import('../src/notes/taskLinkCore.ts');
const { get, set } = await import('../src/store/kv.ts');
type Body = import('../src/notes/model.ts').NoteBody;
type Tasks = import('../src/tasks/model.ts').TasksData;

const todo = (id: string, text: string, checked = false) => ({ id, type: 'todo' as const, text, checked });
/** Как в приложении: заметка записалась — связи согласованы — всё на диске */
const settled = async () => {
  await notes.flushNotes();
  await link.linksNow();
  await notes.flushNotes();
  await tasks.flushTasks();
};
const checked = async (id: string) => (await notes.loadNoteBody(id)).blocks.map((b) => !!b.checked);
const make = async (title: string, ...items: string[]) => {
  const n = notes.createNote({ title, blocks: items.map((x, i) => todo(`${title}-${i}`, x)) })!;
  await notes.flushNotes();
  return n.id;
};
const linked = async (id: string, i = 0) => {
  await notes.openNote(id);
  return (await link.taskFromBlock(id, notes.useNotes.getState().openBody!.blocks[i]))!;
};
/** Отметить пункт касанием — как редактор */
const tap = (i: number, on: boolean) => notes.editOpenBody((b) => void (b.blocks[i] = { ...b.blocks[i], checked: on }));

before(async () => {
  await notes.ensureNotes();
  await tasks.ensureTasks();
  link.initNoteLinks();
});

describe('пункт и задача', () => {
  test('отметили пункт — задача выполнена; «Отменить» возвращает обе', async () => {
    const id = await make('А', 'позвонить', 'заказать');
    const x = await linked(id);
    assert.equal(x.title, 'позвонить');
    tap(0, true);
    assert.equal(tasks.getTask(x.id)!.done, true);
    notes.undoOpenBody();
    assert.equal(!!tasks.getTask(x.id)!.done, false);
    await notes.openNote(null);
  });

  test('выполнили задачу — пункт закрытой заметки отмечен; сняли — снят', async () => {
    const id = await make('Б', 'позвонить', 'заказать');
    const x = await linked(id, 1);
    await notes.openNote(null);
    tasks.toggleDone(x.id, true);
    await settled();
    assert.deepEqual(await checked(id), [false, true]);
    tasks.toggleDone(x.id, true);
    await settled();
    assert.deepEqual(await checked(id), [false, false]);
  });

  test('повторно из того же пункта вторая задача не создаётся', async () => {
    const id = await make('В', 'раз');
    const a = await linked(id);
    const b = await linked(id);
    assert.equal(a.id, b.id);
    await notes.openNote(null);
  });

  test('старая версия на другом устройстве выполнила задачу, не зная о связи — пункт отмечается', async () => {
    const id = await make('Г', 'раз', 'два');
    const x = await linked(id);
    await notes.openNote(null);
    await settled();
    const disk = structuredClone((await get<Tasks>('tasks'))!);
    const t = disk.tasks.find((y) => y.id === x.id)!;
    Object.assign(t, { done: true, completedAt: Date.now(), updatedAt: Date.now() + 5 });
    await set('tasks', disk);
    await tasks.reloadTasksFromSync();
    await settled();
    assert.deepEqual(await checked(id), [true, false]);
    assert.equal(tasks.getTask(x.id)!.noteRef!.done, true);
  });

  test('пункт отметили в старой версии — задача выполняется, когда заметку открыли; прочий текст цел', async () => {
    const id = await make('Д', 'раз', 'два');
    const x = await linked(id);
    await notes.openNote(null);
    await settled();
    const body = structuredClone((await get<Body>('note:' + id))!);
    body.blocks[0].checked = true;
    body.blocks.push(todo('new', 'дописано на другом устройстве'));
    body.updatedAt = Date.now() + 50;
    await set('note:' + id, body);
    await notes.openNote(id);
    link.settleOpen();
    assert.equal(tasks.getTask(x.id)!.done, true);
    await notes.openNote(null);
    await settled();
    assert.equal((await notes.loadNoteBody(id)).blocks.length, 3);
  });

  test('копия задачи и копия заметки со старым пунктом не связаны', async () => {
    const id = await make('Е', 'раз');
    const x = await linked(id);
    await notes.openNote(null);
    assert.equal(tasks.duplicateTask(x.id)!.noteRef, undefined);
    const copy = (await notes.duplicateNote(id))!;
    assert.equal(core.tasksByBlock(tasks.tasksData()!.tasks, copy.id).size, 0);
  });
});

describe('напоминание о заметке', () => {
  test('ставится событием, идёт за заметкой в корзину и обратно, переименовывается', async () => {
    const id = await make('Поставщик', 'спросить цену');
    const r = (await link.setNoteReminder(id, { date: '2030-01-10', time: '09:00', reminders: [0] }))!;
    assert.equal(r.kind, 'event');
    assert.equal(r.title, 'Поставщик');
    notes.trashNote(id);
    await settled();
    assert.ok(tasks.getTask(r.id)!.deleted);
    notes.restoreNote(id);
    await settled();
    assert.equal(tasks.getTask(r.id)!.deleted, undefined);
    await notes.openNote(id);
    notes.editOpenBody((b) => void (b.title = 'Поставщик муки'));
    await notes.openNote(null);
    await settled();
    assert.equal(tasks.getTask(r.id)!.title, 'Поставщик муки');
  });

  test('второй раз переносит то же напоминание; убрали — «Отменить» возвращает', async () => {
    const id = await make('Срок', 'раз');
    const a = (await link.setNoteReminder(id, { date: '2030-01-10', time: '09:00', reminders: [0] }))!;
    const b = (await link.setNoteReminder(id, { date: '2030-02-01', time: '10:00', reminders: [0] }))!;
    assert.equal(a.id, b.id);
    assert.equal(b.date, '2030-02-01');
    link.clearNoteReminder(id);
    await settled();
    assert.equal(core.reminderOf(tasks.tasksData()!.tasks, id), undefined);
    assert.ok(tasks.getTask(a.id)!.deleted, 'в корзине, а не стёрто');
  });

  test('заметку удалили навсегда — напоминание не звонит', async () => {
    const id = await make('Прочь', 'раз');
    const r = (await link.setNoteReminder(id, { date: '2030-01-10', time: '09:00', reminders: [0] }))!;
    notes.trashNote(id);
    notes.purgeNote(id);
    await settled();
    assert.ok(tasks.getTask(r.id)!.deleted);
  });
});
