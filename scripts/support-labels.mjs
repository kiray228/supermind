// Названия разделов и кнопок из справки поддержки (server/src/helpdoc.ts, «в кавычках») на всех языках интерфейса —
// чтобы ИИ поддержки называл их так, как видит пользователь. Запуск после правки справки или словарей:
//
//   node scripts/support-labels.mjs            — пересобрать server/src/labels.ts
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(root, 'src/i18n');
const old = async (l) => {
  const out = {};
  for (const f of readdirSync(path.join(dir, l)).filter((x) => x.endsWith('.ts') && x !== 'index.ts').sort())
    for (const [k, v] of Object.entries((await import(pathToFileURL(path.join(dir, l, f)).href)).default)) out[k] ??= v;
  return out;
};
const dicts = {};
for (const l of ['en', 'kk', 'es']) dicts[l] = await old(l);
for (const f of readdirSync(path.join(dir, 'lang')).sort()) dicts[f.replace('.json', '')] = JSON.parse(readFileSync(path.join(dir, 'lang', f), 'utf8'));

const help = readFileSync(path.join(root, 'server/src/helpdoc.ts'), 'utf8');
// и без кавычек: «Настройки → Оформление», заглавная буква и до трёх слов по обе стороны стрелки
const quoted = [...help.matchAll(/«([^«»\n]{2,60})»/g)].map((m) => m[1]);
const paths = help.split(/→|[«».,;:()\n]| — /).flatMap((x) => { const w = x.trim().split(/\s+/); return [1, 2, 3].flatMap((n) => [w.slice(0, n).join(' '), w.slice(-n).join(' ')]); }).filter((x) => /^[А-ЯЁ][а-яё]{3,}/.test(x));
const keys = [...new Set([...quoted, ...paths])].filter((k) => typeof dicts.en[k] === 'string' && /[А-Яа-яЁё]/.test(k));
const row = (d) => JSON.stringify(keys.map((k) => (typeof d[k] === 'string' ? d[k] : dicts.en[k])));
writeFileSync(path.join(root, 'server/src/labels.ts'), `/**
 * Названия разделов и кнопок из справки (helpdoc.ts) на языках интерфейса, в порядке KEYS.
 * Файл собирает scripts/support-labels.mjs из словарей приложения — руками не править.
 */
const KEYS: string[] = ${JSON.stringify(keys)};

const LABELS: Record<string, string[]> = {
${Object.keys(dicts).map((l) => `  ${l}: ${row(dicts[l])},`).join('\n')}
};

/** «Задачи» = «Aufgaben»; … — для промпта поддержки; у русского интерфейса и неизвестного языка — пусто */
export const labelsFor = (lang?: string): string =>
  lang && Object.prototype.hasOwnProperty.call(LABELS, lang) ? KEYS.map((k, i) => \`«\${k}» = «\${LABELS[lang][i]}»\`).join('; ') : '';
`);
console.log(`${keys.length} названий × ${Object.keys(dicts).length} языков`);
