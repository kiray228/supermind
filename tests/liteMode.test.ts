/** Лёгкий режим и окна: то, что видно прямо в CSS и исходниках (стекло без размытия, вход раздела, окно обновления) */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const root = new URL('../src/', import.meta.url);
const read = (p: string) => readFileSync(new URL(p, root), 'utf8').replace(/\r/g, '').replace(/\/\*[\s\S]*?\*\//g, '');

interface Rule {
  sel: string;
  body: string;
}
/** правила без вложенности: селектор → тело */
const rules = (css: string): Rule[] => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ sel: m[1].trim(), body: m[2] }));
const LITE = ":root[data-motion='lite']";

describe('лёгкий режим: стекло плотное везде', () => {
  const files = (readdirSync(root, { recursive: true }) as string[]).map((f) => f.replace(/\\/g, '/')).filter((f) => f.endsWith('.css'));

  test('своё стекло (--lg-bg не на :root) в лёгком режиме тоже непрозрачное', () => {
    let own = 0;
    for (const f of files) {
      const all = rules(read(f));
      const lite = all.filter((r) => r.sel.startsWith(LITE) && r.body.includes('--lg-bg:'));
      for (const r of all) {
        if (!r.body.includes('--lg-bg:') || r.sel.includes(':root')) continue;
        own++;
        // «.editor.chrome-dark :is(.a, .b)» → тема панели и сами панели
        const tone = r.sel.match(/\.chrome-(light|dark)/)?.[0] ?? '';
        const parts = [...(r.sel.match(/:is\(([^)]*)\)/)?.[1] ?? r.sel.split(/\s+/).at(-1)!).matchAll(/\.[\w-]+/g)].map((m) => m[0]);
        for (const p of parts) {
          const cover = lite.filter((x) => x.sel.includes(tone) && new RegExp(`\\${p}(?![\\w-])`).test(x.sel));
          assert.ok(cover.length, `${f}: ${r.sel} → ${p} просвечивает без размытия`);
          for (const c of cover) assert.doesNotMatch(c.body, /rgba|transparent/, `${f}: ${c.sel}`);
        }
      }
    }
    assert.ok(own >= 6, 'панели редактора найдены');
  });
});

describe('вход раздела', () => {
  test('выход из лёгкого режима не проигрывает вход заново: меняется длительность, а не имя анимации', () => {
    const off = rules(read('app.css')).filter((r) => r.sel.includes('.app-main > .page') && /animation/.test(r.body) && !/sec-(in|rise)/.test(r.body));
    assert.ok(off.length >= 2);
    for (const r of off) assert.match(r.body.trim(), /^animation-duration: 0s;$/, r.sel);
  });

  test('на самом разделе — только прозрачность (transform сдвинул бы закреплённые кнопки), «Доска» не участвует', () => {
    const css = read('app.css');
    assert.match(css, /@keyframes sec-in \{ from \{ opacity: 0; \} \}/);
    for (const r of rules(css)) if (/animation: sec-in/.test(r.body)) assert.match(r.sel, /:not\(\.kb-page\)$/);
  });
});

test('под экраном замка Escape и «назад» не закрывают окна: в них может быть недописанный ввод', () => {
  const src = read('ui/dialogs.tsx');
  assert.match(src, /underLock = \(\) => !!document\.querySelector\('\.lock-screen'\)/);
  assert.match(src, /function closeTopOverlay\(\): boolean \{\s*if \(underLock\(\)\) return false;/);
  assert.match(src, /function runBack\(\): boolean \{\s*if \(underLock\(\)\) return true;/);
});

test('окно обновления не ждёт вечно из-за спрятанного быстрого ввода с оставшимся aria-modal', () => {
  // QuickAddHost прячется классом, а не уходит из DOM; менеджер фокуса ставит aria-modal открытому окну и не снимает
  assert.match(read('tasks/ui/QuickAdd.tsx'), / is-hidden qa-hidden'/);
  assert.match(read('ui/UpdateDialog.tsx'), /!el\.closest\('\.upd-backdrop, \.qa-hidden, \.is-leaving'\)/);
});
