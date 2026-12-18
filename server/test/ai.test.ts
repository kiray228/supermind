// Бесплатный Gemini: перебор моделей при отказах, в ошибке — отказ каждой модели, отключённых моделей нет в списке
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { envAi, envVision, GEMINI_MODELS, geminiGenerate, geminiModels } from '../src/ai.ts';

type Answer = { status: number; body: string };
const ok = (text: string): Answer => ({ status: 200, body: JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }) });
const fail = (status: number, message: string): Answer => ({ status, body: JSON.stringify({ error: { code: status, message } }, null, 2) });

/** Поддельный fetch: ответ по имени модели из адреса, вызванные модели — по порядку */
function fakeFetch(answers: Record<string, Answer>) {
  const called: string[] = [];
  const doFetch = (async (url: string | URL | Request) => {
    const model = /models\/([^:]+):generateContent/.exec(String(url))?.[1] ?? '';
    called.push(model);
    const a = answers[model] ?? fail(404, `models/${model} is not found`);
    return new Response(a.body, { status: a.status });
  }) as typeof fetch;
  return { doFetch, called };
}

test('отключённой gemini-2.5-flash нет в списке, первой — gemini-3.5-flash-lite, повторов нет', () => {
  assert.ok(!GEMINI_MODELS.includes('gemini-2.5-flash'));
  assert.equal(GEMINI_MODELS[0], 'gemini-3.5-flash-lite');
  assert.equal(new Set(GEMINI_MODELS).size, GEMINI_MODELS.length);
  assert.deepEqual(geminiModels(), GEMINI_MODELS);
  assert.deepEqual(geminiModels('my-model'), ['my-model', ...GEMINI_MODELS]);
  assert.deepEqual(geminiModels('gemini-3.6-flash').filter((m) => m === 'gemini-3.6-flash'), ['gemini-3.6-flash']);
  assert.equal(geminiModels('gemini-3.6-flash')[0], 'gemini-3.6-flash');
});

test('перегружена, нет квоты, нет модели — отвечает следующая; в лог — отказы до неё', async () => {
  const [a, b, c, d] = GEMINI_MODELS;
  const { doFetch, called } = fakeFetch({ [a]: fail(503, 'The model is overloaded'), [b]: fail(429, 'Quota exceeded'), [c]: fail(404, 'no longer available'), [d]: ok('Готово') });
  const warned: string[] = [];
  const warn = console.warn;
  console.warn = (...args: unknown[]) => void warned.push(args.join(' '));
  try {
    assert.equal(await geminiGenerate('k', GEMINI_MODELS, {}, doFetch), 'Готово');
  } finally {
    console.warn = warn;
  }
  assert.deepEqual(called, [a, b, c, d]);
  assert.equal(warned.length, 1);
  for (const s of [`ответила ${d}`, `${a} 503`, `${b} 429`, `${c} 404`, 'The model is overloaded']) assert.ok(warned[0].includes(s), s);
});

test('не ответила ни одна — в ошибке все модели со статусами, текст в одну строку', async () => {
  const { doFetch, called } = fakeFetch({ 'gemini-3.5-flash-lite': fail(503, 'overloaded') });
  const err = await geminiGenerate('k', GEMINI_MODELS, {}, doFetch).then(
    () => null,
    (e: Error) => e,
  );
  assert.ok(err);
  assert.deepEqual(called, GEMINI_MODELS);
  assert.ok(err.message.startsWith('Gemini: не ответила ни одна модель'));
  for (const m of GEMINI_MODELS) assert.ok(err.message.includes(`${m} `), m);
  assert.ok(err.message.includes('gemini-3.5-flash-lite 503: { "error": { "code": 503, "message": "overloaded"'));
  assert.ok(!err.message.includes('\n'));
});

test('ошибка в самом запросе (400) — сразу, без перебора; ответ первой модели — без перебора', async () => {
  const bad = fakeFetch({ 'gemini-3.5-flash-lite': fail(400, 'Invalid JSON payload') });
  await assert.rejects(geminiGenerate('k', GEMINI_MODELS, {}, bad.doFetch), /Gemini 400 \(gemini-3\.5-flash-lite\): .*Invalid JSON payload/);
  assert.deepEqual(bad.called, ['gemini-3.5-flash-lite']);
  const good = fakeFetch({ 'gemini-3.5-flash-lite': ok('Привет') });
  assert.equal(await geminiGenerate('k', GEMINI_MODELS, {}, good.doFetch), 'Привет');
  assert.deepEqual(good.called, ['gemini-3.5-flash-lite']);
});

test('мысли модели (thought) в ответ не попадают', async () => {
  const body = JSON.stringify({ candidates: [{ content: { parts: [{ text: 'думаю…', thought: true }, { text: 'Ответ' }] } }] });
  const { doFetch } = fakeFetch({ 'gemini-3.5-flash-lite': { status: 200, body } });
  assert.equal(await geminiGenerate('k', GEMINI_MODELS, {}, doFetch), 'Ответ');
});

test('envAi и envVision идут по тому же списку: своя модель первой, потом общий список', async () => {
  const real = globalThis.fetch;
  const warn = console.warn;
  const { doFetch, called } = fakeFetch({ 'gemini-3.1-flash-lite': ok('{"ok":true}') });
  globalThis.fetch = doFetch;
  console.warn = () => {};
  try {
    const ai = envAi({ GEMINI_API_KEY: 'k', GEMINI_MODEL: 'old-model' });
    assert.ok(ai);
    assert.equal(await ai('система', 'текст', { json: true }), '{"ok":true}');
    assert.deepEqual(called, ['old-model', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite']);
    called.length = 0;
    const vision = envVision({ GEMINI_API_KEY: 'k' });
    assert.ok(vision);
    assert.equal(await vision('прочитай', { mime: 'image/png', data: 'AAAA' }), '{"ok":true}');
    assert.deepEqual(called, ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite']);
  } finally {
    globalThis.fetch = real;
    console.warn = warn;
  }
});
