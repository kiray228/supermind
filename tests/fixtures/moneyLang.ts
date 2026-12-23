// Суммы на языке из аргумента: язык выбирается при загрузке модулей, поэтому на каждый — свой процесс (tests/moneyLangs.test.ts)
import './srcHooks.ts';

const [lang, cur] = process.argv.slice(2);
Object.assign(globalThis, { window: globalThis, localStorage: { getItem: (k: string) => (k === 'sm-lang' ? lang : null), setItem() {}, removeItem() {} } });
Object.defineProperty(globalThis, 'navigator', { value: { languages: [lang], language: lang }, configurable: true });
// словарь подгружает приложение; здесь важны знаки и порядок, а не слова
const m = await import('../../src/finance/model.ts');
const { nw, quoted, LOCALE } = await import('../../src/i18n/index.ts');
const { monthYear } = await import('../../src/i18n/dates.ts');
const clean = (s: string) => s.replace(/[\u2067-\u2069\u200e]/g, '').replace(/[\u00a0\u202f]/g, ' ');
console.log(
  JSON.stringify({
    shown: [m.fmtMoney(3894, cur), m.fmtMoney(-1234.5, cur), m.fmtMoney(57966, cur)].map(clean),
    parsed: ['1,200', '1.200', '12.50', '12,50', '0,125', '12 500', '1.234,56', '1,234.56'].map((x) => m.parseMoneyInput(x)),
    // правка: число → поле → то же число
    round: [1234.56, 57966, 1.23, 0.5].every((x) => m.parseMoneyInput(m.fmtInputNum(x)) === x),
    rate: m.parseRate(m.fmtInputNum(1.234)),
    big: [57966, 14_491_500].map((x) => clean(m.fmtMoney(x, cur, { compact: true }))),
    words: [nw(3, 'день', 'дня', 'дней'), clean(quoted('a'))],
    month: monthYear(new Date(2026, 11, 1), 'Декабрь'),
    time: clean(new Date(2026, 0, 1, 15, 5).toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit' })),
  }),
);
