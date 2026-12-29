/**
 * Ссылки, которыми открыли приложение (Android и iPhone):
 *   https://supermind.kz/app/#map=… — карта по ссылке из мессенджера (сайт подтверждает приложение: assetlinks.json,
 *     apple-app-site-association), supermind://map?map=… — кнопка «Открыть в приложении» на сайте;
 *   https://supermind.kz/join/#… и supermind://join?join=… — приглашение в общий список или семейный бюджет;
 *   supermind://sso?code=… — возврат после входа через Google или Apple.
 * Без входа карта ждёт входа (open.ts помнит её до конца сессии) и открывается сразу после него.
 */
import { isNative } from '../platform';
import { inviteTokenOf, mapTokenOf } from '../share/link';

const LAUNCH_KEY = 'sm-launch-link';

async function route(url: string) {
  const { handleSsoUrl } = await import('../store/sso');
  if (await handleSsoUrl(url)) return;
  const invite = inviteTokenOf(url);
  if (invite) {
    const { openInvite } = await import('../together/invites');
    return openInvite(invite);
  }
  const token = mapTokenOf(url);
  if (!token) return;
  const { openSharedMap } = await import('../share/open');
  await openSharedMap(token);
}

let started = false;

export function initDeepLinks() {
  if (started || !isNative()) return;
  started = true;
  void import('@capacitor/app')
    .then(({ App }) => {
      void App.addListener('appUrlOpen', (e) => void route(e.url));
      // запуск ссылкой: после перезагрузки страницы (смена языка) ссылка запуска та же — второй раз не открывать
      void App.getLaunchUrl()
        .then((l) => {
          if (!l?.url) return;
          try {
            if (sessionStorage.getItem(LAUNCH_KEY) === l.url) return;
            sessionStorage.setItem(LAUNCH_KEY, l.url);
          } catch {
            /* без хранилища — просто открыть */
          }
          void route(l.url);
        })
        .catch(() => {});
    })
    .catch(() => {});
}
