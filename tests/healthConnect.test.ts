/**
 * Подключение «Здоровья» через настоящие @capacitor/core и плагин, подменён только мост к телефону.
 * Плагин Capacitor — прокси, у которого «есть» любой метод, даже then. Если вернуть его из промиса,
 * await вызовет Health.then() и зависнет навсегда (отчёты 1.53–1.55: «"Health.then()" is not implemented»).
 */
import { test, describe, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import './fixtures/appHooks.ts';

type Call = { plugin: string; method: string; options: unknown };
const calls: Call[] = [];
const answers: Record<string, unknown> = {
  isAvailable: { available: true },
  requestAuthorization: { readAuthorized: ['steps', 'sleep'], readDenied: [] },
  queryAggregated: { samples: [] },
  readSamples: { samples: [] },
  openHealthConnectSettings: undefined,
};

const store = new Map<string, string>();
const g = globalThis as Record<string, unknown>;
g.window ??= globalThis;
g.androidBridge = {};
g.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) };
g.dispatchEvent ??= () => true;
Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'Mozilla/5.0 (Linux; Android 14)', language: 'ru' }, configurable: true });
g.Capacitor = {
  PluginHeaders: [{ name: 'Health', methods: Object.keys(answers).map((name) => ({ name, rtype: 'promise' })) }],
  nativePromise: async (plugin: string, method: string, options: unknown) => {
    calls.push({ plugin, method, options });
    return answers[method];
  },
};

/** Зависший await не падает сам — ограничиваем время */
const soon = <T,>(p: Promise<T>): Promise<T> => {
  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<never>((_, no) => {
    timer = setTimeout(() => no(new Error('зависло: плагин «Здоровья» так и не загрузился')), 1500);
  });
  return Promise.race([p, late]).finally(() => clearTimeout(timer));
};

describe('подключение «Здоровья» на телефоне', () => {
  let health: typeof import('../src/health/connect.ts');
  before(async () => {
    health = await import('../src/health/connect.ts');
  });
  beforeEach(() => {
    calls.length = 0;
    store.clear();
  });

  test('запрашивает доступ к шагам и сну и запоминает подключение', async () => {
    assert.equal(health.healthSource(), 'connect');
    assert.equal(await soon(health.linkHealth()), 'ok');
    assert.deepEqual(calls.map((c) => c.method), ['isAvailable', 'requestAuthorization']);
    assert.deepEqual(calls[1].options, { read: ['steps', 'sleep'] });
    assert.equal(health.isLinked(), true);
  });

  test('читает шаги и сон, если уже подключено', async () => {
    store.set('sm-health-link', 'true');
    const state = await soon(health.readHealth());
    assert.ok(state);
    assert.deepEqual(calls.map((c) => c.method), ['queryAggregated', 'readSamples']);
  });

  test('открывает настройки Health Connect', async () => {
    await soon(health.openHealthSettings());
    assert.deepEqual(calls.map((c) => c.method), ['openHealthConnectSettings']);
  });
});

test('плагины Capacitor не возвращаются из промиса: только const { X } = await import(…)', () => {
  const src = new URL('../src/', import.meta.url);
  const forms = [
    // import('@cap…').then((m) => m.X)
    /import\(['"]@cap[^)]*\)\s*\.then\(\(?(\w+)\)?\s*=>\s*\1\.[A-Z]\w*\s*\)/,
    // async () => (await import('@cap…')).X  и  return (await import('@cap…')).X
    /(=>|return)\s*\(\s*await\s+import\(['"]@cap[^)]*\)\s*\)\.[A-Z]\w*\s*[;)\n]/,
  ];
  const bad = (readdirSync(src, { recursive: true }) as string[])
    .filter((f) => /\.tsx?$/.test(f))
    .filter((f) => {
      const text = readFileSync(join(fileURLToPath(src), f), 'utf8');
      return forms.some((re) => re.test(text));
    });
  assert.deepEqual(bad, []);
});
