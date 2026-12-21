/** Telegram-бот поддержки: обращения в чат владельца, ответ реплаем → пользователю, кнопки статуса, чужие чаты */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createApp } from '../src/app.ts';
import { PgliteSql } from './pglite.ts';
import { envTelegram, feedbackOfReply, newCard, parseStatusCallback, threadCard, webhookSecret } from '../src/telegram.ts';

const OWNER = 777;
const STRANGER = 555;
const SECRET = 'test-secret';

type Call = { method: string; body: Record<string, unknown> | FormData };
const calls: Call[] = [];
let nextId = 100;
const api = async (method: string, body: Record<string, unknown> | FormData) => {
  calls.push({ method, body });
  return method === 'sendMessage' || method === 'sendPhoto' ? { message_id: nextId++ } : true;
};
const mails: { to: string; subject: string; text: string }[] = [];
const sql = new PgliteSql();
const app = createApp({
  sql,
  mail: async (m) => void mails.push(m),
  supportEmail: 'owner@b.cd',
  adminEmails: [],
  ai: null,
  push: async () => ({ status: 201, gone: false }),
  pushHostOk: () => true,
  telegram: { api, chats: [OWNER], secret: SECRET },
});

async function call<T = Record<string, unknown>>(method: string, path: string, body?: unknown, token?: string, headers: Record<string, string> = {}) {
  const r = await app.fetch(
    new Request('http://x' + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );
  return { status: r.status, data: (await r.json()) as T };
}

let updateId = 1;
const hook = (update: Record<string, unknown>, secret = SECRET) =>
  call('POST', '/telegram', { update_id: updateId++, ...update }, undefined, secret ? { 'X-Telegram-Bot-Api-Secret-Token': secret } : {});
const sent = (method = 'sendMessage') => calls.filter((c) => c.method === method).map((c) => c.body as Record<string, unknown>);
const lastText = () => String(sent().at(-1)?.text ?? '');

test('обращение приходит в Telegram, ответ реплаем доходит пользователю; чужие чаты и подделки — мимо', async () => {
  const reg = await call<{ token: string }>('POST', '/auth/register', { name: 'Хосе', email: 'jose@b.cd', password: '12345678' });
  const t = reg.data.token;
  const fb = await call<{ id: string }>('POST', '/feedback', { kind: 'problem', text: 'Не <b>сохраняется</b> заметка', meta: 'v1.62 · Android', image: '/9j/aGVsbG8=' }, t);
  assert.equal(fb.status, 201);
  const id = fb.data.id;

  // карточка: чат владельца, метка #fb, экранированный HTML, кнопки статуса, снимок экрана реплаем на карточку
  const card = sent().at(-1)!;
  assert.equal(card.chat_id, OWNER);
  assert.equal(card.parse_mode, 'HTML');
  assert.match(String(card.text), new RegExp(`#fb${id}\\b`));
  assert.match(String(card.text), /Не &lt;b&gt;сохраняется&lt;\/b&gt; заметка/);
  assert.match(String(card.text), /Хосе/);
  assert.match(String(card.text), /v1\.62 · Android/);
  assert.ok(JSON.stringify(card.reply_markup).includes(`st:${id}:done`));
  const photo = sent('sendPhoto').at(-1) as unknown as FormData;
  assert.equal(photo.get('chat_id'), String(OWNER));
  assert.match(String(photo.get('caption')), new RegExp(`#fb${id}`));
  assert.ok(photo.get('photo') instanceof Blob);

  // без секрета или с чужим — 403, ничего не исполняется
  const reply = { message: { message_id: 5, chat: { id: OWNER, type: 'private' }, text: 'Исправим в 1.63, спасибо!', reply_to_message: { message_id: 1, text: String(card.text) } } };
  assert.equal((await hook(reply, '')).status, 403);
  assert.equal((await hook(reply, 'wrong-secret')).status, 403);
  let mine = await call<{ items: { id: string; status: string; messages: { author: string; text: string }[] }[] }>('GET', '/feedback', undefined, t);
  assert.equal(mine.data.items[0].messages.length, 0);

  // чужой чат реплаем с меткой — ответ не уходит, только подсказка
  const before = mails.length;
  assert.equal((await hook({ message: { ...reply.message, chat: { id: STRANGER, type: 'private' } } })).status, 200);
  assert.match(lastText(), /служебный бот/);
  mine = await call('GET', '/feedback', undefined, t);
  assert.equal(mine.data.items[0].messages.length, 0);
  assert.equal(mails.length, before);

  // владелец отвечает реплаем: в переписке приложения и письмом
  const r = await hook(reply);
  assert.equal(r.status, 200);
  mine = await call('GET', '/feedback', undefined, t);
  assert.equal(mine.data.items[0].status, 'answered');
  assert.deepEqual(mine.data.items[0].messages.map((m) => [m.author, m.text]), [['support', 'Исправим в 1.63, спасибо!']]);
  assert.equal(mails.at(-1)!.to, 'jose@b.cd');
  assert.match(mails.at(-1)!.text, /Исправим в 1\.63/);
  assert.match(lastText(), new RegExp(`✅ Ответ на №${id} отправлен`));

  // Telegram повторил тот же update — второй раз не отвечаем
  updateId--;
  await hook(reply);
  mine = await call('GET', '/feedback', undefined, t);
  assert.equal(mine.data.items[0].messages.length, 1);

  // реплай на подтверждение бота (в нём тоже метка) — тоже ответ в это обращение
  await hook({ message: { message_id: 6, chat: { id: OWNER }, text: 'И ещё: обновите приложение', reply_to_message: { message_id: 2, text: lastText() } } });
  mine = await call('GET', '/feedback', undefined, t);
  assert.equal(mine.data.items[0].messages.length, 2);

  // пользователь дописал — снова в Telegram
  assert.equal((await call('POST', `/feedback/${id}/messages`, { text: 'Обновил — работает!' }, t)).status, 201);
  assert.match(lastText(), /Новое сообщение/);
  assert.match(lastText(), /Обновил — работает!/);
  assert.match(lastText(), new RegExp(`#fb${id}`));

  // кнопка «Решено + письмо»: статус и письмо; чужой чат кнопкой ничего не меняет
  await hook({ callback_query: { id: 'cb0', data: `st:${id}:rejected`, message: { message_id: 1, chat: { id: STRANGER } } } });
  mine = await call('GET', '/feedback', undefined, t);
  assert.equal(mine.data.items[0].status, 'new');
  const mailsBefore = mails.length;
  await hook({ callback_query: { id: 'cb1', data: `st:${id}:done:m`, message: { message_id: 1, chat: { id: OWNER } } } });
  mine = await call('GET', '/feedback', undefined, t);
  assert.equal(mine.data.items[0].status, 'done');
  assert.equal(mails.length, mailsBefore + 1);
  assert.match(mails.at(-1)!.subject, /исправлено/);
  const ans = sent('answerCallbackQuery').at(-1)!;
  assert.equal(ans.callback_query_id, 'cb1');
  assert.match(String(ans.text), /решено · письмо ушло/);
  assert.ok(JSON.stringify(sent('editMessageReplyMarkup').at(-1)!.reply_markup).includes('• ✅ Решено'));
  // повторное нажатие письмо не дублирует
  await hook({ callback_query: { id: 'cb2', data: `st:${id}:done:m`, message: { message_id: 1, chat: { id: OWNER } } } });
  assert.equal(mails.length, mailsBefore + 1);
});

test('команды владельца: /open, /fb123, подсказка; без настроек вебхука нет', async () => {
  const reg = await call<{ token: string }>('POST', '/auth/register', { email: 'emir@b.cd', password: '12345678' });
  const id = (await call<{ id: string }>('POST', '/feedback', { kind: 'idea', text: 'Добавьте тёмную тему для карт' }, reg.data.token)).data.id;
  await hook({ message: { message_id: 10, chat: { id: OWNER }, text: '/open' } });
  assert.match(lastText(), /Открытые обращения/);
  assert.match(lastText(), new RegExp(`/fb${id} `));
  assert.match(lastText(), /тёмную тему/);

  await hook({ message: { message_id: 11, chat: { id: OWNER }, text: `/fb${id}` } });
  assert.match(lastText(), /Идея №/);
  assert.match(lastText(), new RegExp(`#fb${id}`));
  await hook({ message: { message_id: 12, chat: { id: OWNER }, text: '/fb999999' } });
  assert.match(lastText(), /нет/);

  await hook({ message: { message_id: 13, chat: { id: OWNER }, text: 'привет' } });
  assert.match(lastText(), /Бот поддержки SuperMind/);
  await hook({ message: { message_id: 14, chat: { id: OWNER }, text: 'ответ', reply_to_message: { message_id: 3, text: 'видео ролика' } } });
  assert.match(lastText(), /Не понял/);
  await hook({ message: { message_id: 15, chat: { id: OWNER }, photo: [{}], reply_to_message: { message_id: 3, text: `#fb${id}` } } });
  assert.match(lastText(), /только текстом/);

  const bare = createApp({ sql, mail: null, ai: null, telegram: null });
  const r = await bare.fetch(new Request('http://x/telegram', { method: 'POST', body: '{}', headers: { 'X-Telegram-Bot-Api-Secret-Token': SECRET } }));
  assert.equal(r.status, 404);
});

test('настройки и разбор: секрет из токена, чаты, метка, кнопки, длинная переписка', () => {
  const token = '123456:ABCdef_ghijklmnopqrstuvwxyz0123456789';
  assert.equal(webhookSecret(token), createHmac('sha256', token).update('supermind-telegram-webhook').digest('hex'));
  assert.match(webhookSecret(token), /^[0-9a-f]{64}$/);
  assert.equal(envTelegram({}), null);
  assert.equal(envTelegram({ TELEGRAM_BOT_TOKEN: token }), null, 'без чата владельца бот не включается');
  assert.deepEqual(envTelegram({ TELEGRAM_BOT_TOKEN: token, TELEGRAM_CHAT_ID: ' 7012, -100123 ,x' })!.chats, [7012, -100123]);

  assert.equal(feedbackOfReply({ message_id: 1, chat: { id: 1 }, reply_to_message: { message_id: 2, caption: '#fb42 · снимок экрана' } }), '42');
  assert.equal(feedbackOfReply({ message_id: 1, chat: { id: 1 }, reply_to_message: { message_id: 2, text: '#fbx' } }), null);
  assert.equal(feedbackOfReply({ message_id: 1, chat: { id: 1 } }), null);
  assert.deepEqual(parseStatusCallback('st:5:planned'), { id: '5', status: 'planned', mail: false });
  assert.equal(parseStatusCallback('st:5:answered'), null);
  assert.equal(parseStatusCallback('st:5:done;drop'), null);

  const f = { id: '7', kind: 'question', text: 'x'.repeat(5000), email: 'a@b.cd', name: '', meta: 'm', status: 'answered', hasDiag: true, ai: 'y'.repeat(3000) };
  assert.ok(newCard(f).length < 4096);
  const msgs = Array.from({ length: 40 }, (_, i) => ({ author: i % 2 ? 'user' : 'support', text: `сообщение ${i} ` + 'z'.repeat(400), at: 1766300000000 + i }));
  const card = threadCard(f, msgs);
  assert.ok(card.length < 4096);
  assert.match(card, /сообщение 39/, 'последние сообщения видны');
  assert.match(card, /ещё \d+ сообщ\. раньше/);
});
