/** Общие списки: слияние правок разных людей, удаление, выход и возвращение, случайные правки без связи */
import './fixtures/srcHooks.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Ctx, Push, Remote, Space, Val } from '../src/together/core.ts';
import type { TaskItem, TasksData } from '../src/tasks/model.ts';

const { applyVal, canon, diffList, healList, initials, listOf, mergeTask, META, pullList, settle, taskVal, unlinkList } = await import('../src/together/core.ts');
const { emptyTasksData } = await import('../src/tasks/model.ts');

const SID = '11111111-1111-4111-8111-111111111111';
const REM = { timed: [0], allDay: [540] };

/** Сервер в памяти: те же правила, что в server/src/spaces.ts — запись принимается только от последней версии */
class Server {
  seq = 0;
  items = new Map<string, Remote>();
  push(who: string, list: Push[]) {
    return list.map((p) => {
      const cur = this.items.get(p.id);
      if (cur && cur.seq !== p.baseSeq) return { id: p.id, ok: false };
      const seq = ++this.seq;
      this.items.set(p.id, { id: p.id, value: p.deleted ? null : (JSON.parse(JSON.stringify(p.value)) as Val), updatedAt: p.updatedAt, ...(p.deleted ? { deleted: true } : {}), seq, author: cur?.author ?? who, editor: who });
      return { id: p.id, ok: true, seq };
    });
  }
  since(seq: number) {
    return [...this.items.values()].filter((i) => i.seq > seq).sort((a, b) => a.seq - b.seq);
  }
}

let clock = 1_800_000_000_000;
const tick = () => (clock += 1000);

class Client {
  me: string;
  data: TasksData = emptyTasksData();
  space: Space;
  constructor(me: string, owner = false) {
    this.me = me;
    this.space = { id: SID, kind: 'list', owner, seq: 0, people: [], items: {} };
  }
  ctx(): Ctx {
    return { me: this.me, now: tick(), rem: REM };
  }
  task(p: Partial<TaskItem> & { id: string }): TaskItem {
    const now = tick();
    const x: TaskItem = { title: p.id, listId: 'fam', done: false, createdAt: now, updatedAt: now, priority: 0, tags: [], reminders: [], checklist: [], order: -now, ...p };
    this.data = { ...this.data, tasks: [x, ...this.data.tasks] };
    return x;
  }
  get(id: string) {
    return this.data.tasks.find((x) => x.id === id);
  }
  edit(id: string, p: Partial<TaskItem>) {
    this.data = { ...this.data, tasks: this.data.tasks.map((x) => (x.id === id ? JSON.parse(JSON.stringify({ ...x, ...p, updatedAt: tick() })) : x)) };
  }
  sync(s: Server) {
    // как в sync.ts: отправить своё и сразу забрать чужое, повторить при отказе
    for (let i = 0; i < 5; i++) {
      this.data = healList(this.data, this.space, this.ctx());
      const push = diffList(this.data, this.space, this.me, tick());
      const known = this.space.seq;
      const results = s.push(this.me, push);
      this.space = settle(this.space, push, results, this.me);
      const r = pullList(this.data, this.space, s.since(known), this.ctx());
      this.data = r.data;
      this.space = { ...r.space, seq: s.seq };
      if (results.every((x) => x.ok) && !diffList(this.data, this.space, this.me, clock).length) return;
    }
  }
  /** общее содержимое списка */
  view() {
    const l = listOf(this.data, SID);
    return canon({ list: l && { name: l.name, sections: l.sections }, tasks: this.data.tasks.filter((x) => x.listId === l?.id && !x.deleted).map((x) => ({ id: x.id, v: taskVal(x, this.me) })).sort((a, b) => a.id.localeCompare(b.id)) });
  }
}

function pair() {
  const s = new Server();
  const a = new Client('anna', true);
  a.data = { ...a.data, lists: [...a.data.lists, { id: 'fam', name: 'Семья', color: '#f00', emoji: '🏡', order: 3, share: { id: SID } }] };
  a.task({ id: 'milk', title: 'Молоко', reminders: [540], date: '2026-12-30', pinned: true });
  a.sync(s);
  const b = new Client('boris');
  b.sync(s);
  return { s, a, b };
}

