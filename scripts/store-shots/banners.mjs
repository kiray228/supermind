/**
 * Баннеры Google Play (1024×500) и обложки ссылок для сайта (1200×630) на всех языках. Тексты — banners.json.
 *   node scripts/store-shots/banners.mjs play store/play/feature-graphic [языки]        → feature-graphic-<язык>.png
 *   node scripts/store-shots/banners.mjs og C:/dev/sites/supermind-site/img/og [языки]  → og-<язык>.png
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launch } from './cdp.mjs';

const TEXT = JSON.parse(readFileSync(new URL('./banners.json', import.meta.url), 'utf8'));
const [kind = 'play', out = 'feature-graphic', langs = Object.keys(TEXT).join(',')] = process.argv.slice(2);
const ICON = readFileSync(fileURLToPath(new URL('../../public/icon.svg', import.meta.url)), 'utf8');
const FONT = {
  zh: "'Microsoft YaHei UI', 'Microsoft YaHei'", ja: "'Yu Gothic UI', 'Meiryo UI'", ko: "'Malgun Gothic'",
  hi: "'Nirmala UI'", th: "'Leelawadee UI'",
};
const SIZE = {
  play: { W: 1024, H: 500, icon: 190, left: 81, text: 312, wide: 480, h1: 82, line: 30, chip: 18, map: true },
  og: { W: 1200, H: 630, icon: 250, left: 86, text: 390, wide: 740, h1: 100, line: 38, chip: 26, foot: true },
}[kind];

function html(lang) {
  const g = TEXT[lang];
  const s = SIZE;
  const rtl = lang === 'ar';
  const font = `${FONT[lang] ? FONT[lang] + ', ' : ''}'Segoe UI Variable Display', 'Segoe UI', sans-serif`;
  return `<!doctype html><html lang="${lang}" dir="${rtl ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><style>
  * { box-sizing: border-box; margin: 0; }
  body { width: ${s.W}px; height: ${s.H}px; overflow: hidden; position: relative; color: #fff; font-family: ${font};
    background: linear-gradient(150deg, #74d0ff 0%, #2f93ff 26%, #0a7aff 50%, #1f55d8 76%, #3a2fa8 100%); }
  .icon { position: absolute; inset-inline-start: ${s.left}px; top: 50%; width: ${s.icon}px; height: ${s.icon}px; margin-top: ${-s.icon / 2}px; border-radius: 23%; overflow: hidden;
    box-shadow: 0 0 0 3px rgba(255, 255, 255, .28), 0 22px 48px rgba(8, 30, 120, .34); }
  .icon svg { display: block; width: 100%; height: 100%; }
  .text { position: absolute; inset-inline-start: ${s.text}px; top: 0; bottom: 0; width: ${s.wide}px; display: flex; flex-direction: column; justify-content: center; align-items: flex-start; }
  h1 { font: 800 ${s.h1}px/1.1 'Segoe UI Variable Display', 'Segoe UI', sans-serif; letter-spacing: -2px; direction: ltr; }
  p { font-weight: 600; font-size: ${s.line}px; line-height: 1.32; margin-top: ${Math.round(s.line * 0.35)}px; text-wrap: balance; ${lang === 'ko' ? 'word-break: keep-all;' : ''} ${lang === 'ja' ? 'word-break: auto-phrase;' : ''} }
  .chips { display: flex; gap: 10px; margin-top: ${Math.round(s.line * 0.85)}px; white-space: nowrap; }
  .chips span { border: 1.5px solid rgba(255, 255, 255, .42); background: rgba(255, 255, 255, .17); border-radius: 99px; padding: .42em .9em; font-size: ${s.chip}px; font-weight: 600; line-height: 1.3; }
  .foot { margin-top: ${Math.round(s.line * 0.8)}px; font-size: 24px; font-weight: 600; opacity: .95; }
  .map { position: absolute; inset-inline-end: 0; top: 0; height: 100%; opacity: .2; ${rtl ? 'transform: scaleX(-1);' : ''} }
  </style></head><body>
  ${s.map ? `<svg class="map" width="222" height="500" viewBox="802 0 222 500" fill="none" stroke="#fff" stroke-width="4"><rect x="804" y="222" width="120" height="56" rx="15"/><path d="M924 250C980 250 985 118 1040 112M924 250C975 250 990 206 1040 204M924 250C975 250 990 294 1040 296M924 250C980 250 985 382 1040 388"/></svg>` : ''}
  <div class="icon">${ICON}</div>
  <div class="text"><h1>SuperMind</h1><p>${g.line}</p><div class="chips">${g.chips.map((c) => `<span>${c}</span>`).join('')}</div>${s.foot ? `<div class="foot">${g.foot} · <bdi>supermind.kz</bdi></div>` : ''}</div>
  <script>document.fonts.ready.then(() => {
    // длинные слова: кнопки-чипы уменьшаем, пока помещаются в ширину текста
    const chips = document.querySelector('.chips');
    const limit = ${kind === 'play' ? 'innerWidth - ' + (s.text + 24) : s.wide};
    for (let f = ${s.chip}; f > ${s.chip} * 0.7 && chips.scrollWidth > limit; f -= 0.5) for (const c of chips.children) c.style.fontSize = f + 'px';
    document.title = 'ready ' + chips.scrollWidth + '/' + limit + ' ' + Math.round(document.querySelector('p').getBoundingClientRect().height / ${s.line} / 1.32);
  });</script></body></html>`;
}

const cdp = await launch({ port: Number(process.env.SHOTS_PORT ?? 9395), profile: join(tmpdir(), 'sm-banner-profile'), lang: 'en' });
try {
  await cdp.send('Page.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: SIZE.W, height: SIZE.H, deviceScaleFactor: 1, mobile: false });
  for (const lang of langs.split(',')) {
    const file = join(tmpdir(), `sm-banner-${lang}.html`);
    writeFileSync(file, html(lang));
    await cdp.send('Page.navigate', { url: pathToFileURL(file).href });
    let title = '';
    for (let i = 0; i < 100 && !title.startsWith('ready'); i++) {
      await new Promise((r) => setTimeout(r, 50));
      title = await cdp.evaluate(`document.querySelector('html').lang === '${lang}' ? document.title : ''`).catch(() => '');
    }
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(`${out}-${lang}.png`, Buffer.from(data, 'base64'));
    console.log(lang, title);
  }
} finally {
  cdp.close();
}
