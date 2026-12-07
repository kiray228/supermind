/** Вход через Google и Apple: проверка токена, код в адресе возврата, связь с аккаунтом по email */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { createApp } from '../src/app.ts';
import { PgliteSql } from './pglite.ts';
import { returnOk, withResult, appleName } from '../src/sso.ts';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256' };
const other = generateKeyPairSync('rsa', { modulusLength: 2048 });

const GOOGLE = 'web-client.apps.googleusercontent.com';
const APPLE = 'kz.supermind.signin';
const sql = new PgliteSql();
const app = createApp({
  sql,
  mail: null,
  jwks: async () => [jwk],
  sso: { googleClientId: GOOGLE, appleServicesId: APPLE, publicUrl: 'https://api.test' },
});

const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
function idToken(claims: Record<string, unknown>, key = privateKey, kid = 'k1') {
  const head = b64({ alg: 'RS256', kid });
  const body = b64({ exp: Math.floor(Date.now() / 1000) + 600, iat: Math.floor(Date.now() / 1000), ...claims });
  return `${head}.${body}.${sign('RSA-SHA256', Buffer.from(`${head}.${body}`), key).toString('base64url')}`;
}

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

/** Начать вход: адрес провайдера с state и nonce */
async function start(provider: string, ret: string) {
  const r = await app.fetch(new Request(`http://x/auth/sso/${provider}?return=${encodeURIComponent(ret)}`));
  assert.equal(r.status, 303);
  const to = new URL(r.headers.get('location')!);
  return { to, state: to.searchParams.get('state')!, nonce: to.searchParams.get('nonce')! };
}

/** Провайдер вернул форму (form_post) → куда нас отправили */
async function callback(form: Record<string, string>) {
  const r = await app.fetch(
    new Request('http://x/auth/sso/callback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(form).toString(),
    }),
  );
  assert.equal(r.status, 303);
  return r.headers.get('location')!;
}

test('адрес возврата: только веб-версии и приложение', () => {
  assert.ok(returnOk('https://supermind.kz/app/'));
  assert.ok(returnOk('https://kiray228.github.io/supermind/#map=abc'));
  assert.ok(returnOk('http://localhost:5173/'));
  assert.ok(returnOk('supermind://sso'));
  assert.ok(!returnOk('https://evil.kz/app/'));
  assert.ok(!returnOk('https://supermind.kz.evil.com/app/'));
  assert.ok(!returnOk('supermind://sso/../x'));
  assert.equal(withResult('https://supermind.kz/app/#map=x', 'sso', 'C'), 'https://supermind.kz/app/#sso=C');
  assert.equal(withResult('supermind://sso', 'sso', 'C'), 'supermind://sso?code=C');
  assert.equal(appleName('{"name":{"firstName":"Ернар","lastName":"К"}}'), 'Ернар К');
  assert.equal(appleName('не json'), '');
});

