// Суммы на разных языках: место валюты, знаки разрядов и разбор того, что человек вводит по-своему
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const file = fileURLToPath(new URL('./fixtures/moneyLang.ts', import.meta.url));

/** язык → валюта, как показано 3894 и −1234,5, и чем читаются «1,200» и «1.200» */
const CASES: Record<string, [string, string, string, number, number]> = {
  ru: ['KZT', '3 894 ₸', '−1 234,50 ₸', 1.2, 1.2],
  en: ['USD', '3 894 $', '−1 234.50 $', 1200, 1.2],
  ja: ['JPY', '¥3,894', '−¥1,235', 1200, 1.2],
  de: ['EUR', '3.894 €', '−1.234,50 €', 1.2, 1200],
  pt: ['BRL', 'R$ 3.894', '−R$ 1.234,50', 1.2, 1200],
  ko: ['KRW', '₩3,894', '−₩1,235', 1200, 1.2],
  hi: ['INR', '₹3,894', '−₹1,234.50', 1200, 1.2],
  ar: ['SAR', '3,894 ر.س', '−1,234.50 ر.س', 1200, 1.2],
};

/** месяц и год в заголовках */
const MONTH: Record<string, string> = { ru: 'Декабрь 2026', en: 'Декабрь 2026', ja: '2026年12月', ko: '2026년 12월', de: 'Dezember 2026', pt: 'Dezembro de 2026', ar: 'ديسمبر 2026' };

/** крупные суммы коротко, число со счётным словом, кавычки, время — 24 часа */
const TEXT: Record<string, [string, string, string, string, string]> = {
  ko: ['₩5.8만', '₩1,449만', '3дня', '“a”', '15:05'],
  ja: ['¥5.8万', '¥1,449万', '3дня', '「a」', '15:05'],
  hi: ['₹58 हज़ार', '₹1.4 क॰', '3 дня', '“a”', '15:05'],
  de: ['58 тыс. €', '14,5 млн €', '3 дня', '„a“', '15:05'],
};

test('суммы по правилам языка', async () => {
  await Promise.all(
    Object.entries(CASES).map(async ([lang, [cur, a, b, comma, dot]]) => {
      const r = JSON.parse((await run(process.execPath, [file, lang, cur])).stdout.trim().split('\n').pop()!);
      assert.deepEqual(r.shown.slice(0, 2), [a, b], lang);
      assert.deepEqual(r.parsed, [comma, dot, 12.5, 12.5, r.parsed[4], 12500, 1234.56, 1234.56], lang);
      assert.equal(r.round, true, `${lang}: число → поле → то же число`);
      assert.equal(r.rate, 1.234, `${lang}: курс не округляется до копеек`);
      if (MONTH[lang]) assert.equal(r.month, MONTH[lang], lang);
      if (TEXT[lang]) assert.deepEqual([...r.big, ...r.words, r.time], TEXT[lang], lang);
    }),
  );
});
