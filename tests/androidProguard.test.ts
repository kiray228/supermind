/**
 * Релизная сборка Android сжимается R8. Capacitor находит разрешения плагина по аннотации @CapacitorPlugin
 * и хранит её в PluginHandle; без правил ниже R8 выбрасывал эти поля, и в сборке из Play
 * checkPermissions() отдавал undefined, а requestPermissions() ронял приложение (1.53–1.61:
 * NPE в Plugin.handleLegacyPermission при разрешении уведомлений, микрофона, календаря).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const rules = readFileSync('android/app/proguard-rules.pro', 'utf8')
  .split(/\r?\n/)
  .map((l) => l.trim())
  .filter((l) => l && !l.startsWith('#'));
const gradle = readFileSync('android/app/build.gradle', 'utf8');

test('релиз сжимается R8 — значит, правила ниже нужны', () => {
  assert.match(gradle, /minifyEnabled true/);
  assert.match(gradle, /proguardFiles .*'proguard-rules\.pro'/);
});

test('ядро Capacitor и его аннотации не трогаются R8', () => {
  assert.ok(rules.includes('-keep class com.getcapacitor.** { *; }'), 'нужно -keep class com.getcapacitor.** { *; }');
  assert.ok(rules.includes('-keep @interface com.getcapacitor.annotation.** { *; }'), 'нужно -keep @interface для аннотаций плагинов');
  const attrs = rules.filter((l) => l.startsWith('-keepattributes')).join(',');
  assert.match(attrs, /RuntimeVisibleAnnotations/);
});

test('свои плагины и классы из манифеста по-прежнему сохраняются', () => {
  assert.ok(rules.includes('-keep class app.twomind.mindmap.** { *; }'));
});
