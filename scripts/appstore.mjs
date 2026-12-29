// App Store Connect: версия, тексты и скриншоты на всех языках — через API, без браузера.
//
//   node scripts/appstore.mjs state                          — что сейчас в App Store (только чтение)
//   node scripts/appstore.mjs builds                         — последние сборки TestFlight и группы (только чтение)
//   node scripts/appstore.mjs check 1.63.0                   — тексты и файлы скриншотов на месте (без сети)
//   node scripts/appstore.mjs prepare 1.63.0                 — черновик версии, тексты на всех языках (без отправки)
//   node scripts/appstore.mjs shots 1.63.0 [de ja …]         — скриншоты (уже загруженные такие же пропускаются)
//   node scripts/appstore.mjs submit 1.63.0 <номер сборки>   — ждёт сборку, привязывает и ОТПРАВЛЯЕТ НА ПРОВЕРКУ
//
// «Что нового» на ru, en-US, es — из store/release-<1.63>.md, остальные языки — store/listings/<язык>.json.
// Скриншоты новых языков в репозитории не лежат (170 МБ): они в store/screenshots-1.60 основной папки проекта; из другой копии — SM_SHOTS=<эта папка>.
// Доступ — ~/.supermind/appstore.json: { "app", "keyId", "issuer", "keyFile" } (в репозитории ключей нет).
import { readFileSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createHash, createPrivateKey, sign } from 'node:crypto';
import { listing, problems, LOCALES } from './store-listings.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url)).replace(/\\/g, '/');
const SHOTS = process.env.SM_SHOTS ?? `${ROOT}store/screenshots-1.60`;
const SITE = 'https://supermind.kz';
const [cmd, VERSION, ...rest] = process.argv.slice(2);

/** Прежние языки: в тексте описания меняется только строка про языки интерфейса */
const OLD = {
  ru: { news: '## App Store — ru', shots: 'ru', from: 'Интерфейс на русском, английском и казахском.', to: 'Интерфейс на 20 языках: русский, казахский, английский и другие.' },
  'en-US': { news: '## App Store — en-US', shots: 'en', from: 'Interface in English, Russian and Kazakh.', to: 'Interface in 20 languages.' },
  'es-MX': { news: '## App Store — es-MX', shots: 'es', from: 'Interfaz en español, inglés, ruso y kazajo.', to: 'Interfaz en español y 19 idiomas más.' },
  'es-ES': { news: '## App Store — es-MX', shots: 'es', from: 'Interfaz en español, inglés, ruso y kazajo.', to: 'Interfaz en español y 19 idiomas más.' },
};
const NEW = Object.fromEntries(Object.entries(LOCALES).map(([lang, [ios]]) => [ios, lang]));
const DEV = { iphone: 'APP_IPHONE_67', ipad: 'APP_IPAD_PRO_3GEN_129' };
const shotsLang = (loc) => OLD[loc]?.shots ?? NEW[loc];
const files = (lang, dev) => readdirSync(`${SHOTS}/${lang}/${dev}`).filter((f) => f.endsWith('.jpg')).sort().map((f) => `${SHOTS}/${lang}/${dev}/${f}`);

function news(loc) {
  if (NEW[loc]) return listing('ios', NEW[loc]).news;
  const md = readFileSync(`${ROOT}store/release-${VERSION.replace(/\.0$/, '')}.md`, 'utf8').replace(/\r\n/g, '\n');
  const i = md.indexOf(OLD[loc].news);
  if (i < 0) throw new Error('нет раздела ' + OLD[loc].news);
  return /```\n([\s\S]*?)\n```/.exec(md.slice(i))[1].trim();
}

function check() {
  const bad = [...new Set(Object.values(NEW))].flatMap((l) => problems('ios', l));
  for (const loc of Object.keys(OLD)) {
    const n = news(loc);
    if (!n || [...n].length > 4000 || /android|google play/i.test(n)) bad.push(`«Что нового» ${loc}`);
  }
  for (const loc of [...Object.keys(OLD), ...Object.keys(NEW)]) for (const d of Object.keys(DEV)) {
    let n = 0;
    try { n = files(shotsLang(loc), d).length; } catch { /* папки нет */ }
    if (n !== 10) bad.push(`скриншоты ${shotsLang(loc)}/${d}: ${n} из 10`);
  }
  return [...new Set(bad)];
}

