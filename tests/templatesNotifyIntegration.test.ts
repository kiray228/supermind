/**
 * Шаблоны заметок, заметка дня по своему шаблону, утренние уведомления мозга (вопрос дня и карточка,
 * ответ прямо из шторки) — поверх настоящих хранилищ (fake-indexeddb; ИИ — заглушка).
 */
import { test, describe, before } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/appHooks.ts';

const notes = await import('../src/notes/store.ts');
const model = await import('../src/notes/model.ts');
const tasks = await import('../src/tasks/store.ts');
const cloud = await import('../src/store/cloud.ts');
const tpl = await import('../src/notes/templates.ts');
const tc = await import('../src/notes/templatesCore.ts');
const daily = await import('../src/notes/daily.ts');
const brain = await import('../src/notes/brain.ts');
const sync = await import('../src/tasks/sync.ts');
const app = await import('../src/store/appStore.ts');
const { todayYmd, addDaysYmd } = await import('../src/utils/mapTasks.ts');
const ai = await import('./fixtures/aiStub.ts');

const DAY = 86400000;
const data = () => notes.useNotes.getState().data!;
const lines = async (id: string) => (await notes.loadNoteBody(id)).blocks.map((b) => `${b.type}:${b.text ?? ''}`);
const byName = (name: string) => tpl.listTemplates().find((n) => tc.templateName(n.title) === name)!;
const old: string[] = [];

before(async () => {
  await notes.ensureNotes();
  await tasks.ensureTasks();
  // ИИ «недоступен», пока тест сам не включит
  cloud.useCloud.setState({ account: null } as never);
  // давние содержательные заметки — для вопроса дня
  const topics = ['Подушка безопасности', 'План тренировок к марафону', 'Ремонт кухни', 'Изучение английского', 'Идеи для отпуска', 'Чтение по утрам', 'Сад и огород', 'Гитара'];
  for (const t of topics) {
    const m = notes.createNote({ title: t, blocks: model.markdownToBlocks(Array.from({ length: 6 }, (_, i) => `${t}: подробная мысль номер ${i}, с деталями и планами на будущее.`).join('\n')) })!;
    old.push(m.id);
  }
  await notes.flushNotes();
  notes.mutateNotes((d) => {
    for (const n of d.notes) if (old.includes(n.id)) n.updatedAt = Date.now() - 90 * DAY;
  });
});

describe('шаблоны', () => {
  test('готовые шаблоны: папка «Шаблоны», без повторов', async () => {
    assert.equal(tpl.listTemplates().length, 0);
    assert.equal(await tpl.addPresetTemplates(), 4);
    assert.equal(await tpl.addPresetTemplates(), 0, 'второй раз — ничего');
    const folder = data().folders.find((f) => f.name === tc.TEMPLATE_FOLDER)!;
    assert.ok(folder);
    assert.deepEqual(
      tpl.listTemplates().map((n) => tc.templateName(n.title)),
      ['Встреча', 'Заметка дня', 'Книга', 'Проект'],
    );
    assert.equal(tc.templateName(tpl.dailyTemplate()!.title), 'Заметка дня');
  });

  test('новая заметка по шаблону: название и текст заполнены, связь с шаблоном, папка — не «Шаблоны»', async () => {
    const meet = byName('Встреча');
    const work = notes.addFolder('Работа')!;
    const m = (await tpl.createFromTemplate(meet.id, { folderId: work.id, open: false }))!;
    const today = new Date();
    assert.match(m.title, new RegExp(`^Встреча ${today.getDate()} \\p{L}+ ${today.getFullYear()}$`, 'u'));
    assert.equal(m.tpl, meet.id);
    assert.equal(m.folderId, work.id);
    const l = await lines(m.id);
    assert.match(l[0], /^p:\d\d:\d\d · Участники: $/);
    assert.ok(l.includes('h2:Повестка') && l.includes('todo:'));
    const inTpl = (await tpl.createFromTemplate(meet.id, { folderId: meet.folderId, open: false }))!;
    assert.equal(inTpl.folderId, undefined, 'в папку шаблонов — нет');
    const book = (await tpl.createFromTemplate(byName('Книга').id, { open: false }))!;
    assert.equal(book.title, '', 'название без подстановок — впишете сами');
  });

  test('шаблоны не участвуют в связях; Obsidian «Templates» — тоже шаблоны', async () => {
    const items = await brain.collectItems();
    const ids = new Set(items.map((i) => i.id));
    for (const t of tpl.listTemplates()) assert.ok(!ids.has(t.id), t.title);
    const f = notes.addFolder('Templates')!;
    const ob = notes.createNote({ title: 'Obsidian шаблон', folderId: f.id, blocks: model.markdownToBlocks('## {{date}}') })!;
    assert.ok(tpl.isTemplateNote(ob));
    assert.ok(tpl.listTemplates().some((n) => n.id === ob.id));
  });

  test('заметка по шаблону: в связях нет общего текста шаблона и составленного им названия', async () => {
    const meet = byName('Встреча');
    const m = (await tpl.createFromTemplate(meet.id, { open: false }))!;
    const b = await notes.loadNoteBody(m.id);
    b.blocks.find((x) => x.type === 'bullet')!.text = 'Ремонт кухни: выбрать плитку';
    b.blocks[0].text = '10:00 · Участники: Иван';
    notes.saveNoteBody(m.id, b);
    await notes.flushNotes();
    const doc = (await brain.itemText(m.id))!;
    assert.equal(doc.title, '');
    assert.deepEqual(doc.headings, []);
    assert.ok(doc.text.includes('Иван') && doc.text.includes('выбрать плитку'));
    assert.ok(!/Участники|Повестка|Решения/.test(doc.text));
  });

  test('заметка дня по своему шаблону «Заметка дня»', async () => {
    const d = tpl.dailyTemplate()!;
    const body = await notes.loadNoteBody(d.id);
    body.blocks.push(model.newBlock('h2', { text: 'Благодарность' }), model.newBlock('bullet'));
    notes.saveNoteBody(d.id, body);
    await notes.flushNotes();
    const ymd = addDaysYmd(todayYmd(), 3);
    tasks.addTask({ title: 'Сдать отчёт', date: ymd });
    const id = (await daily.ensureDailyNote(ymd))!;
    const meta = data().notes.find((n) => n.id === id)!;
    assert.equal(meta.day, ymd);
    assert.equal(meta.tpl, d.id);
    const l = await lines(id);
    assert.ok(l.includes('bullet:[[Сдать отчёт]]'), l.join(' | '));
    assert.ok(l.includes('h2:Благодарность'));
    assert.ok(l.includes('h2:Мысли'));
    // запись в дневник находит раздел «Мысли» и в своём шаблоне
    await daily.appendToDaily('Хорошая мысль', 'thoughts', ymd);
    const after = await lines(id);
    assert.ok(after[after.indexOf('h2:Мысли') + 1].endsWith('Хорошая мысль'));
  });
});
