// Подписи телефонов на 16 языках: таблицы полные, собранные файлы не отстали (node scripts/native-lang.mjs)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const { MORE_CODES } = await import('../src/i18n/more.ts');
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const dict = (c: string) => JSON.parse(read(`android/app/src/main/assets/lang/${c}.json`)) as Record<string, string>;

test('таблицы: одни и те же строки, вставки и числа на месте', () => {
  const keys = Object.keys(dict('de'));
  assert.ok(keys.length > 200);
  for (const c of MORE_CODES) {
    const d = dict(c);
    assert.deepEqual(Object.keys(d), keys, c);
    for (const [en, tr] of Object.entries(d)) {
      assert.ok(tr.trim(), `${c}: пусто — ${en}`);
      const slots = (s: string) => (s.match(/#|\{[a-z]\}|\$\{\w+\}/g) ?? []).sort().join();
      assert.equal(slots(tr), slots(en), `${c}: ${en}`);
    }
  }
});

test('iPhone и Android знают все языки приложения', () => {
  const java = read('android/app/src/main/java/app/twomind/mindmap/LangMore.java');
  const swift = read('ios/App/Shared/LangMore.swift');
  const table = read('ios/App/Shared/LangMoreTable.swift');
  const plist = read('ios/App/App/Info.plist');
  for (const c of MORE_CODES) {
    assert.ok(java.includes(`m.put("${c}", `), `LangMore.java: ${c}`);
    assert.ok(swift.includes(`"${c}": "`), `LangMore.swift: ${c}`);
    const folder = c === 'zh' ? 'zh-Hans' : c === 'pt' ? 'pt-BR' : c;
    assert.ok(plist.includes(`<string>${folder}</string>`), `Info.plist: ${folder}`);
    for (const f of ['InfoPlist', 'Localizable', 'AppShortcuts']) assert.ok(existsSync(new URL(`../ios/App/App/${folder}.lproj/${f}.strings`, import.meta.url)), `${folder}/${f}`);
    const json = table.match(new RegExp(`"${c}": #"""\\n\\s*(.*)\\n`))![1];
    const want = Object.fromEntries(Object.entries(dict(c)).filter(([k]) => !k.includes('${')));
    assert.deepEqual(JSON.parse(json), want, `LangMoreTable.swift отстал: ${c} — node scripts/native-lang.mjs`);
  }
});