/* ---------- запросы ---------- */
let conf, key, tok, tokAt = 0;
function jwt() {
  if (!conf) {
    conf = JSON.parse(readFileSync(`${homedir()}/.supermind/appstore.json`, 'utf8'));
    key = createPrivateKey(readFileSync(conf.keyFile));
  }
  const now = Math.floor(Date.now() / 1000);
  if (tok && now - tokAt < 600) return tok;
  const b = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const head = `${b({ alg: 'ES256', kid: conf.keyId, typ: 'JWT' })}.${b({ iss: conf.issuer, iat: now, exp: now + 1100, aud: 'appstoreconnect-v1' })}`;
  tokAt = now;
  return (tok = `${head}.${sign('sha256', Buffer.from(head), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`);
}
const sleep = (ms) => new Promise((s) => setTimeout(s, ms));
async function api(method, path, body) {
  for (let i = 0; ; i++) {
    const token = jwt();
    const r = await fetch(`https://api.appstoreconnect.apple.com${path}`, {
      method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body),
    }).catch((e) => ({ ok: false, status: 0, text: async () => String(e) }));
    if ((r.status === 0 || r.status >= 500 || r.status === 429) && i < 4) { await sleep(3000 * (i + 1)); continue; }
    const txt = r.status === 204 ? '' : await r.text();
    if (!r.ok) throw Object.assign(new Error(`${method} ${path} → ${r.status} ${txt.slice(0, 1200)}`), { status: r.status });
    return txt ? JSON.parse(txt) : null;
  }
}
const rel = (type, id) => ({ data: { type, id } });
const version = async () => (await api('GET', `/v1/apps/${conf.app}/appStoreVersions?filter[platform]=IOS&filter[versionString]=${VERSION}`)).data[0];
const verLocs = async (id) => (await api('GET', `/v1/appStoreVersions/${id}/appStoreVersionLocalizations?limit=50`)).data;

/** Страница языка: есть — правка, нет — создание (Apple иногда заводит пару «имя / описание» сама, поэтому список читается заново) */
async function upsert(type, list, locale, attributes, parent) {
  const find = async () => (await list()).find((l) => l.attributes.locale === locale);
  let have = await find();
  if (!have) {
    try {
      await api('POST', `/v1/${type}`, { data: { type, attributes: { locale, ...attributes }, relationships: parent } });
      return 'создано';
    } catch (e) {
      if (e.status !== 409 || !(have = await find())) throw e;
    }
  }
  await api('PATCH', `/v1/${type}/${have.id}`, { data: { type, id: have.id, attributes } });
  return 'обновлено';
}

async function prepare() {
  let ver = await version();
  // черновик прошлой, не вышедшей версии: второй Apple завести не даёт — он становится этой версией
  const draft = ver ? null : (await api('GET', `/v1/apps/${conf.app}/appStoreVersions?filter[platform]=IOS&filter[appStoreState]=PREPARE_FOR_SUBMISSION`)).data[0];
  if (draft) {
    ver = (await api('PATCH', `/v1/appStoreVersions/${draft.id}`, { data: { type: 'appStoreVersions', id: draft.id, attributes: { versionString: VERSION } } })).data;
    console.log('черновик', draft.attributes.versionString, '→', VERSION);
  } else if (!ver) {
    ver = (await api('POST', '/v1/appStoreVersions', { data: { type: 'appStoreVersions',
      attributes: { platform: 'IOS', versionString: VERSION, releaseType: 'AFTER_APPROVAL', copyright: `${new Date().getFullYear()} JARVIS SOFT` },
      relationships: { app: rel('apps', conf.app) } } })).data;
    console.log('создан черновик версии', VERSION);
  } else console.log('версия', VERSION, ver.attributes.appStoreState);
  const infos = (await api('GET', `/v1/apps/${conf.app}/appInfos`)).data;
  const info = infos.find((i) => !/READY_FOR|REPLACED/.test(i.attributes.state ?? i.attributes.appStoreState));
  if (!info) throw new Error('нет редактируемой карточки приложения');
  const infoLocs = async () => (await api('GET', `/v1/appInfos/${info.id}/appInfoLocalizations?limit=50`)).data;

  const cur = await verLocs(ver.id);
  for (const [loc, o] of Object.entries(OLD)) {
    const l = cur.find((x) => x.attributes.locale === loc);
    if (!l) throw new Error('нет локализации ' + loc);
    const d = l.attributes.description;
    if (!d.includes(o.from) && !d.includes(o.to)) throw new Error(`${loc}: в описании нет строки «${o.from}»`);
    await api('PATCH', `/v1/appStoreVersionLocalizations/${l.id}`, { data: { type: 'appStoreVersionLocalizations', id: l.id, attributes: { whatsNew: news(loc), description: d.replace(o.from, o.to) } } });
    console.log(loc, 'обновлено');
  }
  for (const [loc, lang] of Object.entries(NEW)) {
    const t = listing('ios', lang);
    const a = await upsert('appInfoLocalizations', infoLocs, loc, { name: t.name, subtitle: t.subtitle, privacyPolicyUrl: `${SITE}/privacy.html` }, { appInfo: rel('appInfos', info.id) });
    const b = await upsert('appStoreVersionLocalizations', () => verLocs(ver.id), loc,
      { description: t.description, keywords: t.keywords, promotionalText: t.promo, whatsNew: t.news, supportUrl: `${SITE}/support.html`, marketingUrl: `${SITE}/${lang}/` },
      { appStoreVersion: rel('appStoreVersions', ver.id) });
    console.log(loc, 'название', a + ', описание', b);
  }
}

