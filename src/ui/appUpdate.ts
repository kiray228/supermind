/**
 * Обновление без переустановки: при заходе в приложение всплывает окно «Доступно обновление» (UpdateDialog).
 * - Сайт и окно с сайтом в программе для Windows: на сайте новая сборка (version.json) → «Обновить» —
 *   сохранить несохранённое и перезагрузить. Саму программу для Windows обновляет она сама
 *   (tauri-plugin-updater в desktop/src-tauri), здесь — только сайт внутри неё.
 * - Android, APK с сайта: на GitHub новый релиз → «Скачать»: APK открывается в браузере и ставится поверх.
 * - Google Play и iPhone: версию в магазине ищет src/native/storeUpdate.ts, «Обновить» открывает магазин.
 * «Позже» прячет окно до следующего захода и не чаще раза в 4 часа на версию; навсегда отказаться нельзя.
 */
import { create } from 'zustand';
import { t } from '../i18n/index';
import { isAndroidApp, isNative } from '../platform';
import { APP_VERSION } from '../store/safety';
import { apkUpdate, parseLater, PROMPT_EVERY, restoreFound, shouldPrompt, updateKey, webUpdate, type AppUpdate, type LaterMark } from './updateCheck';

export type { AppUpdate };

declare const __BUILD_ID__: string;
const BUILD = typeof __BUILD_ID__ === 'string' ? __BUILD_ID__ : 'dev';

const RELEASES_API = 'https://api.github.com/repos/kiray228/supermind/releases/latest';
/** старый ключ «больше не напоминать» (×): теперь не действует, чистим */
const OLD_DISMISS_KEY = 'sm-update-dismissed';
/** когда последний раз нажали «Позже»: { v: версия, at: время } */
const LATER_KEY = 'sm-update-later';
/** Android/магазин: когда последний раз спрашивали (GitHub — 60 запросов в час на адрес) */
const CHECKED_KEY = 'sm-update-checked';
/** Android: найденное обновление — видно и после перезапуска, до следующей проверки */
const APK_FOUND_KEY = 'sm-update-apk';
/** магазин: то же самое */
const STORE_FOUND_KEY = 'sm-update-store';

const WEB_EVERY = 30 * 60_000;
/** APK и магазин спрашиваем не чаще раза в 6 часов */
const SLOW_EVERY = 6 * 3600_000;
/** после первой отрисовки — через столько проверяем обновление при запуске */
const START_DELAY = 1500;

interface UpdateState {
  update: AppUpdate | null;
  checking: boolean;
  /** пора показать окно (оно ждёт, пока не закроются вход, знакомство, редактор и т. п.) */
  due: boolean;
}

const lsGet = (k: string) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const lsSet = (k: string, v: string) => {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* не страшно */
  }
};

export const useAppUpdate = create<UpdateState>(() => ({ update: null, checking: false, due: false }));

type Mode = 'web' | 'apk' | 'store' | 'none';
let modeP: Promise<Mode> | null = null;
function mode(): Promise<Mode> {
  modeP ??= (async () => {
    if (import.meta.env.DEV) return 'none';
    if (!isNative()) return 'web';
    // Android: Google Play или APK с сайта; iPhone — App Store
    if (!isAndroidApp()) return 'store';
    const { nativeInstallSource } = await import('../native/widget');
    return (await nativeInstallSource()) === 'com.android.vending' ? 'store' : 'apk';
  })();
  return modeP;
}

/** Обновления проверяются в этой версии приложения (для Настроек) */
export const updatesSupported = async () => (await mode()) !== 'none';
/** Откуда приходят обновления: сайт, APK с GitHub, магазин приложений (для подписей в Настройках) */
export const updateSource = () => mode();

let lastWeb = 0;
let running: Promise<AppUpdate | null> | null = null;

