/** Контраст второстепенного текста считается из самих CSS-переменных: полупрозрачный цвет сперва кладём на фон */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8').replace(/\r/g, '');
type RGBA = [number, number, number, number];

function parse(v: string): RGBA {
  v = v.trim();
  let m = v.match(/^#([0-9a-f]{6})$/i);
  if (m) return [0, 2, 4].map((i) => parseInt(m![1].slice(i, i + 2), 16)).concat(1) as RGBA;
  m = v.match(/^rgba?\(([^)]+)\)$/);
  assert.ok(m, `не разобрал цвет: ${v}`);
  const p = m![1].split(',').map((s) => parseFloat(s));
  return [p[0], p[1], p[2], p[3] ?? 1];
}
const over = (f: RGBA, b: RGBA): RGBA => [0, 1, 2].map((i) => f[i] * f[3] + b[i] * (1 - f[3])).concat(1) as RGBA;
const lum = (c: RGBA) => {
  const [r, g, b] = [0, 1, 2].map((i) => { const v = c[i] / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a: RGBA, b: RGBA) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

const css = read('index.css');
/** значение переменной в первом блоке с этим селектором (с раскрытием var(--x)) */
function vars(selectorStart: string): Map<string, string> {
  const out = new Map<string, string>();
  const esc = selectorStart.replace(/[[\]()'.*+?^$|]/g, (c) => '\\' + c);
  const re = new RegExp('^' + esc + '\\s*\\{([^}]*)\\}', 'gm');
  for (const m of css.matchAll(re)) for (const d of m[1].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) out.set(d[1], d[2].trim());
  return out;
}
const lightBase = vars(':root');
const darkBase = vars(`:root[data-theme='dark']`);
const lightText = vars(':root');
function resolve(name: string, ...layers: Map<string, string>[]): RGBA {
  let v: string | undefined;
  for (const l of layers) if (l.has(name)) v = l.get(name);
  assert.ok(v, `нет ${name}`);
  const ref = v!.match(/^var\((--[\w-]+)\)$/);
  return ref ? resolve(ref[1], ...layers) : parse(v!);
}
// медиазапрос «тёмная системная тема» должен повторять явную тёмную тему
const media = css.match(/@media \(prefers-color-scheme: dark\) \{ :root:not\(\[data-theme='light'\]\) \{([^}]*)\}/);

const themes = {
  light: [lightBase],
  dark: [lightBase, darkBase],
};

for (const [name, layers] of Object.entries(themes)) {
  test(`текст ${name}: --text-2 и --text-3 не ниже 4,5:1 на --bg и --surface`, () => {
    for (const bgName of ['--bg', '--surface']) {
      const bg = resolve(bgName, ...layers);
      const r2 = ratio(over(resolve('--text-2', ...layers), bg), bg);
      const r3 = ratio(over(resolve('--text-3', ...layers), bg), bg);
      assert.ok(r3 >= 4.5, `${name} --text-3 на ${bgName}: ${r3.toFixed(2)}`);
      assert.ok(r2 >= 4.5, `${name} --text-2 на ${bgName}: ${r2.toFixed(2)}`);
      assert.ok(r2 > r3, `${name}: --text-2 должен быть заметнее --text-3 на ${bgName}`);
    }
  });
}

test('системная тёмная тема даёт те же --text-2/--text-3, что и явная', () => {
  assert.ok(media, 'нет медиазапроса');
  for (const n of ['--text-2', '--text-3']) {
    const m = media![1].match(new RegExp(n + '\\s*:\\s*([^;]+);'));
    assert.ok(m, n);
    assert.equal(m![1].trim(), darkBase.get(n));
  }
  void lightText;
});

test('панели редактора: переопределённые --text-2/--text-3 не ниже 4,5:1 на своей --surface', () => {
  const ed = read('editor/editor.css');
  let n = 0;
  for (const m of ed.matchAll(/\{([^{}]*--text-3:[^{}]*)\}/g)) {
    const body = m[1];
    const get = (k: string) => body.match(new RegExp(k + '\\s*:\\s*([^;]+);'))?.[1];
    const [t2, t3, sf] = [get('--text-2'), get('--text-3'), get('--surface')];
    if (!t2 || !t3 || !sf) continue;
    n++;
    const bg = parse(sf);
    assert.ok(ratio(over(parse(t3), bg), bg) >= 4.5, `панель ${sf}: --text-3`);
    assert.ok(ratio(over(parse(t2), bg), bg) >= 4.5, `панель ${sf}: --text-2`);
    assert.ok(ratio(over(parse(t2), bg), bg) > ratio(over(parse(t3), bg), bg), `панель ${sf}: порядок`);
  }
  assert.ok(n >= 4, `нашёл блоков: ${n}`);
});