/* ---------- скриншоты ---------- */
const shotsOf = async (setId) => (await api('GET', `/v1/appScreenshotSets/${setId}/appScreenshots?limit=20`)).data;
async function upload(setId, file) {
  const buf = readFileSync(file);
  const name = file.split('/').pop();
  const res = (await api('POST', '/v1/appScreenshots', { data: { type: 'appScreenshots', attributes: { fileName: name, fileSize: buf.length }, relationships: { appScreenshotSet: rel('appScreenshotSets', setId) } } })).data;
  for (const op of res.attributes.uploadOperations) {
    const headers = Object.fromEntries((op.requestHeaders || []).map((h) => [h.name, h.value]));
    for (let i = 0; ; i++) {
      const r = await fetch(op.url, { method: op.method, headers, body: buf.subarray(op.offset, op.offset + op.length) }).catch((e) => ({ ok: false, status: String(e) }));
      if (r.ok) break;
      if (i >= 4) throw new Error(`загрузка ${name}: ${r.status}`);
      await sleep(3000 * (i + 1));
    }
  }
  await api('PATCH', `/v1/appScreenshots/${res.id}`, { data: { type: 'appScreenshots', id: res.id, attributes: { uploaded: true, sourceFileChecksum: md5(buf) } } });
  return res.id;
}
const md5 = (buf) => createHash('md5').update(buf).digest('hex');

async function shots(only) {
  const ver = await version();
  if (!ver) throw new Error('нет версии — сначала prepare');
  const locs = await verLocs(ver.id);
  for (const loc of [...Object.keys(OLD), ...Object.keys(NEW)]) {
    const lang = shotsLang(loc);
    if (only.length && !only.includes(lang)) continue;
    const L = locs.find((l) => l.attributes.locale === loc);
    if (!L) throw new Error('нет локализации ' + loc);
    const sets = (await api('GET', `/v1/appStoreVersionLocalizations/${L.id}/appScreenshotSets`)).data;
    for (const [dev, type] of Object.entries(DEV)) {
      const list = files(lang, dev);
      if (list.length !== 10) throw new Error(`${lang}/${dev}: ${list.length} файлов`);
      const set = sets.find((s) => s.attributes.screenshotDisplayType === type) ?? (await api('POST', '/v1/appScreenshotSets', { data: { type: 'appScreenshotSets', attributes: { screenshotDisplayType: type }, relationships: { appStoreVersionLocalization: rel('appStoreVersionLocalizations', L.id) } } })).data;
      const have = await shotsOf(set.id);
      const sums = list.map((f) => md5(readFileSync(f)));
      if (have.length === 10 && have.every((s, i) => s.attributes.sourceFileChecksum === sums[i] && s.attributes.assetDeliveryState?.state === 'COMPLETE')) { console.log(loc, dev, 'уже загружено'); continue; }
      for (const s of have) await api('DELETE', `/v1/appScreenshots/${s.id}`);
      const ids = [];
      for (const f of list) ids.push(await upload(set.id, f));
      for (let t = 0; ; t++) {
        const st = await Promise.all(ids.map(async (id) => (await api('GET', `/v1/appScreenshots/${id}`)).data.attributes.assetDeliveryState?.state));
        if (st.includes('FAILED')) throw new Error(`${loc} ${dev}: обработка не удалась`);
        if (st.every((s) => s === 'COMPLETE')) break;
        if (t > 90) throw new Error(`${loc} ${dev}: обработка слишком долго`);
        await sleep(5000);
      }
      await api('PATCH', `/v1/appScreenshotSets/${set.id}/relationships/appScreenshots`, { data: ids.map((id) => ({ type: 'appScreenshots', id })) });
      console.log(loc, dev, 'загружено 10', `(${lang})`);
    }
  }
}

