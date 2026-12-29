/** Общие списки и семейный бюджет: приглашения, обмен, права, выход и удаление аккаунта */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/app.ts';
import { PgliteSql } from './pglite.ts';

const sql = new PgliteSql();
const app = createApp({ mail: null, sql, telegram: null, ai: null, vision: null });

async function call<T = Record<string, unknown>>(method: string, path: string, body?: unknown, token?: string) {
  const r = await app.fetch(
    new Request('http://x' + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );
  return { status: r.status, data: (await r.json()) as T };
}

interface Item {
  id: string;
  value: { title?: string } | null;
  seq: number;
  deleted?: boolean;
  author: string;
  editor: string;
}
interface Sync {
  me: string;
  spaces: { id: string; kind: string; owner: boolean; seq: number; people: { id: string; name: string; owner?: true; left?: true }[]; items: Item[] }[];
  results: Record<string, { id: string; ok: boolean; seq?: number; big?: true; full?: true }[]>;
  gone: Record<string, string>;
  more: boolean;
}

let n = 0;
async function person(name: string) {
  const r = await call<{ token: string; user: { id: string } }>('POST', '/auth/register', { name, email: `p${++n}@b.cd`, password: '12345678' });
  assert.equal(r.status, 201);
  return { t: r.data.token, id: r.data.user.id, email: `p${n}@b.cd` };
}
const sync = async (t: string, known: Record<string, number> = {}, push: unknown[] = []) => (await call<Sync>('POST', '/spaces/sync', { known, push }, t)).data;
async function list(owner: string, name = 'Покупки') {
  const id = randomUUID();
  const r = await call('POST', '/spaces', { id, kind: 'list', meta: { name, emoji: '🛒', color: '#f00', listId: 'l1' } }, owner);
  assert.equal(r.status, 201);
  return id;
}
const invite = async (id: string, t: string) => (await call<{ token: string }>('POST', `/spaces/${id}/invite`, {}, t)).data.token;

test('общий список: приглашение видно до входа, присоединиться можно только с аккаунтом', async () => {
  const a = await person('Анна');
  const b = await person('Борис');
  const id = await list(a.t);
  // повтор создания после обрыва связи — тот же список, а не второй; чужой номер не занять
  assert.equal((await call('POST', '/spaces', { id, kind: 'list', meta: { name: 'x' } }, a.t)).status, 200);
  assert.equal((await call('POST', '/spaces', { id, kind: 'list', meta: { name: 'x' } }, b.t)).status, 409);
  assert.equal((await call('POST', '/spaces', { id: randomUUID(), kind: 'secret', meta: {} }, a.t)).status, 400);
  assert.equal((await call('POST', '/spaces', { id: randomUUID(), kind: 'list' }, a.t)).status, 400);
  assert.equal((await call('POST', '/spaces', { id: randomUUID(), kind: 'list', meta: {} })).status, 401);

  assert.equal((await call('POST', `/spaces/${id}/invite`, {}, b.t)).status, 404, 'посторонний ссылку не получит');
  const token = await invite(id, a.t);
  assert.equal(await invite(id, a.t), token, 'действующая ссылка одна');

  const p = await call<Record<string, unknown>>('GET', `/invites/${token}`);
  assert.equal(p.status, 200);
  assert.deepEqual(p.data, { kind: 'list', name: 'Покупки', emoji: '🛒', color: '#f00', owner: 'Анна', people: 1 });
  assert.equal((await call('POST', `/invites/${token}/join`, {})).status, 401, 'без аккаунта не войти');
  assert.equal((await call('GET', '/invites/aaaaaaaaaaaaaaaaaaaaaa')).status, 404);

  assert.deepEqual((await sync(b.t)).spaces, []);
  const j = await call<{ id: string; own: boolean; already: boolean }>('POST', `/invites/${token}/join`, {}, b.t);
  assert.deepEqual([j.data.id, j.data.own, j.data.already], [id, false, false]);
  assert.equal((await call<{ already: boolean }>('POST', `/invites/${token}/join`, {}, b.t)).data.already, true);
  assert.equal((await call<{ own: boolean }>('POST', `/invites/${token}/join`, {}, a.t)).data.own, true);

  const s = await sync(b.t);
  assert.equal(s.me, b.id);
  assert.deepEqual(s.spaces[0].people, [{ id: a.id, name: 'Анна', owner: true }, { id: b.id, name: 'Борис' }]);
  assert.deepEqual(s.spaces[0].items.map((i) => [i.id, (i.value as unknown as { name: string }).name]), [['@meta', 'Покупки']]);
  assert.equal(s.spaces[0].owner, false);
});

test('обмен: видно только новое; правка от старой версии не затирает чужую; автор записи не меняется', async () => {
  const a = await person('А');
  const b = await person('Б');
  const c = await person('В');
  const id = await list(a.t);
  await call('POST', `/invites/${await invite(id, a.t)}/join`, {}, b.t);
  const push = (item: string, title: string, baseSeq = 0, extra = {}) => ({ space: id, id: item, value: { title }, updatedAt: 1, baseSeq, ...extra });

  const s1 = await sync(a.t, { [id]: 1 }, [push('t1', 'Молоко'), push('t2', 'Хлеб')]);
  assert.deepEqual(s1.results[id], [{ id: 't1', ok: true, seq: 2 }, { id: 't2', ok: true, seq: 3 }]);
  assert.equal(s1.spaces[0].seq, 3);

  const s2 = await sync(b.t, { [id]: 1 });
  assert.deepEqual(s2.spaces[0].items.map((i) => [i.id, i.value?.title, i.author === a.id]), [['t1', 'Молоко', true], ['t2', 'Хлеб', true]]);
  assert.deepEqual((await sync(b.t, { [id]: 3 })).spaces[0].items, [], 'нового нет');

  // Борис правит последнюю версию — принято; Анна — от старой: отказ и свежая версия в том же ответе
  const s3 = await sync(b.t, { [id]: 3 }, [push('t1', 'Молоко 2 л', 2)]);
  assert.deepEqual(s3.results[id], [{ id: 't1', ok: true, seq: 4 }]);
  const s4 = await sync(a.t, { [id]: 3 }, [push('t1', 'Молоко 1 л', 2), push('t3', 'Сыр')]);
  assert.deepEqual(s4.results[id].map((r) => r.ok), [false, true]);
  assert.deepEqual(s4.spaces[0].items.map((i) => [i.id, i.value?.title, i.author === a.id, i.editor === b.id]), [['t1', 'Молоко 2 л', true, true], ['t3', 'Сыр', true, false]]);

  // удаление: значение стирается, отметка остаётся — у других задача уходит в корзину
  await sync(b.t, {}, [{ space: id, id: 't2', deleted: true, updatedAt: 5, baseSeq: 3 }]);
  const del = (await sync(a.t, { [id]: 6 })).spaces[0].items;
  assert.deepEqual(del.map((i) => [i.id, i.value, i.deleted]), [['t2', null, true]]);
  // описание удалить нельзя
  await sync(b.t, {}, [{ space: id, id: '@meta', deleted: true, updatedAt: 5, baseSeq: 1 }]);
  assert.equal((await sync(a.t)).spaces[0].items.find((i) => i.id === '@meta')?.deleted, undefined);

  // посторонний не видит и не пишет
  const s5 = await sync(c.t, { [id]: 0 }, [push('t9', 'Взлом')]);
  assert.deepEqual([s5.spaces, s5.results, s5.gone], [[], {}, { [id]: 'removed' }]);
  assert.ok(!(await sync(a.t)).spaces[0].items.some((i) => i.id === 't9'));

  // слишком большая запись не мешает остальным
  const big = await sync(a.t, {}, [push('big', 'x'.repeat(70_000)), push('t4', 'Чай')]);
  assert.deepEqual(big.results[id].map((r) => [r.id, r.ok, !!r.big]), [['big', false, true], ['t4', true, false]]);
});

test('одновременные записи получают разные номера и видны остальным', async () => {
  const a = await person('А');
  const b = await person('Б');
  const id = await list(a.t);
  await call('POST', `/invites/${await invite(id, a.t)}/join`, {}, b.t);
  const one = (who: string, i: number) => sync(who, {}, [{ space: id, id: `${who.slice(0, 4)}-${i}`, value: { title: String(i) }, updatedAt: 1, baseSeq: 0 }]);
  await Promise.all(Array.from({ length: 12 }, (_, i) => one(i % 2 ? a.t : b.t, i)));
  const all = (await sync(a.t)).spaces[0].items.filter((i) => i.id !== '@meta');
  assert.equal(all.length, 12);
  assert.equal(new Set(all.map((i) => i.seq)).size, 12);
});

test('длинный список приходит частями и без пропусков', async () => {
  const a = await person('А');
  const id = await list(a.t);
  for (let p = 0; p < 5; p++)
    await sync(a.t, {}, Array.from({ length: 260 }, (_, i) => ({ space: id, id: `i${p}-${i}`, value: { title: 't' }, updatedAt: 1, baseSeq: 0 })));
  const seen = new Set<string>();
  let known = 0;
  for (let i = 0; i < 5; i++) {
    const s = await sync(a.t, { [id]: known });
    for (const it of s.spaces[0].items) seen.add(it.id);
    known = s.spaces[0].seq;
    if (!s.more) break;
  }
  assert.equal(seen.size, 1301);
});

test('права: выйти, убрать человека, отключить ссылку, закрыть для всех', async () => {
  const a = await person('А');
  const b = await person('Б');
  const c = await person('В');
  const id = await list(a.t);
  const link = await invite(id, a.t);
  await call('POST', `/invites/${link}/join`, {}, b.t);
  await call('POST', `/invites/${link}/join`, {}, c.t);

  assert.equal((await call('DELETE', `/spaces/${id}/members/${c.id}`, undefined, b.t)).status, 403);
  assert.equal((await call('DELETE', `/spaces/${id}`, undefined, b.t)).status, 403);
  assert.equal((await call('DELETE', `/spaces/${id}/members/me`, undefined, a.t)).status, 400, 'владелец закрывает, а не выходит');

  // убрали человека: доступа нет, старая ссылка тоже не действует; имя остаётся у остальных
  assert.equal((await call('DELETE', `/spaces/${id}/members/${c.id}`, undefined, a.t)).status, 200);
  const sc = await sync(c.t, { [id]: 1 });
  assert.deepEqual([sc.spaces, sc.gone], [[], { [id]: 'removed' }]);
  assert.equal((await call('POST', `/invites/${link}/join`, {}, c.t)).status, 404);
  assert.deepEqual((await sync(a.t)).spaces[0].people.map((p) => [p.name, !!p.left]), [['А', false], ['Б', false], ['В', true]]);

  // вышел сам — и может вернуться по новой ссылке; повтор выхода не ошибка
  assert.equal((await call('DELETE', `/spaces/${id}/members/me`, undefined, b.t)).status, 200);
  assert.equal((await call('DELETE', `/spaces/${id}/members/me`, undefined, b.t)).status, 200);
  assert.deepEqual((await sync(b.t)).spaces, []);
  const link2 = await invite(id, a.t);
  assert.notEqual(link2, link);
  await call('POST', `/invites/${link2}/join`, {}, b.t);
  assert.equal((await sync(b.t)).spaces.length, 1);
  await call('DELETE', `/spaces/${id}/invite`, undefined, a.t);
  assert.equal((await call('GET', `/invites/${link2}`)).status, 404);

  assert.equal((await call('DELETE', `/spaces/${id}`, undefined, a.t)).status, 200);
  assert.equal((await call('DELETE', `/spaces/${id}`, undefined, a.t)).status, 200, 'повтор закрытия не ошибка');
  const sb = await sync(b.t, { [id]: 1 });
  assert.deepEqual([sb.spaces, sb.gone], [[], { [id]: 'closed' }]);
});

test('удаление аккаунта: общий список остаётся тем, кто в нём есть; без них — удаляется', async () => {
  const a = await person('А');
  const b = await person('Б');
  const shared = await list(a.t);
  const alone = await list(a.t, 'Мой');
  await call('POST', `/invites/${await invite(shared, a.t)}/join`, {}, b.t);
  await sync(a.t, {}, [{ space: shared, id: 't1', value: { title: 'Чай' }, updatedAt: 1, baseSeq: 0 }]);
  assert.equal((await call('DELETE', '/account', { password: '12345678' }, a.t)).status, 200);
  const s = await sync(b.t);
  assert.deepEqual(s.spaces.map((x) => [x.id, x.owner, x.people.map((p) => p.name)]), [[shared, true, ['Б']]]);
  assert.ok(s.spaces[0].items.some((i) => i.id === 't1'));
  assert.equal((await sql.query(`SELECT count(*) FROM spaces WHERE id = $1`, [alone]))[0][0], '0');
});
