/** Полноэкранный фокус (foz-) и заморозка привычек (fz-) не делят стили: совпавший класс портит оба экрана */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');

test('в стилях слоя фокуса нет классов заморозки привычек', () => {
  const used = (s: string) => new Set(s.match(/\bfz-[a-z-]+/g) ?? []);
  assert.ok(used(read('habits/freeze.css')).size > 0);
  assert.equal(used(read('focus/layer.css')).size, 0);
  assert.equal(used(read('focus/FocusLayer.tsx')).size, 0);
});

test('анимация уровня ждёт закрытия слоя фокуса: класс слоя назван одинаково', () => {
  assert.match(read('progress/ProgressWatcher.tsx'), /querySelector\('\.foz-layer'\)/);
  assert.match(read('focus/FocusLayer.tsx'), /foz-layer/);
});
