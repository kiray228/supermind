/** Пустые опросы не будят базу, а новости не теряются */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.ts';
import { PgliteSql } from './pglite.ts';
import { createQuiet, QUIET_MARGIN, QUIET_MAX_AGE } from '../src/quiet.ts';
import type { MarkStore } from '../src/objectStore.ts';

const db = new PgliteSql();
let asked = 0;
const sql = { query: (q: string, p?: unknown[]) => (asked++, db.query(q, p)) };
let clock = Date.now();
const marks = new Map<string, string>();
let broken: 'no' | 'get' | 'put' = 'no';
const store: MarkStore = {
  get: async (k) => (broken === 'get' ? undefined : (marks.get(k) ?? null)),
  put: async (k, v) => (broken === 'put' ? false : (marks.set(k, v), true)),
  del: async (k) => marks.delete(k),
};
const app = createApp({ sql, mail: null, marks: store, now: () => clock, push: async () => ({ status: 201, gone: false }), pushHostOk: () => true });

async function call<T = Record<string, unknown>>(method: string, path: string, body?: unknown, token?: string) {
  const before = asked;
  const r = await app.fetch(
    new Request('http://x' + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );
  return { status: r.status, data: (await r.json()) as T, db: asked - before };
}
interface Pull {
  items: { key: string; value: unknown }[];
  cursor: number;
  more: boolean;
}
const pull = (token: string, since: number, more = '') => call<Pull>('GET', `/sync?since=${since}${more}`, undefined, token);
const push = (token: string, key: string, value: unknown, baseSeq = 0) =>
  call<{ results: { ok: boolean; seq: number }[] }>('POST', '/sync', { items: [{ key, value, updatedAt: clock, baseSeq }] }, token);
const enter = async (email: string) => (await call<{ token: string }>('POST', '/auth/login', { email, password: '12345678' })).data.token;
const minute = () => void (clock += 60_000);

test('пустой опрос отвечается без базы; правка с другого устройства приходит на следующем же опросе', async () => {
  const phone = (await call<{ token: string }>('POST', '/auth/register', { email: 'q@b.cd', password: '12345678' })).data.token;
  const laptop = await enter('q@b.cd');
  const one = await push(phone, 'tasks', { n: 1 });
  minute();
  let a = await pull(phone, 0);
  let b = await pull(laptop, 0);
  assert.equal(a.data.items.length, 1);
  assert.equal(b.data.items.length, 1);
  assert.ok(b.db > 0);
  // дальше новостей нет: базу не трогаем ни разу
  for (let i = 0; i < 5; i++) {
    minute();
    a = await pull(phone, a.data.cursor);
    b = await pull(laptop, b.data.cursor);
    assert.deepEqual([a.db, b.db], [0, 0]);
    assert.deepEqual(b.data, { items: [], cursor: b.data.cursor, more: false });
  }
  // правка с телефона
  await push(phone, 'tasks', { n: 2 }, one.data.results[0].seq);
  clock += 1000;
  b = await pull(laptop, b.data.cursor);
  assert.deepEqual(b.data.items.map((x) => x.value), [{ n: 2 }]);
  // сразу после правки отметке ещё не верим, через минуту — снова тихо
  minute();
  assert.ok((await pull(laptop, b.data.cursor)).db > 0);
  minute();
  assert.equal((await pull(laptop, b.data.cursor)).db, 0);
  // человек сам нажал «Синхронизировать» — спрашиваем базу
  assert.ok((await pull(laptop, b.data.cursor, '&fresh=1')).db > 0);
});

test('чтение, начатое до записи, не объявляет её прочитанной', async () => {
  const t = (await call<{ token: string }>('POST', '/auth/register', { email: 'race@b.cd', password: '12345678' })).data.token;
  const laptop = await enter('race@b.cd');
  const one = await push(t, 'tasks', { n: 1 });
  minute();
  const seq = (await pull(laptop, 0)).data.cursor;
  const mine = [...marks].filter(([k]) => k.startsWith('quiet/t/')).at(-1)!;
  minute();
  await push(t, 'tasks', { n: 2 }, one.data.results[0].seq);
  // опоздавшая отметка чтения, которое началось за миг до записи
  marks.set(mine[0], mine[1].replace(/\d+$/, String(clock - 1)));
  minute();
  const r = await pull(laptop, seq);
  assert.equal(r.data.items.length, 1);
});

test('правка чужой карты по ссылке доходит до владельца', async () => {
  const owner = (await call<{ token: string }>('POST', '/auth/register', { email: 'own@b.cd', password: '12345678' })).data.token;
  const guest = (await call<{ token: string }>('POST', '/auth/register', { email: 'guest@b.cd', password: '12345678' })).data.token;
  const doc = { id: 'm1', title: 'Карта', sheets: [] };
  const first = await push(owner, 'doc:m1', doc);
  minute();
  const cur = (await pull(owner, 0)).data.cursor;
  minute();
  assert.equal((await pull(owner, cur)).db, 0);
  const link = await call<{ token: string }>('POST', '/shares', { docId: 'm1', role: 'edit' }, owner);
  const saved = await call('PUT', `/s/${link.data.token}`, { doc: { ...doc, title: 'Новое' }, baseSeq: first.data.results[0].seq }, guest);
  assert.equal(saved.status, 200);
  minute();
  assert.equal(((await pull(owner, cur)).data.items[0].value as { title: string }).title, 'Новое');
});

test('после смены пароля другие устройства узнают, что вход закрыт; вышедшему отметка не отвечает', async () => {
  const a = (await call<{ token: string }>('POST', '/auth/register', { email: 'pw@b.cd', password: '12345678' })).data.token;
  const b = await enter('pw@b.cd');
  await push(a, 'tasks', { n: 1 });
  minute();
  const cur = (await pull(b, 0)).data.cursor;
  minute();
  assert.equal((await pull(b, cur)).db, 0);
  assert.equal((await call('POST', '/auth/password', { oldPassword: '12345678', newPassword: '87654321' }, a)).status, 200);
  assert.equal((await pull(b, cur)).status, 401);
  minute();
  const cur2 = (await pull(a, 0)).data.cursor;
  minute();
  assert.equal((await pull(a, cur2)).db, 0);
  await call('POST', '/auth/logout', {}, a);
  assert.equal((await pull(a, cur2)).status, 401);
  assert.equal((await pull('чужой'.length + 'x', 5)).status, 401);
});

test('хранилище не отвечает — всё работает через базу; старой отметке не верим', async () => {
  const t = (await call<{ token: string }>('POST', '/auth/register', { email: 'bad@b.cd', password: '12345678' })).data.token;
  await push(t, 'tasks', { n: 1 });
  minute();
  const cur = (await pull(t, 0)).data.cursor;
  minute();
  assert.equal((await pull(t, cur)).db, 0);
  broken = 'get';
  const r = await pull(t, cur);
  assert.ok(r.db > 0 && r.status === 200);
  broken = 'put';
  minute();
  assert.equal((await push(t, 'x', 1)).data.results[0].ok, true);
  broken = 'no';

  const q = createQuiet(store, () => clock);
  marks.clear();
  marks.set('quiet/t/h', `u 7 ${clock}`);
  assert.equal(await q.nothingNew('h', 7), true);
  assert.equal(await q.nothingNew('h', 6), false, 'другой номер');
  marks.set('quiet/w/u', String(clock - QUIET_MARGIN));
  assert.equal(await q.nothingNew('h', 7), false, 'записали почти одновременно');
  marks.set('quiet/w/u', String(clock - QUIET_MARGIN - 1));
  assert.equal(await q.nothingNew('h', 7), true);
  clock += QUIET_MAX_AGE + 1;
  assert.equal(await q.nothingNew('h', 7), false, 'слишком старая');
  marks.set('quiet/t/h', 'мусор');
  assert.equal(await q.nothingNew('h', 7), false);
  assert.equal(await createQuiet(null, () => clock).nothingNew('h', 7), false);
});
