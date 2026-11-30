// Обновление из App Store: разбор ответа iTunes Lookup
import './tsResolve.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const { iosVersion, lookupCountries, parseLookup, storeUpdateFrom } = await import('../src/native/storeUpdateCore.ts');

test('страны: устройства, затем kz и us без повторов', () => {
  assert.deepEqual(lookupCountries(['ru-RU', 'en-US']), ['ru', 'kz', 'us']);
  assert.deepEqual(lookupCountries(['ru', 'kk-Cyrl-KZ']), ['kz', 'us']);
  assert.deepEqual(lookupCountries(['en_US']), ['us', 'kz']);
  assert.deepEqual(lookupCountries(['es-419', 'ru']), ['kz', 'us']);
  assert.deepEqual(lookupCountries([]), ['kz', 'us']);
});

test('ответ: объект, строка JSON с пустыми строками, пусто и мусор', () => {
  const ok = { resultCount: 1, results: [{ version: '1.56', minimumOsVersion: '16.4', trackName: 'SuperMind' }] };
  assert.deepEqual(parseLookup(ok), { version: '1.56', minOs: '16.4' });
  assert.deepEqual(parseLookup('\n\n\n' + JSON.stringify(ok) + '\n'), { version: '1.56', minOs: '16.4' });
  assert.deepEqual(parseLookup({ results: [{ version: '1.56' }] }), { version: '1.56' });
  for (const x of [null, undefined, '', '<html>', '[]', { resultCount: 0, results: [] }, { results: [null] }, { results: [{ version: 'beta' }] }, { results: [{ version: 2 }] }, { results: 'x' }]) assert.equal(parseLookup(x), null);
});

test('версия iOS из User-Agent', () => {
  assert.equal(iosVersion('Mozilla/5.0 (iPhone; CPU iPhone OS 17_5_1 like Mac OS X) AppleWebKit/605.1.15'), '17.5.1');
  assert.equal(iosVersion('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15'), null);
});

test('предлагаем только более новую версию, которая подходит этой iOS', () => {
  assert.deepEqual(storeUpdateFrom({ version: '1.56' }, '1.55', null), { version: '1.56' });
  assert.deepEqual(storeUpdateFrom({ version: '1.56.0' }, '1.55', '17.0'), { version: '1.56' });
  assert.deepEqual(storeUpdateFrom({ version: '1.100' }, '1.99', null), { version: '1.100' });
  assert.deepEqual(storeUpdateFrom({ version: '1.56', minOs: '16.4' }, '1.55', '16.4'), { version: '1.56' });
  assert.equal(storeUpdateFrom({ version: '1.56', minOs: '18.0' }, '1.55', '17.5.1'), null);
  assert.equal(storeUpdateFrom({ version: '1.55' }, '1.55.0', null), null);
  assert.equal(storeUpdateFrom({ version: '1.54' }, '1.55', null), null);
  assert.equal(storeUpdateFrom(null, '1.55', null), null);
});
