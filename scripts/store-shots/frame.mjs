/**
 * Рамки для скриншотов: подпись сверху, устройство со строкой состояния снизу (магазины),
 * и «голые» снимки со строкой состояния для сайта.
 *
 * node scripts/store-shots/frame.mjs <raw-dir> <store-out> <site-out> [ru,en,kk] [iphone,ipad,android]
 *   raw-dir   — то, что снял shots.mjs (<raw>/<lang>/<device>/NN-scene.png)
 *   store-out — store/screenshots-1.60 → <lang>/<device>/NN-scene.png в размере магазина
 *   site-out  — PNG 600 px для сайта (<site>/<lang>/iphone-N.png; в WebP переводит отдельный шаг)
 */
import { mkdirSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { launch } from './cdp.mjs';
import { ACCENT, CAPTIONS, DARK, ORDER } from './captions.mjs';

const [rawDir, storeOut, siteOut, langsArg = 'ru,en,kk', devicesArg = 'iphone,ipad,android'] = process.argv.slice(2);
if (!rawDir || !storeOut) {
  console.error('node frame.mjs <raw-dir> <store-out> <site-out> [langs] [devices]');
  process.exit(1);
}

/** Холст магазина и устройство: ширина экрана в pt/dp, скругление экрана, рамка, строка состояния */
const DEV = {
  iphone: { canvas: [1320, 2868], pt: 440, radius: 55, bezel: 5.5, os: 'ios', fs: [100, 50], pad: { top: 150, x: 90, gap: 26, gap2: 72, bottom: 110 } },
  ipad: { canvas: [2064, 2752], pt: 1032, radius: 18, bezel: 22, os: 'ipados', fs: [128, 62], pad: { top: 150, x: 180, gap: 30, gap2: 92, bottom: 120 } },
  android: { canvas: [1080, 2160], pt: 440, radius: 28, bezel: 5, os: 'android', fs: [78, 41], pad: { top: 104, x: 64, gap: 20, gap2: 54, bottom: 78 } },
};

/** Номер снимка на сайте (img/iphone-N.webp, макросы <!--@shot:N--> в build.mjs) */
export const SITE_INDEX = { map: 1, today: 2, calendar: 3, habits: 4, notes: 5, finance: 6, tasks: 7, matrix: 8, focus: 9, ritual: 10, shifts: 11, family: 12 };
/** Google Play принимает до 8 снимков телефона: без матрицы и календаря (они 9-й и 10-й) */
const SKIP = { android: new Set(['matrix', 'calendar']) };

/** дата в строке состояния iPad — сегодняшняя, как на снимках (часы 09:41) */
const DATE = (() => {
  const d = new Date();
  const wd = d.getDay();
  const day = d.getDate();
  const mo = d.getMonth();
  const W = { ru: ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'], en: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], kk: ['Жс', 'Дс', 'Сс', 'Ср', 'Бс', 'Жм', 'Сб'], es: ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'] };
  const MO = {
    ru: ['янв.', 'февр.', 'мар.', 'апр.', 'мая', 'июн.', 'июл.', 'авг.', 'сент.', 'окт.', 'нояб.', 'дек.'],
    en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
    kk: ['қаң.', 'ақп.', 'нау.', 'сәу.', 'мам.', 'мау.', 'шіл.', 'там.', 'қыр.', 'қаз.', 'қар.', 'жел.'],
    es: ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'],
  };
  /** остальные языки — как пишет система */
  const intl = (lang) => new Intl.DateTimeFormat(lang === 'ar' ? 'ar-u-ca-gregory-nu-latn' : lang === 'th' ? 'th-u-ca-gregory' : lang === 'pt' ? 'pt-BR' : lang, { weekday: 'short', day: 'numeric', month: 'short' }).format(d);
  const own = { ru: `${W.ru[wd]} ${day} ${MO.ru[mo]}`, en: `${W.en[wd]} ${MO.en[mo]} ${day}`, kk: `${W.kk[wd]} ${day} ${MO.kk[mo]}`, es: `${W.es[wd]} ${day} ${MO.es[mo]}` };
  return (lang) => own[lang] ?? intl(lang);
})();

