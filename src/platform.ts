import { Capacitor } from '@capacitor/core';
import { isPhoneTab, phoneTab, useApp } from './store/appStore';
import { useDoc, flushSave } from './store/docStore';
import { leaveEditor } from './actions';
import { runBack } from './ui/dialogs';

export const isNative = () => Capacitor.isNativePlatform();
/** Приложение для Android (APK, Google Play): виджеты, будильники, календарь телефона — свои плагины на Java */
export const isAndroidApp = () => isNative() && Capacitor.getPlatform() === 'android';
/** Приложение для iPhone и iPad (App Store) */
export const isIOSApp = () => isNative() && Capacitor.getPlatform() === 'ios';
/** Запущено в программе для Windows: метку ставит программа (прежняя версия на Electron — в User-Agent) */
export const isDesktopApp = () => '__SUPERMIND_DESKTOP__' in window || navigator.userAgent.includes('SuperMind-Desktop');
export const WINDOWS_SETUP_URL = 'https://github.com/kiray228/supermind/releases/download/windows/SuperMind-Setup.exe';

/** Цвет тёмного экрана, который сейчас закрывает приложение целиком (фокус); null — панели по теме */
let barCover: string | null = null;

/** Системные панели под тему или под экран поверх неё */
function applyBars() {
  if (!isNative()) return;
  const dark = document.documentElement.dataset.theme === 'dark';
  void import('@capacitor/core')
    .then(({ SystemBars, SystemBarsStyle }) => SystemBars.setStyle({ style: dark || barCover ? SystemBarsStyle.Dark : SystemBarsStyle.Light }))
    .catch(() => {})
    // строго после setStyle: он возвращает окну системный фон, и полосы под панелями светлеют
    .then(() => (isAndroidApp() ? import('./native/widget').then((m) => m.setWindowColor(barCover ?? (dark ? '#000000' : '#f2f2f7'))) : undefined))
    .catch(() => {});
}

/** Тёмный экран поверх приложения: панели под него, пока он открыт */
export function coverBars(color: string | null) {
  barCover = color;
  applyBars();
}

type InstallPrompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
let installPrompt: InstallPrompt | null = null;
let pwaInstalled = false;
const installListeners = new Set<() => void>();
/** Chrome/Edge разрешили установить сайт как приложение (кнопка «Установить») */
export const canInstallPwa = () => installPrompt !== null;
export const onInstallChange = (fn: () => void) => {
  installListeners.add(fn);
  return () => void installListeners.delete(fn);
};
export async function installPwa() {
  const p = installPrompt;
  if (!p) return false;
  await p.prompt();
  const { outcome } = await p.userChoice;
  installPrompt = null;
  if (outcome === 'accepted') pwaInstalled = true;
  installListeners.forEach((f) => f());
  return outcome === 'accepted';
}

/**
 * Как предложить установить приложение: 'exe' — на Windows скачать программу SuperMind (установщик с ярлыком),
 * 'pwa' — на других системах установить из Chrome/Edge в один клик, null — уже установлено или негде
 */
export function installMode(): 'pwa' | 'exe' | null {
  if (isNative() || isDesktopApp() || window.matchMedia('(display-mode: standalone)').matches) return null;
  if (/Windows NT/.test(navigator.userAgent)) return 'exe';
  return installPrompt && !pwaInstalled ? 'pwa' : null;
}

/** Сохранить файл в нативном приложении (Android): кэш + системное меню «Поделиться/Сохранить» */
export async function nativeSaveBlob(blob: Blob, filename: string) {
  const { Filesystem, Directory } = await import('@capacitor/filesystem');
  const { Share } = await import('@capacitor/share');
  const data = await new Promise<string>((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result).split(',')[1] ?? '');
    r.onerror = rej;
    r.readAsDataURL(blob);
  });
  const written = await Filesystem.writeFile({ path: filename, data, directory: Directory.Cache });
  try {
    // копия в «Документы», чтобы файл остался на устройстве
    await Filesystem.writeFile({ path: 'SuperMind/' + filename, data, directory: Directory.Documents, recursive: true });
  } catch {
    /* нет разрешения — достаточно «Поделиться» */
  }
  await Share.share({ title: filename, files: [written.uri] });
}

/** Видимая область экрана без клавиатуры → CSS-переменные --vvh/--vvt (окна поднимаются над клавиатурой) */
function trackVisualViewport() {
  const vv = window.visualViewport;
  if (!vv) return;
  const root = document.documentElement;
  const apply = () => {
    root.style.setProperty('--vvh', `${vv.height}px`);
    root.style.setProperty('--vvt', `${vv.offsetTop}px`);
    // iOS прокручивает страницу к полю ввода — возвращаем, окна позиционируются сами
    if (vv.height >= window.innerHeight - 1 && window.scrollY) window.scrollTo(0, 0);
  };
  vv.addEventListener('resize', apply);
  vv.addEventListener('scroll', apply);
  apply();
}

export function setupPlatform() {
  trackVisualViewport();
  // iOS Safari игнорирует запрет масштабирования страницы — блокируем жесты вручную,
  // чтобы щипок всегда масштабировал карту, а не весь интерфейс
  const stop = (e: Event) => e.preventDefault();
  document.addEventListener('gesturestart', stop);
  document.addEventListener('gesturechange', stop);
  document.addEventListener('gestureend', stop);
  document.addEventListener(
    'touchmove',
    (e) => {
      if (e.touches.length > 1) e.preventDefault();
    },
    { passive: false },
  );
  if (isNative()) {
    document.documentElement.classList.add('native');
    import('@capacitor/app').then(({ App }) => {
      App.addListener('backButton', async () => {
        const app = useApp.getState();
        const doc = useDoc.getState();
        // сначала закрываем окна, меню и панели
        if (runBack()) return;
        if (app.view === 'editor') {
          if (doc.editingId) doc.setEditing(null);
          else await leaveEditor('home');
        } else if (!isPhoneTab(app.view, app.tabs)) app.go(app.backTab ?? phoneTab(app.view, app.tabs));
        // с любой вкладки — на первую вкладку панели, с неё — выход
        else if (app.view !== app.tabs[0]) app.go(app.tabs[0]);
        else {
          await flushSave();
          App.exitApp();
        }
      });
      App.addListener('pause', () => void flushSave());
    });
    // значки системных панелей под тему; цвет панелей не задаём — приложение рисует фон под ними само (от края до края).
    // SystemBars встроен в Capacitor: плагин status-bar убран — Google Play отмечал его устаревшие вызовы цвета панелей
    applyBars();
    new MutationObserver(applyBars).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    import('@capacitor/splash-screen').then(({ SplashScreen }) => SplashScreen.hide().catch(() => {}));
  } else {
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      installPrompt = e as InstallPrompt;
      installListeners.forEach((f) => f());
    });
    window.addEventListener('appinstalled', () => {
      installPrompt = null;
      pwaInstalled = true;
      installListeners.forEach((f) => f());
    });
  }
  if (!isNative() && 'serviceWorker' in navigator && import.meta.env.PROD) {
    // офлайн-кэш (service worker скачивает все файлы приложения) — после запуска, чтобы не отнимать сеть у первого экрана
    const register = () => setTimeout(() => navigator.serviceWorker.register('./sw.js').catch(() => {}), 3000);
    if (document.readyState === 'complete') register();
    else window.addEventListener('load', register, { once: true });
  }
}