test('Google: новый аккаунт, код меняется на сессию один раз, повторный вход — тот же аккаунт', async () => {
  const s = await start('google', 'https://supermind.kz/app/');
  assert.equal(s.to.origin + s.to.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.equal(s.to.searchParams.get('redirect_uri'), 'https://api.test/auth/sso/callback');
  assert.equal(s.to.searchParams.get('response_mode'), 'form_post');
  const tok = idToken({ iss: 'https://accounts.google.com', aud: GOOGLE, sub: 'g-1', email: 'New@Gmail.com', email_verified: true, name: 'Новый', nonce: s.nonce });
  const back = await callback({ id_token: tok, state: s.state });
  const code = /#sso=([^&]+)$/.exec(back)?.[1];
  assert.ok(back.startsWith('https://supermind.kz/app/#sso='), back);
  const r = await call<{ token: string; user: { email: string; name: string }; created?: boolean }>('POST', '/auth/sso/redeem', { code });
  assert.equal(r.status, 201);
  assert.equal(r.data.user.email, 'new@gmail.com');
  assert.equal(r.data.user.name, 'Новый');
  assert.equal(r.data.created, true);
  const me = await call<{ password: boolean }>('GET', '/auth/me', undefined, r.data.token);
  assert.equal(me.data.password, false, 'пароля нет');
  assert.equal((await call('POST', '/auth/sso/redeem', { code })).status, 401, 'код одноразовый');

  // вход по паролю для такого аккаунта — с подсказкой
  const pw = await call<{ error: string }>('POST', '/auth/login', { email: 'new@gmail.com', password: 'что-угодно' });
  assert.equal(pw.status, 401);
  assert.match(pw.data.error, /Google или Apple/);

  // второй вход: тот же пользователь, created нет
  const s2 = await start('google', 'http://localhost:5173/');
  const back2 = await callback({ id_token: idToken({ iss: 'accounts.google.com', aud: GOOGLE, sub: 'g-1', email: 'new@gmail.com', email_verified: true, nonce: s2.nonce }), state: s2.state });
  const r2 = await call<{ user: { id: string }; created?: boolean }>('POST', '/auth/sso/redeem', { code: /#sso=(.+)$/.exec(back2)![1] });
  assert.equal(r2.status, 200);
  assert.equal(r2.data.created, undefined);

  // без пароля: удалить аккаунт — подтверждение email
  assert.equal((await call('DELETE', '/account', { email: 'other@x.kz' }, r.data.token)).status, 401);
  // задать первый пароль без старого
  assert.equal((await call('POST', '/auth/password', { newPassword: '12345678' }, r.data.token)).status, 200);
  assert.equal((await call('POST', '/auth/login', { email: 'new@gmail.com', password: '12345678' })).status, 200);
});

test('Google: аккаунт с той же почтой (регистрация по паролю) — тот же пользователь; непроверенная почта — отказ', async () => {
  const reg = await call<{ user: { id: string } }>('POST', '/auth/register', { name: 'A', email: 'same@mail.kz', password: '12345678' });
  const s = await start('google', 'supermind://sso');
  const unverified = await callback({ id_token: idToken({ iss: 'https://accounts.google.com', aud: GOOGLE, sub: 'g-2', email: 'same@mail.kz', email_verified: false, nonce: s.nonce }), state: s.state });
  assert.match(decodeURIComponent(unverified), /^supermind:\/\/sso\?error=.*не подтверждена/);
  const s2 = await start('google', 'supermind://sso');
  const back = await callback({ id_token: idToken({ iss: 'https://accounts.google.com', aud: GOOGLE, sub: 'g-2', email: 'same@mail.kz', email_verified: true, nonce: s2.nonce }), state: s2.state });
  const code = /\?code=(.+)$/.exec(back)![1];
  const r = await call<{ user: { id: string }; created?: boolean }>('POST', '/auth/sso/redeem', { code });
  assert.equal(r.data.user.id, reg.data.user.id);
  assert.equal(r.data.created, undefined);
  // пароль остался
  assert.equal((await call('POST', '/auth/login', { email: 'same@mail.kz', password: '12345678' })).status, 200);
});

test('поддельный токен, чужой клиент, чужой nonce, испорченный state и отмена — без входа', async () => {
  const s = await start('google', 'https://supermind.kz/app/');
  const err = (loc: string) => decodeURIComponent(/#sso_error=(.+)$/.exec(loc)?.[1] ?? '');
  const base = { iss: 'https://accounts.google.com', aud: GOOGLE, sub: 'g-3', email: 'x@gmail.com', email_verified: true, nonce: s.nonce };
  assert.match(err(await callback({ id_token: idToken(base, other.privateKey), state: s.state })), /Неверный токен/);
  assert.match(err(await callback({ id_token: idToken({ ...base, aud: 'чужой' }), state: s.state })), /другому приложению/);
  assert.match(err(await callback({ id_token: idToken({ ...base, nonce: 'старый' }), state: s.state })), /устарел/);
  assert.match(err(await callback({ id_token: idToken({ ...base, exp: 1 }), state: s.state })), /устарел/);
  assert.match(err(await callback({ id_token: idToken({ ...base, iss: 'https://evil' }), state: s.state })), /Неверный токен/);
  assert.equal(err(await callback({ error: 'access_denied', state: s.state })), 'cancel');
  const bad = await app.fetch(new Request('http://x/auth/sso/callback', { method: 'POST', body: new URLSearchParams({ id_token: idToken(base), state: s.state + 'x' }).toString() }));
  assert.equal(bad.status, 400);
  // чужой адрес возврата не принимается вовсе
  assert.equal((await app.fetch(new Request('http://x/auth/sso/google?return=' + encodeURIComponent('https://evil.kz/')))).status, 400);
});

test('Apple: веб (имя из первого входа) и iPhone (nonce — sha256, получатель — bundle id)', async () => {
  const s = await start('apple', 'https://supermind.kz/app/');
  assert.equal(s.to.searchParams.get('response_type'), 'code id_token');
  assert.equal(s.to.searchParams.get('scope'), 'name email');
  const back = await callback({
    id_token: idToken({ iss: 'https://appleid.apple.com', aud: APPLE, sub: 'a-1', email: 'abc@privaterelay.appleid.com', email_verified: 'true', nonce: s.nonce }),
    state: s.state,
    user: JSON.stringify({ name: { firstName: 'Ернар', lastName: 'К' } }),
  });
  const r = await call<{ token: string; user: { id: string; name: string } }>('POST', '/auth/sso/redeem', { code: /#sso=(.+)$/.exec(back)![1] });
  assert.equal(r.data.user.name, 'Ернар К');

  // тот же человек на iPhone: sub тот же (одна команда разработчика) — тот же аккаунт, письмо не нужно
  const raw = 'сырой-nonce';
  const hash = createHash('sha256').update(raw).digest('hex');
  const native = await call<{ user: { id: string } }>('POST', '/auth/sso/native', {
    provider: 'apple',
    nonce: raw,
    idToken: idToken({ iss: 'https://appleid.apple.com', aud: 'app.twomind.mindmap', sub: 'a-1', nonce: hash }),
  });
  assert.equal(native.status, 200);
  assert.equal(native.data.user.id, r.data.user.id);
  // токен для веб-клиента в системный вход не годится; неверный nonce — тоже
  assert.equal((await call('POST', '/auth/sso/native', { provider: 'apple', nonce: raw, idToken: idToken({ iss: 'https://appleid.apple.com', aud: APPLE, sub: 'a-1', nonce: hash }) })).status, 401);
  assert.equal((await call('POST', '/auth/sso/native', { provider: 'apple', nonce: 'другой', idToken: idToken({ iss: 'https://appleid.apple.com', aud: 'app.twomind.mindmap', sub: 'a-1', nonce: hash }) })).status, 401);
});

test('не настроено — назад с понятной ошибкой', async () => {
  const bare = createApp({ sql, mail: null, jwks: async () => [jwk], sso: {} });
  const r = await bare.fetch(new Request('http://x/auth/sso/google?return=' + encodeURIComponent('https://supermind.kz/app/')));
  assert.equal(r.status, 303);
  assert.match(decodeURIComponent(r.headers.get('location')!), /#sso_error=Вход через Google пока не настроен/);
});
