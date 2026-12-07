/**
 * Вход через Google и Apple (сервер: GET /auth/sso/:provider → провайдер → код в адресе возврата → POST /auth/sso/redeem).
 *   Сайт и программа для Windows — страница уходит к провайдеру и возвращается с #sso=код (или #sso_error=…).
 *   Android — страница провайдера во вкладке поверх приложения, ответ приходит ссылкой supermind://sso?code=…
 *   iPhone — Apple: системное окно (токен сразу на сервер); Google: окно входа Safari с возвратом supermind://sso.
 * Google не пускает вход во встроенном браузере программы для Windows — там кнопки Google нет.
 */
import { create } from 'zustand';
import { registerPlugin } from '@capacitor/core';
import { API, nativeSso, redeemSso } from './cloud';
import { isAndroidApp, isDesktopApp, isIOSApp } from '../platform';
import { t } from '../i18n/index';
import { toast } from './appStore';

export type SsoProvider = 'google' | 'apple';

interface SsoState {
  /** идёт вход через этого провайдера */
  busy: SsoProvider | null;
  error: string;
  /** аккаунт только что создан (после входа — приветствие вместо «С возвращением») */
  created?: boolean;
}

export const useSso = create<SsoState>(() => ({ busy: null, error: '' }));

interface SystemPlugin {
  appleSignIn(o: { nonce: string }): Promise<{ idToken?: string; name?: string; cancelled?: boolean; error?: string }>;
  webAuth(o: { url: string; scheme: string }): Promise<{ url?: string; cancelled?: boolean; error?: string }>;
}
interface BridgePlugin {
  openTab(o: { url: string }): Promise<void>;
}
const SmSystem = registerPlugin<SystemPlugin>('SmSystem');
const WidgetBridge = registerPlugin<BridgePlugin>('WidgetBridge');

/** Какие кнопки показывать на этом устройстве */
export function ssoProviders(): SsoProvider[] {
  // на iPhone «Войти с Apple» первым (так привычнее), в программе для Windows Google вход не пускает
  if (isIOSApp()) return ['apple', 'google'];
  if (isDesktopApp()) return ['apple'];
  return ['google', 'apple'];
}

const NATIVE_RETURN = 'supermind://sso';
/** сайт: через кого входили (для «Входим…» на нужной кнопке после возвращения) */
const WEB_PROVIDER = 'sm-sso-provider';

/** Адрес веб-версии без «#…»: сюда сервер вернёт код */
const webReturn = () => location.origin + location.pathname;

const startUrl = (p: SsoProvider, ret: string) => `${API}/auth/sso/${p}?return=${encodeURIComponent(ret)}`;

const randomNonce = () => {
  const a = new Uint8Array(24);
  crypto.getRandomValues(a);
  return btoa(String.fromCharCode(...a)).replace(/[+/=]/g, '');
};

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function finish(run: () => Promise<boolean>) {
  try {
    const created = await run();
    useSso.setState({ busy: null, error: '', created });
    if (created) toast(t('Аккаунт создан — данные сохраняются в облаке'));
  } catch (e) {
    useSso.setState({ busy: null, error: message(e) });
  }
}

/** Кнопка «Продолжить с Google / Apple» */
export async function signInWith(p: SsoProvider): Promise<void> {
  if (useSso.getState().busy) return;
  useSso.setState({ busy: p, error: '' });
  try {
    if (isIOSApp() && p === 'apple') {
      const nonce = randomNonce();
      const r = await SmSystem.appleSignIn({ nonce });
      if (!r.idToken) return useSso.setState({ busy: null, error: r.error || '' });
      return finish(() => nativeSso('apple', r.idToken!, nonce, r.name));
    }
    if (isIOSApp()) {
      const r = await SmSystem.webAuth({ url: startUrl(p, NATIVE_RETURN), scheme: 'supermind' });
      if (!r.url) return useSso.setState({ busy: null, error: r.error && r.error !== 'start' ? r.error : '' });
      return void (await handleSsoUrl(r.url));
    }
    if (isAndroidApp()) {
      await WidgetBridge.openTab({ url: startUrl(p, NATIVE_RETURN) });
      // ответ придёт ссылкой (handleSsoUrl); вкладку закрыли без входа — кнопка снова активна после возвращения
      armResumeReset();
      return;
    }
    // сайт: уходим к провайдеру, вернёмся на эту же страницу (ссылка на карту ждёт в sessionStorage)
    try {
      sessionStorage.setItem(WEB_PROVIDER, p);
    } catch {
      /* подпись «Входим…» будет у первой кнопки */
    }
    location.assign(startUrl(p, webReturn()));
  } catch (e) {
    useSso.setState({ busy: null, error: message(e) });
  }
}

let resumeArmed = false;
/** Android: вернулись в приложение, а ссылки со входом нет (вкладку закрыли) — снять «Входим…» */
function armResumeReset() {
  if (resumeArmed) return;
  resumeArmed = true;
  void import('@capacitor/app').then(({ App }) =>
    App.addListener('resume', () => {
      const was = useSso.getState().busy;
      if (!was) return;
      setTimeout(() => {
        if (useSso.getState().busy === was && !redeeming) useSso.setState({ busy: null });
      }, 1500);
    }),
  );
}

let redeeming = false;

/**
 * Ссылка supermind://sso?code=… | ?error=… (Android — из вкладки, iPhone — из окна входа). true — это была она.
 * Ещё supermind.kz/app/#sso=…: вход на сайте в Chrome на Android, а сайт открывает приложение (App Links) — входим в нём.
 */
export async function handleSsoUrl(url: string): Promise<boolean> {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  let code: string | null = null;
  let error: string | null = null;
  const site = /^#sso(_error)?=([^&]*)/.exec(u.hash);
  if (u.protocol === 'https:' && u.hostname === 'supermind.kz' && site) {
    if (site[1]) error = decodeURIComponent(site[2]);
    else code = decodeURIComponent(site[2]);
  } else if (u.protocol === 'supermind:' && (u.hostname || u.pathname.replace(/^\/+/, '')) === 'sso') {
    code = u.searchParams.get('code');
    error = u.searchParams.get('error');
  } else return false;
  if (code) {
    redeeming = true;
    if (!useSso.getState().busy) useSso.setState({ busy: 'google', error: '' });
    await finish(() => redeemSso(code)).finally(() => (redeeming = false));
  } else useSso.setState({ busy: null, error: error && error !== 'cancel' ? error : '' });
  return true;
}

/** Сайт: вернулись от провайдера с #sso=… или #sso_error=… — войти и убрать код из адреса */
export function consumeSsoHash(): void {
  const m = /^#sso(_error)?=([^&]*)/.exec(location.hash);
  if (!m) return;
  history.replaceState(null, '', location.pathname + location.search);
  const value = decodeURIComponent(m[2]);
  if (m[1]) {
    useSso.setState({ busy: null, error: value === 'cancel' ? '' : value });
    return;
  }
  let p: SsoProvider = 'google';
  try {
    if (sessionStorage.getItem(WEB_PROVIDER) === 'apple') p = 'apple';
    sessionStorage.removeItem(WEB_PROVIDER);
  } catch {
    /* не важно */
  }
  useSso.setState({ busy: p, error: '' });
  void finish(() => redeemSso(value));
}

/** Подпись кнопки */
export const ssoLabel = (p: SsoProvider) => (p === 'google' ? t('Продолжить с Google') : t('Продолжить с Apple'));
