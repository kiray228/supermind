// Снимки экранов на демо-данных. Обычно запускается на GitHub (.github/workflows/shots.yml), можно и у себя:
//   node scripts/tour/tour.mjs <папка> [phone|desk] [light|dark] [разделы или файл сценария] [порт CDP]
//
// Разделы — через запятую (today,goals,…); пусто — все. Сценарий — .json в ветке, список шагов:
//   [{ "name": "goal-new", "view": "goals", "js": "document.querySelector('.fab').click()", "wait": 800 }]
// name — имя снимка; view — раздел (без него остаёмся на текущем экране); js — что сделать в странице перед
// снимком (можно await; useApp — хранилище приложения; click('текст') нажимает кнопку с этим текстом);
// reload — открыть страницу заново; width/height — другой размер окна.
//
// Нужен dev-сервер с VITE_SELFTEST=1, адрес — TOUR_URL. TOUR_LANG — язык, SM_EDGE — путь к Chrome.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { launch } from '../store-shots/cdp.mjs';

const BASE = process.env.TOUR_URL ?? 'http://127.0.0.1:5217/';
const LANG = process.env.TOUR_LANG || 'ru';
const [out = 'tour', mode = 'phone', theme = 'light', what = '', port = '9410'] = process.argv.slice(2);
const ALL = 'today,home,tasks,calendar,habits,health,notes,goals,finance,assistant,progress,focus,board,more,settings';
const scenario = what.endsWith('.json') && existsSync(what);
const steps = scenario ? JSON.parse(readFileSync(what, 'utf8')) : (what || ALL).split(',').map((v) => ({ name: v, view: v, reload: true, second: true }));
const size = (s = {}) => ({
  ...(mode === 'phone' ? { width: 390, height: 844, deviceScaleFactor: 1.5, mobile: true } : { width: 1360, height: 850, deviceScaleFactor: 1, mobile: false }),
  ...(s.width ? { width: s.width } : {}),
  ...(s.height ? { height: s.height } : {}),
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const t0 = Date.now();
const cdp = await launch({ port: Number(port), profile: join(tmpdir(), 'sm-tour-' + port), lang: LANG });
const { send, evaluate } = cdp;
const errs = [];
let failed = 0;

const go = async () => {
  await send('Page.navigate', { url: BASE + '?qa' });
  for (let i = 0; i < 150; i++) {
    await sleep(400);
    if (await evaluate(`!!document.querySelector('.app .page')`).catch(() => false)) return;
  }
  throw new Error('Приложение не открылось: ' + BASE);
};
const inApp = (js) => evaluate(`(async()=>{
  const { useApp } = await import('/src/store/appStore.ts');
  const click = (text, root = document) => {
    const all = [...root.querySelectorAll('button,a,[role=button],[role=menuitem],[role=tab],[role=switch],label')].filter((e) => e.offsetParent);
    const el = all.find((e) => (e.textContent ?? '').trim() === text || e.getAttribute('aria-label') === text) ?? all.find((e) => (e.textContent ?? '').includes(text)) ?? all.find((e) => (e.getAttribute('aria-label') ?? '').startsWith(text));
    if (!el) throw new Error('нет кнопки: ' + text);
    el.click();
  };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  ${js}
})()`);

try {
  await send('Page.enable');
  await send('Runtime.enable');
  cdp.on('Runtime.exceptionThrown', (p) => errs.push(p.exceptionDetails.exception?.description ?? p.exceptionDetails.text));
  await send('Emulation.setDeviceMetricsOverride', size());
  if (mode === 'phone') await send('Emulation.setTouchEmulationEnabled', { enabled: true });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `try{localStorage.setItem('sm-lang','${LANG}');localStorage.setItem('sm-local-only','1');if(!localStorage.getItem('sm-onboarded')){localStorage.setItem('sm-onboarded',String(Date.now()-40*864e5));localStorage.setItem('sm-whatsnew','99.0.0');localStorage.setItem('sm-firststeps-hidden','1');localStorage.setItem('sm-theme','${theme}');localStorage.setItem('sm-swipe-hint','1');localStorage.setItem('sm-nav-hints','voice,home')}}catch{}` });
  await go();
  await sleep(1500);
  await inApp(`const m = await import('/scripts/store-shots/seed.ts'); await m.seed('${LANG}', 'iphone'); useApp.getState().setSettings({ theme: '${theme}' });`);
  await sleep(1500);
  const dir = join(out, mode + '-' + theme);
  mkdirSync(dir, { recursive: true });
  const shot = async (n) => {
    const { data } = await send('Page.captureScreenshot', { format: 'jpeg', quality: 82 });
    writeFileSync(join(dir, `${n}.jpg`), Buffer.from(data, 'base64'));
  };
  for (const s of steps) {
    try {
      if (s.view) await evaluate(`localStorage.setItem('sm-view',${JSON.stringify(s.view)})`);
      if (s.width || s.height) await send('Emulation.setDeviceMetricsOverride', size(s));
      if (s.reload) { await go(); await sleep(700); }
      if (s.view) { await inApp(`useApp.getState().go(${JSON.stringify(s.view)})`); await sleep(1400); }
      if (s.js) await inApp(s.js);
      await sleep(s.wait ?? 900);
      await shot(s.name);
      if (s.second) {
        const screens = await evaluate(`(()=>{const e=[...document.querySelectorAll('.page-body,.page [data-navscroll]')].find(x=>x.scrollHeight>x.clientHeight+40);if(!e)return 0;e.scrollTop=e.clientHeight-120;return e.scrollHeight/e.clientHeight})()`);
        if (screens) { await sleep(600); await shot(s.name + '-2'); }
        console.log(s.name, 'экранов:', (screens || 1).toFixed(1));
      } else console.log(s.name, 'готово');
      if (s.width || s.height) await send('Emulation.setDeviceMetricsOverride', size());
    } catch (e) {
      failed++;
      errs.push(`шаг ${s.name}: ${e.message}`);
      console.log(`ОШИБКА в шаге ${s.name}:`, e.message);
      await shot(s.name + '-ОШИБКА').catch(() => {});
    }
  }
  writeFileSync(join(dir, 'errors.txt'), errs.join('\n\n') + '\n');
  console.log('ошибок в консоли:', errs.length, errs.slice(0, 5).join('\n'));
} finally {
  cdp.close();
}
console.log('секунд:', Math.round((Date.now() - t0) / 1000), 'сорвалось шагов:', failed);
process.exit(failed ? 1 : 0);
