// Английский интерфейс: у каждой строки в t('…') и tn(…) есть перевод, подстановки совпадают
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import en from '../src/i18n/en/index.ts';
import kk from '../src/i18n/kk/index.ts';
import es from '../src/i18n/es/index.ts';
import { MORE, MORE_CODES, pickForm } from '../src/i18n/more.ts';
import { esLocale, langFromSystem, lookup, stripCtx, t, tn } from '../src/i18n/index.ts';

function walk(dir: string, out: string[] = []): string[] {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(f)) out.push(p);
  }
  return out;
}
const LIT = String.raw`('(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|\`(?:\\.|[^\`\\$])*\`)`;
const lit = (s: string) => Function(`return ${s}`)() as string;
const files = walk('src').filter((f) => !f.includes(join('src', 'i18n')));

function keys() {
  const out = new Map<string, string>();
  for (const f of files) {
    const src = readFileSync(f, 'utf8');
    for (const m of src.matchAll(new RegExp(String.raw`\bt\(\s*${LIT}`, 'g'))) out.set(lit(m[1]), f);
    for (const m of src.matchAll(new RegExp(String.raw`\b(?:tn|nw)\([^,()]+(?:\([^()]*\))?[^,()]*,\s*${LIT},\s*${LIT},\s*${LIT}`, 'g'))) out.set(`${lit(m[1])}|${lit(m[2])}|${lit(m[3])}`, f);
  }
  return out;
}

test('у каждой строки интерфейса есть английский перевод', () => {
  assert.ok(keys().size > 1000, 'проверка находит строки t(…)');
  const missing = [...keys()].filter(([k]) => /[А-Яа-яЁё]/.test(k) && !(k in en)).map(([k, f]) => `${f}: ${k}`);
  assert.deepEqual(missing, [], `нет перевода (${missing.length}):\n${missing.slice(0, 40).join('\n')}`);
});

test('подстановки {…} в переводе те же, что в русском', () => {
  const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
  const bad = Object.entries(en).filter(([ru, e]) => vars(ru) !== vars(e)).map(([ru, e]) => `${ru} → ${e}`);
  assert.deepEqual(bad, []);
});

test('в английском словаре нет кириллицы', () => {
  const bad = Object.entries(en).filter(([, e]) => /[А-Яа-яЁё]/.test(e)).map(([ru, e]) => `${ru} → ${e}`);
  assert.deepEqual(bad, []);
});

test('язык: русский для русскоязычных систем, иначе английский; в тестах — русский', () => {
  assert.equal(langFromSystem(['en-US', 'ru-RU']), 'ru');
  assert.equal(langFromSystem(['kk-KZ']), 'kk');
  assert.equal(langFromSystem(['ru-KZ', 'kk-KZ']), 'ru');
  assert.equal(langFromSystem(['en-US', 'kk']), 'kk');
  assert.equal(langFromSystem(['en-BE']), 'en');
  assert.equal(langFromSystem(['sv-SE', 'en']), 'en');
  // остальные языки — если стоят раньше английского; украинский, как и казахский, — на любом месте
  assert.equal(langFromSystem(['de-DE', 'en']), 'de');
  assert.equal(langFromSystem(['zh-Hans-CN', 'en-US']), 'zh');
  assert.equal(langFromSystem(['pt-PT']), 'pt');
  assert.equal(langFromSystem(['in-ID']), 'id', 'старый код индонезийского на Android');
  assert.equal(langFromSystem(['en-US', 'fr-FR']), 'en');
  assert.equal(langFromSystem(['uk-UA', 'ru-RU']), 'uk');
  assert.equal(langFromSystem(['sv-SE', 'nl-NL', 'en']), 'nl');
  // испанский — если стоит раньше английского
  assert.equal(langFromSystem(['es-419']), 'es');
  assert.equal(langFromSystem(['es-MX', 'en-US']), 'es');
  assert.equal(langFromSystem(['es_ES']), 'es');
  assert.equal(langFromSystem(['sv-SE', 'es']), 'es');
  assert.equal(langFromSystem(['de-DE', 'es']), 'de');
  assert.equal(langFromSystem(['en-US', 'es-US']), 'en');
  assert.equal(langFromSystem(['es-AR', 'ru-RU']), 'es');
  assert.equal(langFromSystem(['en-GB', 'es-ES', 'kk']), 'kk');
  assert.equal(langFromSystem(['est-EE']), 'en', 'эстонский (est) — не испанский');
  assert.equal(t('Добавлено: {name}', { name: 'Вода' }), 'Добавлено: Вода');
  assert.equal(`${tn(1, 'задача', 'задачи', 'задач')} ${tn(3, 'задача', 'задачи', 'задач')} ${tn(11, 'задача', 'задачи', 'задач')}`, 'задача задачи задач');
});

