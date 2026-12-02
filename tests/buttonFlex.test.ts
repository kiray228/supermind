// Кнопка-колонка (display:flex; flex-direction:column) должна растягивать содержимое по ширине:
// старый Android WebView (Chrome 124) ставит кнопкам align-items: flex-start, и многоточие у длинного названия не срабатывает
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : e.name.endsWith('.css') ? [join(dir, e.name)] : []));

test('кнопки-колонки задают align-items', () => {
  const bad: string[] = [];
  for (const f of files('src')) {
    const css = readFileSync(f, 'utf8');
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const body = m[2];
      const buttonLike = /border: ?(none|0)/.test(body) && /background: ?none/.test(body);
      if (buttonLike && body.includes('flex-direction: column') && !body.includes('align-items')) bad.push(`${f}: ${m[1].trim().split('\n').pop()}`);
    }
  }
  assert.deepEqual(bad, []);
});