/** Проверить сейчас. manual — по кнопке: и Android с магазином без паузы в 6 часов */
export function checkForUpdate(manual = false): Promise<AppUpdate | null> {
  running ??= (async () => {
    const m = await mode();
    if (m === 'none') return null;
    if (!manual && m !== 'web' && Date.now() - Number(lsGet(CHECKED_KEY) || 0) < SLOW_EVERY) return useAppUpdate.getState().update;
    useAppUpdate.setState({ checking: true });
    try {
      let u: AppUpdate | null;
      if (m === 'web') {
        lastWeb = Date.now();
        const r = await fetch(`./version.json?t=${Date.now()}`, { cache: 'no-store' });
        u = r.ok ? webUpdate(await r.json(), BUILD, APP_VERSION) : null;
      } else if (m === 'apk') {
        const r = await fetch(RELEASES_API, { headers: { Accept: 'application/vnd.github+json' } });
        if (!r.ok) return useAppUpdate.getState().update;
        lsSet(CHECKED_KEY, String(Date.now()));
        u = apkUpdate(await r.json(), APP_VERSION);
        lsSet(APK_FOUND_KEY, u ? JSON.stringify(u) : '');
      } else {
        // без сети магазин ответил бы «обновлений нет» и стёр найденное раньше
        if (navigator.onLine === false) return useAppUpdate.getState().update;
        const { checkStoreUpdate } = await import('../native/storeUpdate');
        const s = await checkStoreUpdate(APP_VERSION);
        lsSet(CHECKED_KEY, String(Date.now()));
        u = s ? { kind: 'store', version: s.version ?? '' } : null;
        lsSet(STORE_FOUND_KEY, u ? JSON.stringify({ ...u, from: APP_VERSION }) : '');
      }
      useAppUpdate.setState({ update: u });
      return u;
    } catch {
      // нет сети — спросим в следующий раз
      return useAppUpdate.getState().update;
    } finally {
      useAppUpdate.setState({ checking: false });
    }
  })().finally(() => {
    // и после раннего выхода (лимит 6 часов) — иначе следующие проверки, даже по кнопке, вернули бы старый ответ
    running = null;
  });
  return running;
}

/** Запомнить «Позже»: это же окно про эту версию — не раньше чем через 4 часа */
function markLater(u: AppUpdate | null) {
  if (u) lsSet(LATER_KEY, JSON.stringify({ v: updateKey(u), at: Date.now() } satisfies LaterMark));
}

/** «Позже» (и Escape, фон, «Назад»): спрятать окно до следующего захода */
export function laterUpdate() {
  markLater(useAppUpdate.getState().update);
  useAppUpdate.setState({ due: false });
}

/** Попросить показать окно, если пора (есть обновление и по этой версии не отложено менее 4 часов назад) */
export function requestUpdatePrompt() {
  const { update, due } = useAppUpdate.getState();
  if (!update || due) return;
  if (shouldPrompt(update, parseLater(lsGet(LATER_KEY)), Date.now())) useAppUpdate.setState({ due: true });
}

/** Показать окно обновления сразу, даже в режиме разработки: в консоли — `__smShowUpdate()` или `__smShowUpdate('apk')` */
export function showUpdatePreview(kind: AppUpdate['kind'] = 'reload', version = '9.99') {
  useAppUpdate.setState({ update: { kind, version, ...(kind === 'apk' ? { url: 'https://example.com/SuperMind.apk' } : {}) }, due: true });
}

/** Записать всё несохранённое во всех разделах */
export async function flushAll() {
  // разделы, которые сохраняются по pagehide (заметки, привычки и др.)
  window.dispatchEvent(new Event('pagehide'));
  const tasks: Promise<unknown>[] = [
    import('../store/docStore').then((m) => m.settleSave()),
    import('../tasks/store').then((m) => m.flushTasks()),
    import('../finance/store').then((m) => m.flushFinance()),
    import('../goals/store').then((m) => m.flushGoals()),
  ];
  await Promise.all(tasks.map((p) => p.catch(() => {})));
  await new Promise((r) => setTimeout(r, 300));
}

const OFFLINE = () => t('Нет связи с интернетом. Подключитесь и попробуйте ещё раз');

let applying = false;
/**
 * «Обновить»: сайт — сохранить и перезагрузить; Android — скачать новый APK; магазин — открыть его.
 * Возвращает текст ошибки (или null). quiet — не показывать уведомление (окно покажет текст у себя)
 */