// Казахский: перевод для каждой строки английского словаря, те же подстановки; формы чисел — одна (без «|»)
test('казахский словарь: подстановки те же, нет лишних ключей', () => {
  const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
  const bad = Object.entries(kk).filter(([ru, v]) => !(ru in en) || vars(ru) !== vars(v) || !v.trim()).map(([ru, v]) => `${ru} → ${v}`);
  assert.deepEqual(bad, []);
});

test('казахский словарь полный', { skip: Object.keys(kk).length === 0 && 'ещё не переведено' }, () => {
  const missing = Object.keys(en).filter((k) => !(k in kk));
  assert.deepEqual(missing.slice(0, 40), [], `нет казахского перевода: ${missing.length}`);
});

test('испанская локаль: вариант из системы, иначе латиноамериканский', () => {
  assert.equal(esLocale(['es-419']), 'es-419');
  assert.equal(esLocale(['es-MX', 'en-US']), 'es-MX');
  assert.equal(esLocale(['en-US', 'es-AR']), 'es-AR');
  assert.equal(esLocale(['es_CO']), 'es-CO');
  assert.equal(esLocale(['es']), 'es-419');
  assert.equal(esLocale(['en-US']), 'es-419', 'испанский выбран вручную');
  assert.equal(esLocale(['es-ES-u-ca-gregory']), 'es-419', 'необычный тег — общий вариант');
});

// Испанский: перевод для каждой строки английского словаря, те же подстановки, формы чисел — «одна|много», без кириллицы
test('испанский словарь полный', () => {
  const missing = Object.keys(en).filter((k) => !(k in es));
  assert.deepEqual(missing.slice(0, 40), [], `нет испанского перевода: ${missing.length}`);
});

test('испанский словарь: подстановки те же, нет лишних ключей, нет кириллицы, формы чисел', () => {
  const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
  const bad = Object.entries(es)
    .filter(([ru, v]) => !(ru in en) || vars(ru) !== vars(v) || !v.trim() || /[А-Яа-яЁё]/.test(v) || (ru.split('|').length === 3) !== (v.split('|').length === 2))
    .map(([ru, v]) => `${ru} → ${v}`);
  assert.deepEqual(bad, []);
});

// Один и тот же русский ключ в разных словарях одного языка — один и тот же перевод.
// Словари сливаются по порядку, побеждает последний: расхождение молча подменяет перевод в чужом разделе.
// Разный смысл у одного слова — пометка «@@»: t('День@@daypart').
const PARTS = readdirSync('src/i18n/en').filter((f) => f !== 'index.ts').map((f) => f.replace('.ts', ''));
test('один ключ в разных словарях не имеет разных переводов', async () => {
  const bad: string[] = [];
  for (const l of ['en', 'kk', 'es']) {
    const seen = new Map<string, [string, string]>();
    for (const p of PARTS) {
      const d = (await import(`../src/i18n/${l}/${p}.ts`)).default as Record<string, string>;
      for (const [k, v] of Object.entries(d)) {
        const prev = seen.get(k);
        if (prev && prev[1] !== v) bad.push(`${l}: «${k}»: ${prev[0]}=${prev[1]} | ${p}=${v}`);
        else if (!prev) seen.set(k, [p, v]);
      }
    }
  }
  assert.deepEqual(bad, [], `разные переводы одного ключа (${bad.length}):\n${bad.slice(0, 40).join('\n')}`);
});