async function submit(min) {
  if (!min) throw new Error('нужен номер сборки: submit 1.63.0 1075');
  const ver = await version();
  if (!ver) throw new Error('нет версии');
  let build;
  for (let t = 0; t < 120 && !build; t++) {
    const bs = (await api('GET', `/v1/builds?filter[app]=${conf.app}&filter[preReleaseVersion.version]=${VERSION}&sort=-uploadedDate&limit=5`)).data;
    const fresh = bs.filter((b) => Number(b.attributes.version) >= min);
    if (fresh.some((b) => ['FAILED', 'INVALID'].includes(b.attributes.processingState))) throw new Error('сборка не прошла обработку');
    build = fresh.find((b) => b.attributes.processingState === 'VALID');
    if (!build) { if (t % 5 === 0) console.log(new Date().toISOString().slice(11, 19), 'жду сборку ≥', min); await sleep(60000); }
  }
  if (!build) throw new Error('сборки нет за 2 часа');
  if (build.attributes.usesNonExemptEncryption == null) await api('PATCH', `/v1/builds/${build.id}`, { data: { type: 'builds', id: build.id, attributes: { usesNonExemptEncryption: false } } });
  await api('PATCH', `/v1/appStoreVersions/${ver.id}/relationships/build`, rel('builds', build.id));
  console.log('сборка', build.attributes.version, 'привязана');
  let sub = (await api('GET', `/v1/reviewSubmissions?filter[app]=${conf.app}&filter[platform]=IOS&filter[state]=READY_FOR_REVIEW&limit=5`)).data[0];
  sub ??= (await api('POST', '/v1/reviewSubmissions', { data: { type: 'reviewSubmissions', attributes: { platform: 'IOS' }, relationships: { app: rel('apps', conf.app) } } })).data;
  if (!(await api('GET', `/v1/reviewSubmissions/${sub.id}/items`)).data.length) {
    await api('POST', '/v1/reviewSubmissionItems', { data: { type: 'reviewSubmissionItems', relationships: { reviewSubmission: rel('reviewSubmissions', sub.id), appStoreVersion: rel('appStoreVersions', ver.id) } } });
  }
  await api('PATCH', `/v1/reviewSubmissions/${sub.id}`, { data: { type: 'reviewSubmissions', id: sub.id, attributes: { submitted: true } } });
  await sleep(5000);
  console.log('отправлено →', (await version()).attributes.appStoreState);
}

async function state() {
  const app = (await api('GET', `/v1/apps/${conf.app}`)).data.attributes;
  console.log(app.name, '· основной язык', app.primaryLocale);
  const vers = (await api('GET', `/v1/apps/${conf.app}/appStoreVersions?limit=3`)).data;
  for (const v of vers) console.log(v.attributes.versionString, v.attributes.appStoreState);
  for (const l of await verLocs(vers[0].id)) {
    const sets = (await api('GET', `/v1/appStoreVersionLocalizations/${l.id}/appScreenshotSets`)).data;
    const n = await Promise.all(sets.map(async (s) => `${s.attributes.screenshotDisplayType} ${(await shotsOf(s.id)).length}`));
    console.log('  ', l.attributes.locale, '· описание', l.attributes.description?.length ?? 0, '· «Что нового»', l.attributes.whatsNew?.length ?? 0, '·', n.join(', ') || 'без скриншотов');
  }
  const av = (await api('GET', `/v2/appAvailabilities/${conf.app}/territoryAvailabilities?limit=200`)).data;
  const by = {};
  for (const t of av) { const k = (t.attributes.contentStatuses || []).join('+'); by[k] = (by[k] ?? 0) + 1; }
  console.log('страны:', Object.entries(by).map(([k, n]) => `${k} ${n}`).join(', '));
}

async function builds() {
  const r = await api('GET', `/v1/builds?filter[app]=${conf.app}&sort=-uploadedDate&limit=4&include=preReleaseVersion,buildBetaDetail`);
  const inc = (x, name) => r.included?.find((i) => i.type === x.relationships[name]?.data?.type && i.id === x.relationships[name]?.data?.id)?.attributes;
  for (const b of r.data) console.log(inc(b, 'preReleaseVersion')?.version, `(${b.attributes.version})`, b.attributes.uploadedDate, b.attributes.processingState, '· тест внутри:', inc(b, 'buildBetaDetail')?.internalBuildState);
  for (const g of (await api('GET', `/v1/apps/${conf.app}/betaGroups?limit=20`)).data) console.log('группа', g.attributes.name, g.attributes.isInternalGroup ? 'внутренняя' : 'внешняя', g.attributes.hasAccessToAllBuilds ? '· все сборки сразу' : '');
}

if (['prepare', 'shots', 'submit', 'state', 'builds'].includes(cmd)) jwt();
if (!['state', 'builds'].includes(cmd) && !/^\d+\.\d+\.\d+$/.test(VERSION ?? '')) { console.log('node scripts/appstore.mjs state | builds | check|prepare|shots|submit <версия, например 1.63.0>'); process.exit(1); }
if (cmd === 'state') await state();
else if (cmd === 'builds') await builds();
else {
  const bad = check();
  if (bad.length) { console.log(bad.join('\n')); process.exit(1); }
  if (cmd === 'check') console.log('в порядке: тексты и скриншоты', Object.keys(OLD).length + Object.keys(NEW).length, 'страниц');
  else if (cmd === 'prepare') await prepare();
  else if (cmd === 'shots') await shots(rest);
  else if (cmd === 'submit') await submit(Number(rest[0]));
}