test('присоединился: список с тем же названием и задачами; чужие напоминания и закрепление не приходят', () => {
  const { a, b } = pair();
  const l = listOf(b.data, SID)!;
  assert.deepEqual([l.id, l.name, l.emoji, l.color], ['fam', 'Семья', '🏡', '#f00']);
  const x = b.get('milk')!;
  assert.deepEqual([x.title, x.date, x.reminders, x.pinned], ['Молоко', '2026-12-30', [], undefined]);
  assert.equal(a.view(), b.view());
});

test('правки разных полей складываются; одного поля — побеждает поздняя; подзадачи — по пунктам', () => {
  const { s, a, b } = pair();
  a.edit('milk', { checklist: [{ id: 'c1', text: '2 литра', done: false }] });
  a.sync(s);
  b.sync(s);
  // без связи: Анна меняет название и добавляет пункт, Борис отмечает пункт и меняет срок
  a.edit('milk', { title: 'Молоко и сыр', checklist: [{ id: 'c1', text: '2 литра', done: false }, { id: 'c2', text: 'Сыр', done: false }] });
  b.edit('milk', { date: '2026-12-31', checklist: [{ id: 'c1', text: '2 литра', done: true, doneAt: 5 }] });
  a.sync(s);
  b.sync(s);
  a.sync(s);
  for (const c of [a, b]) {
    const x = c.get('milk')!;
    assert.deepEqual([x.title, x.date, x.checklist.map((i) => [i.text, i.done])], ['Молоко и сыр', '2026-12-31', [['2 литра', true], ['Сыр', false]]]);
  }
  b.edit('milk', { title: 'раньше' });
  a.edit('milk', { title: 'позже' });
  b.sync(s);
  a.sync(s);
  b.sync(s);
  assert.deepEqual([a.get('milk')!.title, b.get('milk')!.title], ['позже', 'позже']);
  // личное Анны на месте
  assert.deepEqual([a.get('milk')!.reminders.length, a.get('milk')!.pinned], [1, true]);
});

test('выполнение видно с именем; своё не помечается; вернули в работу — отметка уходит', () => {
  const { s, a, b } = pair();
  b.edit('milk', { done: true, completedAt: 77 });
  b.sync(s);
  a.sync(s);
  assert.deepEqual([a.get('milk')!.done, a.get('milk')!.completedAt, a.get('milk')!.doneBy], [true, 77, 'boris']);
  assert.equal(b.get('milk')!.doneBy, undefined);
  a.edit('milk', { done: false, completedAt: undefined, doneBy: undefined });
  a.sync(s);
  b.sync(s);
  assert.deepEqual([b.get('milk')!.done, b.get('milk')!.completedAt], [false, undefined]);
});

test('поручили мне — напоминание по умолчанию; поручили другому — без него', () => {
  const { s, a, b } = pair();
  a.edit('milk', { assignee: 'boris', time: '18:00' });
  a.sync(s);
  b.sync(s);
  assert.deepEqual(b.get('milk')!.reminders, [0]);
  // срок передвинули — свои напоминания остаются по-своему
  b.edit('milk', { reminders: [-60] });
  a.edit('milk', { date: '2027-01-02' });
  a.sync(s);
  b.sync(s);
  assert.deepEqual([b.get('milk')!.date, b.get('milk')!.reminders], ['2027-01-02', [-60]]);
});