const ICONS_IOS = (wifiOnly) => `
<svg viewBox="0 0 ${wifiOnly ? 52 : 77} 13" style="height:100%;display:block" fill="currentColor">
  ${wifiOnly ? '' : '<rect x="0" y="8.5" width="3.2" height="3.8" rx="1"/><rect x="5" y="6.2" width="3.2" height="6.1" rx="1"/><rect x="10" y="3.6" width="3.2" height="8.7" rx="1"/><rect x="15" y="1" width="3.2" height="11.3" rx="1"/>'}
  <g transform="translate(${wifiOnly ? 0 : 24} 0)" fill="none" stroke="currentColor" stroke-linecap="round">
    <path d="M1.2 4.6 A11 11 0 0 1 16.8 4.6" stroke-width="2.3"/>
    <path d="M4.2 7.6 A6.8 6.8 0 0 1 13.8 7.6" stroke-width="2.3"/>
    <path d="M7.2 10.6 A2.6 2.6 0 0 1 10.8 10.6" stroke-width="2.6"/>
  </g>
  <g transform="translate(${wifiOnly ? 22 : 47} 0.2)">
    <rect x="0.5" y="0.5" width="24.5" height="11.8" rx="3.6" fill="none" stroke="currentColor" stroke-opacity=".4"/>
    <rect x="2.3" y="2.3" width="20.9" height="8.2" rx="2.1"/>
    <path d="M26.6 4.3 v4.2 c1-.3 1.6-1.1 1.6-2.1 s-.6-1.8-1.6-2.1z" fill-opacity=".45"/>
  </g>
</svg>`;

const ICONS_ANDROID = `
<svg viewBox="0 0 46 14" style="height:100%;display:block" fill="currentColor">
  <path d="M8 13 L0.6 5.2 A10.6 10.6 0 0 1 15.4 5.2 Z"/>
  <path d="M19 13 L31 13 L31 1 Z"/>
  <rect x="36" y="2" width="7.5" height="11.5" rx="1.6"/>
  <rect x="38.2" y="0.6" width="3.1" height="1.8" rx=".6"/>
</svg>`;

function statusBar(os, lang, dark) {
  const c = dark ? '#fff' : '#000';
  if (os === 'ios')
    return `<div class="sb" style="color:${c}">
      <span style="position:absolute;left:calc(var(--pt)*46);top:calc(var(--pt)*19);width:calc(var(--pt)*64);text-align:center;font:600 calc(var(--pt)*17.5)/1 var(--sf)">9:41</span>
      <div style="position:absolute;left:50%;transform:translateX(-50%);top:calc(var(--pt)*11);width:calc(var(--pt)*126);height:calc(var(--pt)*37);border-radius:999px;background:#000"></div>
      <div style="position:absolute;right:calc(var(--pt)*30);top:calc(var(--pt)*21.5);height:calc(var(--pt)*12.5)">${ICONS_IOS(false)}</div>
    </div>
    <div style="position:absolute;left:50%;transform:translateX(-50%);bottom:calc(var(--pt)*8);width:calc(var(--pt)*146);height:calc(var(--pt)*5.2);border-radius:99px;background:${c}"></div>`;
  if (os === 'ipados')
    return `<div class="sb" style="color:${c}">
      <span style="position:absolute;left:calc(var(--pt)*22);top:calc(var(--pt)*5.5);font:600 calc(var(--pt)*13.5)/1 var(--sf)">9:41&nbsp;&nbsp;${DATE(lang)}</span>
      <div style="position:absolute;right:calc(var(--pt)*22);top:calc(var(--pt)*5.5);height:calc(var(--pt)*11.5)">${ICONS_IOS(true)}</div>
    </div>
    <div style="position:absolute;left:50%;transform:translateX(-50%);bottom:calc(var(--pt)*7);width:calc(var(--pt)*300);height:calc(var(--pt)*5);border-radius:99px;background:${c}"></div>`;
  return `<div class="sb" style="color:${c}">
      <span style="position:absolute;left:calc(var(--pt)*20);top:calc(var(--pt)*8);font:500 calc(var(--pt)*14)/1 var(--sf)">9:41</span>
      <div style="position:absolute;left:50%;transform:translateX(-50%);top:calc(var(--pt)*9);width:calc(var(--pt)*12);height:calc(var(--pt)*12);border-radius:50%;background:#0b0b0d"></div>
      <div style="position:absolute;right:calc(var(--pt)*20);top:calc(var(--pt)*8.5);height:calc(var(--pt)*12)">${ICONS_ANDROID}</div>
    </div>
    <div style="position:absolute;left:50%;transform:translateX(-50%);bottom:calc(var(--pt)*8);width:calc(var(--pt)*108);height:calc(var(--pt)*4);border-radius:99px;background:${c};opacity:.85"></div>`;
}

