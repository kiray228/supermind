/**
 * Вход через Google и Apple: проверка подписанного провайдером токена (JWT, RS256) по его открытым ключам (JWKS),
 * подписанная сервером «метка запроса» (state) и разрешённые адреса возврата.
 *
 * Схема: GET /auth/sso/:provider → страница провайдера → POST /auth/sso/callback (form_post с id_token)
 *   → одноразовый код в адресе возврата → POST /auth/sso/redeem → сессия.
 * На iPhone «Войти с Apple» — системное окно: POST /auth/sso/native с id_token (aud — bundle id приложения).
 */
import { createHash, createHmac, createPublicKey, timingSafeEqual, verify, type JsonWebKey } from 'node:crypto';

export type Provider = 'google' | 'apple';

export interface Jwk extends JsonWebKey {
  kid?: string;
  alg?: string;
}

/** Открытые ключи провайдера; в тестах — свои */
export type FetchJwks = (url: string) => Promise<Jwk[]>;

export const PROVIDERS: Record<Provider, { iss: string[]; jwks: string; authorize: string }> = {
  google: {
    iss: ['https://accounts.google.com', 'accounts.google.com'],
    jwks: 'https://www.googleapis.com/oauth2/v3/certs',
    authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
  },
  apple: {
    iss: ['https://appleid.apple.com'],
    jwks: 'https://appleid.apple.com/auth/keys',
    authorize: 'https://appleid.apple.com/auth/authorize',
  },
};

export class SsoError extends Error {}

const b64json = (s: string): Record<string, unknown> => {
  try {
    return JSON.parse(Buffer.from(s, 'base64url').toString('utf8')) as Record<string, unknown>;
  } catch {
    throw new SsoError('Неверный токен входа');
  }
};

/** Ключи кэшируются на 10 минут; незнакомый kid — перечитать (провайдер сменил ключи) */
export function jwksCache(fetchJwks: FetchJwks, now: () => number) {
  const cache = new Map<string, { at: number; keys: Jwk[] }>();
  return async (url: string, kid: string): Promise<Jwk | undefined> => {
    const hit = cache.get(url);
    const fresh = hit && now() - hit.at < 10 * 60_000;
    let key = fresh ? hit.keys.find((k) => k.kid === kid) : undefined;
    if (key) return key;
    // незнакомый kid чаще раза в 30 секунд не перечитываем (поддельные токены не должны долбить провайдера)
    if (hit && now() - hit.at < 30_000) return undefined;
    const keys = await fetchJwks(url);
    cache.set(url, { at: now(), keys });
    key = keys.find((k) => k.kid === kid);
    return key;
  };
}

export const defaultFetchJwks: FetchJwks = async (url) => {
  const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`JWKS ${r.status}`);
  const j = (await r.json()) as { keys?: Jwk[] };
  return j.keys ?? [];
};

export interface IdClaims {
  sub: string;
  email: string;
  emailVerified: boolean;
  name: string;
  nonce: string;
}

