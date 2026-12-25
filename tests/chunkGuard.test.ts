// Раздел не догрузился после обновления сайта: одна тихая перезагрузка, без круга; все lazy — под защитой
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { isChunkError, mayReload, parseMark, QUIET } from '../src/ui/reloadOnce.ts';

const NOW = 1_800_000_000_000;
const root = new URL('../src/', import.meta.url);
const code = (p: string) => readFileSync(new URL(p, root), 'utf8').replace(/\r/g, '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

test('ошибка загрузки файла узнаётся во всех браузерах, обычная — нет', () => {
  for (const m of [
    'Failed to fetch dynamically imported module: https://supermind.kz/app/assets/Notes-abc.js',
    'error loading dynamically imported module: https://supermind.kz/app/assets/Notes-abc.js',
    'Importing a module script failed.',
    'Unable to preload CSS for /app/assets/Notes-abc.css',
  ])
    assert.equal(isChunkError(new TypeError(m)), true, m);
  for (const e of [new TypeError("Cannot read properties of undefined (reading 'x')"), new TypeError('Failed to fetch'), null, undefined, {}]) assert.equal(isChunkError(e), false);
});

describe('перезагрузка', () => {
  test('первая — можно, без сети — нельзя', () => {
    assert.equal(mayReload(null, NOW, 'b1', true), true);
    assert.equal(mayReload(null, NOW, 'b1', false), false);
  });
  test('та же сборка не догрузилась и после перезагрузки — показать сообщение', () => {
    assert.equal(mayReload({ at: NOW - 1000, build: 'b1', n: 1 }, NOW, 'b1', true), false);
    assert.equal(mayReload({ at: NOW - QUIET - 1, build: 'b1', n: 1 }, NOW, 'b1', true), true);
  });
  test('страница стала новой версией — ещё раз можно, но не третий', () => {
    assert.equal(mayReload({ at: NOW - 1000, build: 'b1', n: 1 }, NOW, 'b2', true), true);
    assert.equal(mayReload({ at: NOW - 1000, build: 'b2', n: 2 }, NOW, 'b1', true), false);
  });
  test('серверы отдают то старую, то новую версию — круга нет', () => {
    let mark: ReturnType<typeof parseMark> = null;
    let n = 0;
    for (let i = 0; i < 50; i++) {
      const build = i % 2 ? 'b2' : 'b1';
      if (!mayReload(mark, NOW + i * 1000, build, true)) break;
      mark = { at: NOW + i * 1000, build, n: (mark?.n ?? 0) + 1 };
      n++;
    }
    assert.equal(n, 2);
  });
  test('испорченная отметка — как её нет', () => {
    for (const x of [null, '', '{', '1', '{"at":"x","build":"b"}', '{"at":1}']) assert.equal(parseMark(x), null);
  });
});

test('vite:preloadError не гасим: иначе import() отдаёт undefined и React.lazy падает (отчёт 61)', () => {
  const files = (readdirSync(root, { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f)).map((f) => f.replace(/\\/g, '/'));
  const users = files.filter((f) => code(f).includes('vite:preloadError'));
  assert.deepEqual(users, ['ui/chunkGuard.ts']);
  assert.doesNotMatch(code('ui/chunkGuard.ts'), /preventDefault/);
});

test('каждое окно из lazy() в App.tsx — внутри HostBoundary или ViewBoundary: ошибка в нём не уносит всё приложение', () => {
  const src = code('App.tsx');
  const jsx = src.slice(src.indexOf('<div className="app">'));
  const lazies = [...src.matchAll(/^const (\w+) = lazy\(/gm)].map((m) => m[1]);
  assert.ok(lazies.length > 20);
  // вырезаем защищённое — снаружи не должно остаться ни одного
  const bare = jsx.replace(/<HostBoundary[\s\S]*?<\/HostBoundary>/g, '').replace(/<ViewBoundary[\s\S]*?<\/ViewBoundary>/g, '');
  for (const name of [...lazies, 'SearchHost']) assert.ok(!new RegExp(`<${name}\\b`).test(bare), `${name} без защиты`);
});