const BASE_CSS = `
  @font-face { font-family: SegVar; src: local('Segoe UI Variable Display'), local('Segoe UI Variable'); }
  :root { --sf: 'Segoe UI Variable Text', 'Segoe UI Variable Display', 'Segoe UI', system-ui, sans-serif; }
  html, body { margin: 0; overflow: hidden; }
  .screen { position: relative; overflow: hidden; }
  .screen img { display: block; width: 100%; height: 100%; }
  .sb { position: absolute; left: 0; right: 0; top: 0; height: 0; }
`;

/** Письма без своих букв в Segoe UI: свой шрифт; без разрядки и с высотой строки под надстрочные знаки. Подписи по-арабски — справа налево */
const script = (font, more = '') => `
  h1, p { font-family: ${font}, 'Segoe UI', sans-serif !important; letter-spacing: 0 !important; ${more} }`;
const CSS_OF = {
  zh: script("'Microsoft YaHei UI', 'Microsoft YaHei'"),
  ja: script("'Yu Gothic UI', 'Meiryo UI'", 'word-break: auto-phrase;'),
  ko: script("'Malgun Gothic'", 'word-break: keep-all;'),
  hi: script("'Nirmala UI'"),
  th: script("'Leelawadee UI'"),
  ar: script("'Segoe UI'", 'direction: rtl;'),
  vi: script("'Segoe UI'"),
};
/** место на две строки: тайский и хинди выше латиницы */
const LINE = { th: 1.24, hi: 1.2, ar: 1.18, vi: 1.16, zh: 1.16, ja: 1.16, ko: 1.16 };

