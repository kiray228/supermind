/** Обновление без переустановки: сравнение версий, релиз GitHub для Android, version.json сайта */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import './tsResolve.ts';

const { newer, apkUpdate, webUpdate, shouldPrompt, parseLater, restoreFound, promptBlocked, updateKey, PROMPT_EVERY } = await import('../src/ui/updateCheck.ts');

const apk = (tag: string, extra: object = {}) => ({
  tag_name: tag,
  assets: [
    { name: 'SuperMind-Setup.exe', browser_download_url: `https://github.com/kiray228/supermind/releases/download/${tag}/SuperMind-Setup.exe` },
    { name: 'SuperMind.apk', browser_download_url: `https://github.com/kiray228/supermind/releases/download/${tag}/SuperMind.apk` },
  ],
  ...extra,
});

describe('сравнение версий', () => {
  test('по числам, а не по строкам', () => {
    assert.ok(newer('1.50', '1.49'));
    assert.ok(newer('1.100', '1.99'));
    assert.ok(newer('2.0', '1.99'));
    assert.ok(newer('1.50.1', '1.50'));
    assert.ok(newer('1.50', '1.49.0'));
  });
  test('та же или старее — не новее', () => {
    assert.ok(!newer('1.49', '1.49.0'));
    assert.ok(!newer('1.49.0', '1.49'));
    assert.ok(!newer('1.48', '1.49'));
  });
});

describe('Android: релиз на GitHub', () => {
  test('новее — ссылка на APK этого релиза', () => {
    const u = apkUpdate(apk('v1.50'), '1.49.0');
    assert.deepEqual(u, { kind: 'apk', version: '1.50', url: 'https://github.com/kiray228/supermind/releases/download/v1.50/SuperMind.apk' });
  });
  test('та же версия или старее — ничего', () => {
    assert.equal(apkUpdate(apk('v1.49'), '1.49.0'), null);
    assert.equal(apkUpdate(apk('v1.48'), '1.49.0'), null);
  });
  test('APK ещё не загружен (релиз только создан) — ничего', () => {
    assert.equal(apkUpdate({ tag_name: 'v1.50', assets: [] }, '1.49.0'), null);
  });
  test('постоянный релиз «windows», черновик и пре-релиз — ничего', () => {
    assert.equal(apkUpdate(apk('windows'), '1.49.0'), null);
    assert.equal(apkUpdate(apk('v1.50', { draft: true }), '1.49.0'), null);
    assert.equal(apkUpdate(apk('v1.50', { prerelease: true }), '1.49.0'), null);
  });
  test('ссылка не https — ничего', () => {
    assert.equal(apkUpdate({ tag_name: 'v1.50', assets: [{ name: 'a.apk', browser_download_url: 'http://x/a.apk' }] }, '1.49.0'), null);
  });
});

describe('сайт: version.json', () => {
  test('другая сборка — обновление', () => {
    assert.deepEqual(webUpdate({ version: '1.50.0', build: 'b2' }, 'b1', '1.49.0'), { kind: 'reload', version: '1.50' });
    // пересборка без смены номера версии
    assert.deepEqual(webUpdate({ version: '1.49.0', build: 'b2' }, 'b1', '1.49.0'), { kind: 'reload', version: '1.49' });
  });
  test('та же сборка или откат на старую версию — ничего', () => {
    assert.equal(webUpdate({ version: '1.49.0', build: 'b1' }, 'b1', '1.49.0'), null);
    assert.equal(webUpdate({ version: '1.48.0', build: 'b0' }, 'b1', '1.49.0'), null);
    assert.equal(webUpdate({}, 'b1', '1.49.0'), null);
  });
});

describe('найденное в прошлый раз', () => {
  test('Google Play без номера версии — верно, пока приложение не обновилось', () => {
    const raw = JSON.stringify({ kind: 'store', version: '', from: '1.55' });
    assert.deepEqual(restoreFound(raw, 'store', '1.55'), { kind: 'store', version: '' });
    assert.equal(restoreFound(raw, 'store', '1.56'), null);
  });
  test('с номером — пока он новее; APK — только со ссылкой; испорченное — ничего', () => {
    const apk = { kind: 'apk', version: '1.56', url: 'https://x/a.apk' };
    assert.deepEqual(restoreFound(JSON.stringify(apk), 'apk', '1.55'), apk);
    assert.equal(restoreFound(JSON.stringify(apk), 'apk', '1.56'), null);
    assert.equal(restoreFound(JSON.stringify({ ...apk, url: undefined }), 'apk', '1.55'), null);
    assert.equal(restoreFound(JSON.stringify(apk), 'store', '1.55'), null);
    assert.equal(restoreFound('мусор', 'apk', '1.55'), null);
    assert.equal(restoreFound(null, 'store', '1.55'), null);
  });
});