test('удаление: у остальных — в корзине; вернули — вернулась у всех; перенесли в другой список — ушла из общего', () => {
  const { s, a, b } = pair();
  b.edit('milk', { deleted: 1 });
  b.sync(s);
  a.sync(s);
  assert.ok(a.get('milk')!.deleted);
  a.edit('milk', { deleted: undefined });
  a.sync(s);
  b.sync(s);
  assert.equal(b.get('milk')!.deleted, undefined);
  a.edit('milk', { listId: 'work' });
  a.sync(s);
  b.sync(s);
  assert.ok(b.get('milk')!.deleted);
  assert.deepEqual([a.get('milk')!.listId, a.get('milk')!.deleted], ['work', undefined]);
  // Борис вернул её из корзины: у Анны она остаётся там, куда она её положила, и у Бориса не пропадает
  b.edit('milk', { deleted: undefined });
  b.sync(s);
  a.sync(s);
  b.sync(s);
  assert.deepEqual([a.get('milk')!.listId, b.get('milk')!.deleted], ['work', undefined]);
});

test('пропажа задачи из данных (восстановили старую копию) — не удаление: она возвращается, у других остаётся', () => {
  const { s, a, b } = pair();
  b.data = { ...b.data, tasks: [] };
  b.sync(s);
  a.sync(s);
  assert.equal(b.get('milk')!.title, 'Молоко');
  assert.equal(a.get('milk')!.deleted, undefined);
  // а удалённая навсегда — удаляется у всех
  b.data = { ...b.data, tasks: [], gone: { milk: tick() } };
  b.sync(s);
  a.sync(s);
  assert.ok(a.get('milk')!.deleted);
  assert.equal(b.get('milk'), undefined);
});

test('вышел с копией и вернулся: общий список встаёт рядом, личная копия и её правки остаются личными', () => {
  const { s, a, b } = pair();
  b.data = unlinkList(b.data, SID, tick());
  b.space = { id: SID, kind: 'list', owner: false, seq: 0, people: [], items: {} };
  assert.equal(listOf(b.data, SID), undefined);
  b.edit('milk', { title: 'Моё личное' });
  b.task({ id: 'secret', title: 'Подарок Анне' });
  b.sync(s);
  a.sync(s);
  assert.equal(a.get('milk')!.title, 'Молоко');
  assert.equal(a.get('milk')!.deleted, undefined, 'у остальных ничего не удалилось');
  assert.equal(a.get('secret'), undefined, 'личное не стало общим');
  const l = listOf(b.data, SID)!;
  assert.notEqual(l.id, 'fam');
  assert.equal(b.get('milk')!.listId, l.id);
  assert.ok(b.data.tasks.some((x) => x.listId === 'fam' && x.title === 'Моё личное'));
  assert.equal(a.view(), b.view());
});

test('название списка и разделы — общие; правки названия и разделов с двух сторон складываются', () => {
  const { s, a, b } = pair();
  const setList = (c: Client, p: object) => (c.data = { ...c.data, lists: c.data.lists.map((l) => (l.share ? ({ ...l, ...p, updatedAt: tick() } as typeof l) : l)) });
  setList(a, { sections: [{ id: 's1', name: 'Рынок', order: 0 }] });
  a.sync(s);
  b.sync(s);
  setList(a, { name: 'Дом' });
  setList(b, { sections: [{ id: 's1', name: 'Рынок', order: 0 }, { id: 's2', name: 'Аптека', order: 1 }] });
  a.sync(s);
  b.sync(s);
  a.sync(s);
  for (const c of [a, b]) assert.deepEqual([listOf(c.data, SID)!.name, listOf(c.data, SID)!.sections!.map((x) => x.name)], ['Дом', ['Рынок', 'Аптека']]);
});

test('давно выполненное не отправляется; непринятая запись не шлётся по кругу', () => {
  const { s, a, b } = pair();
  a.task({ id: 'old', done: true, completedAt: clock - 200 * 86400000 });
  a.sync(s);
  assert.ok(!s.items.has('old'));
  a.edit('milk', { notes: 'x'.repeat(10) });
  const push = diffList(a.data, a.space, 'anna', clock);
  a.space = settle(a.space, push, push.map((p) => ({ id: p.id, ok: false, big: true })), 'anna');
  assert.deepEqual(diffList(a.data, a.space, 'anna', clock), []);
  a.edit('milk', { notes: 'короче' });
  assert.equal(diffList(a.data, a.space, 'anna', clock).length, 1);
  b.sync(s);
});

