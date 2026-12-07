/** Ссылка на карту: адрес и разбор (модуль чистый — тесты гоняют его в Node) */
/** Адрес веб-версии; в установленном приложении такие ссылки открываются сразу в нём (App Links / Universal Links) */
export const SHARE_BASE = 'https://supermind.kz/app/';

export const shareUrl = (token: string) => `${SHARE_BASE}#map=${token}`;

/** Событие окна: карта по ссылке ждёт входа (экран входа показывает «С вами поделились картой») */
export const PENDING_MAP_EVENT = 'sm-pending-map';

const TOKEN = /^[A-Za-z0-9_-]{10,64}$/;

/** Ссылка (или сам код из неё) → код ссылки; не ссылка на карту — null */
export function parseShareToken(text: string): string | null {
  const s = text.trim();
  if (TOKEN.test(s)) return s;
  const m = /[#?&]map=([A-Za-z0-9_-]{10,64})/.exec(s);
  return m ? m[1] : null;
}

/** Код карты из ссылки, которой открыли приложение: supermind.kz/app/#map=… или supermind://map?map=…; иначе null */
export function mapTokenOf(url: string): string | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  const site = u.protocol === 'https:' && u.hostname === 'supermind.kz' && u.pathname.startsWith('/app');
  const app = u.protocol === 'supermind:' && (u.hostname || u.pathname.replace(/^\/+/, '')) === 'map';
  return site || app ? parseShareToken(u.hash || u.search) : null;
}
