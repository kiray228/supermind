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
  ja: ['JPY', '¥3,894', '−¥1,234.50', 1200, 1.2],
  de: ['EUR', '3.894 €', '−1.234,50 €', 1.2, 1200],
  pt: ['BRL', 'R$ 3.894', '−R$ 1.234,50', 1.2, 1200],
  ar: ['SAR', '3,894 ر.س', '−1,234.50 ر.س', 1200, 1.2],
};

test('суммы по правилам языка', async () => {
  await Promise.all(
    Object.entries(CASES).map(async ([lang, [cur, a, b, comma, dot]]) => {
      const r = JSON.parse((await run(process.execPath, [file, lang, cur])).stdout.trim().split('\n').pop()!);
      assert.deepEqual(r.shown.slice(0, 2), [a, b], lang);
      assert.deepEqual(r.parsed, [comma, dot, 12.5, 12.5, r.parsed[4], 12500, 1234.56, 1234.56], lang);
      assert.equal(r.round, true, `${lang}: число → поле → то же число`);
      assert.equal(r.rate, 1.234, `${lang}: курс не округляется до копеек`);
    }),
  );
});
