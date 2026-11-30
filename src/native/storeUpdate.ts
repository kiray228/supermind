/**
 * Обновление из магазина. Google Play — In-App Updates (плагин StoreUpdate, StoreUpdatePlugin.java);
 * iPhone — версия в App Store через открытый iTunes Lookup (только id приложения и страна, без личных данных).
 */
import { Capacitor, CapacitorHttp, registerPlugin } from '@capacitor/core';
import { isAndroidApp, isIOSApp } from '../platform';
import { iosVersion, lookupCountries, parseLookup, storeUpdateFrom } from './storeUpdateCore';

const APP_STORE_ID = '6832500680';
const ANDROID_ID = 'app.twomind.mindmap';

export interface StoreUpdate {
  version?: string;
}

interface StoreUpdatePlugin {
  check(): Promise<{ available?: boolean }>;
  openUpdate(): Promise<void>;
}
const Store = registerPlugin<StoreUpdatePlugin>('StoreUpdate');

async function androidCheck(): Promise<StoreUpdate | null> {
  const { nativeInstallSource } = await import('./widget');
  if ((await nativeInstallSource()) !== 'com.android.vending' || !Capacitor.isPluginAvailable('StoreUpdate')) return null;
  // Google Play сообщает только номер сборки, названия версии у него нет
  return (await Store.check()).available ? {} : null;
}

async function iosCheck(currentVersion: string): Promise<StoreUpdate | null> {
  const locales = [Intl.DateTimeFormat().resolvedOptions().locale, ...navigator.languages];
  for (const country of lookupCountries(locales)) {
    // не через fetch: у Apple нет CORS-заголовков. t — чтобы не получить старый ответ из кэша
    const r = await CapacitorHttp.get({
      url: `https://itunes.apple.com/lookup?id=${APP_STORE_ID}&country=${country}&t=${Math.floor(Date.now() / 60000)}`,
      headers: { 'Cache-Control': 'no-cache' },
      responseType: 'text',
      connectTimeout: 10000,
      readTimeout: 10000,
    });
    const found = r.status === 200 ? parseLookup(r.data) : null;
    // в этой стране приложения нет — спрашиваем следующую
    if (found) return storeUpdateFrom(found, currentVersion, iosVersion(navigator.userAgent));
  }
  return null;
}

/**
 * Есть ли новая версия в магазине, откуда поставлено приложение (Google Play — In-App Updates API;
 * iPhone — iTunes Lookup через CapacitorHttp). Нет сети, ошибка, не магазин — null
 */
export async function checkStoreUpdate(currentVersion: string): Promise<StoreUpdate | null> {
  try {
    if (isAndroidApp()) return await androidCheck();
    if (isIOSApp()) return await iosCheck(currentVersion);
  } catch {
    /* нет сети или магазина — спросим в другой раз */
  }
  return null;
}

/**
 * Открыть обновление: Google Play — системное окно немедленного обновления, если разрешено, иначе страница в Play;
 * iPhone — страница App Store
 */
export async function openStoreUpdate(): Promise<void> {
  if (isIOSApp()) {
    // Capacitor не открывает чужие адреса внутри приложения, а отдаёт системе: itms-apps:// — сразу в App Store
    window.location.href = `itms-apps://itunes.apple.com/app/id${APP_STORE_ID}`;
    return;
  }
  if (!isAndroidApp()) return;
  try {
    await Store.openUpdate();
  } catch {
    const { nativeOpenUrl } = await import('./widget');
    await nativeOpenUrl(`https://play.google.com/store/apps/details?id=${ANDROID_ID}`);
  }
}
