/** 1.64: своего ИИ больше нет — ключ стирается с устройства, ИИ работает только через сервер SuperMind */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/appHooks.ts';

// с расширением — настоящий модуль ИИ, а не заглушка из appHooks
const ai = await import('../src/ai/claude.ts');
const consent = await import('../src/ai/consent.ts');
const ocr = await import('../src/notes/ocr.ts');
const db = await import('../src/store/db.ts');
const sp = await import('../src/store/sharedPrefs.ts');
const kv = await import('../src/store/kv.ts');
const { useApp } = await import('../src/store/appStore.ts');
const { useCloud } = await import('../src/store/cloud.ts');
const { aiReady } = await import('../src/notes/aiQueue.ts');

type Stored = Record<string, unknown>;
const stored = async () => (await kv.get('settings')) as Stored;

/** Сеть подменена: что ушло — в sent, чем ответить — reply */
const sent: { url: string; body: Stored }[] = [];
let reply = { status: 200, body: {} as Stored };
globalThis.fetch = (async (url: string, init: RequestInit) => {
  sent.push({ url: String(url), body: JSON.parse(String(init.body)) });
  return new Response(JSON.stringify(reply.body), { status: reply.status });
}) as typeof fetch;

const signIn = () => useCloud.setState({ account: { token: 't', user: { id: '1', email: 'qa@example.com', name: 'QA' } } });
const signOut = () => useCloud.setState({ account: null });
const ask = () => ai.streamText({ system: 'Отвечай кратко.', messages: [{ role: 'user', content: 'Привет' }] });

describe('старый ключ Claude стирается при запуске', () => {
  test('ключ и модель уходят из памяти устройства, остальные настройки на месте', async () => {
    await kv.set('settings', { apiKey: 'old-secret-key', model: 'claude-sonnet-5-5', theme: 'dark', language: 'ru', accent: 'rose', accentV: 2 });
    const s = (await db.loadSettings()) as unknown as Stored;
    assert.deepEqual(s, { theme: 'dark', language: 'ru', accent: 'rose', accentV: 2 });
    assert.deepEqual(await stored(), s, 'и в базе ключа нет');
    assert.deepEqual(await db.loadSettings(), s, 'повторный запуск ничего не меняет');
  });

  test('пустой ключ и настройки из старой версии без accentV читаются как раньше', async () => {
    await kv.set('settings', { apiKey: '', theme: 'light', accent: 'emerald' });
    const s = (await db.loadSettings()) as unknown as Stored;
    assert.deepEqual(s, { theme: 'light', language: 'ru', accentV: 2 });
    assert.deepEqual(await stored(), s);
  });

  test('первый запуск: ни ключа, ни модели не появляется', async () => {
    await kv.set('settings', undefined);
    const s = (await db.loadSettings()) as unknown as Stored;
    assert.ok(!('apiKey' in s) && !('model' in s));
    assert.equal(s.theme, 'system');
  });
});

describe('общие настройки: «model» больше не используется', () => {
  test('запись от старой версии не попадает в настройки и не пропадает из общего списка', async () => {
    const now = Date.now() + 1000;
    await kv.set(sp.PREFS_KEY, { v: { 'settings.model': 'claude-haiku-5-5', 'settings.accent': 'violet' }, at: { 'settings.model': now, 'settings.accent': now } });
    assert.deepEqual(await sp.applySharedPrefs(), ['settings.accent']);
    assert.ok(!('model' in useApp.getState().settings));
    await sp.shareSettings({ theme: 'dark' });
    const p = sp.normalizePrefs(await kv.get(sp.PREFS_KEY));
    assert.equal(p.v['settings.theme'], 'dark');
    assert.equal(p.v['settings.model'], 'claude-haiku-5-5', 'старая версия на другом устройстве не теряет свой выбор');
  });
});

describe('ИИ только через сервер SuperMind', () => {
  test('без входа — вежливая просьба войти: ни окна согласия, ни запроса', async () => {
    signOut();
    consent.setAiConsent(false);
    sent.length = 0;
    await assert.rejects(ask(), { message: 'Войдите в аккаунт, чтобы пользоваться ИИ.' });
    await assert.rejects(ocr.recognizeText('data:image/jpeg;base64,QUJD'), { message: 'Войдите в аккаунт, чтобы распознавать текст с фото.' });
    assert.equal(await aiReady(), false);
    assert.equal(sent.length, 0);
  });

  test('после входа запрос уходит на сервер', async () => {
    signIn();
    consent.setAiConsent(true);
    sent.length = 0;
    reply = { status: 200, body: { text: 'Здравствуйте' } };
    assert.equal(await ask(), 'Здравствуйте');
    assert.match(sent[0].url, /\/ai\/chat$/);
    assert.deepEqual(sent[0].body, { system: 'Отвечай кратко.', messages: [{ role: 'user', content: 'Привет' }] });
    assert.equal(await ocr.recognizeText('data:image/jpeg;base64,QUJD'), 'Здравствуйте');
    assert.match(sent[1].url, /\/ai\/ocr$/);
    assert.equal(await aiReady(), true);
  });

  test('лимит и сбой сервера — понятный текст без упоминания своего ключа', async () => {
    signIn();
    consent.setAiConsent(true);
    const cases: [number, string][] = [
      [429, 'Бесплатный ИИ на сегодня исчерпан. Попробуйте завтра.'],
      [401, 'Войдите в аккаунт, чтобы пользоваться ИИ.'],
      [502, 'ИИ сейчас недоступен. Попробуйте позже.'],
      [503, 'ИИ сейчас недоступен. Попробуйте позже.'],
    ];
    for (const [status, message] of cases) {
      reply = { status, body: { error: 'ошибка сервера' } };
      await assert.rejects(ask(), { message }, String(status));
    }
  });

  test('согласие, данное раньше, остаётся; согласие на свой ключ Claude на сервер не переносится', () => {
    localStorage.setItem('sm-ai-consent', '{"server":1}');
    assert.equal(consent.aiConsentGiven(), true);
    localStorage.setItem('sm-ai-consent', '{"claude":1}');
    assert.equal(consent.aiConsentGiven(), false);
  });
});
