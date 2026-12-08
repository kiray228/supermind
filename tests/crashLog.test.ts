// Отчёт о падении на Android: разбор файла last-crash.txt
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCrash } from '../src/native/crashLogCore.ts';

test('падение Java: вид, телефон и первая строка — в сообщении, стек — отдельно', () => {
  const c = parseCrash('native\nXiaomi 23078PND5G · Android 14 (API 34)\njava.lang.SecurityException: Not allowed\n\tat a.b(C.java:1)');
  assert.ok(c);
  assert.equal(c.message, 'Android crash (native): java.lang.SecurityException: Not allowed · Xiaomi 23078PND5G · Android 14 (API 34)');
  assert.match(c.stack, /C\.java:1/);
});

test('упал WebView — тоже отчёт; пустой или обрезанный файл — нет', () => {
  assert.match(parseCrash('webview\nXiaomi X · Android 13 (API 33)\nWebView renderer gone crashed=true, priority=2')!.message, /webview.*renderer gone/);
  assert.equal(parseCrash(''), null);
  assert.equal(parseCrash('native\nonly two'), null);
});
