// Словари языков из src/i18n/more.ts: один файл на язык, src/i18n/lang/<код>.json (русский ключ → перевод).
//
//   node scripts/i18n-more.mjs                     — сколько строк ещё не переведено на каждый язык
//   node scripts/i18n-more.mjs missing de out.tsv  — выгрузить непереведённое: «номер, английский, русский»
//   node scripts/i18n-more.mjs add de out.tsv      — влить переведённое: «номер, перевод» (перевод строки — \n)
//   node scripts/i18n-more.mjs import <папка>      — первый большой перевод: ids.json и <язык>/NN.tsv
//   node scripts/i18n-more.mjs prune               — убрать строки, которых больше нет в английском словаре
//
// Непереведённая строка показывается по-английски (см. loadMore в src/main.tsx), сборка не ломается.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const EN = path.join(root, 'src/i18n/en'), OUT = path.join(root, 'src/i18n/lang');
const [cmd = 'report', ...args] = process.argv.slice(2);

const en = new Map();
for (const f of readdirSync(EN).filter((x) => x !== 'index.ts').sort()) {
  const d = (await import(pathToFileURL(path.join(EN, f)).href)).default;
  for (const [k, v] of Object.entries(d)) if (!en.has(k)) en.set(k, v);
}
const { MORE_CODES } = await import(pathToFileURL(path.join(root, 'src/i18n/more.ts')).href);
const keys = [...en.keys()];
const file = (l) => path.join(OUT, `${l}.json`);
const load = (l) => (existsSync(file(l)) ? JSON.parse(readFileSync(file(l), 'utf8')) : {});
/** Порядок — как в английском словаре: понятный diff */
const save = (l, d) => {
  mkdirSync(OUT, { recursive: true });
  const o = {};
  for (const k of keys) if (typeof d[k] === 'string' && d[k].trim()) o[k] = d[k];
  writeFileSync(file(l), JSON.stringify(o, null, 0).replace(/","/g, '",\n"').replace(/^\{/, '{\n').replace(/\}$/, '\n}\n'));
  return Object.keys(o).length;
};
const esc = (s) => s.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/\t/g, ' ');
const unesc = (s) => s.replace(/\\(n|\\)/g, (_, c) => (c === 'n' ? '\n' : '\\'));
const rows = (f) => readFileSync(f, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => /^\d+\t/.test(l)).map((l) => l.split('\t'));

if (cmd === 'report') {
  for (const l of MORE_CODES) { const d = load(l); const miss = keys.filter((k) => !(k in d)); console.log(`${l}: ${keys.length - miss.length}/${keys.length}${miss.length ? ` — не хватает ${miss.length}` : ''}`); }
} else if (cmd === 'missing') {
  const d = load(args[0]);
  const out = keys.map((k, i) => (k in d ? '' : `${i}\t${esc(en.get(k))}\t${esc(k)}`)).filter(Boolean);
  writeFileSync(args[1], out.join('\n') + '\n');
  console.log(`${args[0]}: ${out.length} строк → ${args[1]}`);
} else if (cmd === 'add') {
  const d = load(args[0]);
  for (const [i, v] of rows(args[1])) if (keys[i]) d[keys[i]] = unesc(v);
  console.log(`${args[0]}: ${save(args[0], d)}/${keys.length}`);
} else if (cmd === 'import') {
  const ids = JSON.parse(readFileSync(path.join(args[0], 'ids.json'), 'utf8'));
  for (const l of args.length > 1 ? args.slice(1) : MORE_CODES) {
    const dir = path.join(args[0], l);
    if (!existsSync(dir)) continue;
    const d = load(l);
    for (const f of readdirSync(dir).filter((x) => /^(\d\d|plural)\.tsv$/.test(x)))
      for (const [i, v] of rows(path.join(dir, f))) if (ids[i] && en.has(ids[i])) d[ids[i]] = unesc(v);
    console.log(`${l}: ${save(l, d)}/${keys.length}`);
  }
} else if (cmd === 'prune') {
  for (const l of MORE_CODES) console.log(`${l}: ${save(l, load(l))}/${keys.length}`);
} else console.log('Неизвестная команда:', cmd);
