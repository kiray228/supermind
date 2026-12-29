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

// ================= Приглашения в общие списки и семейный бюджет =================

/**
 * Своя страница сайта, а не /app/: прежние версии приложения перехватывают ссылки /app/ и приглашение молча потеряли бы.
 * Страница показывает, кто и куда приглашает, и открывает приложение или веб-версию (/app/#join=…).
 */
export const INVITE_BASE = 'https://supermind.kz/join/';
export const inviteUrl = (token: string) => `${INVITE_BASE}#${token}`;

/** Событие окна: приглашение ждёт входа (экран входа показывает, кто приглашает) */
export const PENDING_INVITE_EVENT = 'sm-pending-invite';

/** Ссылка-приглашение → её код; остальное — null */
export function parseInviteToken(text: string): string | null {
  const m = /(?:[#?&]join=|supermind\.kz\/join\/?#)([A-Za-z0-9_-]{10,64})(?![A-Za-z0-9_-])/.exec(text.trim());
  return m ? m[1] : null;
}

/** Код приглашения из ссылки, которой открыли приложение: supermind.kz/join/#…, supermind.kz/app/#join=… или supermind://join?join=… */
export function inviteTokenOf(url: string): string | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  const site = u.protocol === 'https:' && u.hostname === 'supermind.kz' && /^\/(app|join)(\/|$)/.test(u.pathname);
  const app = u.protocol === 'supermind:' && (u.hostname || u.pathname.replace(/^\/+/, '')) === 'join';
  return site || app ? parseInviteToken(url) : null;
}