test('повторная синхронизация без правок ничего не отправляет (нет эха)', () => {
  const { s, a, b } = pair();
  a.task({ id: 't2', notes: '', tags: [], checklist: [{ id: 'c', text: 'x', done: false, updatedAt: 5 } as never], repeat: { freq: 'daily', interval: 1 }, date: '2026-12-30' });
  a.sync(s);
  b.sync(s);
  const seq = s.seq;
  for (let i = 0; i < 3; i++) (a.sync(s), b.sync(s));
  assert.equal(s.seq, seq);
});

test('mergeTask без общей версии: побеждает более поздняя, подзадачи обеих сторон остаются', () => {
  const m = { title: 'а', checklist: [{ id: '1', text: 'x', done: false }] };
  const t = { title: 'б', checklist: [{ id: '2', text: 'y', done: false }] };
  assert.equal(mergeTask(null, m, t, true).title, 'а');
  assert.equal(mergeTask(null, m, t, false).title, 'б');
  assert.equal((mergeTask(null, m, t, false).checklist as unknown[]).length, 2);
});

test('applyVal не роняет приложение на чужих данных и не трогает личное', () => {
  const x = applyVal({ id: 'a', title: 'x', listId: 'l', done: false, createdAt: 1, updatedAt: 1, priority: 0, tags: [], reminders: [-5], checklist: [], order: 0, date: '2026-12-30', time: '10:00', focusMinutes: 25 }, { title: 5, tags: 'нет', checklist: [null, { id: 'q' }] } as unknown as Val, { me: 'm', now: 9, rem: REM });
  assert.deepEqual([x.title, x.tags, x.checklist, x.focusMinutes, x.reminders, x.date], ['5', [], [{ id: 'q', text: '', done: false }], 25, [], undefined]);
});

test('инициалы', () => {
  assert.deepEqual(['Анна Петрова', 'мама', '  ', '🐱 кот'].map(initials), ['АП', 'М', '?', '🐱К']);
});

test('случайные правки трёх людей, часть времени без связи: списки сходятся, ни одна живая задача не теряется', () => {
  let seed = 7;
  const rnd = (n: number) => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) >> 8) % n;
  for (let round = 0; round < 40; round++) {
    const { s, a, b } = pair();
    const c = new Client('vera');
    c.sync(s);
    const all = [a, b, c];
    const made = new Set(['milk']);
    const removed = new Set<string>();
    for (let step = 0; step < 60; step++) {
      const who = all[rnd(3)];
      const lid = listOf(who.data, SID)!.id;
      const live = who.data.tasks.filter((x) => x.listId === lid && !x.deleted);
      const x = live[rnd(live.length || 1)];
      const op = rnd(9);
      if (op === 0 || !x) {
        const id = `n${round}-${step}`;
        made.add(id);
        who.task({ id, listId: lid });
      } else if (op === 1) who.edit(x.id, { title: `т${step}` });
      else if (op === 2) who.edit(x.id, x.done ? { done: false, completedAt: undefined, doneBy: undefined } : { done: true, completedAt: clock });
      else if (op === 3) who.edit(x.id, { date: `2027-01-${10 + rnd(18)}` });
      else if (op === 4) who.edit(x.id, { checklist: [...x.checklist, { id: `c${step}`, text: `п${step}`, done: false }] });
      else if (op === 5) who.edit(x.id, { assignee: all[rnd(3)].me });
      else if (op === 6 && rnd(3) === 0) (who.edit(x.id, { deleted: clock }), removed.add(x.id));
      else who.sync(s);
    }
    for (let i = 0; i < 4; i++) for (const w of all) w.sync(s);
    assert.equal(a.view(), b.view(), `круг ${round}`);
    assert.equal(b.view(), c.view(), `круг ${round}`);
    for (const id of made) if (!removed.has(id)) assert.ok(all.every((w) => w.get(id) && !w.get(id)!.deleted), `круг ${round}: пропала ${id}`);
    assert.ok(s.items.has(META));
  }
});