test('пометка смысла «@@»: на экран не попадает, перевод ищется по полному ключу, потом по базовому', () => {
  // русский (в тестах язык русский): текст без пометки
  assert.equal(t('День@@daypart'), 'День');
  assert.equal(t('до {date}@@due', { date: '5 окт' }), 'до 5 окт');
  assert.equal(stripCtx('Свернуть@@list'), 'Свернуть');
  assert.equal(stripCtx('Нет пометки'), 'Нет пометки');
  assert.equal(stripCtx('почта@@@'), 'почта@@@', 'пометка — латиница, цифры, дефис');
  // другие языки
  assert.equal(lookup(en, 'День'), 'Day');
  assert.equal(lookup(en, 'День@@daypart'), 'Afternoon');
  assert.equal(lookup(kk, 'День@@daypart'), 'Күндіз');
  assert.equal(lookup(es, 'День@@daypart'), 'Tarde');
  assert.equal(lookup(es, 'Карта@@bank'), 'Tarjeta');
  assert.equal(lookup({ Слово: 'Word' }, 'Слово@@x'), 'Word', 'нет полного ключа — базовый');
  assert.equal(lookup({}, 'Слово@@x'), 'Слово', 'нет перевода — русский без пометки');
  assert.equal(lookup({ 'Слово@@x': 'Special', Слово: 'Word' }, 'Слово@@x'), 'Special');
  assert.equal(lookup({ Слово: 'Word' }, 'Слово'), 'Word');
  assert.equal(lookup({}, 'Слово'), 'Слово');
  // словари: «@@» нет в значениях; пометка — только в конце ключа, базовый ключ переведён, перевод с пометкой есть и в en
  for (const [name, d] of [['en', en], ['kk', kk], ['es', es]] as const) {
    const inValue = Object.entries(d).filter(([, v]) => v.includes('@@')).map(([k, v]) => `${name}: ${k} → ${v}`);
    assert.deepEqual(inValue, [], 'в значении словаря нет «@@»');
    const badKey = Object.keys(d).filter((k) => k.includes('@@') && !/^[^@]+@@[A-Za-z0-9-]+$/.test(k));
    assert.deepEqual(badKey, [], `${name}: пометка только в конце ключа`);
  }
  const noBase = Object.keys(en).filter((k) => k.includes('@@') && !(stripCtx(k) in en));
  assert.deepEqual(noBase, [], 'у ключа с пометкой есть базовый перевод');
  // в коде: пометка в t('…@@…') — латиница, цифры, дефис
  const badUse = [...keys()].filter(([k]) => k.includes('@@') && !/^[^@]+@@[A-Za-z0-9-]+$/.test(k)).map(([k, f]) => `${f}: ${k}`);
  assert.deepEqual(badUse, []);
});

// Остальные языки (src/i18n/lang/*.json): строка без перевода показывается по-английски, поэтому полнота — не ошибка
// (сколько осталось — node scripts/i18n-more.mjs). Но то, что переведено, должно быть исправно.
const FORMS: Record<string, number> = { zh: 1, ja: 1, ko: 1, th: 1, vi: 1, id: 1, tr: 1, pl: 3, uk: 3, ar: 6 };
for (const code of MORE_CODES) {
  test(`словарь ${code}: подстановки те же, нет лишних ключей, формы чисел`, () => {
    const d = JSON.parse(readFileSync(`src/i18n/lang/${code}.json`, 'utf8')) as Record<string, string>;
    const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
    assert.ok(Object.keys(d).length > 4000, 'словарь на месте');
    const bad = Object.entries(d)
      .filter(([ru, v]) => {
        const plural = ru.split('|').length === 3 && ((en as Record<string, string>)[ru] ?? '').includes('|');
        return !(ru in en) || vars(ru) !== vars(v) || !v.trim() || v.includes('@@') || (code !== 'uk' && /[А-Яа-яЁё]/.test(v))
          || (plural && v.split('|').length !== (FORMS[code] ?? 2));
      })
      .map(([ru, v]) => `${ru} → ${v}`);
    assert.deepEqual(bad.slice(0, 40), []);
  });
}

test('формы слова при числе: польский, украинский, арабский, немецкий, японский', () => {
  const form = (code: keyof typeof MORE, s: string, n: number) => pickForm(s.split('|'), new Intl.PluralRules(MORE[code].tag).select(n));
  assert.deepEqual([1, 3, 5, 22].map((n) => form('pl', 'zadanie|zadania|zadań', n)), ['zadanie', 'zadania', 'zadań', 'zadania']);
  assert.deepEqual([1, 3, 11, 21].map((n) => form('uk', 'завдання1|завдання3|завдань', n)), ['завдання1', 'завдання3', 'завдань', 'завдання1']);
  assert.deepEqual([0, 1, 2, 3, 11, 100].map((n) => form('ar', '0|1|2|3|11|100', n)), ['0', '1', '2', '3', '11', '100']);
  assert.deepEqual([1, 2].map((n) => form('de', 'Aufgabe|Aufgaben', n)), ['Aufgabe', 'Aufgaben']);
  assert.equal(form('ja', '件', 5), '件');
});