/** Проверить id_token: подпись, издатель, получатель (один из aud), срок. Возвращает нужные поля */
export async function verifyIdToken(
  token: string,
  provider: Provider,
  aud: string[],
  keyOf: (url: string, kid: string) => Promise<Jwk | undefined>,
  nowMs: number,
): Promise<IdClaims> {
  const parts = token.split('.');
  if (parts.length !== 3) throw new SsoError('Неверный токен входа');
  const head = b64json(parts[0]);
  const body = b64json(parts[1]);
  if (head.alg !== 'RS256' || typeof head.kid !== 'string') throw new SsoError('Неверный токен входа');
  const p = PROVIDERS[provider];
  const jwk = await keyOf(p.jwks, head.kid);
  if (!jwk) throw new SsoError('Неверный токен входа');
  const key = createPublicKey({ key: jwk, format: 'jwk' });
  const ok = verify('RSA-SHA256', Buffer.from(parts[0] + '.' + parts[1]), key, Buffer.from(parts[2], 'base64url'));
  if (!ok) throw new SsoError('Неверный токен входа');
  if (!p.iss.includes(String(body.iss))) throw new SsoError('Неверный токен входа');
  const auds = Array.isArray(body.aud) ? body.aud.map(String) : [String(body.aud)];
  if (!auds.some((a) => aud.includes(a))) throw new SsoError('Токен выдан другому приложению');
  const now = Math.floor(nowMs / 1000);
  if (typeof body.exp !== 'number' || body.exp < now - 60) throw new SsoError('Вход устарел — попробуйте ещё раз');
  if (typeof body.iat === 'number' && body.iat > now + 300) throw new SsoError('Неверный токен входа');
  const sub = typeof body.sub === 'string' ? body.sub : '';
  if (!sub) throw new SsoError('Неверный токен входа');
  // у Apple email_verified — строка "true" или true
  const ev = body.email_verified;
  return {
    sub,
    email: typeof body.email === 'string' ? body.email.trim().toLowerCase() : '',
    emailVerified: ev === true || ev === 'true',
    name: typeof body.name === 'string' ? body.name.trim().slice(0, 80) : '',
    nonce: typeof body.nonce === 'string' ? body.nonce : '',
  };
}

// ---------- метка запроса (state) ----------

export interface SsoState {
  /** провайдер */
  p: Provider;
  /** куда вернуться */
  r: string;
  /** nonce для id_token */
  n: string;
  /** до какого момента действует, мс */
  e: number;
}

const mac = (secret: string, data: string) => createHmac('sha256', secret).update(data).digest('base64url');

export function signState(st: SsoState, secret: string): string {
  const data = Buffer.from(JSON.stringify(st)).toString('base64url');
  return data + '.' + mac(secret, data);
}

export function readState(s: string, secret: string, nowMs: number): SsoState {
  const [data, sig] = s.split('.');
  if (!data || !sig) throw new SsoError('Вход устарел — попробуйте ещё раз');
  const want = Buffer.from(mac(secret, data));
  const got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) throw new SsoError('Вход устарел — попробуйте ещё раз');
  const st = b64json(data) as unknown as SsoState;
  if (typeof st.e !== 'number' || st.e < nowMs) throw new SsoError('Вход устарел — попробуйте ещё раз');
  if (st.p !== 'google' && st.p !== 'apple') throw new SsoError('Неверный запрос входа');
  return st;
}

// ---------- адрес возврата ----------

/** Веб-версии и приложение: куда можно вернуть код входа (иначе чужой сайт получил бы вход в аккаунт) */
const RETURN_OK = [
  /^https:\/\/supermind\.kz\/app\//,
  /^https:\/\/kiray228\.github\.io\/supermind\//,
  /^http:\/\/(localhost|127\.0\.0\.1)(:\d{2,5})?\//,
  /^supermind:\/\/sso$/,
];

export function returnOk(r: string, extra: RegExp[] = []): boolean {
  if (r.length > 500 || /[\s<>"]/.test(r)) return false;
  return [...RETURN_OK, ...extra].some((re) => re.test(r));
}

/** Адрес возврата с ответом: для приложения — supermind://sso?code=…, для веба — #sso=… */
export function withResult(r: string, key: 'sso' | 'sso_error', value: string): string {
  const v = encodeURIComponent(value);
  if (r.startsWith('supermind:')) return `${r}?${key === 'sso' ? 'code' : 'error'}=${v}`;
  const base = r.split('#')[0];
  return `${base}#${key}=${v}`;
}

export const sha256hex = (s: string) => createHash('sha256').update(s).digest('hex');

/** Имя из первого входа Apple (поле user: {"name":{"firstName":"…","lastName":"…"}}) */
export function appleName(user: string | null | undefined): string {
  if (!user) return '';
  try {
    const u = JSON.parse(user) as { name?: { firstName?: string; lastName?: string } };
    return [u.name?.firstName, u.name?.lastName].filter((x) => typeof x === 'string' && x.trim()).join(' ').trim().slice(0, 80);
  } catch {
    return '';
  }
}
