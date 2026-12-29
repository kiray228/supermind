// Снимки «своей планеты» по сценарию: node scripts/planet/sheet.mjs <файл.jpg> "<выражение>" [порт CDP]
// В выражении доступно всё из sheet.ts (m): m.sheet(m.stageCells(7), 5, 110). Нужен dev-сервер, адрес — TOUR_URL.
import { rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { launch } from '../store-shots/cdp.mjs';

const BASE = process.env.TOUR_URL ?? 'http://127.0.0.1:5234/';
const port = Number(process.env.CDP ?? 9630 + Math.floor(Math.random() * 60));
const jobs = process.argv.slice(2);
const profile = join(tmpdir(), `sm-planet-${port}-${process.pid}`);
const cdp = await launch({ port, profile, lang: 'ru' });
try {
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: `try{localStorage.setItem('sm-lang','ru');localStorage.setItem('sm-local-only','1')}catch{}` });
  await cdp.send('Page.navigate', { url: BASE + 'scripts/planet/blank.html' });
  await new Promise((r) => setTimeout(r, 1200));
  for (let i = 0; i + 1 < jobs.length; i += 2) {
    const t0 = Date.now();
    const url = await cdp.evaluate(`(async()=>{const m=await import('/scripts/planet/sheet.ts');return await (${jobs[i + 1]})})()`);
    if (typeof url === 'string' && url.startsWith('data:')) writeFileSync(jobs[i], Buffer.from(url.split(',')[1], 'base64'));
    else console.log(jobs[i], JSON.stringify(url));
    const times = await cdp.evaluate('window.__times||[]');
    console.log(jobs[i], Date.now() - t0, 'мс; подготовка/первый кадр/кадр:', times.slice(-3).map((x) => x.toFixed(1)).join(' / '));
  }
} finally {
  cdp.close();
  await new Promise((r) => setTimeout(r, 700));
  try {
    rmSync(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
  } catch {
    /* Chrome ещё закрывается */
  }
}
process.exit(0);
