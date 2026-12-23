// Суммы на языке из аргумента: язык выбирается при загрузке модулей, поэтому на каждый — свой процесс (tests/moneyLangs.test.ts)
import './srcHooks.ts';

const [lang, cur] = process.argv.slice(2);
Object.assign(globalThis, { window: globalThis, localStorage: { getItem: (k: string) => (k === 'sm-lang' ? lang : null), setItem() {}, removeItem() {} } });
Object.defineProperty(globalThis, 'navigator', { value: { languages: [lang], language: lang }, configurable: true });
// словарь подгружает приложение; здесь важны знаки и порядок, а не слова
const m = await import('../../src/finance/model.ts');
const clean = (s: string) => s.replace(/[\u2068\u2069]/g, '').replace(/[\u00a0\u202f]/g, ' ');
console.log(
  JSON.stringify({
    shown: [m.fmtMoney(3894, cur), m.fmtMoney(-1234.5, cur), m.fmtMoney(57966, cur)].map(clean),
    parsed: ['1,200', '1.200', '12.50', '12,50', '0,125', '12 500', '1.234,56', '1,234.56'].map((x) => m.parseMoneyInput(x)),
    // правка: число → поле → то же число
    round: [1234.56, 57966, 1.23, 0.5].every((x) => m.parseMoneyInput(m.fmtInputNum(x)) === x),
    rate: m.parseRate(m.fmtInputNum(1.234)),
  }),
);
