/**
 * Скриншоты SuperMind для App Store, Google Play и сайта (без рамок и подписей — их добавляет frame.mjs).
 *
 * 1. Запустить dev-сервер в режиме самопроверки (без входа): конфигурация «shots-160» в .claude/launch.json
 *    (npm run dev -- --port 5217 с VITE_SELFTEST=1).
 * 2. node scripts/store-shots/shots.mjs <out-dir> [ru,en,kk,es,zh,ja,…] [iphone,ipad,android] [сцены через запятую]
 *
 * Каждый язык и устройство — чистый профиль Chrome: язык интерфейса, часы (сегодня 09:41), демо-данные (seed.ts),
 * затем сцены. Файлы: <out>/<lang>/<device>/<NN>-<scene>.png.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { launch } from './cdp.mjs';
import { ORDER } from './captions.mjs';

const BASE = process.env.SHOTS_URL ?? 'http://127.0.0.1:5217/';
const [outDir = 'shots-out', langsArg = 'ru,en,kk', devicesArg = 'iphone,ipad,android', scenesArg = ''] = process.argv.slice(2);

export const DEVICES = {
  // iPhone 6.9" (16 Pro Max): 440×956 pt @3x = 1320×2868
  iphone: { width: 440, height: 956, scale: 3, mobile: true, ua: 'iphone', safe: { top: 62, bottom: 34 } },
  // iPad Pro 13": 1032×1376 pt @2x = 2064×2752
  ipad: { width: 1032, height: 1376, scale: 2, mobile: true, ua: 'ipad', safe: { top: 24, bottom: 20 }, pinch: 1 },
  // Android: 440×880 dp @2,45 = 1080×2160 (Play: стороны не больше 1:2)
  android: { width: 440, height: 880, scale: 1080 / 440, mobile: true, ua: 'android', safe: { top: 30, bottom: 20 }, pinch: 1, noSoundPanel: true },
};

const UA = {
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1',
  ipad: 'Mozilla/5.0 (iPad; CPU OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1',
  android: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
};

// часы страницы: сегодня 09:41 (время идёт дальше) — у всех снимков одинаковый «сейчас»
const CLOCK = (() => {
  const d = new Date();
  d.setHours(9, 41, 0, 0);
  return d.getTime();
})();

const PRELUDE = (lang) => `
(() => {
  const OFFSET = ${CLOCK} - Date.now();
  const RealDate = Date;
  const now = () => RealDate.now() + OFFSET;
  const P = new Proxy(RealDate, {
    construct(t, args) { return args.length ? new t(...args) : new t(now()); },
    apply() { return new RealDate(now()).toString(); },
    get(t, p) { return p === 'now' ? now : Reflect.get(t, p); },
  });
  globalThis.Date = P;
  try {
    localStorage.setItem('sm-lang', '${lang}');
    localStorage.setItem('sm-local-only', '1');
    if (!localStorage.getItem('sm-onboarded')) {
      localStorage.setItem('sm-onboarded', String(now() - 40 * 86400000));
      localStorage.setItem('sm-whatsnew', '99.0.0');
      localStorage.setItem('sm-firststeps-hidden', '1');
      localStorage.setItem('sm-theme', 'light');
      localStorage.setItem('sm-view', 'today');
      localStorage.setItem('sm-swipe-hint', '1');
      localStorage.setItem('sm-nav-hints', 'voice,home');
    }
  } catch {}
})();
`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const M = (p) => `await import('/src/${p}')`;

/** Сцены: код в странице (готовит экран) и пауза до снимка */
// Сцены берут модули приложения через import('/src/…'): правка исходников на работающем dev-сервере подменяет их копией,
// и заметка или фокус не откроются. Снимать — на только что запущенном сервере, а править — в другой копии репозитория.
const SCENES = {
  map: {
    run: `const { openDoc } = ${M('actions.ts')}; const demo = JSON.parse(localStorage.getItem('sm-demo')); await openDoc(demo.mapId);
      await new Promise(r => setTimeout(r, 1500)); document.querySelector('.inspector-head button.icon-btn')?.click();
      await new Promise(r => setTimeout(r, 900));
      // на телефоне карта крупнее, если её не вписывать с полями; но ветки не должны уйти под верхнюю и нижнюю панели
      const box = document.querySelector('.ed-stage [data-export-root]')?.getBoundingClientRect();
      if (!(WIDE && box && box.top > 118 && box.bottom < innerHeight - 105)) [...document.querySelectorAll('button')].find((b) => b.title.startsWith(FIT) || b.textContent.trim() === FIT)?.click();`,
    pinch: true,
    wait: 2500,
  },
  // телефон: «Сегодня» прокручен вниз — видны «Сейчас», неделя, привычки и деньги. Карточка «Год назад» закрыта:
  // с 1.62 блок денег вырос, и вместе с ней «Сейчас» не помещается. На низком экране «Сейчас» — сразу под шапкой
  today: {
    run: `const { useApp } = ${M('store/appStore.ts')}; useApp.getState().go('today'); await new Promise(r => setTimeout(r, 1500));
      if (innerWidth < 700) for (let i = 0; i < 12; i++) { const x = document.querySelector('.jr-otd-x'); if (x) { x.click(); break; } await new Promise(r => setTimeout(r, 250)); }
      if (innerWidth < 700) for (let i = 0; i < 6; i++) {
        for (const el of document.querySelectorAll('*')) { const st = getComputedStyle(el); if (/(auto|scroll)/.test(st.overflowY) && el.scrollHeight > el.clientHeight + 20) el.scrollTop = el.scrollHeight; }
        await new Promise(r => setTimeout(r, 400));
      }
      const now = innerWidth < 700 && document.querySelector('.td-now');
      if (now) {
        const gap = now.getBoundingClientRect().top - document.querySelector('.page-header').getBoundingClientRect().bottom - 12;
        let sc = now.parentElement; while (sc && !(/(auto|scroll)/.test(getComputedStyle(sc).overflowY) && sc.scrollHeight > sc.clientHeight)) sc = sc.parentElement;
        if (sc && gap < 0) sc.scrollTop += gap;
      }`,
    wait: 2000,
  },
  tasks: {
    ls: { 'sm-tasks-sel': JSON.stringify({ k: 'smart', id: 'today' }), 'sm-tasks-mode': JSON.stringify('list') },
    run: `const { useApp } = ${M('store/appStore.ts')}; useApp.getState().go('tasks');`,
    wait: 2000,
  },
  matrix: {
    ls: { 'sm-tasks-sel': JSON.stringify({ k: 'matrix' }) },
    run: `const { useApp } = ${M('store/appStore.ts')}; useApp.getState().go('tasks');`,
    wait: 2000,
  },
  // 1.60: утренний ритуал «Спланировать день» — шаг «План на сегодня» с загрузкой дня
  ritual: {
    run: `const { useApp } = ${M('store/appStore.ts')}; useApp.getState().go('today'); await new Promise(r => setTimeout(r, 1500));
      const { requestRitual } = ${M('ritual/open.ts')}; requestRitual('am');`,
    wait: 2500,
  },
  // 1.60: группа «Бросаю» в кадре — список прокручен так, что она над нижней панелью
  habits: {
    run: `const { useApp } = ${M('store/appStore.ts')}; useApp.getState().go('habits'); await new Promise(r => setTimeout(r, 1500));
      for (let i = 0; i < 20 && !document.querySelector('.hq-group'); i++) await new Promise(r => setTimeout(r, 300));
      const g = document.querySelector('.hq-group');
      if (g) {
        let sc = g.parentElement; while (sc && !(/(auto|scroll)/.test(getComputedStyle(sc).overflowY) && sc.scrollHeight > sc.clientHeight)) sc = sc.parentElement;
        const over = g.getBoundingClientRect().bottom - (innerHeight - (innerWidth < 700 ? 118 : 40));
        if (sc && over > 0) sc.scrollTop += over;
        // телефон: заголовок части дня, наполовину ушедший под шапку, прячем целиком
        await new Promise(r => setTimeout(r, 400));
        const top = document.querySelector('.page-header').getBoundingClientRect().bottom;
        const cut = innerWidth < 700 && [...document.querySelectorAll('.hp-group-head')].map((h) => h.getBoundingClientRect()).find((r) => r.top < top && r.bottom > top);
        if (sc && cut) sc.scrollTop += cut.bottom - top + 2;
      }`,
    wait: 2000,
  },
  // 1.64, только для сайта: месяц календаря со сменами «день, ночь, 48 ч отдыха»
  shifts: {
    run: `const { t } = ${M('i18n/index.ts')}; const S = ${M('shifts/store.ts')}; const T = ${M('tasks/store.ts')}; const { todayYmd, addDaysYmd } = ${M('utils/mapTasks.ts')};
      const { openCalendarAt } = ${M('views/Calendar.tsx')}; const today = todayYmd(); await T.ensureTasks();
      S.putPlan({ id: 'p1', name: t('Работа'), color: '#3b82f6', cycle: ['d', 'n', 'o', 'o'], start: addDaysYmd(today, -40), hours: {}, remind: [60], createdAt: 1, updatedAt: 1 });
      openCalendarAt(today, 'month');`,
    wait: 2500,
  },
  // 1.64, только для сайта: «Семейный» бюджет с выдуманными людьми. Общее лежит только в памяти, сервер не спрашивается
  family: {
    run: `const { useApp } = ${M('store/appStore.ts')}; const F = ${M('finance/ui/state.ts')}; const G = ${M('together/sync.ts')}; const FS = ${M('finance/store.ts')}; const { todayYmd } = ${M('utils/mapTasks.ts')};
      useApp.getState().go('finance'); await new Promise(r => setTimeout(r, 1800));
      const L = localStorage.getItem('sm-lang');
      const X = ({
        ru: ['Наша семья', 'Марат', 'Аня', ['Магнум', 'Кроссовки сыну', 'Интернет', 'Такси', 'Рынок', 'Аптека']],
        en: ['Our family', 'Tom', 'Kate', ['Supermarket', 'Kids’ sneakers', 'Internet', 'Taxi', 'Farmers market', 'Pharmacy']],
        kk: ['Біздің отбасы', 'Марат', 'Аружан', ['Магнум', 'Балаға кроссовка', 'Интернет', 'Такси', 'Базар', 'Дәріхана']],
        es: ['Nuestra familia', 'Diego', 'Ana', ['Supermercado', 'Tenis para el niño', 'Internet', 'Taxi', 'Mercado', 'Farmacia']],
      })[L];
      const cur = FS.useFinance.getState().data.prefs.mainCurrency; const k = ({ KZT: 100, USD: 0.8, MXN: 8 })[cur] ?? 1; const n = (v) => Math.round(v * k);
      const month = todayYmd().slice(0, 7); const cats = FS.useFinance.getState().data.categories; const cat = (id) => { const c = cats.find((x) => x.id === id); return c ? { id: c.id, name: c.name, emoji: c.emoji, color: c.color } : undefined; };
      const tx = [[210, 'c-food', 0, 'me', 27], [120, 'c-kids', 1, 'p2', 26], [60, 'c-mobile', 2, 'me', 24], [25, 'c-transport', 3, 'p2', 23], [145, 'c-food', 4, 'p2', 21], [48, 'c-health', 5, 'me', 19], [265, 'c-food', 0, 'p2', 14], [230, 'c-food', 0, 'me', 7]];
      const items = { '@meta': { seq: 1, at: 1, v: { name: X[0], currency: cur } }, 'lim:total': { seq: 2, at: 1, v: { limit: n(1600) } }, 'lim:c-food': { seq: 3, at: 1, v: { limit: n(1000), cat: cat('c-food') } } };
      tx.forEach(([v, c, note, who, d], i) => { items['tx:' + i] = { seq: 10 + i, at: i, author: who, v: { amount: n(v), currency: cur, sum: n(v), in: cur, date: month + '-' + String(d).padStart(2, '0'), note: X[3][note], cat: cat(c), at: i } }; });
      G.useTogether.setState({ me: 'me', ready: true, spaces: { b1: { id: 'b1', kind: 'budget', owner: true, seq: 30, people: [{ id: 'me', name: X[2], owner: true }, { id: 'p2', name: X[1] }], items } } });
      F.useFinUi.setState({ tab: 'budget', family: 'b1' });`,
    wait: 2000,
  },
  focusplain: {
    run: `const f = ${M('tasks/focusTimer.ts')}; const demo = JSON.parse(localStorage.getItem('sm-demo')); f.setTask(demo.deckId); f.setNoise('rain'); f.stop?.(); const { useApp } = ${M('store/appStore.ts')}; useApp.getState().go('focus');
      await new Promise(r => setTimeout(r, 1200)); document.querySelector('.fx-noise')?.scrollIntoView({ block: 'center' });`,
    wait: 2000,
  },
  focus: {
    sound: true,
    run: `const f = ${M('tasks/focusTimer.ts')}; const demo = JSON.parse(localStorage.getItem('sm-demo')); f.setTask(demo.deckId); f.setNoise('rain'); const { useApp } = ${M('store/appStore.ts')}; useApp.getState().go('focus'); await new Promise(r => setTimeout(r, 800)); f.start();
      // сессия идёт уже 11 минут: планета успела вырасти
      const s = f.useFocus.getState(); const d = 11 * 60000 + 23000;
      f.useFocus.setState({ endAt: s.endAt - d, sessionStart: s.sessionStart - d, startedAt: s.startedAt != null ? s.startedAt - d : s.startedAt });
      if (SOUND) for (let i = 0; i < 40; i++) {
        await new Promise(r => setTimeout(r, 250));
        const btn = document.querySelector('.foz-icon[aria-expanded]');
        if (btn?.getAttribute('aria-expanded') === 'true') break;
        btn?.click();
      }`,
    wait: 3000,
  },
  finance: { run: `const { useApp } = ${M('store/appStore.ts')}; useApp.getState().go('finance');`, wait: 2500 },
  notes: {
    run: `const { useApp } = ${M('store/appStore.ts')}; useApp.getState().go('notes'); await new Promise(r => setTimeout(r, 800)); const { openNote } = ${M('notes/store.ts')}; const demo = JSON.parse(localStorage.getItem('sm-demo')); await openNote(demo.noteId);`,
    wait: 2000,
  },
  calendar: {
    ls: { 'sm-cal-view': '3day' },
    // на iPad неделя помещается целиком
    lsFor: { ipad: { 'sm-cal-view': 'week' } },
    run: `const { useApp } = ${M('store/appStore.ts')}; useApp.getState().go('calendar');`,
    wait: 2500,
  },
  more: { run: `const { useApp } = ${M('store/appStore.ts')}; useApp.getState().go('more');`, wait: 1500 },
  home: { run: `const { useApp } = ${M('store/appStore.ts')}; useApp.getState().go('home');`, wait: 1500 },
};

