// Даты на казахском собираются из словаря (в части браузеров у Intl нет казахских данных — «M11 27»)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, sep } from 'node:path';
import './fixtures/srcHooks.ts';
import kk from '../src/i18n/kk/index.ts';
import { lookup } from '../src/i18n/index.ts';

const { fmtDate, fmtDateTime, formatKk } = await import('../src/i18n/dates.ts');
type KkNames = Parameters<typeof formatKk>[2];

const tr = (keys: string[]) => keys.map((k) => lookup(kk, k));
const names: KkNames = {
  months: tr(['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря']),
  monthsShort: tr(['янв', 'фев', 'мар', 'апр', 'май@@short', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек']),
  weekdays: tr(['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота']),
  weekdaysShort: tr(['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб']),
};

test('казахские названия месяцев и дней из словаря', () => {
  assert.deepEqual(names.months, ['қаңтар', 'ақпан', 'наурыз', 'сәуір', 'мамыр', 'маусым', 'шілде', 'тамыз', 'қыркүйек', 'қазан', 'қараша', 'желтоқсан']);
  assert.deepEqual(names.monthsShort, ['қаң.', 'ақп.', 'нау.', 'сәу.', 'мам.', 'мау.', 'шіл.', 'там.', 'қыр.', 'қаз.', 'қар.', 'жел.']);
  assert.deepEqual(names.weekdays, ['жексенбі', 'дүйсенбі', 'сейсенбі', 'сәрсенбі', 'бейсенбі', 'жұма', 'сенбі']);
  assert.deepEqual(names.weekdaysShort, ['Жс', 'Дс', 'Сс', 'Ср', 'Бс', 'Жм', 'Сн']);
});

// 27 ноября 2026 — пятница, 14:05
const D = new Date(2026, 10, 27, 14, 5);
const T = { hour: '2-digit', minute: '2-digit' } as const;

test('казахские даты: порядок слов и знаки', () => {
  const f = (o: Intl.DateTimeFormatOptions) => formatKk(D, o, names);
  assert.equal(f({ day: 'numeric', month: 'long' }), '27 қараша');
  assert.equal(f({ day: 'numeric', month: 'short' }), '27 қар.');
  assert.equal(f({ day: 'numeric', month: 'long', year: 'numeric' }), '2026 ж. 27 қараша');
  assert.equal(f({ month: 'long', year: 'numeric' }), '2026 ж. қараша');
  assert.equal(f({ weekday: 'long', day: 'numeric', month: 'long' }), 'жұма, 27 қараша');
  assert.equal(f({ weekday: 'short', day: 'numeric', month: 'short' }), 'Жм, 27 қар.');
  assert.equal(f({ weekday: 'long' }), 'жұма');
  assert.equal(f({ weekday: 'short' }), 'Жм');
  assert.equal(f({ month: 'long' }), 'қараша');
  assert.equal(f({ day: 'numeric', month: 'short', ...T }), '27 қар., 14:05');
  assert.equal(f({ day: 'numeric', month: 'short', year: 'numeric', ...T }), '2026 ж. 27 қар., 14:05');
  assert.equal(formatKk(new Date(2026, 0, 3, 9, 7), { day: 'numeric', month: 'short', ...T }, names), '3 қаң., 09:07');
  // числовая дата — не наше дело: её пишет Intl
  assert.equal(f({ day: '2-digit', month: '2-digit' }), null);
  assert.equal(f({}), null);
});

test('казахские даты: каждый месяц и день недели — слово без латиницы и «M11»', () => {
  const out: string[] = [];
  for (let m = 0; m < 12; m++) {
    const d = new Date(2026, m, 5);
    for (const o of [{ day: 'numeric', month: 'long' }, { day: 'numeric', month: 'short' }, { month: 'long', year: 'numeric' }] as const) out.push(formatKk(d, o, names)!);
  }
  for (let w = 0; w < 7; w++) {
    const d = new Date(2026, 10, 1 + w);
    for (const o of [{ weekday: 'long' }, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }] as const) out.push(formatKk(d, o, names)!);
  }
  assert.equal(out.length, 12 * 3 + 7 * 2);
  for (const s of out) {
    assert.ok(!/M\d/.test(s), `в «${s}» осталось «M11»`);
    assert.ok(!/[A-Za-z]/.test(s), `в «${s}» латиница`);
    assert.ok(/[а-яәіңғүұқөһ]/i.test(s), `в «${s}» нет казахских слов`);
  }
});

test('русский и английский — по-прежнему Intl с LOCALE, в тестах это ru-RU', () => {
  const o = { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' } as const;
  assert.equal(fmtDate(D, o), D.toLocaleDateString('ru-RU', o));
  assert.equal(fmtDate(D, { month: 'short' }), D.toLocaleDateString('ru-RU', { month: 'short' }));
  assert.equal(fmtDateTime(D, { day: 'numeric', month: 'short', ...T }), D.toLocaleString('ru-RU', { day: 'numeric', month: 'short', ...T }));
  assert.equal(fmtDate(D), D.toLocaleDateString('ru-RU'));
});

// Статическая проверка: названия месяцев и дней недели — только через src/i18n/dates.ts
function walk(dir: string, out: string[] = []): string[] {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(f)) out.push(p);
  }
  return out;
}
/** Исключения: файл → почему там можно */
const EXCEPT: Record<string, string> = {};

test('вне src/i18n/dates.ts нет toLocale…String(LOCALE, …) и Intl.DateTimeFormat(LOCALE, …) с названием месяца или дня недели', () => {
  const named = /\bmonth\s*:\s*['"](?:long|short|narrow)['"]|\bweekday\s*:/;
  const bad: string[] = [];
  for (const f of walk('src')) {
    const key = f.split(sep).join('/');
    if (key === 'src/i18n/dates.ts' || key in EXCEPT) continue;
    const src = readFileSync(f, 'utf8');
    // вызов целиком, до парной скобки: настройки бывают и на нескольких строках
    for (const m of src.matchAll(/(?:\.toLocale(?:Date)?String|Intl\.DateTimeFormat)\(\s*LOCALE\s*,\s*/g)) {
      const from = m.index + m[0].length;
      let end = from;
      for (let depth = 1; end < src.length; end++) {
        if (src[end] === '(') depth++;
        else if (src[end] === ')' && !--depth) break;
      }
      const opts = src.slice(from, end);
      // настройки не литералом (переменная) проверить нельзя — тоже в нарушители
      if (/^[A-Za-z_$][\w$]*\s*,?\s*$/.test(opts) || named.test(opts)) bad.push(`${key}: ${(m[0] + opts).trim().slice(0, 100)}`);
    }
  }
  assert.deepEqual(bad, [], 'Названия месяцев и дней недели строит fmtDate / fmtDateTime из src/i18n/dates.ts');
});