function framedHtml({ img, rawW, rawH, dev, lang, scene }) {
  const [W, H] = dev.canvas;
  const [rawTitle, sub] = CAPTIONS[lang][scene];
  // «Интеллект-карты» не разрывать по дефису
  const title = rawTitle.replace(/-/g, '‑');
  const accent = ACCENT[scene];
  const lh = LINE[lang] ?? 1.07;
  const p = dev.pad;
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><style>${BASE_CSS}${CSS_OF[lang] ?? ''}
  html, body { width: ${W}px; height: ${H}px; }
  body {
    background:
      radial-gradient(90% 55% at 50% 8%, color-mix(in srgb, ${accent} 22%, #f6f6f8) 0%, transparent 70%),
      radial-gradient(70% 40% at 50% 78%, color-mix(in srgb, ${accent} 12%, #f6f6f8) 0%, transparent 75%),
      #f5f5f7;
    font-family: 'Segoe UI Variable Display', 'Segoe UI', system-ui, sans-serif;
    display: flex; flex-direction: column; align-items: center;
  }
  /* место под две строки подписи и строку пояснения: устройства на всех снимках на одной высоте */
  .head { box-sizing: border-box; padding: ${p.top * 0.8}px ${p.x}px 0; text-align: center; display: flex; flex-direction: column; justify-content: center;
    min-height: ${Math.round(p.top * 0.8 + dev.fs[0] * 1.07 * 2 + p.gap + dev.fs[1] * 1.22 + p.top * 0.2)}px; }
  h1 { margin: 0; font-weight: 700; font-size: ${dev.fs[0]}px; line-height: ${lh}; letter-spacing: -0.022em; color: #1d1d1f; text-wrap: balance; }
  p { margin: ${p.gap}px 0 0; font-weight: 500; font-size: ${dev.fs[1]}px; line-height: 1.22; letter-spacing: -0.008em; color: #6e6e73; text-wrap: balance; }
  .dev { position: relative; margin-top: ${p.gap2}px; background: #0c0c0e; box-sizing: content-box;
    box-shadow: 0 0 0 var(--ring) #3a3a3f, 0 0 0 calc(var(--ring) * 2) rgba(255,255,255,.55), 0 60px 120px -40px rgba(25, 25, 60, .38), 0 24px 48px -24px rgba(25, 25, 60, .28); }
  </style></head><body>
  <div class="head"><h1>${title}</h1><p>${sub}</p></div>
  <div class="dev" id="dev"><div class="screen" id="screen"><img src="${img}">${statusBar(dev.os, lang, DARK.has(scene))}</div></div>
  <script>
    (async () => {
      await document.fonts.ready;
      await document.querySelector('img').decode();
      // подпись — не больше двух строк: длинную уменьшаем
      const h1 = document.querySelector('h1');
      for (let fs = ${dev.fs[0]}; fs > ${dev.fs[0]} * 0.72 && h1.getBoundingClientRect().height > Math.min(fs * ${lh} * 2.4, ${dev.fs[0]} * 2.3); fs -= 2) h1.style.fontSize = fs - 2 + 'px';
      const head = document.querySelector('.head').getBoundingClientRect();
      const availH = ${H} - head.bottom - ${p.gap2} - ${p.bottom};
      const availW = ${W} - 2 * ${Math.round(p.x * 0.9)};
      const a = ${rawW} / ${rawH};
      const k = (w) => w / ${dev.pt};
      // ширина экрана: вся высота устройства (с рамкой) в свободной части холста
      let sw = availH / (1 / a + 2 * ${dev.bezel} / ${dev.pt} / 1);
      sw = Math.min(sw, availW / (1 + 2 * ${dev.bezel} / ${dev.pt}));
      const pt = k(sw), b = ${dev.bezel} * pt, sh = sw / a;
      const dev = document.getElementById('dev'), scr = document.getElementById('screen');
      scr.style.width = sw + 'px'; scr.style.height = sh + 'px';
      scr.style.borderRadius = ${dev.radius} * pt + 'px';
      dev.style.padding = b + 'px';
      dev.style.borderRadius = (${dev.radius} * pt + b) + 'px';
      dev.style.setProperty('--ring', Math.max(2, 0.9 * pt) + 'px');
      document.documentElement.style.setProperty('--pt', pt + 'px');
      document.title = 'ready';
    })();
  </script></body></html>`;
}

function bareHtml({ img, rawW, rawH, dev, lang, scene, width }) {
  const h = Math.round((width * rawH) / rawW);
  return `<!doctype html><html><head><meta charset="utf-8"><style>${BASE_CSS}
  html, body { width: ${width}px; height: ${h}px; background: #fff; }
  :root { --pt: ${width / dev.pt}px; }
  .screen { width: ${width}px; height: ${h}px; }
  </style></head><body><div class="screen"><img src="${img}">${statusBar(dev.os, lang, DARK.has(scene))}</div>
  <script>(async () => { await document.fonts.ready; await document.querySelector('img').decode(); document.title = 'ready'; })();</script></body></html>`;
}

function pngSize(buf) {
  return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = join(tmpdir(), 'sm-frames');
mkdirSync(tmp, { recursive: true });
const cdp = await launch({ port: 9390, profile: join(tmpdir(), 'sm-frame-profile'), lang: 'en' });
const { send, evaluate } = cdp;
await send('Page.enable');

async function render(html, W, H, out) {
  const file = join(tmp, 'f.html');
  writeFileSync(file, html);
  await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: pathToFileURL(file).href + '?' + Date.now() });
  for (let i = 0; i < 100; i++) {
    if ((await evaluate('document.title').catch(() => '')) === 'ready') break;
    await sleep(50);
  }
  await sleep(150);
  const { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false, clip: { x: 0, y: 0, width: W, height: H, scale: 1 } });
  writeFileSync(out, Buffer.from(data, 'base64'));
}

const { readFileSync } = await import('node:fs');
try {
  for (const lang of langsArg.split(',')) {
    for (const device of devicesArg.split(',')) {
      const dir = join(rawDir, lang, device);
      if (!existsSync(dir)) continue;
      const dev = DEV[device];
      const outDir = join(storeOut, lang, device);
      mkdirSync(outDir, { recursive: true });
      for (const f of readdirSync(dir).filter((x) => x.endsWith('.png')).sort()) {
        const scene = f.replace(/^\d+-/, '').replace(/\.png$/, '');
        if (!CAPTIONS[lang][scene] && !SITE_INDEX[scene]) continue;
        // номер — по порядку магазина, а не по порядку съёмки
        const name = `${String(ORDER.indexOf(scene) + 1).padStart(2, '0')}-${scene}.png`;
        const path = resolve(dir, f);
        const [rawW, rawH] = pngSize(readFileSync(path));
        const img = pathToFileURL(path).href;
        // shifts и family — только для сайта: в магазинах их нет
        if (ORDER.includes(scene) && !SKIP[device]?.has(scene)) {
          await render(framedHtml({ img, rawW, rawH, dev, lang, scene }), dev.canvas[0], dev.canvas[1], join(outDir, name));
          console.log('  ', join(outDir, name));
        }
        if (device === 'iphone' && siteOut && SITE_INDEX[scene]) {
          const sd = join(siteOut, lang);
          mkdirSync(sd, { recursive: true });
          const width = 600;
          await render(bareHtml({ img, rawW, rawH, dev, lang, scene, width }), width, Math.round((width * rawH) / rawW), join(sd, `iphone-${SITE_INDEX[scene]}.png`));
        }
      }
    }
  }
} finally {
  cdp.close();
}
