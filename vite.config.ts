import react from '@vitejs/plugin-react'
import { Features } from 'lightningcss'
import { defineConfig, type Plugin } from 'vite'
import pkg from './package.json' with { type: 'json' }
import { rtl } from './rtl.ts'

/** Метка сборки: по ней открытое приложение замечает, что на сайте уже новая версия (version.json) */
const BUILD_ID = Date.now().toString(36)

/** Генерирует sw.js со списком всех файлов сборки — приложение работает офлайн */
function serviceWorker(): Plugin {
  return {
    name: 'supermind-sw',
    apply: 'build',
    generateBundle(_, bundle) {
      // тяжёлое и нужное немногим (PDF-экспорт, SDK Claude для своего ключа) не скачиваем при установке:
      // загрузится и закэшируется при первом использовании (обработчик fetch ниже кладёт ответы в кэш)
      const optional = /(^|\/)(jspdf\.|html2canvas[.-]|purify\.es-|index\.es-|sdk-)/
      // словари остальных языков (по 400 КБ на язык): нужен только свой, он попадёт в кэш при первом запуске
      const otherLang = (f: string) => { const c = bundle[f]; return c.type === 'chunk' && c.moduleIds.some((m) => /[\\/]src[\\/]i18n[\\/]lang[\\/]/.test(m)) }
      const files = Object.keys(bundle).filter((f) => !f.endsWith('.map') && !optional.test(f) && !otherLang(f))
      const assets = ['./', './index.html', ...files.map((f) => './' + f), './icon.svg', './icon-192.png', './icon-512.png', './manifest.webmanifest', './apple-touch-icon.png']
      const version = BUILD_ID
      const code = `const CACHE = 'supermind-${version}';
const ASSETS = ${JSON.stringify([...new Set(assets)])};
// сначала файлы текущей версии, потом прошлых (их догружает ещё открытая вкладка старой версии)
const match = (req) => caches.open(CACHE).then((c) => c.match(req)).then((hit) => hit || caches.match(req));
self.addEventListener('install', (e) => {
  // reload — мимо HTTP-кэша браузера: логотип и манифест без хэша в имени, иначе закэшируется старый
  e.waitUntil(caches.open(CACHE).then((c) => Promise.all(ASSETS.map((a) => c.add(new Request(a, { cache: 'reload' })).catch(() => {})))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  // прошлые версии не удаляем сразу: открытая вкладка старой версии ещё догружает свои файлы (разделы, стили)
  // кэши других названий (2mind-… времён 2Mind) удаляем все: из них браузер брал старые логотип и манифест
  e.waitUntil(caches.keys().then((ks) => {
    const foreign = ks.filter((k) => !k.startsWith('supermind-'));
    const old = ks.filter((k) => k.startsWith('supermind-') && k !== CACHE);
    return Promise.all([...foreign, ...old.slice(0, Math.max(0, old.length - 2))].map((k) => caches.delete(k)));
  }).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  // проверка новой версии — всегда у сервера, мимо кэша
  if (url.pathname.endsWith('/version.json')) return;
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then((r) => { const cp = r.clone(); caches.open(CACHE).then((c) => c.put('./index.html', cp)); return r; }).catch(() => match('./index.html')));
    return;
  }
  e.respondWith(match(req).then((hit) => hit || fetch(req).then((r) => { if (r.ok) { const cp = r.clone(); caches.open(CACHE).then((c) => c.put(req, cp)); } return r; })));
});
// напоминание с сервера (приложение может быть закрыто)
self.addEventListener('push', (e) => {
  let m = {};
  try { m = e.data ? e.data.json() : {}; } catch (err) { m = { title: 'SuperMind', body: e.data ? e.data.text() : '' }; }
  const data = m.data || {};
  const tag = data.taskId ? data.taskId + '|' + (data.date || '') : data.habitId ? 'habit|' + data.habitId : undefined;
  e.waitUntil(self.registration.showNotification(m.title || 'SuperMind', {
    body: m.body || '',
    data,
    tag,
    renotify: !!tag,
    // будильник: не исчезает сам и долго вибрирует (звук своим быть не может — у веб-уведомлений только системный)
    requireInteraction: data.alarm === '1',
    vibrate: data.alarm === '1' ? [800, 400, 800, 400, 800, 400, 800, 400, 800] : undefined,
    icon: './icon-192.png',
    badge: './icon-192.png',
    actions: data.taskId ? (data.ev ? [] : [{ action: 'done', title: '✓ Выполнено' }]).concat([{ action: 'snooze', title: 'Отложить 10 мин' }]) : data.spend ? [{ action: 'spend', title: data.btn || '+ трата' }] : [],
  }));
});
// нажатие на напоминание или кнопку в нём («Выполнено», «Отложить»)
self.addEventListener('notificationclick', (e) => {
  const n = e.notification;
  const data = n.data || {};
  const action = e.action || 'open';
  n.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((cs) => {
    const c = cs[0];
    if (c) {
      c.postMessage({ type: 'sm-notify', action, data });
      return action === 'open' && c.focus ? c.focus() : undefined;
    }
    const q = new URLSearchParams(Object.assign({}, ...Object.keys(data).map((k) => ({ [k]: String(data[k]) })), { task: data.taskId || '', sm: '1', action }));
    return self.clients.openWindow('./?' + q.toString());
  }));
});
`
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: code })
      // не в списке офлайн-файлов: его всегда спрашивают у сервера
      this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ version: pkg.version, build: BUILD_ID }) })
    },
  }
}

// base './' — работает и на GitHub Pages (подпапка), и в APK (Capacitor)
export default defineConfig({
  base: './',
  // копия проекта с общей папкой пакетов (junction): кэш сборщика — свой, иначе серверы портят его друг другу
  ...(process.env.VITE_CACHE_DIR ? { cacheDir: process.env.VITE_CACHE_DIR } : {}),
  // IPv4: эмулятор Android подключается через adb reverse к 127.0.0.1
  server: { host: '127.0.0.1' },
  // только эта страница: иначе сборщик перебирает все .html в папке (ролики, презентации, android)
  optimizeDeps: { entries: ['index.html'] },
  plugins: [react(), serviceWorker()],
  // арабский: стороны в стилях → логические (rtl.ts)
  // логические стороны не переводить обратно: Chrome 87 их понимает, а перевод через :lang(…) меняет приоритет правил
  css: { postcss: { plugins: [rtl()] }, lightningcss: { exclude: Features.LogicalProperties } },
  define: { __APP_VERSION__: JSON.stringify(pkg.version), __BUILD_ID__: JSON.stringify(BUILD_ID) },
  build: {
    // старые Android WebView (от Chrome 87) и iOS от 16.4: синтаксис переводится вниз, недостающее — в src/polyfills.ts
    target: ['es2020', 'chrome87', 'safari16.4'],
    chunkSizeWarningLimit: 1500,
  },
})