/** кнопка «Вписать» карты: у языков из src/i18n/lang — перевод из словаря */
const FIT = { ru: 'Вписать', en: 'Fit', kk: 'Сыйғызу', es: 'Ajustar' };
const more = (lang) => !(lang in FIT);
const fitOf = (lang) => FIT[lang] ?? JSON.parse(readFileSync(new URL(`../../src/i18n/lang/${lang}.json`, import.meta.url), 'utf8'))['Вписать'];
const ACCEPT = { ru: 'ru-RU,ru', en: 'en-US,en', kk: 'kk-KZ,kk', es: 'es-MX,es', zh: 'zh-CN,zh', ja: 'ja-JP,ja', ko: 'ko-KR,ko', pt: 'pt-BR,pt', ar: 'ar-SA,ar', hi: 'hi-IN,hi', vi: 'vi-VN,vi', uk: 'uk-UA,uk' };
const acceptOf = (lang) => ACCEPT[lang] ?? `${lang}-${lang.toUpperCase()},${lang}`;


async function shootOne(lang, device, scenes, port) {
  const dev = DEVICES[device];
  const profile = join(tmpdir(), `sm-shots-${lang}-${device}-${port}`);
  const cdp = await launch({ port, profile, lang });
  const { send, evaluate } = cdp;
  try {
    await send('Page.enable');
    await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: dev.width, height: dev.height, deviceScaleFactor: dev.scale, mobile: dev.mobile, screenWidth: dev.width, screenHeight: dev.height });
    await send('Emulation.setSafeAreaInsetsOverride', { insets: { top: dev.safe.top, bottom: dev.safe.bottom, left: 0, right: 0 } });
    await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await send('Emulation.setUserAgentOverride', { userAgent: UA[dev.ua], acceptLanguage: acceptOf(lang), platform: dev.ua === 'android' ? 'Linux armv8l' : dev.ua === 'ipad' ? 'iPad' : 'iPhone' });
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }, { name: 'prefers-reduced-motion', value: 'reduce' }] });
    await send('Emulation.setTimezoneOverride', { timezoneId: 'Asia/Almaty' }).catch(() => undefined);
    await send('Page.addScriptToEvaluateOnNewDocument', { source: PRELUDE(lang) });

    const go = async (url) => {
      const loaded = new Promise((r) => cdp.on('Page.loadEventFired', r));
      await send('Page.navigate', { url });
      await Promise.race([loaded, sleep(90000).then(() => Promise.reject(new Error('страница не загрузилась за 90 с')))]);
    };
    await go(BASE + '?qa');
    await sleep(5000);
    // демо-данные — один раз на профиль, потом перезагрузка: приложение читает их как при обычном запуске
    await evaluate(`(async () => { const m = await import('/scripts/store-shots/seed.ts'); return m.seed('${lang}', '${device}'); })()`);
    await sleep(1500);
    await go(BASE + '?qa');
    await sleep(5000);

    const dir = join(outDir, lang, device);
    mkdirSync(dir, { recursive: true });
    for (const name of scenes) {
      const sc = SCENES[name];
      if (!sc) throw new Error('нет сцены ' + name);
      // каждая сцена — с чистого экрана: перезагрузка закрывает окна прошлой сцены
      const ls = { 'sm-view': 'today', ...(sc.ls ?? {}), ...(sc.lsFor?.[device] ?? {}) };
      await evaluate(`(() => { const o = ${JSON.stringify(ls)}; for (const k in o) localStorage.setItem(k, o[k]); })()`);
      await go(BASE + '?qa');
      await sleep(3500);
      await evaluate(`(async () => { const FIT = ${JSON.stringify(fitOf(lang))}; const WIDE = ${more(lang) && device === 'iphone'}; const SOUND = ${sc.sound && !dev.noSoundPanel ? 'true' : 'false'}; ${sc.run} })()`);
      if (sc.pinch && (dev.pinch ?? 1) !== 1) {
        await sleep(1200);
        const box = await evaluate(`(() => { const r = document.querySelector('.ed-stage')?.getBoundingClientRect(); return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null; })()`);
        if (box) await send('Input.synthesizePinchGesture', { x: box.x, y: box.y, scaleFactor: dev.pinch ?? 1, relativeSpeed: 400, gestureSourceType: 'touch' });
      }
      // экран раздела загружается отдельно: при занятом процессоре — дольше паузы сцены
      for (let i = 0; i < 40 && !(await evaluate(`(document.querySelector('.page, .ed-stage, .foz-sky')?.parentElement?.innerText ?? '').trim().length > 40`)); i++) await sleep(500);
      await sleep(sc.wait);
      const err = await evaluate(`document.querySelector('.view-crash') ? 'crash' : ''`);
      if (err) console.warn(`  ! ${lang}/${device}/${name}: экран ошибки`);
      const { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      const n = String((ORDER.indexOf(name) + 1) || 90).padStart(2, '0');
      const file = join(dir, `${n}-${name}.png`);
      writeFileSync(file, Buffer.from(data, 'base64'));
      console.log('  ', file);
    }
  } finally {
    cdp.close();
    await sleep(500);
  }
}

const langs = langsArg.split(',');
const devices = devicesArg.split(',');
// фокус — последним: идущая сессия перекрыла бы следующие экраны
const scenes = (scenesArg ? scenesArg.split(',') : [...ORDER]).sort((a, b) => (a === 'focus') - (b === 'focus'));
let port = Number(process.env.SHOTS_PORT ?? 9330);
for (const lang of langs) {
  for (const device of devices) {
    console.log(`${lang} / ${device}`);
    // браузер иногда падает (особенно при загруженном процессоре) — до трёх попыток, каждая на своём порту
    for (let attempt = 1; ; attempt++) {
      try {
        await shootOne(lang, device, scenes, port + attempt * 50);
        break;
      } catch (e) {
        if (attempt >= 3) throw e;
        console.warn(`  ! ${lang}/${device}: ${e.message} — ещё раз`);
      }
    }
    port++;
  }
}
// соединение с закрытым браузером иногда держит процесс минутами — выходим сами
process.exit(0);
