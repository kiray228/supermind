// Запуск приложения (после выбора языка и загрузки словаря — см. main.tsx)
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';
import { setupPlatform } from './platform';
import { mark, reportPerf } from './perf';
import { installErrorReporting } from './ui/errorReport';
import { APP_VERSION } from './store/safety';
import { installChunkGuard } from './ui/chunkGuard';
import { installDomGuard } from './ui/domGuard';
import { installTyped } from './ui/typed';
import { RootBoundary } from './ui/HostBoundary';

mark('main');
// тестовая сборка для симулятора/эмулятора (CI): без входа и приветствий, затем самопроверка
const SELFTEST = import.meta.env.VITE_SELFTEST === '1';
// ?qa — та же сборка, но без автозапуска самопроверки: для ручной проверки разделов
const QA = SELFTEST && location.search.includes('qa');
if (SELFTEST) {
  try {
    localStorage.setItem('sm-local-only', '1');
    if (!QA) {
      localStorage.setItem('sm-onboarded', String(Date.now() - 30 * 86_400_000));
      localStorage.setItem('sm-whatsnew', APP_VERSION);
      localStorage.setItem('sm-firststeps-hidden', '1');
      if (!localStorage.getItem('sm-selftest-seed')) localStorage.setItem('sm-view', 'today');
    }
  } catch {
    /* хранилище недоступно — проверка покажет экран входа */
  }
}
// ошибки — в журнал для диагностики и (если не выключено) в отчёты владельцу
installErrorReporting();
// раздел не догрузился после обновления сайта — один раз перезагрузить страницу
installChunkGuard();
// переводчик страниц в браузере меняет текст под React — без этого раздел падает
installDomGuard();
// телефон закрыл приложение посреди ввода — вернуть набранный текст
installTyped();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RootBoundary>
      <App />
    </RootBoundary>
  </StrictMode>,
);

setupPlatform();
reportPerf();
if (SELFTEST && !QA) void import('./selftest/run').then((m) => m.runSelfTest());

// Отладка (только в режиме разработки): доступ к состоянию из консоли и автотестов
if (import.meta.env.DEV) {
  Promise.all([import('./store/docStore'), import('./store/appStore'), import('./actions'), import('./templates'), import('./tasks/store'), import('./tasks/sync'), import('./store/cloud')]).then(([doc, app, actions, templates, tasks, sync, cloud]) => {
    (window as unknown as Record<string, unknown>).__supermind = { doc, app, actions, templates, tasks, sync, cloud };
  });
}