describe('когда показывать окно «Доступно обновление»', () => {
  const u = { kind: 'apk' as const, version: '1.56' };
  const now = 1_000_000_000_000;
  test('раньше не откладывали — показать', () => {
    assert.ok(shouldPrompt(u, null, now));
  });
  test('«Позже» только что — не показывать; через 4 часа — снова', () => {
    const later = { v: '1.56', at: now };
    assert.ok(!shouldPrompt(u, later, now + 60_000));
    assert.ok(!shouldPrompt(u, later, now + PROMPT_EVERY - 1));
    assert.ok(shouldPrompt(u, later, now + PROMPT_EVERY));
  });
  test('вышла ещё более новая версия — показать сразу, отсрочка была про прошлую', () => {
    assert.ok(shouldPrompt({ kind: 'apk', version: '1.57' }, { v: '1.56', at: now }, now + 1000));
  });
  test('часы переведены назад — окно не пропадает навсегда', () => {
    assert.ok(shouldPrompt(u, { v: '1.56', at: now + 10 * PROMPT_EVERY }, now));
  });
  test('сайт без номера версии — ключ по виду обновления', () => {
    const w = { kind: 'reload' as const, version: '' };
    assert.equal(updateKey(w), 'reload');
    assert.ok(!shouldPrompt(w, { v: 'reload', at: now }, now + 1000));
  });
  test('сохранённая отметка: испорченная — как будто её нет', () => {
    assert.deepEqual(parseLater('{"v":"1.56","at":5}'), { v: '1.56', at: 5 });
    assert.equal(parseLater('мусор'), null);
    assert.equal(parseLater(null), null);
    assert.equal(parseLater('{"v":1,"at":"x"}'), null);
  });
  test('старая отметка «больше не напоминать» не прячет окно (читается только sm-update-later)', () => {
    const src = readFileSync('src/ui/appUpdate.ts', 'utf8');
    assert.doesNotMatch(src, /getItem\(DISMISS|lsGet\(DISMISS/);
    assert.match(src, /removeItem\(OLD_DISMISS_KEY\)/);
  });
  test('окно не считает помехой само себя (иначе мигало бы), а проверка освобождается и после раннего выхода', () => {
    const dlg = readFileSync('src/ui/UpdateDialog.tsx', 'utf8');
    assert.match(dlg, /!el\.closest\('\.upd-backdrop, \.qa-hidden, \.is-leaving'\)/);
    // окно — общий Sheet: его слой сам с классом modal-backdrop, upd-backdrop добавляется через rootClassName
    assert.match(dlg, /rootClassName="upd-backdrop"/);
    assert.match(readFileSync('src/ui/appUpdate.ts', 'utf8'), /\.finally\(\(\) => \{[^}]*running = null;/);
  });
  test('поверх чего не показывать', () => {
    const free = { overlay: false, editor: false, focus: false, voice: false, hidden: false };
    assert.ok(!promptBlocked(free));
    for (const k of Object.keys(free)) assert.ok(promptBlocked({ ...free, [k]: true }), k);
  });
});

describe('сборка', () => {
  const vite = readFileSync('vite.config.ts', 'utf8');
  test('version.json выпускается и мимо офлайн-кэша', () => {
    assert.match(vite, /fileName: 'version\.json'/);
    assert.match(vite, /endsWith\('\/version\.json'\)\) return;/);
  });
  test('программа для Windows обновляется с подписанного latest.json', () => {
    const conf = JSON.parse(readFileSync('desktop/src-tauri/tauri.conf.json', 'utf8'));
    assert.equal(conf.bundle.createUpdaterArtifacts, true);
    assert.ok(conf.plugins.updater.pubkey.length > 40);
    assert.deepEqual(conf.plugins.updater.endpoints, ['https://github.com/kiray228/supermind/releases/download/windows/latest.json']);
    const ci = readFileSync('.github/workflows/desktop.yml', 'utf8');
    assert.match(ci, /TAURI_SIGNING_PRIVATE_KEY: \$\{\{ secrets\.TAURI_SIGNING_PRIVATE_KEY \}\}/);
    assert.match(ci, /gh release upload windows latest\.json/);
  });
});