export async function applyUpdate(opts: { quiet?: boolean } = {}): Promise<string | null> {
  const u = useAppUpdate.getState().update;
  if (!u || applying) return null;
  const { toast } = await import('../store/appStore');
  const fail = (msg: string) => {
    if (!opts.quiet) toast(msg);
    return msg;
  };
  if (u.kind === 'store') {
    applying = true;
    try {
      const { openStoreUpdate } = await import('../native/storeUpdate');
      await openStoreUpdate();
      markLater(u);
      useAppUpdate.setState({ due: false });
      return null;
    } catch {
      return fail(navigator.onLine === false ? OFFLINE() : t('Не удалось открыть магазин приложений. Обновите SuperMind там вручную'));
    } finally {
      applying = false;
    }
  }
  if (u.kind === 'apk') {
    if (navigator.onLine === false) return fail(OFFLINE());
    const { nativeOpenUrl } = await import('../native/widget');
    try {
      await nativeOpenUrl(u.url!);
      markLater(u);
      useAppUpdate.setState({ due: false });
      toast(t('Скачивается SuperMind {version}. Откройте файл и нажмите «Установить» — карты и задачи останутся', { version: u.version ?? '' }));
      return null;
    } catch {
      return fail(t('Не удалось открыть браузер. Скачайте новую версию на сайте SuperMind'));
    }
  }
  applying = true;
  try {
    // без сети перезагрузка вернула бы ту же старую сборку из кэша — лучше сказать об этом
    if (navigator.onLine === false) throw new Error('offline');
    const r = await fetch(`./version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!r.ok) throw new Error('http');
    await flushAll();
    // новый service worker — чтобы офлайн-копия тоже была новой
    await navigator.serviceWorker
      ?.getRegistration()
      .then((reg) => reg?.update())
      .catch(() => {});
    // если кэш отдаст прежнюю сборку — не просить об обновлении по кругу
    markLater(u);
    location.reload();
    return null;
  } catch (e) {
    applying = false;
    const offline = navigator.onLine === false || e instanceof TypeError || (e instanceof Error && e.message === 'offline');
    return fail(offline ? OFFLINE() : t('Не удалось обновить — попробуйте ещё раз'));
  }
}

/** Проверять сразу после запуска, каждые полчаса и при возвращении в приложение */
let started = false;
export function initAppUpdates() {
  if (started) return;
  started = true;
  if (import.meta.env.DEV) (window as unknown as { __smShowUpdate?: typeof showUpdatePreview }).__smShowUpdate = showUpdatePreview;
  // «навсегда отказаться» больше нельзя: старая отметка не прячет окно
  try {
    localStorage.removeItem(OLD_DISMISS_KEY);
  } catch {
    /* не страшно */
  }
  void mode().then((m) => {
    if (m === 'none') return;
    if (m !== 'web') {
      // найденное в прошлый раз — показать сразу, без ожидания сети; уже обновились — забыть
      const u = restoreFound(lsGet(m === 'apk' ? APK_FOUND_KEY : STORE_FOUND_KEY), m, APP_VERSION);
      if (u) useAppUpdate.setState({ update: u });
    }
    // сразу после первой отрисовки: сохранённое — без ожидания, свежее — после проверки
    setTimeout(() => {
      requestUpdatePrompt();
      void checkForUpdate().then(() => requestUpdatePrompt());
    }, START_DELAY);
    setInterval(() => void checkForUpdate(), m === 'web' ? WEB_EVERY : SLOW_EVERY);
    let hiddenAt = 0;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        hiddenAt = Date.now();
        return;
      }
      const away = hiddenAt ? Date.now() - hiddenAt : 0;
      hiddenAt = 0;
      // долго не были в приложении — как новый заход: проверить и напомнить
      if (away >= PROMPT_EVERY) {
        requestUpdatePrompt();
        void checkForUpdate().then(() => requestUpdatePrompt());
      } else if (m !== 'web' || Date.now() - lastWeb > 10 * 60_000) void checkForUpdate();
    });
  });
}
