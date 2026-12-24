/**
 * Подписи телефонов (виджеты, ярлыки, Siri, разрешения) на 16 языках из одного источника:
 *   android/app/src/main/assets/lang/<код>.json — «английская строка → перевод» («#» — число, «{x}» — вставка).
 * Собирает: Android values-<язык>/widget.xml, iOS <язык>.lproj/*.strings и Shared/LangMoreTable.swift.
 * Запуск после правки переводов или английских строк: node scripts/native-lang.mjs
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const p = (...x) => join(ROOT, ...x);
const read = (f) => readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
const write = (f, s) => writeFileSync(f, s);

/** Папки ресурсов Android (индонезийский — старый код in) и языков iOS */
const ANDROID = { id: 'in' };
const IOS = { zh: 'zh-Hans', pt: 'pt-BR' };
/** Примеры сумм в превью виджета «Финансы»: рядом с «Этот месяц: …» и «осталось …» из таблицы */
const TODAY_SUM = { zh: '¥128', ja: '¥4,500', ko: '45,000원', de: '45 €', fr: '45 €', pt: 'R$ 45', it: '45 €', tr: '420 ₺', ar: '165 ر.س', hi: '₹450', id: 'Rp85 rb', vi: '185.000 ₫', th: '฿450', pl: '145 zł', uk: '450 ₴', nl: '€ 45' };

const LANG_DIR = p('android/app/src/main/assets/lang');
const codes = readdirSync(LANG_DIR).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5));
const missing = new Set();

const unxml = (s) => s.replace(/\\n/g, '\n').replace(/\\(['"@?])/g, '$1').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const xml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/(['"])/g, '\\$1').replace(/\n/g, '\\n');
const strEsc = (s) => s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');

const table = {};
for (const code of codes) {
  const dict = JSON.parse(read(join(LANG_DIR, `${code}.json`)));
  const tr = (en) => {
    if (dict[en] !== undefined) return dict[en];
    missing.add(en);
    return en;
  };
  // Android: подписи виджетов в меню системы и ярлыки значка
  const res = p('android/app/src/main/res', `values-${ANDROID[code] ?? code}`);
  mkdirSync(res, { recursive: true });
  const out = read(p('android/app/src/main/res/values/widget.xml'))
    .replace(/<!--[\s\S]*?-->\n/, '<!-- Собрано scripts/native-lang.mjs из assets/lang; английские — values/widget.xml -->\n')
    .replace(/(<string name="(\w+)">)([\s\S]*?)(<\/string>)/g, (_m, a, name, v, z) => a + xml(name === 'pv_fin_today' ? TODAY_SUM[code] : tr(unxml(v))) + z);
  write(join(res, 'widget.xml'), out);

  // iOS: разрешения, быстрые действия, Siri
  const lproj = p('ios/App/App', `${IOS[code] ?? code}.lproj`);
  mkdirSync(lproj, { recursive: true });
  for (const f of ['InfoPlist.strings', 'Localizable.strings', 'AppShortcuts.strings']) {
    const s = read(p('ios/App/App/en.lproj', f))
      .replace(/^\/\*[\s\S]*?\*\//, '/* Собрано scripts/native-lang.mjs из android/app/src/main/assets/lang */')
      .replace(/^("(?:[^"\\]|\\.)*") *= *"((?:[^"\\]|\\.)*)";/gm, (_m, k, v) => `${k} = "${strEsc(tr(v.replace(/\\"/g, '"')))}";`);
    write(join(lproj, f), s);
  }
  // в таблицу Swift — без фраз Siri: их читает система
  table[code] = Object.fromEntries(Object.entries(dict).filter(([k]) => !k.includes('${')));
}
write(
  p('ios/App/Shared/LangMoreTable.swift'),
  `// Собрано scripts/native-lang.mjs из android/app/src/main/assets/lang — правьте там\n/// код языка → JSON «английская подпись → перевод» (читает LangMore)\nlet langMoreTable: [String: String] = [\n${codes.map((c) => `    "${c}": #"""\n    ${JSON.stringify(table[c])}\n    """#,`).join('\n')}\n]\n`,
);
if (missing.size) console.warn('Нет перевода:\n' + [...missing].map((x) => '  ' + JSON.stringify(x)).join('\n'));
console.log(`Готово: ${codes.length} языков`);
