/**
 * API SuperMind: аккаунты, синхронизация данных между устройствами и push-напоминания.
 *
 *   POST /auth/register, /auth/login, /auth/logout, /auth/password · GET /auth/me · DELETE /account
 *   POST /auth/forgot (код на почту) · POST /auth/reset (код + новый пароль → вход)
 *   GET /auth/sso/google|apple?return= → провайдер → POST /auth/sso/callback → код в адресе возврата → POST /auth/sso/redeem
 *   POST /auth/sso/native — iPhone: токен системного окна «Войти с Apple» → вход
 *   POST /feedback (проблема, идея или вопрос → база, письмо и push владельцу; на вопрос — сразу автоответ ИИ)
 *   GET /feedback (мои обращения с перепиской) · POST /feedback/:id/messages (дописать в своё обращение)
 *   POST /errors — отчёты об ошибках приложения (без входа; текст ошибки, версия, устройство)
 *   GET /admin/feedback · GET /admin/feedback/:id/image|diag · PATCH /admin/feedback/:id · POST /admin/feedback/:id/reply
 *   GET /admin/errors · PATCH /admin/errors/:id
 *     — входящие поддержки для владельца (ADMIN_EMAILS)
 *   POST /telegram — вебхук Telegram-бота поддержки: обращения в чат владельца, ответ реплаем → пользователю (src/telegram.ts)
 *   POST /ai/command — голосовая команда → действия · POST /ai/chat — текстовый ответ ИИ
 *   POST /ai/ocr — «Текст с фото»: снимок → распознанный текст
 *     (бесплатная модель Gemini/Groq, общий лимит запросов в день на пользователя)
 *   GET /sync?since=N · POST /sync
 *   GET /snapshots · GET /snapshots/:id · POST /snapshots — облачные копии данных (каждый час при изменениях — сами)
 *   GET /push/key · POST /devices · PUT /devices/:id/schedule · POST /devices/:id/test · DELETE /devices/:id
 *   POST /shares {docId, role} · GET /shares?docId= · DELETE /shares/:token — ссылки владельца на свою карту (смотреть / править)
 *   GET /s/:token — открыть карту по ссылке · PUT /s/:token — сохранить правку (ссылка с правом правки)
 *   GET /shared — карты, открытые по ссылкам · DELETE /shared/:token — убрать чужую карту из своего списка
 *   POST /cron — Neon Function Trigger раз в минуту: рассылает наступившие напоминания
 */
import { hashPassword, newToken, tokenHash, verifyPassword } from './crypto.ts';
import { ensureSchema, type Row, type Sql } from './sql.ts';
import { generateVapidKeys, sendPush, type PushResult, type PushSubscription, type VapidKeys } from './webpush.ts';
import type { MarkStore, NextDueMark, NextDueStore } from './objectStore.ts';
import { createQuiet } from './quiet.ts';
import { doneMail, envMailer, feedbackMail, replyMail, resetMail, type Mailer } from './mail.ts';
import { commandPrompt, envAi, envVision, ocrPrompt, parseAiJson, parseOcrText, readOcrImage, type Ai, type Vision } from './ai.ts';
import { fetchPublicPage, isPublicIp, WebError, type FetchPage } from './web.ts';
import { guessLang, readSupportAnswer, readUiLang, supportPrompt, type SupportReply, type UiLang } from './support.ts';
import {
  envTelegram,
  esc as tgEsc,
  feedbackOfReply,
  followUpCard,
  HELP as TG_HELP,
  KIND_ICON,
  newCard,
  parseStatusCallback,
  photoForm,
  sameSecret,
  STATUS_NAME,
  statusKeyboard,
  tag as tgTag,
  threadCard,
  type CardInfo,
  type TgCallback,
  type TgConfig,
  type TgMessage,
  type TgUpdate,
} from './telegram.ts';
import { randomBytes, randomInt } from 'node:crypto';
import {
  appleName,
  defaultFetchJwks,
  jwksCache,
  PROVIDERS,
  readState,
  returnOk,
  sha256hex,
  signState,
  SsoError,
  verifyIdToken,
  withResult,
  type FetchJwks,
  type Provider,
} from './sso.ts';

export interface Deps {
  sql: Sql;
  /** Отправка push — подменяется в тестах. */
  push?: (sub: PushSubscription, payload: object, keys: VapidKeys) => Promise<PushResult>;
  now?: () => number;
  /** Время ближайшего напоминания вне базы: проверка раз в минуту не будит базу зря */
  nextDue?: NextDueStore | null;
  /** отметки «новостей нет»: пустые опросы отвечаются без базы (см. quiet.ts); null — всегда спрашивать базу */
  marks?: MarkStore | null;
  /** Отправка писем; null — почта не настроена */
  mail?: Mailer | null;
  /** адрес поддержки (по умолчанию SUPPORT_EMAIL или MAIL_FROM) */
  supportEmail?: string;
  /** владельцы: видят все обращения и отвечают на них (по умолчанию ADMIN_EMAILS через запятую) */
  adminEmails?: string[];
  /** бесплатная модель для голосовых команд; null — не настроена */
  ai?: Ai | null;
  /** модель с картинками для «Текст с фото» (POST /ai/ocr); null — не настроена */
  vision?: Vision | null;
  /** страница по ссылке («Сохранить статью»); в тестах — заглушка */
  fetchPage?: FetchPage;
  /** запросов к модели в день на пользователя (AI_DAILY_LIMIT, по умолчанию 100) */
  aiDailyLimit?: number;
  /** запросов к модели в день на всех (AI_GLOBAL_DAILY, по умолчанию 3000) — бесплатная квота общая */
  aiGlobalLimit?: number;
  /** хост push-сервиса допустим (в тестах — любой) */
  pushHostOk?: (host: string) => boolean;
  /** место в облаке на пользователя, байт */
  quotaBytes?: number;
  /** открытые ключи Google и Apple для проверки входа; в тестах — свои */
  jwks?: FetchJwks;
  /** вход через Google и Apple (по умолчанию из переменных окружения) */
  sso?: SsoConfig;
  /** Telegram-бот поддержки (TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID); null — не подключён */
  telegram?: TgConfig | null;
}

export interface SsoConfig {
  /** OAuth-клиент Google «Веб-приложение» (GOOGLE_CLIENT_ID) */
  googleClientId?: string;
  /** Services ID «Войти с Apple» для веба и Android (APPLE_SERVICES_ID) */
  appleServicesId?: string;
  /** bundle id приложения для iPhone: системное окно Apple выдаёт токен для него */
  appleBundleIds?: string[];
  /** внешний адрес этого сервера — для redirect_uri (PUBLIC_URL; иначе из заголовка Host) */
  publicUrl?: string;
}

const VAPID_SUBJECT = 'https://kiray228.github.io/2mind/';
/** Push-сервисы браузеров: подписка на другой адрес — не подписка (иначе сервер слал бы запросы куда угодно) */
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^android\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /^([a-z0-9-]+\.)*push\.apple\.com$/, /^([a-z0-9-]+\.)*notify\.windows\.com$/];
const pushHostDefault = (host: string) => PUSH_HOSTS.some((re) => re.test(host));
const MAX_DEVICES = 10;
/** место в облаке на пользователя */
const QUOTA_BYTES = 300 * 1024 * 1024;
/** писем в сутки на весь сервис (бесплатный тариф почты — 300); часть — только для восстановления пароля */
const MAIL_DAILY = 280;
const MAIL_DAILY_OTHER = 150;
const MAX_ITEM_BYTES = 8 * 1024 * 1024;
const MAX_SCHEDULE = 500;
const PULL_LIMIT = 300;
const PULL_BYTES = 4 * 1024 * 1024;
/** Облачные копии: не чаще раза в час; хранятся все за последние сутки и по одной на день за 30 дней */
const SNAPSHOT_EVERY = '55 minutes';
const KEEP_DAYS = 30;
/**
 * Отметке ближайшего напоминания верим, только когда она «отстоялась»: свежую мог затереть параллельный запрос
 * с устаревшим значением — проверка идёт в базу и исправляет. Старше 3 часов тоже не верим (вдруг запись не удалась):
 * напоминание тогда опоздает, но не пропадёт — отправляются наступившие за последние 6 часов.
 * Ежеминутно базу не трогаем: иначе она не засыпает (бесплатный лимит Neon).
 */
const NEXT_DUE_SETTLE = 90_000;
const NEXT_DUE_MAX_AGE = 3 * 3600_000;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Access-Control-Max-Age': '86400',
};

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS } });

async function body<T>(request: Request): Promise<T> {
  try {
    return (await request.json()) as T;
  } catch {
    throw new HttpError(400, 'Некорректный запрос');
  }
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** Строка из тела запроса: не строка (число, объект) — пустая, а не ошибка 500 */
const str = (v: unknown) => (typeof v === 'string' ? v : '');

export function createApp(deps: Deps) {
  const { sql } = deps;
  const now = deps.now ?? Date.now;
  const push = deps.push ?? ((sub, payload, keys) => sendPush(sub, payload, keys, VAPID_SUBJECT));
  const nextDue = deps.nextDue ?? null;
  const quiet = createQuiet(deps.marks ?? null, now);
  const mail = deps.mail === undefined ? envMailer() : deps.mail;
  /** куда приходят обращения в поддержку */
  const supportTo = deps.supportEmail ?? process.env.SUPPORT_EMAIL ?? process.env.MAIL_FROM ?? '';
  const admins = new Set((deps.adminEmails ?? (process.env.ADMIN_EMAILS ?? '').split(',')).map((x) => x.trim().toLowerCase()).filter(Boolean));
  const ai = deps.ai === undefined ? envAi() : deps.ai;
  const vision = deps.vision === undefined ? envVision() : deps.vision;
  const aiDailyLimit = deps.aiDailyLimit ?? (Number(process.env.AI_DAILY_LIMIT) || 100);
  const fetchPage = deps.fetchPage ?? ((url: string) => fetchPublicPage(url));
  const aiGlobalLimit = deps.aiGlobalLimit ?? (Number(process.env.AI_GLOBAL_DAILY) || 3000);
  const pushHostOk = deps.pushHostOk ?? pushHostDefault;
  const quotaBytes = deps.quotaBytes ?? QUOTA_BYTES;
  const ssoCfg: SsoConfig = deps.sso ?? {
    googleClientId: process.env.GOOGLE_CLIENT_ID,
    appleServicesId: process.env.APPLE_SERVICES_ID,
    publicUrl: process.env.PUBLIC_URL,
  };
  const appleBundles = ssoCfg.appleBundleIds ?? ['app.twomind.mindmap'];
  const tg = deps.telegram === undefined ? envTelegram() : deps.telegram;
  const jwkOf = jwksCache(deps.jwks ?? defaultFetchJwks, now);

  /** Отметить событие и вернуть, сколько их за окно (запись до подсчёта — параллельные запросы не проскочат) */
  async function hit(bucket: string, key: string, windowSec: number): Promise<number> {
    await sql.query(`INSERT INTO rate_hits (bucket, key) VALUES ($1, $2)`, [bucket, key]);
    const r = await sql.query(`SELECT count(*) FROM rate_hits WHERE bucket = $1 AND key = $2 AND at > now() - make_interval(secs => $3::float8)`, [bucket, key, windowSec]);
    return Number(r[0]?.[0] ?? 0);
  }
  /**
   * Адрес клиента (за прокси Neon); пусто — ограничение по IP не применяется.
   * Внутренний адрес — это адрес прокси, а не клиента: по нему не ограничиваем (иначе лимит стал бы общим на всех).
   */
  const ipOf = (request: Request) => {
    // последний адрес дописал прокси (первые клиент может подставить сам)
    const list = (request.headers.get('x-forwarded-for') ?? '').split(',').map((x) => x.trim()).filter(Boolean);
    const ip = list[list.length - 1] || request.headers.get('x-real-ip') || '';
    return ip && isPublicIp(ip) ? ip : '';
  };
  /** Ограничение по IP: limit событий за окно */
  async function limitIp(request: Request, bucket: string, limit: number, windowSec: number, message: string) {
    const ip = ipOf(request);
    if (ip && (await hit(bucket, ip, windowSec)) > limit) throw new HttpError(429, message);
  }
  /** Письмо в пределах суточного бюджета; reset — восстановление пароля (ему оставлен запас) */
  async function mailBudget(kind: 'reset' | 'other'): Promise<boolean> {
    return (await hit('mail', 'all', 86400)) <= (kind === 'reset' ? MAIL_DAILY : MAIL_DAILY_OTHER);
  }
  /** Хэш для отсутствующего пользователя: вход занимает столько же времени (нельзя узнать, есть ли аккаунт) */
  let dummyHash: Promise<string> | null = null;

  /** Запись отметки не удалась — проверка идёт в базу, пока не запишется */
  let nextDueBroken = false;

  async function writeNextDue(value: number | null | undefined) {
    const ok = await nextDue!.set(value, now()).catch(() => false);
    nextDueBroken = !ok;
  }

  /**
   * Записать время ближайшего неотправленного напоминания.
   * lowerOnly — после смены расписания: отметку только понижаем (более позднее значение от параллельного
   * запроса не затрёт раннее). mark — отметка, прочитанная проверкой: совпадает — не переписываем, пусть «отстоится».
   */
  async function refreshNextDue(opts: { lowerOnly?: boolean; mark?: NextDueMark } = {}) {
    if (!nextDue) return;
    try {
      const r = await sql.query(
        `SELECT (extract(epoch FROM min(fire_at)) * 1000)::bigint FROM push_queue WHERE sent_at IS NULL AND fire_at > now() - interval '6 hours'`,
      );
      const next = r[0]?.[0] ? Number(r[0][0]) : null;
      if (opts.lowerOnly) {
        const cur = nextDueBroken ? undefined : await nextDue.get();
        if (cur?.at !== undefined && (cur.next === next || (cur.next !== null && (next === null || cur.next < next)))) return;
      } else {
        const m = opts.mark;
        if (!nextDueBroken && m?.at !== undefined && m.next === next && now() - m.at < NEXT_DUE_MAX_AGE) return;
      }
      await writeNextDue(next);
    } catch {
      await writeNextDue(undefined);
    }
  }

  let ready: Promise<void> | null = null;
  const init = () =>
    (ready ??= ensureSchema(sql).catch((e) => {
      ready = null;
      throw e;
    }));

  let vapid: VapidKeys | null = null;
  async function vapidKeys(): Promise<VapidKeys> {
    if (vapid) return vapid;
    const rows = await sql.query(`SELECT value FROM meta WHERE key = 'vapid'`);
    if (rows[0]?.[0]) return (vapid = JSON.parse(rows[0][0]) as VapidKeys);
    // первый запуск: создаём ключи; при гонке двух запросов побеждает первый записанный
    await sql.query(`INSERT INTO meta (key, value) VALUES ('vapid', $1::jsonb) ON CONFLICT DO NOTHING`, [
      JSON.stringify(generateVapidKeys()),
    ]);
    const again = await sql.query(`SELECT value FROM meta WHERE key = 'vapid'`);
    return (vapid = JSON.parse(again[0][0]!) as VapidKeys);
  }

  // ---------- Аккаунты ----------

  /** вход без запросов дольше стольких дней — недействителен (украденный старый токен не работает вечно) */
  const SESSION_IDLE_DAYS = 180;

  async function createSession(userId: string, request: Request) {
    const token = newToken();
    await sql.query(`INSERT INTO sessions (token_hash, user_id, agent) VALUES ($1, $2, $3)`, [
      tokenHash(token),
      userId,
      (request.headers.get('user-agent') ?? '').slice(0, 200),
    ]);
    return token;
  }

  async function userOf(request: Request): Promise<{ id: string; email: string; name: string }> {
    const auth = request.headers.get('authorization') ?? '';
    if (!auth.toLowerCase().startsWith('bearer ')) throw new HttpError(401, 'Войдите в аккаунт');
    // вход, которым не пользовались SESSION_IDLE_DAYS дней, больше не действует (каждый запрос продлевает срок)
    const rows = await sql.query(
      `UPDATE sessions s SET last_used_at = now() FROM users u
       WHERE s.token_hash = $1 AND u.id = s.user_id AND s.last_used_at > now() - make_interval(days => $2)
       RETURNING u.id, u.email, u.name`,
      [tokenHash(auth.slice(7).trim()), SESSION_IDLE_DAYS],
    );
    if (!rows[0]) throw new HttpError(401, 'Сессия истекла — войдите снова');
    const [id, email, name] = rows[0] as string[];
    return { id, email, name };
  }

  async function register(request: Request) {
    const b = await body<{ email?: string; password?: string; name?: string }>(request);
    const email = str(b.email).trim().toLowerCase();
    const password = str(b.password);
    const name = str(b.name).trim().slice(0, 80);
    if (!EMAIL.test(email) || email.length > 200) throw new HttpError(400, 'Проверьте email');
    if (password.length < 8) throw new HttpError(400, 'Пароль — минимум 8 символов');
    if (password.length > 200) throw new HttpError(400, 'Слишком длинный пароль');
    await limitIp(request, 'register', 10, 3600, 'Слишком много регистраций — попробуйте через час');
    let rows: Row[];
    try {
      rows = await sql.query(`INSERT INTO users (email, name, pass_hash) VALUES ($1, $2, $3) RETURNING id`, [
        email,
        name,
        await hashPassword(password),
      ]);
    } catch (e) {
      const err = e as { code?: string; message?: string };
      if (err.code === '23505' || /duplicate key/i.test(err.message ?? '')) throw new HttpError(409, 'Этот email уже зарегистрирован — войдите');
      throw e;
    }
    const id = rows[0][0]!;
    return json({ token: await createSession(id, request), user: { id, email, name } }, 201);
  }

  async function login(request: Request) {
    const b = await body<{ email?: string; password?: string }>(request);
    const email = str(b.email).trim().toLowerCase();
    // перебор паролей по многим адресам с одного адреса — тоже ограничен
    await limitIp(request, 'login', 40, 900, 'Слишком много попыток входа — подождите 15 минут');
    // сначала записываем попытку, потом считаем: параллельные запросы не проскочат лимит
    const mine = await sql.query(`INSERT INTO auth_failures (email) VALUES ($1) RETURNING ctid`, [email]);
    const fails = await sql.query(
      `SELECT count(*) FROM auth_failures WHERE email = $1 AND at > now() - interval '15 minutes'`,
      [email],
    );
    if (Number(fails[0]?.[0] ?? 0) > 10) {
      // отклонённая попытка блокировку не продлевает
      await sql.query(`DELETE FROM auth_failures WHERE ctid = $1::tid`, [mine[0][0]]);
      throw new HttpError(429, 'Слишком много попыток — подождите 15 минут');
    }
    const rows = await sql.query(`SELECT id, name, pass_hash FROM users WHERE email = $1`, [email]);
    const user = rows[0] as string[] | undefined;
    // неудачная попытка уже записана; без аккаунта — та же проверка «вхолостую» (время ответа одинаковое)
    if (!user) {
      await verifyPassword(str(b.password), await (dummyHash ??= hashPassword('нет такого пользователя')));
      throw new HttpError(401, 'Неверный email или пароль');
    }
    // аккаунт из входа через Google/Apple: пароля нет — подсказать, как войти
    if (!user[2]) throw new HttpError(401, 'Этот аккаунт создан через Google или Apple — войдите так же или задайте пароль через «Забыли пароль?»');
    if (!(await verifyPassword(str(b.password), user[2]))) throw new HttpError(401, 'Неверный email или пароль');
    await sql.query(`DELETE FROM auth_failures WHERE email = $1`, [email]);
    return json({ token: await createSession(user[0], request), user: { id: user[0], email, name: user[1] } });
  }

  // ---------- Вход через Google и Apple ----------

  /** Секрет для подписи метки запроса: создаётся при первом входе и живёт в базе (как ключи push) */
  let ssoSecret: string | null = null;
  async function stateSecret(): Promise<string> {
    if (ssoSecret) return ssoSecret;
    await sql.query(`INSERT INTO meta (key, value) VALUES ('sso', $1::jsonb) ON CONFLICT DO NOTHING`, [
      JSON.stringify({ secret: randomBytes(32).toString('base64url') }),
    ]);
    const rows = await sql.query(`SELECT value FROM meta WHERE key = 'sso'`);
    return (ssoSecret = (JSON.parse(rows[0][0]!) as { secret: string }).secret);
  }

  /** Для каких клиентов провайдера выдан токен: веб/Android — наш клиент, iPhone — ещё и bundle id */
  const clientOf = (p: Provider) => (p === 'google' ? ssoCfg.googleClientId : ssoCfg.appleServicesId);

  const publicUrl = (request: Request) =>
    (ssoCfg.publicUrl || `https://${request.headers.get('host') ?? new URL(request.url).host}`).replace(/\/+$/, '');

  const redirect = (location: string) => new Response(null, { status: 303, headers: { Location: location, 'Cache-Control': 'no-store' } });

  /** Кнопка «Войти через …»: на страницу провайдера */
  async function ssoStart(request: Request, url: URL, provider: string) {
    const ret = url.searchParams.get('return') ?? '';
    if (!returnOk(ret)) throw new HttpError(400, 'Неверный адрес возврата');
    if (provider !== 'google' && provider !== 'apple') return redirect(withResult(ret, 'sso_error', 'Неизвестный способ входа'));
    const client = clientOf(provider);
    if (!client) return redirect(withResult(ret, 'sso_error', provider === 'google' ? 'Вход через Google пока не настроен' : 'Вход через Apple пока не настроен'));
    await limitIp(request, 'sso', 60, 900, 'Слишком много попыток входа — подождите 15 минут');
    const nonce = randomBytes(16).toString('base64url');
    const state = signState({ p: provider, r: ret, n: nonce, e: now() + 15 * 60_000 }, await stateSecret());
    const q = new URLSearchParams({
      client_id: client,
      redirect_uri: publicUrl(request) + '/auth/sso/callback',
      response_mode: 'form_post',
      nonce,
      state,
      ...(provider === 'google'
        ? { response_type: 'id_token', scope: 'openid email profile', prompt: 'select_account' }
        : { response_type: 'code id_token', scope: 'name email' }),
    });
    return redirect(`${PROVIDERS[provider].authorize}?${q}`);
  }

  /** Наш пользователь для входа у провайдера: уже связан → он; есть аккаунт с этим email → связать; иначе новый */
  async function ssoUser(provider: Provider, sub: string, email: string, verified: boolean, name: string): Promise<{ id: string; created: boolean }> {
    const linked = await sql.query(`SELECT user_id FROM user_logins WHERE provider = $1 AND subject = $2`, [provider, sub]);
    if (linked[0]) return { id: linked[0][0]!, created: false };
    if (!email || !EMAIL.test(email)) throw new SsoError(provider === 'apple' ? 'Apple не передал email — войдите по почте' : 'Google не передал email — войдите по почте');
    // чужой непроверенный адрес не даёт входа в существующий аккаунт
    if (!verified) throw new SsoError('Почта этого аккаунта не подтверждена — войдите по почте');
    let id: string;
    let created = false;
    const byEmail = await sql.query(`SELECT id FROM users WHERE email = $1`, [email]);
    if (byEmail[0]) id = byEmail[0][0]!;
    else {
      // без пароля: войти можно через провайдера, а пароль задать потом («Забыли пароль?» или в настройках)
      const rows = await sql.query(
        `INSERT INTO users (email, name, pass_hash) VALUES ($1, $2, '') ON CONFLICT (email) DO NOTHING RETURNING id`,
        [email, name],
      );
      if (rows[0]) {
        id = rows[0][0]!;
        created = true;
      } else id = (await sql.query(`SELECT id FROM users WHERE email = $1`, [email]))[0][0]!;
    }
    await sql.query(`INSERT INTO user_logins (provider, subject, user_id, email) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`, [provider, sub, id, email]);
    return { id, created };
  }

  /** Ответ провайдера (form_post): проверить токен, выдать одноразовый код и вернуть в приложение */
  async function ssoCallback(request: Request) {
    let form: URLSearchParams;
    try {
      form = new URLSearchParams(await request.text());
    } catch {
      throw new HttpError(400, 'Некорректный запрос');
    }
    let st;
    try {
      st = readState(form.get('state') ?? '', await stateSecret(), now());
    } catch (e) {
      throw new HttpError(400, e instanceof Error ? e.message : 'Вход устарел — попробуйте ещё раз');
    }
    // отменили на странице провайдера — молча назад
    if (form.get('error')) return redirect(withResult(st.r, 'sso_error', 'cancel'));
    try {
      await limitIp(request, 'sso', 60, 900, 'Слишком много попыток входа — подождите 15 минут');
      const client = clientOf(st.p);
      if (!client) throw new SsoError('Вход не настроен');
      const claims = await verifyIdToken(form.get('id_token') ?? '', st.p, [client], jwkOf, now());
      if (claims.nonce !== st.n) throw new SsoError('Вход устарел — попробуйте ещё раз');
      const name = claims.name || (st.p === 'apple' ? appleName(form.get('user')) : '');
      const user = await ssoUser(st.p, claims.sub, claims.email, claims.emailVerified, name);
      const code = newToken();
      await sql.query(`INSERT INTO sso_codes (code_hash, user_id, created) VALUES ($1, $2, $3)`, [tokenHash(code), user.id, user.created]);
      return redirect(withResult(st.r, 'sso', code));
    } catch (e) {
      if (!(e instanceof SsoError) && !(e instanceof HttpError)) console.error(e);
      const msg = e instanceof SsoError || e instanceof HttpError ? e.message : 'Не удалось войти — попробуйте ещё раз';
      return redirect(withResult(st.r, 'sso_error', msg));
    }
  }

  async function userReply(id: string, created: boolean, request: Request) {
    const rows = await sql.query(`SELECT email, name FROM users WHERE id = $1`, [id]);
    if (!rows[0]) throw new HttpError(401, 'Аккаунт не найден');
    const [email, name] = rows[0] as string[];
    return json({ token: await createSession(id, request), user: { id, email, name }, ...(created ? { created: true } : {}) }, created ? 201 : 200);
  }

  /** Одноразовый код из адреса возврата → сессия (код живёт 5 минут) */
  async function ssoRedeem(request: Request) {
    const b = await body<{ code?: string }>(request);
    await limitIp(request, 'sso-redeem', 60, 900, 'Слишком много попыток входа — подождите 15 минут');
    const rows = await sql.query(
      `DELETE FROM sso_codes WHERE code_hash = $1 RETURNING user_id, created, created_at > now() - interval '5 minutes'`,
      [tokenHash(str(b.code))],
    );
    const row = rows[0];
    // логические значения приходят текстом: 't' / 'f'
    if (!row || row[2] !== 't') throw new HttpError(401, 'Вход устарел — попробуйте ещё раз');
    return userReply(row[0]!, row[1] === 't', request);
  }

  /** iPhone: системное окно «Войти с Apple» отдало id_token (получатель — bundle id); nonce — исходный, в токене его sha256 */
  async function ssoNative(request: Request) {
    const b = await body<{ provider?: string; idToken?: string; nonce?: string; name?: string }>(request);
    if (b.provider !== 'apple') throw new HttpError(400, 'Неизвестный способ входа');
    await limitIp(request, 'sso', 60, 900, 'Слишком много попыток входа — подождите 15 минут');
    try {
      const claims = await verifyIdToken(str(b.idToken), 'apple', appleBundles, jwkOf, now());
      if (!b.nonce || claims.nonce !== sha256hex(str(b.nonce))) throw new SsoError('Вход устарел — попробуйте ещё раз');
      const user = await ssoUser('apple', claims.sub, claims.email, claims.emailVerified, str(b.name).trim().slice(0, 80));
      return userReply(user.id, user.created, request);
    } catch (e) {
      if (e instanceof SsoError) throw new HttpError(401, e.message);
      throw e;
    }
  }

  /** Пароль задан (вход по почте); у вошедших через Google/Apple его может не быть */
  async function hasPassword(userId: string) {
    const rows = await sql.query(`SELECT pass_hash FROM users WHERE id = $1`, [userId]);
    return !!rows[0]?.[0];
  }

  // ---------- Поддержка: проблемы, идеи и вопросы ----------

  const FEEDBACK_KINDS = ['problem', 'idea', 'question'];
  const KIND_TITLE: Record<string, string> = { problem: 'проблема', idea: 'идея', question: 'вопрос' };

  async function sendFeedback(request: Request) {
    const user = await userOf(request);
    const b = await body<{ kind?: string; text?: string; meta?: string; image?: string; diag?: unknown; lang?: unknown }>(request);
    const kind = FEEDBACK_KINDS.includes(String(b.kind)) ? String(b.kind) : 'problem';
    const text = (b.text ?? '').trim().slice(0, 5000);
    if (text.length < 3) throw new HttpError(400, 'Опишите проблему, идею или вопрос');
    const meta = (b.meta ?? '').slice(0, 500);
    // снимок экрана: base64 JPEG/PNG до ~1.5 МБ
    let image = typeof b.image === 'string' ? b.image.replace(/^data:image\/[a-z]+;base64,/, '') : '';
    if (image && (image.length > 2_000_000 || !/^[A-Za-z0-9+/=]+$/.test(image))) image = '';
    // сведения для диагностики (последние ошибки, синхронизация) — только с согласия пользователя, до 20 КБ
    const diagText = b.diag && typeof b.diag === 'object' ? JSON.stringify(b.diag) : '';
    const diag = diagText && diagText.length <= 20_000 ? diagText : null;
    const recent = await sql.query(
      `SELECT count(*) FILTER (WHERE created_at > now() - interval '1 hour'), count(*) FROM feedback WHERE user_id = $1 AND created_at > now() - interval '1 day'`,
      [user.id],
    );
    if (Number(recent[0]?.[0] ?? 0) >= 5) throw new HttpError(429, 'Слишком много обращений за час — попробуйте позже');
    if (Number(recent[0]?.[1] ?? 0) >= 20) throw new HttpError(429, 'Слишком много обращений за сегодня — попробуйте завтра');
    const rows = await sql.query(
      `INSERT INTO feedback (user_id, email, kind, text, meta, image, diag) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [user.id, user.email, kind, text, meta, image || null, diag],
    );
    const id = String(rows[0][0]);
    if (mail && supportTo && (await mailBudget('other'))) {
      try {
        await mail(feedbackMail(supportTo, { id, kind, text, email: user.email, name: user.name, meta, image: image || undefined }));
      } catch (e) {
        console.error('feedback mail', e); // обращение сохранено в базе — письмо не главное
      }
    }
    const reply = kind === 'question' ? await autoAnswer(id, user.id, text, readUiLang(b.lang)) : undefined;
    await Promise.all([
      notifyAdmins(id, kind, text, reply?.assistant ? 'ИИ направил в Ассистент' : reply ? 'ИИ ответил' : ''),
      tgNewFeedback(id, reply),
    ]);
    return json({ id, ok: true, ...(reply ? { answer: reply.text } : {}), ...(reply?.assistant ? { assistant: true } : {}) }, 201);
  }

  /**
   * Вопрос «как сделать…» — сразу ответ бесплатной модели по справке; если в справке ответа нет — ответит человек.
   * Просьба к ИИ («распиши цели на год») — короткий ответ, что форма уходит разработчикам, а такое умеет «Ассистент».
   * lang — язык интерфейса (старые версии приложения не присылают — тогда по тексту вопроса).
   */
  async function autoAnswer(id: string, userId: string, question: string, lang?: UiLang): Promise<SupportReply | undefined> {
    if (!ai) return;
    try {
      await spendAi(userId);
      const reply = readSupportAnswer(await ai(supportPrompt(lang), question, { maxTokens: 1200 }), lang ?? guessLang(question));
      if (!reply) return;
      await sql.query(`INSERT INTO feedback_messages (feedback_id, author, text) VALUES ($1, 'ai', $2)`, [id, reply.text]);
      await sql.query(`UPDATE feedback SET status = 'answered', updated_at = now() WHERE id = $1 AND status = 'new'`, [id]);
      return reply;
    } catch (e) {
      // лимит ИИ или модель недоступна — вопрос просто ждёт ответа человека
      if (!(e instanceof HttpError)) console.error('support ai', e);
    }
  }

  // ---------- Бесплатный ИИ: голосовые команды и ИИ-функции приложения ----------

  /** Лимит на пользователя в день: бесплатная квота модели общая на всех */
  async function spendAi(userId: string) {
    const used = await sql.query(
      `INSERT INTO ai_usage (user_id, day, count) VALUES ($1, current_date, 1)
       ON CONFLICT (user_id, day) DO UPDATE SET count = ai_usage.count + 1 RETURNING count`,
      [userId],
    );
    if (Number(used[0]?.[0] ?? 0) > aiDailyLimit) throw new HttpError(429, 'Лимит ИИ на сегодня исчерпан');
    // общий лимит: бесплатная квота модели одна на всех
    const all = await sql.query(`SELECT coalesce(sum(count), 0) FROM ai_usage WHERE day = current_date`);
    if (Number(all[0]?.[0] ?? 0) > aiGlobalLimit) throw new HttpError(429, 'Бесплатный ИИ на сегодня занят — попробуйте завтра');
  }

  /** Страница по ссылке для «Сохранить статью» (только публичные сайты; считается в дневной лимит ИИ) */
  async function webPage(request: Request) {
    const user = await userOf(request);
    const b = await body<{ url?: unknown }>(request);
    const url = typeof b.url === 'string' ? b.url.trim().slice(0, 2000) : '';
    if (!url) throw new HttpError(400, 'Нет ссылки');
    await spendAi(user.id);
    try {
      return json(await fetchPage(url));
    } catch (e) {
      if (e instanceof WebError) throw new HttpError(e.status, e.message);
      console.error('web page', e);
      throw new HttpError(502, 'Не удалось открыть страницу');
    }
  }

  /** Текстовый ответ (ассистент, карты, сводки) */
  async function aiChat(request: Request) {
    const user = await userOf(request);
    if (!ai) throw new HttpError(503, 'ИИ на сервере не подключён');
    const b = await body<{ system?: unknown; messages?: unknown }>(request);
    const system = typeof b.system === 'string' ? b.system.slice(0, 120_000) : '';
    const messages = (Array.isArray(b.messages) ? b.messages : [])
      .filter((m): m is { role: string; content: string } => !!m && typeof m === 'object' && typeof (m as { content?: unknown }).content === 'string')
      .slice(-40)
      .map((m) => ({ role: m.role === 'assistant' ? ('assistant' as const) : ('user' as const), content: m.content.slice(0, 60_000) }));
    if (!messages.length || messages[messages.length - 1].role !== 'user') throw new HttpError(400, 'Пустой запрос');
    if (system.length + messages.reduce((n, m) => n + m.content.length, 0) > 200_000) throw new HttpError(413, 'Слишком длинный запрос');
    await spendAi(user.id);
    try {
      return json({ text: await ai(system, messages, { maxTokens: 8192 }) });
    } catch (e) {
      console.error('ai chat', e);
      throw new HttpError(502, 'ИИ сейчас недоступен — попробуйте через минуту');
    }
  }

  /** «Текст с фото»: снимок (base64, сжат на устройстве) → распознанный текст. Снимок нигде не сохраняется */
  async function aiOcr(request: Request) {
    const user = await userOf(request);
    if (!vision) throw new HttpError(503, 'ИИ на сервере не подключён');
    const b = await body<{ image?: unknown; mime?: unknown; lang?: unknown }>(request);
    const img = readOcrImage(b.image, b.mime);
    if ('error' in img) throw new HttpError(img.status, img.error);
    await spendAi(user.id);
    let out: string;
    try {
      out = await vision(ocrPrompt(str(b.lang)), img);
    } catch (e) {
      console.error('ai ocr', e);
      throw new HttpError(502, 'ИИ сейчас недоступен — попробуйте через минуту');
    }
    return json({ text: parseOcrText(out) });
  }


  async function aiCommand(request: Request) {
    const user = await userOf(request);
    if (!ai) throw new HttpError(503, 'ИИ на сервере не подключён');
    const b = await body<{ text?: string; today?: string; nowMin?: number; categories?: { name: string; kind: string }[]; accounts?: string[]; lists?: string[] }>(request);
    const text = (b.text ?? '').trim().slice(0, 1000);
    if (text.length < 2) throw new HttpError(400, 'Пустая команда');
    const today = /^\d{4}-\d{2}-\d{2}$/.test(b.today ?? '') ? b.today! : new Date(now()).toISOString().slice(0, 10);
    await spendAi(user.id);
    const names = (x: unknown) => (Array.isArray(x) ? x.filter((s): s is string => typeof s === 'string').map((s) => s.slice(0, 60)) : []);
    const cats = Array.isArray(b.categories)
      ? b.categories.filter((c) => c && typeof c.name === 'string').map((c) => ({ name: c.name.slice(0, 60), kind: c.kind === 'income' ? 'income' : 'expense' }))
      : [];
    const nowMin = Number.isInteger(b.nowMin) && b.nowMin! >= 0 && b.nowMin! < 1440 ? b.nowMin : undefined;
    let out: string;
    try {
      out = await ai(commandPrompt({ today, nowMin, categories: cats, accounts: names(b.accounts), lists: names(b.lists) }), text, { json: true });
    } catch (e) {
      console.error('ai', e);
      throw new HttpError(502, 'ИИ сейчас недоступен');
    }
    const parsed = parseAiJson(out) as { actions?: unknown } | unknown[] | null;
    const actions = Array.isArray(parsed) ? parsed : parsed && Array.isArray(parsed.actions) ? parsed.actions : [];
    return json({ actions: actions.slice(0, 10) });
  }

  type Msg = { author: string; text: string; at: number };

  /** Переписка по обращениям: id → сообщения по порядку (старый ответ из reply — первым ответом поддержки) */
  async function threadsOf(rows: Row[], replyCol: number, repliedCol: number): Promise<Map<string, Msg[]>> {
    const ids = rows.map((r) => r[0]!);
    const out = new Map<string, Msg[]>(ids.map((id) => [id, []]));
    if (!ids.length) return out;
    const msgs = await sql.query(
      `SELECT feedback_id, author, text, (extract(epoch FROM created_at) * 1000)::bigint FROM feedback_messages WHERE feedback_id = ANY($1::bigint[]) ORDER BY id`,
      [ids],
    );
    for (const [fid, author, text, at] of msgs) out.get(fid!)?.push({ author: author!, text: text!, at: Number(at) });
    for (const r of rows) {
      const list = out.get(r[0]!)!;
      if (r[replyCol] && !list.some((m) => m.author === 'support')) list.unshift({ author: 'support', text: r[replyCol]!, at: Number(r[repliedCol]) });
    }
    return out;
  }

  async function myFeedback(request: Request) {
    const user = await userOf(request);
    const rows = await sql.query(
      `SELECT id, kind, text, status, (extract(epoch FROM created_at) * 1000)::bigint, reply, (extract(epoch FROM replied_at) * 1000)::bigint
       FROM feedback WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50`,
      [user.id],
    );
    const threads = await threadsOf(rows, 5, 6);
    return json({
      items: rows.map(([id, kind, text, status, at]) => ({ id, kind, text, status, at: Number(at), messages: threads.get(id!) ?? [] })),
    });
  }

  /** Пользователь дописывает в своё обращение («не помогло», уточнение) — для владельца оно снова новое */
  async function userFeedbackMessage(request: Request, id: string) {
    const user = await userOf(request);
    const b = await body<{ text?: string }>(request);
    const text = str(b.text).trim().slice(0, 5000);
    if (text.length < 2) throw new HttpError(400, 'Напишите сообщение');
    const own = await sql.query(`SELECT kind FROM feedback WHERE id = $1 AND user_id = $2`, [id, user.id]);
    if (!own[0]) throw new HttpError(404, 'Обращение не найдено');
    const recent = await sql.query(
      `SELECT count(*) FROM feedback_messages m JOIN feedback f ON f.id = m.feedback_id
       WHERE f.user_id = $1 AND m.author = 'user' AND m.created_at > now() - interval '1 hour'`,
      [user.id],
    );
    if (Number(recent[0]?.[0] ?? 0) >= 20) throw new HttpError(429, 'Слишком много сообщений — попробуйте позже');
    await sql.query(`INSERT INTO feedback_messages (feedback_id, author, text) VALUES ($1, 'user', $2)`, [id, text]);
    await sql.query(`UPDATE feedback SET status = 'new', updated_at = now() WHERE id = $1`, [id]);
    await Promise.all([notifyAdmins(id, own[0][0]!, text, 'новое сообщение'), tgFollowUp(id, text)]);
    return json({ ok: true }, 201);
  }

  // ---------- Входящие поддержки (владелец) ----------

  const FEEDBACK_STATUSES = ['new', 'seen', 'planned', 'answered', 'done', 'rejected'];

  async function adminOf(request: Request) {
    const user = await userOf(request);
    if (!admins.has(user.email.toLowerCase())) throw new HttpError(403, 'Только для владельца');
    return user;
  }

  /** Все обращения: открытые (не решены и не отклонены) или все; снимки и диагностика — отдельными запросами */
  async function adminFeedback(request: Request, url: URL) {
    await adminOf(request);
    const all = url.searchParams.get('status') === 'all';
    const rows = await sql.query(
      `SELECT f.id, f.kind, f.text, f.status, (extract(epoch FROM f.created_at) * 1000)::bigint, f.email, coalesce(u.name, ''), f.meta,
              f.image IS NOT NULL, f.reply, (extract(epoch FROM f.replied_at) * 1000)::bigint, f.note, f.diag IS NOT NULL
       FROM feedback f LEFT JOIN users u ON u.id = f.user_id
       ${all ? '' : `WHERE f.status NOT IN ('done', 'rejected')`}
       ORDER BY coalesce(f.updated_at, f.created_at) DESC LIMIT 300`,
    );
    const counts = await sql.query(`SELECT status, count(*) FROM feedback GROUP BY status`);
    const threads = await threadsOf(rows, 9, 10);
    const yes = (v: string | null) => v === 't' || v === 'true';
    return json({
      items: rows.map(([id, kind, text, status, at, email, name, meta, hasImage, , , note, hasDiag]) => ({
        id,
        kind,
        text,
        status,
        at: Number(at),
        email,
        name,
        meta,
        hasImage: yes(hasImage),
        hasDiag: yes(hasDiag),
        note: note ?? '',
        messages: threads.get(id!) ?? [],
      })),
      counts: Object.fromEntries(counts.map(([st, n]) => [st, Number(n)])),
    });
  }

  /** Push владельцам о новом обращении или сообщении в нём (на все их устройства с уведомлениями); ошибки не мешают */
  async function notifyAdmins(id: string, kind: string, text: string, what = '') {
    if (!admins.size) return;
    try {
      const devices = await sql.query(
        `SELECT d.id, d.endpoint, d.p256dh, d.auth FROM devices d JOIN users u ON u.id = d.user_id WHERE lower(u.email) = ANY($1::text[])`,
        [[...admins]],
      );
      if (!devices.length) return;
      const keys = await vapidKeys();
      const payload = {
        title: `SuperMind · ${KIND_TITLE[kind] ?? 'обращение'} №${id}${what ? ` · ${what}` : ''}`,
        body: text.length > 200 ? text.slice(0, 200) + '…' : text,
        data: { inbox: '1', feedbackId: id },
      };
      await Promise.all(
        devices.map(async ([deviceId, endpoint, p256dh, auth]) => {
          try {
            const r = await push({ endpoint: endpoint!, p256dh: p256dh!, auth: auth! }, payload, keys);
            if (r.gone) await sql.query(`DELETE FROM devices WHERE id = $1`, [deviceId]);
          } catch {
            /* push-сервис недоступен — обращение всё равно во «Входящих» */
          }
        }),
      );
    } catch (e) {
      console.error('feedback push', e);
    }
  }

  async function adminFeedbackImage(request: Request, id: string) {
    await adminOf(request);
    const rows = await sql.query(`SELECT image FROM feedback WHERE id = $1`, [id]);
    if (!rows[0]?.[0]) throw new HttpError(404, 'Снимка нет');
    return json({ image: rows[0][0] });
  }

  async function adminFeedbackDiag(request: Request, id: string) {
    await adminOf(request);
    const rows = await sql.query(`SELECT diag FROM feedback WHERE id = $1`, [id]);
    if (!rows[0]?.[0]) throw new HttpError(404, 'Сведений нет');
    return json({ diag: JSON.parse(rows[0][0]) });
  }

  /** Статус и заметка-разбор (заметку видит только владелец); notify — письмо пользователю, что обращение решено */
  async function adminFeedbackPatch(request: Request, id: string) {
    await adminOf(request);
    const b = await body<{ status?: string; note?: string; notify?: boolean }>(request);
    if (b.status !== undefined && !FEEDBACK_STATUSES.includes(String(b.status))) throw new HttpError(400, 'Неизвестный статус');
    const r = await setFeedbackStatus(id, b.status ?? null, typeof b.note === 'string' ? b.note.slice(0, 20_000) : null, b.notify === true);
    if (!r) throw new HttpError(404, 'Обращение не найдено');
    return json({ ok: true, mailed: r.mailed });
  }

  /**
   * Статус и заметка (из приложения и кнопками в Telegram); null — обращения нет.
   * notify — письмо «исправлено / сделано», только при переходе в «Решено»: повторный выбор письмо не дублирует.
   */
  async function setFeedbackStatus(id: string, status: string | null, note: string | null, notify: boolean) {
    const rows = await sql.query(
      `WITH old AS (SELECT status FROM feedback WHERE id = $1)
       UPDATE feedback SET status = coalesce($2, status), note = coalesce($3, note), updated_at = now() WHERE id = $1
       RETURNING (SELECT status FROM old), email, kind, text`,
      [id, status, note],
    );
    if (!rows[0]) return null;
    const [was, email, kind, text] = rows[0] as string[];
    let mailed = false;
    if (notify && status === 'done' && was !== 'done' && mail && email && (await mailBudget('other'))) {
      try {
        await mail(doneMail(email, { id, kind, text, replyTo: supportTo || undefined }));
        mailed = true;
      } catch (e) {
        console.error('done mail', e);
      }
    }
    return { mailed, was, kind };
  }

  /** Ответ пользователю: сообщение в переписке (видно в «Мои обращения») и письмо */
  async function adminFeedbackReply(request: Request, id: string) {
    await adminOf(request);
    const b = await body<{ text?: string; status?: string }>(request);
    const text = str(b.text).trim().slice(0, 5000);
    if (text.length < 2) throw new HttpError(400, 'Напишите ответ');
    const status = b.status && FEEDBACK_STATUSES.includes(b.status) ? b.status : 'answered';
    const r = await replyFeedback(id, text, status);
    if (!r) throw new HttpError(404, 'Обращение не найдено');
    return json({ ok: true, mailed: r.mailed });
  }

  /** Ответ поддержки (из приложения или реплаем в Telegram): в переписку и письмом; null — обращения нет */
  async function replyFeedback(id: string, text: string, status = 'answered') {
    const rows = await sql.query(
      `UPDATE feedback SET reply = $2, replied_at = now(), status = $3, updated_at = now() WHERE id = $1 RETURNING email, kind, text`,
      [id, text, status],
    );
    if (!rows[0]) return null;
    await sql.query(`INSERT INTO feedback_messages (feedback_id, author, text) VALUES ($1, 'support', $2)`, [id, text]);
    const [email, kind, original] = rows[0] as string[];
    let mailed = false;
    if (mail && email && (await mailBudget('other'))) {
      try {
        await mail(replyMail(email, { id, kind, text: original, reply: text, replyTo: supportTo || undefined }));
        mailed = true;
      } catch (e) {
        console.error('reply mail', e); // ответ сохранён и виден в приложении
      }
    }
    return { email, mailed };
  }

  // ---------- Telegram-бот поддержки (src/telegram.ts) ----------

  /** Обращение для карточки; null — нет такого */
  async function cardInfo(id: string): Promise<(CardInfo & { image: string | null }) | null> {
    const rows = await sql.query(
      `SELECT f.kind, f.text, f.email, coalesce(u.name, ''), f.meta, f.status, f.diag IS NOT NULL, f.image
       FROM feedback f LEFT JOIN users u ON u.id = f.user_id WHERE f.id = $1`,
      [id],
    );
    if (!rows[0]) return null;
    const [kind, text, email, name, meta, status, hasDiag, image] = rows[0];
    return { id, kind: kind!, text: text!, email: email!, name: name!, meta: meta!, status: status!, hasDiag: hasDiag === 't' || hasDiag === 'true', image };
  }

  /** Сообщение владельцу в Telegram; ошибки Telegram не мешают обращению — оно уже в базе */
  async function tgSend(chatId: number, html: string, extra: Record<string, unknown> = {}): Promise<number | undefined> {
    if (!tg) return;
    try {
      const r = (await tg.api('sendMessage', { chat_id: chatId, text: html, parse_mode: 'HTML', link_preview_options: { is_disabled: true }, ...extra })) as {
        message_id?: number;
      };
      return r?.message_id;
    } catch (e) {
      console.error('telegram', e instanceof Error ? e.message : e);
    }
  }

  async function tgNewFeedback(id: string, reply?: SupportReply) {
    if (!tg) return;
    try {
      const f = await cardInfo(id);
      if (!f) return;
      const html = newCard({ ...f, ai: reply?.text, assistant: reply?.assistant });
      await Promise.all(
        tg.chats.map(async (chat) => {
          const mid = await tgSend(chat, html, { reply_markup: statusKeyboard(id, f.kind, f.status) });
          if (f.image && mid) {
            await tg.api('sendPhoto', photoForm(chat, f.image, `${tgTag(id)} · снимок экрана`, mid)).catch((e) => console.error('telegram photo', e instanceof Error ? e.message : e));
          }
        }),
      );
    } catch (e) {
      console.error('telegram feedback', e);
    }
  }

  async function tgFollowUp(id: string, text: string) {
    if (!tg) return;
    try {
      const f = await cardInfo(id);
      if (!f) return;
      const html = followUpCard({ id, kind: f.kind, email: f.email, original: f.text, text });
      await Promise.all(tg.chats.map((chat) => tgSend(chat, html, { reply_markup: statusKeyboard(id, f.kind, f.status) })));
    } catch (e) {
      console.error('telegram follow-up', e);
    }
  }

  /**
   * Вебхук Telegram (POST /telegram). Отвечаем 200 всегда, кроме чужого секрета: иначе Telegram повторяет.
   * Повтор того же update_id (Telegram не дождался ответа) не исполняется дважды.
   */
  async function telegramWebhook(request: Request) {
    if (!tg) throw new HttpError(404, 'Не найдено');
    if (!sameSecret(request.headers.get('x-telegram-bot-api-secret-token'), tg.secret)) throw new HttpError(403, 'Нет доступа');
    const ok = json({ ok: true });
    const update = (await request.json().catch(() => null)) as TgUpdate | null;
    if (!update) return ok;
    try {
      if (Number.isSafeInteger(update.update_id) && (await hit('tg-update', String(update.update_id), 86400)) > 1) return ok;
      if (update.callback_query) await tgCallback(update.callback_query);
      else if (update.message) await tgMessage(update.message);
    } catch (e) {
      console.error('telegram webhook', e);
    }
    return ok;
  }

  async function tgCallback(cb: TgCallback) {
    const answer = (text = '') => tg!.api('answerCallbackQuery', { callback_query_id: cb.id, text: text.slice(0, 190) }).catch(() => {});
    const chat = cb.message?.chat.id;
    const st = parseStatusCallback(cb.data);
    if (!st || !chat || !tg!.chats.includes(chat)) return answer();
    const r = await setFeedbackStatus(st.id, st.status, null, st.mail);
    if (!r) return answer(`Обращения №${st.id} нет`);
    await answer(`№${st.id}: ${STATUS_NAME[st.status]}${st.mail ? (r.mailed ? ' · письмо ушло' : ' · письмо не ушло') : ''}`);
    await tg!.api('editMessageReplyMarkup', { chat_id: chat, message_id: cb.message!.message_id, reply_markup: statusKeyboard(st.id, r.kind, st.status) }).catch(() => {});
  }

  async function tgMessage(msg: TgMessage) {
    const chat = msg.chat.id;
    const text = (msg.text ?? '').trim();
    if (!tg!.chats.includes(chat)) {
      // посторонний нашёл бота: ничего не исполняем, только подсказка (и только в личном чате)
      if (msg.chat.type === 'private' && text) {
        await tgSend(chat, 'Это служебный бот SuperMind. Написать нам можно в приложении: «Ещё» → «Поддержка».\n\nThis is a SuperMind staff bot. To contact us, use the app: More → Support.');
      }
      return;
    }
    const replyTo = { reply_parameters: { message_id: msg.message_id, allow_sending_without_reply: true } };
    const id = feedbackOfReply(msg);
    if (id) {
      if (!text) return void (await tgSend(chat, 'Ответить пользователю можно только текстом.', replyTo));
      if (text.length < 2) return void (await tgSend(chat, 'Слишком короткий ответ.', replyTo));
      const r = await replyFeedback(id, text.slice(0, 5000));
      await tgSend(
        chat,
        !r
          ? `Обращения №${id} нет.`
          : r.mailed
            ? `✅ Ответ на №${id} отправлен: в приложении («Мои обращения») и письмом на ${tgEsc(r.email)}. ${tgTag(id)}`
            : `✅ Ответ на №${id} сохранён и виден в приложении, но письмо не ушло${r.email ? '' : ' (у пользователя нет почты)'}. ${tgTag(id)}`,
        replyTo,
      );
      return;
    }
    if (/^\/open(@\w+)?$/i.test(text)) return void (await tgSend(chat, await openList()));
    const one = /^\/fb_?(\d{1,18})(@\w+)?$/i.exec(text);
    if (one) {
      const f = await cardInfo(one[1]);
      if (!f) return void (await tgSend(chat, `Обращения №${one[1]} нет.`));
      const rows = await sql.query(`SELECT id, reply, (extract(epoch FROM replied_at) * 1000)::bigint FROM feedback WHERE id = $1`, [one[1]]);
      const msgs = await threadsOf(rows, 1, 2);
      return void (await tgSend(chat, threadCard(f, msgs.get(one[1]) ?? []), { reply_markup: statusKeyboard(f.id, f.kind, f.status) }));
    }
    if (msg.reply_to_message) return void (await tgSend(chat, 'Не понял, к какому обращению ответ: ответьте реплаем на карточку с меткой #fb<номер>.', replyTo));
    await tgSend(chat, TG_HELP);
  }

  /** Открытые обращения (не решены и не отклонены): новые сверху */
  async function openList(): Promise<string> {
    const rows = await sql.query(
      `SELECT id, kind, status, email, text FROM feedback WHERE status NOT IN ('done', 'rejected')
       ORDER BY (status = 'new') DESC, coalesce(updated_at, created_at) DESC LIMIT 25`,
    );
    const counts = await sql.query(`SELECT count(*) FILTER (WHERE status = 'new'), count(*) FROM feedback WHERE status NOT IN ('done', 'rejected')`);
    const [fresh, total] = (counts[0] ?? ['0', '0']).map(Number);
    if (!rows.length) return '✅ Открытых обращений нет.';
    const one = (s: string) => s.replace(/\s+/g, ' ').trim();
    const lines = rows.map(([id, kind, status, email, text]) => {
      const t = one(text!);
      return `${status === 'new' ? '🔴' : (STATUS_NAME[status!] ?? '').split(' ')[0] || '•'} /fb${id} ${KIND_ICON[kind!] ?? ''} ${tgEsc(email!)}\n   ${tgEsc(t.length > 90 ? t.slice(0, 90) + '…' : t)}`;
    });
    return `<b>Открытые обращения: ${total}</b>, новых: ${fresh}${total > rows.length ? ` (показаны ${rows.length})` : ''}\n\n${lines.join('\n')}`;
  }

  // ---------- Отчёты об ошибках приложения (без входа: текст ошибки, стек, версия, устройство) ----------

  /** новых ошибок (отпечатков) в сутки — больше не принимаем, известные продолжают считаться */
  const ERRORS_NEW_PER_DAY = 300;
  const ERROR_STATUSES = ['new', 'seen', 'planned', 'done', 'ignored'];
  /** Одинаковые ошибки с разными числами, адресами и именами файлов сборки — один отпечаток */
  const normErr = (s: string) =>
    s
      .replace(/https?:\/\/[^\s)]*\//g, '')
      .replace(/-[A-Za-z0-9_]{6,}\.js/g, '.js')
      .replace(/:\d+:\d+/g, '')
      .replace(/\d+/g, '#');
  const errorPrint = (message: string, stack: string) => tokenHash(`${normErr(message)}|${normErr(stack.split('\n').slice(0, 4).join('\n'))}`).slice(0, 32);

  async function reportErrors(request: Request) {
    const b = await body<{ errors?: unknown }>(request);
    const list = (Array.isArray(b.errors) ? b.errors : []).slice(0, 10).filter((e): e is Record<string, unknown> => !!e && typeof e === 'object');
    if (!list.length) return json({ ok: true });
    await limitIp(request, 'errors', 60, 3600, 'Слишком много отчётов — попробуйте позже');
    const fresh = await sql.query(`SELECT count(*) FROM client_errors WHERE first_at > now() - interval '1 day'`);
    let room = ERRORS_NEW_PER_DAY - Number(fresh[0]?.[0] ?? 0);
    for (const e of list) {
      const message = str(e.message).trim().slice(0, 500);
      if (!message) continue;
      const stack = str(e.stack).slice(0, 3000);
      const version = str(e.version).slice(0, 20);
      const platform = str(e.platform).slice(0, 100);
      const count = Math.min(100, Math.max(1, Math.floor(Number(e.count) || 1)));
      const fp = errorPrint(message, stack);
      const known = await sql.query(
        `UPDATE client_errors SET count = count + $3, last_at = now(), platform = $4 WHERE fingerprint = $1 AND version = $2 RETURNING id`,
        [fp, version, count, platform],
      );
      if (known[0] || room <= 0) continue;
      room--;
      await sql.query(
        `INSERT INTO client_errors (fingerprint, version, message, stack, platform, view, count) VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (fingerprint, version) DO UPDATE SET count = client_errors.count + EXCLUDED.count, last_at = now()`,
        [fp, version, message, stack, platform, str(e.view).slice(0, 40), count],
      );
    }
    return json({ ok: true });
  }

  async function adminErrors(request: Request, url: URL) {
    await adminOf(request);
    const all = url.searchParams.get('status') === 'all';
    const rows = await sql.query(
      `SELECT id, message, stack, version, platform, view, count, (extract(epoch FROM first_at) * 1000)::bigint, (extract(epoch FROM last_at) * 1000)::bigint, status, note
       FROM client_errors ${all ? '' : `WHERE status NOT IN ('done', 'ignored')`} ORDER BY last_at DESC LIMIT 200`,
    );
    const counts = await sql.query(`SELECT status, count(*) FROM client_errors GROUP BY status`);
    return json({
      items: rows.map(([id, message, stack, version, platform, view, count, firstAt, lastAt, status, note]) => ({
        id,
        message,
        stack,
        version,
        platform,
        view,
        count: Number(count),
        firstAt: Number(firstAt),
        lastAt: Number(lastAt),
        status,
        note: note ?? '',
      })),
      counts: Object.fromEntries(counts.map(([st, n]) => [st, Number(n)])),
    });
  }

  async function adminErrorPatch(request: Request, id: string) {
    await adminOf(request);
    const b = await body<{ status?: string; note?: string }>(request);
    if (b.status !== undefined && !ERROR_STATUSES.includes(String(b.status))) throw new HttpError(400, 'Неизвестный статус');
    const rows = await sql.query(`UPDATE client_errors SET status = coalesce($2, status), note = coalesce($3, note) WHERE id = $1 RETURNING id`, [
      id,
      b.status ?? null,
      typeof b.note === 'string' ? b.note.slice(0, 20_000) : null,
    ]);
    if (!rows[0]) throw new HttpError(404, 'Ошибка не найдена');
    return json({ ok: true });
  }

  // ---------- Восстановление пароля: 6-значный код на почту ----------

  async function forgot(request: Request) {
    const b = await body<{ email?: string }>(request);
    const email = str(b.email).trim().toLowerCase();
    if (!EMAIL.test(email)) throw new HttpError(400, 'Проверьте email');
    if (!mail) throw new HttpError(503, 'Восстановление по почте пока не настроено — напишите в поддержку');
    await limitIp(request, 'forgot', 10, 3600, 'Слишком много запросов кода — попробуйте через час');
    // не чаще 3 писем за 15 минут и 5 в сутки на адрес (иначе код можно было бы подбирать)
    const recent = await sql.query(
      `SELECT count(*) FILTER (WHERE created_at > now() - interval '15 minutes'), count(*) FROM password_resets WHERE email = $1 AND created_at > now() - interval '1 day'`,
      [email],
    );
    if (Number(recent[0]?.[0] ?? 0) >= 3) throw new HttpError(429, 'Код уже отправлен — проверьте почту (и «Спам») или подождите 15 минут');
    if (Number(recent[0]?.[1] ?? 0) >= 5) throw new HttpError(429, 'Сегодня кодов уже достаточно — попробуйте завтра или напишите в поддержку');
    const rows = await sql.query(`SELECT name FROM users WHERE email = $1`, [email]);
    // ответ одинаковый, есть аккаунт или нет — чтобы нельзя было перебирать адреса
    if (rows[0]) {
      if (!(await mailBudget('reset'))) throw new HttpError(503, 'Сегодня письма временно не отправляются — попробуйте завтра или напишите в поддержку');
      const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
      // в письме — без имени: его задаёт кто угодно при регистрации, а письмо уходит от имени SuperMind
      try {
        await mail(resetMail(email, '', code));
      } catch (e) {
        console.error('mail', e);
        throw new HttpError(502, 'Не удалось отправить письмо — попробуйте позже');
      }
      // код — только после отправки: неотправленный код подбирать бессмысленно
      await sql.query(`INSERT INTO password_resets (email, code_hash, expires_at) VALUES ($1, $2, now() + interval '15 minutes')`, [
        email,
        tokenHash(`${email}|${code}`),
      ]);
    } else {
      await sql.query(`INSERT INTO password_resets (email, code_hash, expires_at, used) VALUES ($1, '', now(), true)`, [email]);
    }
    return json({ ok: true });
  }

  async function reset(request: Request) {
    const b = await body<{ email?: string; code?: string; password?: string }>(request);
    const email = str(b.email).trim().toLowerCase();
    const code = str(b.code).replace(/\D/g, '');
    const password = str(b.password);
    if (password.length < 8) throw new HttpError(400, 'Пароль — минимум 8 символов');
    if (password.length > 200) throw new HttpError(400, 'Слишком длинный пароль');
    await limitIp(request, 'reset', 30, 3600, 'Слишком много попыток — попробуйте через час');
    // попытка засчитывается и проверяется одним запросом: параллельные запросы не превысят 5 попыток
    const rows = await sql.query(
      `UPDATE password_resets SET attempts = attempts + 1
       WHERE email = $1 AND NOT used AND expires_at > now() AND attempts < 5
         AND created_at = (SELECT max(created_at) FROM password_resets WHERE email = $1 AND NOT used AND expires_at > now())
       RETURNING code_hash`,
      [email],
    );
    if (!rows[0]) {
      const fresh = await sql.query(`SELECT 1 FROM password_resets WHERE email = $1 AND NOT used AND expires_at > now() LIMIT 1`, [email]);
      if (!fresh[0]) throw new HttpError(400, 'Код устарел — запросите новый');
      throw new HttpError(429, 'Слишком много попыток — запросите новый код');
    }
    if (code.length !== 6 || !rows.some((r) => tokenHash(`${email}|${code}`) === r[0])) throw new HttpError(400, 'Неверный код');
    await sql.query(`UPDATE password_resets SET used = true WHERE email = $1`, [email]);
    const u = await sql.query(`UPDATE users SET pass_hash = $2 WHERE email = $1 RETURNING id, name`, [email, await hashPassword(password)]);
    if (!u[0]) throw new HttpError(400, 'Код устарел — запросите новый');
    const [id, name] = u[0] as string[];
    // все устройства выходят: пароль сменён
    await sql.query(`DELETE FROM sessions WHERE user_id = $1`, [id]);
    await quiet.changed(id);
    await sql.query(`DELETE FROM auth_failures WHERE email = $1`, [email]);
    return json({ token: await createSession(id, request), user: { id, email, name } });
  }

  async function logout(request: Request) {
    const session = sessionOf(request);
    if (session) {
      await sql.query(`DELETE FROM sessions WHERE token_hash = $1`, [session]);
      await quiet.forget(session);
    }
    return json({ ok: true });
  }

  async function changePassword(request: Request) {
    const user = await userOf(request);
    const b = await body<{ oldPassword?: string; newPassword?: string }>(request);
    const rows = await sql.query(`SELECT pass_hash FROM users WHERE id = $1`, [user.id]);
    const next = str(b.newPassword);
    // вошёл через Google/Apple и пароля ещё нет — задаёт первый, старый не нужен
    if (rows[0][0] && !(await verifyPassword(str(b.oldPassword), rows[0][0]))) throw new HttpError(401, 'Текущий пароль неверный');
    if (next.length < 8) throw new HttpError(400, 'Новый пароль — минимум 8 символов');
    if (next.length > 200) throw new HttpError(400, 'Слишком длинный пароль');
    await sql.query(`UPDATE users SET pass_hash = $2 WHERE id = $1`, [user.id, await hashPassword(next)]);
    // остальные устройства выйдут из аккаунта
    const token = tokenHash((request.headers.get('authorization') ?? '').slice(7).trim());
    await sql.query(`DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2`, [user.id, token]);
    await quiet.changed(user.id);
    return json({ ok: true });
  }

  async function deleteAccount(request: Request) {
    const user = await userOf(request);
    const b = await body<{ password?: string; email?: string }>(request);
    const rows = await sql.query(`SELECT pass_hash FROM users WHERE id = $1`, [user.id]);
    if (rows[0][0]) {
      if (!(await verifyPassword(str(b.password), rows[0][0]))) throw new HttpError(401, 'Неверный пароль');
    } else if (str(b.email).trim().toLowerCase() !== user.email.toLowerCase()) {
      // без пароля (вход через Google/Apple) — подтверждение своим email
      throw new HttpError(401, 'Введите email этого аккаунта');
    }
    await sql.query(`DELETE FROM users WHERE id = $1`, [user.id]);
    await quiet.changed(user.id);
    return json({ ok: true });
  }

  // ---------- Синхронизация ----------

  /** Хэш токена входа из заголовка; пусто — без входа */
  const sessionOf = (request: Request) => {
    const auth = request.headers.get('authorization') ?? '';
    return auth.toLowerCase().startsWith('bearer ') ? tokenHash(auth.slice(7).trim()) : '';
  };
  const sinceOf = (url: URL) => Math.max(0, Number(url.searchParams.get('since') ?? 0) || 0);

  /** Опрос «есть новое?», на который ответ точно «нет»: базу не будим */
  async function pullQuiet(request: Request, url: URL) {
    const session = sessionOf(request);
    const since = sinceOf(url);
    // since = 0 — первая загрузка; fresh — человек нажал «Синхронизировать»
    if (!session || !since || url.searchParams.has('fresh')) return null;
    return (await quiet.nothingNew(session, since)) ? json({ items: [], cursor: since, more: false }) : null;
  }

  async function pull(request: Request, url: URL) {
    const startedAt = now();
    const user = await userOf(request);
    const since = sinceOf(url);
    // сначала размеры, потом значения только выбранных: страница ограничена и числом, и размером
    // (иначе несколько больших карт с фото подряд делали ответ базы неподъёмным, и загрузка застревала навсегда)
    const sizes = await sql.query(
      `SELECT seq, coalesce(octet_length(value::text), 0) FROM kv WHERE user_id = $1 AND seq > $2 ORDER BY seq LIMIT $3`,
      [user.id, since, PULL_LIMIT + 1],
    );
    let take = 0;
    let bytes = 0;
    for (const r of sizes.slice(0, PULL_LIMIT)) {
      bytes += Number(r[1] ?? 0);
      if (take > 0 && bytes > PULL_BYTES) break;
      take++;
    }
    const more = sizes.length > take;
    const lastSeq = take ? Number(sizes[take - 1][0]) : since;
    const rows = take
      ? await sql.query(`SELECT key, value, updated_at, deleted, seq FROM kv WHERE user_id = $1 AND seq > $2 AND seq <= $3 ORDER BY seq`, [user.id, since, lastSeq])
      : [];
    const items = rows.map(([key, value, updatedAt, deleted, seq]) => ({
      key,
      value: value == null ? null : JSON.parse(value),
      updatedAt: Number(updatedAt),
      deleted: deleted === 't' || deleted === 'true',
      seq: Number(seq),
    }));
    const cursor = items.length ? items[items.length - 1].seq : since;
    if (!more && cursor) await quiet.readAll(sessionOf(request), user.id, cursor, startedAt);
    return json({ items, cursor, more });
  }

  // ================= Ссылки на карты =================

  const SHARE_ROLES = new Set(['view', 'edit']);
  /** ссылок на одну карту (обе роли и пересозданные после отзыва) */
  const MAX_SHARE_LINKS = 20;

  /** Карта владельца из его данных: null — удалена; locked — с паролем (по ссылке не открыть) */
  async function ownerDoc(ownerId: string, docId: string) {
    const rows = await sql.query(`SELECT value, seq, deleted FROM kv WHERE user_id = $1 AND key = $2`, [ownerId, `doc:${docId}`]);
    const r = rows[0];
    if (!r || r[2] === 't' || r[2] === 'true' || r[0] == null) return null;
    const doc = JSON.parse(r[0]) as Record<string, unknown> | null;
    if (!doc || typeof doc !== 'object') return null;
    return { doc, seq: Number(r[1]), locked: 'locked' in doc };
  }

  /** Владелец создаёт ссылку: на каждую роль — одна действующая (повторный запрос возвращает её же) */
  async function createShare(request: Request) {
    const user = await userOf(request);
    const b = await body<{ docId?: string; role?: string }>(request);
    const docId = str(b.docId);
    const role = str(b.role);
    if (!docId || docId.length > 100 || !SHARE_ROLES.has(role)) throw new HttpError(400, 'Неверный запрос');
    const d = await ownerDoc(user.id, docId);
    if (!d) throw new HttpError(404, 'Карта ещё не в облаке — подождите синхронизацию и попробуйте снова');
    if (d.locked) throw new HttpError(400, 'Карту с паролем нельзя открыть по ссылке — сначала снимите пароль');
    const have = await sql.query(
      `SELECT token FROM map_shares WHERE owner_id = $1 AND doc_id = $2 AND role = $3 AND revoked_at IS NULL LIMIT 1`,
      [user.id, docId, role],
    );
    if (have[0]) return json({ token: have[0][0], role });
    const count = await sql.query(`SELECT count(*) FROM map_shares WHERE owner_id = $1 AND doc_id = $2`, [user.id, docId]);
    if (Number(count[0]?.[0] ?? 0) >= MAX_SHARE_LINKS) throw new HttpError(429, 'Слишком много ссылок на эту карту');
    const token = randomBytes(16).toString('base64url');
    await sql.query(`INSERT INTO map_shares (token, owner_id, doc_id, role) VALUES ($1, $2, $3, $4)`, [token, user.id, docId, role]);
    return json({ token, role });
  }

  /** Действующие ссылки владельца на карту и сколько человек по ним заходило */
  async function listShares(request: Request, url: URL) {
    const user = await userOf(request);
    const docId = url.searchParams.get('docId') ?? '';
    const rows = await sql.query(
      `SELECT s.token, s.role, s.created_at, (SELECT count(*) FROM map_share_members m WHERE m.token = s.token)
       FROM map_shares s WHERE s.owner_id = $1 AND s.doc_id = $2 AND s.revoked_at IS NULL ORDER BY s.created_at`,
      [user.id, docId],
    );
    return json({ links: rows.map(([token, role, createdAt, people]) => ({ token, role, createdAt, people: Number(people) })) });
  }

  /** Отозвать ссылку: по ней больше не открыть, у получателей карта пропадает из списка */
  async function revokeShare(request: Request, token: string) {
    const user = await userOf(request);
    const rows = await sql.query(
      `UPDATE map_shares SET revoked_at = now() WHERE token = $1 AND owner_id = $2 AND revoked_at IS NULL RETURNING token`,
      [token, user.id],
    );
    if (!rows[0]) throw new HttpError(404, 'Ссылка не найдена');
    await sql.query(`DELETE FROM map_share_members WHERE token = $1`, [token]);
    return json({ ok: true });
  }

  async function activeShare(token: string) {
    const rows = await sql.query(
      `SELECT s.owner_id, s.doc_id, s.role, u.name, u.email FROM map_shares s JOIN users u ON u.id = s.owner_id
       WHERE s.token = $1 AND s.revoked_at IS NULL`,
      [token],
    );
    if (!rows[0]) throw new HttpError(404, 'Ссылка больше не действует — попросите владельца прислать новую');
    const [ownerId, docId, role, name, email] = rows[0] as string[];
    return { ownerId, docId, role: role as 'view' | 'edit', owner: { name: name || email.split('@')[0] } };
  }

  /** Открыть карту по ссылке: свою — просто её id; чужую — карта, право и владелец (и запомнить в «Моих картах») */
  async function openShare(request: Request, token: string) {
    const user = await userOf(request);
    const s = await activeShare(token);
    if (s.ownerId === user.id) return json({ own: true, docId: s.docId, role: s.role });
    const d = await ownerDoc(s.ownerId, s.docId);
    if (!d) throw new HttpError(404, 'Владелец удалил эту карту');
    if (d.locked) throw new HttpError(403, 'Владелец поставил на карту пароль — по ссылке она больше не открывается');
    await sql.query(
      `INSERT INTO map_share_members (token, user_id) VALUES ($1, $2) ON CONFLICT (token, user_id) DO UPDATE SET opened_at = now()`,
      [token, user.id],
    );
    return json({ own: false, token, docId: s.docId, role: s.role, owner: s.owner, doc: d.doc, seq: d.seq });
  }

  /**
   * Правка по ссылке: карта записывается в данные владельца (его устройства получат её обычной синхронизацией).
   * baseSeq — версия, которую видел редактор: если карту тем временем изменили, ответ 409 с новой версией.
   */
  async function saveShared(request: Request, token: string) {
    // правят только вошедшие: так видно, что это аккаунт, а не случайный робот со ссылкой
    await userOf(request);
    const s = await activeShare(token);
    if (s.role !== 'edit') throw new HttpError(403, 'По этой ссылке карту можно только смотреть');
    const b = await body<{ doc?: Record<string, unknown>; baseSeq?: number }>(request);
    const doc = b.doc;
    if (!doc || typeof doc !== 'object' || doc.id !== s.docId || 'locked' in doc) throw new HttpError(400, 'Неверная карта');
    const value = JSON.stringify(doc);
    if (value.length > MAX_ITEM_BYTES) throw new HttpError(413, 'Карта слишком большая');
    const cur = await ownerDoc(s.ownerId, s.docId);
    if (!cur) throw new HttpError(404, 'Владелец удалил эту карту');
    if (cur.locked) throw new HttpError(403, 'Владелец поставил на карту пароль — по ссылке она больше не открывается');
    const used = await sql.query(`SELECT coalesce(sum(octet_length(value::text)), 0) FROM kv WHERE user_id = $1 AND key <> $2`, [
      s.ownerId,
      `doc:${s.docId}`,
    ]);
    if (Number(used[0]?.[0] ?? 0) + Buffer.byteLength(value) > quotaBytes) throw new HttpError(413, 'У владельца карты закончилось место в облаке');
    const base = Math.max(0, Number(b.baseSeq) || 0);
    if (base !== cur.seq) return json({ ok: false, error: 'Карту изменили — обновляю', doc: cur.doc, seq: cur.seq }, 409);
    await autoSnapshot(s.ownerId);
    await quiet.changed(s.ownerId);
    const rows = await sql.query(
      `WITH u AS (UPDATE users SET kv_seq = coalesce(kv_seq, 0) + 1 WHERE id = $1 RETURNING kv_seq)
       UPDATE kv SET value = $3::jsonb, updated_at = $4, deleted = false, seq = u.kv_seq
       FROM u WHERE kv.user_id = $1 AND kv.key = $2 AND kv.seq = $5 AND NOT kv.deleted
       RETURNING kv.seq`,
      [s.ownerId, `doc:${s.docId}`, value, Math.round(Number(doc.updatedAt) || now()), base],
    );
    await quiet.changed(s.ownerId);
    if (rows[0]) return json({ ok: true, seq: Number(rows[0][0]) });
    // карту изменили, пока здесь правили: свежая версия — клиенту, он сольёт и повторит
    const fresh = await ownerDoc(s.ownerId, s.docId);
    return json({ ok: false, error: 'Карту изменили — обновляю', doc: fresh?.doc ?? null, seq: fresh?.seq ?? 0 }, 409);
  }

  /** Чужие карты, открытые по ссылкам: для «Моих карт» с подписью владельца */
  async function sharedWithMe(request: Request) {
    const user = await userOf(request);
    const rows = await sql.query(
      `SELECT s.token, s.doc_id, s.role, u.name, u.email, kv.value->>'title', kv.updated_at
       FROM map_share_members m
       JOIN map_shares s ON s.token = m.token AND s.revoked_at IS NULL
       JOIN users u ON u.id = s.owner_id
       JOIN kv ON kv.user_id = s.owner_id AND kv.key = 'doc:' || s.doc_id AND NOT kv.deleted AND NOT (kv.value ? 'locked')
       WHERE m.user_id = $1 AND s.owner_id <> $1
       ORDER BY kv.updated_at DESC LIMIT 200`,
      [user.id],
    );
    const maps = rows.map(([token, docId, role, name, email, title, updatedAt]) => ({
      token,
      docId,
      role,
      owner: { name: name || (email ?? '').split('@')[0] },
      title: title ?? '',
      updatedAt: Number(updatedAt),
    }));
    return json({ maps });
  }

  /** Получатель убирает чужую карту из своего списка (ссылка продолжает действовать) */
  async function leaveShare(request: Request, token: string) {
    const user = await userOf(request);
    await sql.query(`DELETE FROM map_share_members WHERE token = $1 AND user_id = $2`, [token, user.id]);
    return json({ ok: true });
  }

  /**
   * Запись с оптимистической блокировкой: изменение принимается, только если клиент видел
   * последнюю версию ключа (baseSeq). Иначе — конфликт: клиент заберёт свежую версию, сольёт и повторит.
   */
  async function pushItems(request: Request) {
    const user = await userOf(request);
    const announced = quiet.changed(user.id);
    const b = await body<{ items?: { key: string; value: unknown; updatedAt: number; deleted?: boolean; baseSeq?: number }[] }>(
      request,
    );
    // перед первым за час изменением уже сохранённого — копия того, что было (защита от ошибочной синхронизации);
    // новые ключи ничего не затирают — для них копия не нужна
    const list = (Array.isArray(b.items) ? b.items : [])
      .slice(0, 200)
      .filter((i) => i && typeof i.key === 'string' && i.key && i.key.length <= 300)
      .map((item) => ({ item, value: item.deleted ? null : JSON.stringify(item.value ?? null) }));
    // размер проверяем до записи: иначе часть пачки уже записана, а клиент повторит её как конфликт
    const big = list.find((x) => x.value && x.value.length > MAX_ITEM_BYTES);
    if (big) throw new HttpError(413, `Слишком большой объект: ${big.item.key}`);
    // место в облаке: сколько будет после записи (заменяемые ключи — вместо старых значений)
    const incoming = list.reduce((n, x) => n + Buffer.byteLength(x.value ?? ''), 0);
    if (incoming > 0) {
      const keys = list.map((x) => x.item.key);
      const used = await sql.query(
        `SELECT coalesce(sum(octet_length(value::text)), 0), coalesce(sum(octet_length(value::text)) FILTER (WHERE key = ANY($2::text[])), 0) FROM kv WHERE user_id = $1`,
        [user.id, keys],
      );
      const after = Number(used[0]?.[0] ?? 0) - Number(used[0]?.[1] ?? 0) + incoming;
      if (after > quotaBytes) throw new HttpError(413, 'Место в облаке закончилось — удалите большие карты или фото из заметок');
    }
    if (list.some((x) => Number(x.item.baseSeq) > 0)) await autoSnapshot(user.id);
    await announced;
    const results: { key: string; ok: boolean; seq?: number }[] = [];
    for (const { item, value } of list) {
      const base = Math.max(0, Number(item.baseSeq) || 0);
      // номер изменения — свой у каждого пользователя и под блокировкой его строки: номера фиксируются
      // строго по порядку, и загрузка «всё новее N» не пропустит запись, зафиксированную позже меньшего номера
      const rows = await sql.query(
        `WITH u AS (UPDATE users SET kv_seq = coalesce(kv_seq, 0) + 1 WHERE id = $1 RETURNING kv_seq)
         INSERT INTO kv (user_id, key, value, updated_at, deleted, seq)
         SELECT $1, $2, $3::jsonb, $4, $5, u.kv_seq FROM u
         ON CONFLICT (user_id, key) DO UPDATE
           SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at, deleted = EXCLUDED.deleted, seq = EXCLUDED.seq
           WHERE kv.seq = $6
         RETURNING seq`,
        [user.id, item.key, value, Math.round(Number(item.updatedAt) || now()), !!item.deleted, base],
      );
      results.push(rows[0] ? { key: item.key, ok: true, seq: Number(rows[0][0]) } : { key: item.key, ok: false });
    }
    await quiet.changed(user.id);
    return json({ results });
  }

  // ---------- Облачные копии ----------

  /** Копия всех данных пользователя целиком внутри базы (без передачи по сети) */
  async function snapshot(userId: string, reason: string) {
    const rows = await sql.query(
      `INSERT INTO snapshots (user_id, reason, keys, bytes, data)
       SELECT $1, $2, count(*), coalesce(sum(length(value::text)), 0), jsonb_object_agg(key, value)
       FROM kv WHERE user_id = $1 AND NOT deleted
       HAVING count(*) > 0
       RETURNING id`,
      [userId, reason],
    );
    // старше суток — первая и последняя копии каждого дня (первая — ещё «до» беды), ручные — все; старше 30 дней — прочь
    await sql.query(
      `DELETE FROM snapshots s WHERE s.user_id = $1 AND (
         s.created_at < now() - make_interval(days => $2)
         OR (s.created_at < now() - interval '1 day' AND s.reason = 'auto'
             AND s.id <> (SELECT x.id FROM snapshots x WHERE x.user_id = $1 AND date_trunc('day', x.created_at) = date_trunc('day', s.created_at)
                          ORDER BY x.created_at DESC LIMIT 1)
             AND s.id <> (SELECT x.id FROM snapshots x WHERE x.user_id = $1 AND date_trunc('day', x.created_at) = date_trunc('day', s.created_at)
                          ORDER BY x.created_at ASC LIMIT 1)))`,
      [userId, KEEP_DAYS],
    );
    return rows[0]?.[0] ?? null;
  }

  async function autoSnapshot(userId: string) {
    const rows = await sql.query(
      `SELECT 1 FROM snapshots WHERE user_id = $1 AND reason = 'auto' AND created_at > now() - interval '${SNAPSHOT_EVERY}' LIMIT 1`,
      [userId],
    );
    if (!rows[0]) await snapshot(userId, 'auto');
  }

  async function listSnapshots(request: Request) {
    const user = await userOf(request);
    const rows = await sql.query(
      `SELECT id, (extract(epoch FROM created_at) * 1000)::bigint, reason, keys, bytes
       FROM snapshots WHERE user_id = $1 ORDER BY created_at DESC`,
      [user.id],
    );
    return json({
      snapshots: rows.map(([id, at, reason, keys, bytes]) => ({ id, at: Number(at), reason, keys: Number(keys), bytes: Number(bytes) })),
    });
  }

  async function getSnapshot(request: Request, id: string) {
    const user = await userOf(request);
    if (!/^\d+$/.test(id)) throw new HttpError(404, 'Копия не найдена');
    const rows = await sql.query(`SELECT data, (extract(epoch FROM created_at) * 1000)::bigint FROM snapshots WHERE id = $1 AND user_id = $2`, [
      id,
      user.id,
    ]);
    if (!rows[0]) throw new HttpError(404, 'Копия не найдена');
    return json({ id, at: Number(rows[0][1]), data: JSON.parse(rows[0][0]!) });
  }

  async function manualSnapshot(request: Request) {
    const user = await userOf(request);
    const today = await sql.query(`SELECT count(*) FROM snapshots WHERE user_id = $1 AND reason = 'manual' AND created_at > now() - interval '1 day'`, [user.id]);
    if (Number(today[0]?.[0] ?? 0) >= 5) throw new HttpError(429, 'Сегодня копий уже 5 — автоматические копии делаются и так');
    const id = await snapshot(user.id, 'manual');
    if (!id) throw new HttpError(400, 'В облаке пока нет данных — дождитесь синхронизации');
    return json({ id });
  }

  // ---------- Устройства и push ----------

  async function registerDevice(request: Request) {
    const b = await body<{ subscription?: { endpoint?: string; keys?: { p256dh?: string; auth?: string } }; platform?: string }>(
      request,
    );
    const s = b.subscription;
    if (!s?.endpoint?.startsWith('https://') || !s.keys?.p256dh || !s.keys.auth)
      throw new HttpError(400, 'Нет подписки на уведомления');
    if (typeof s.endpoint !== 'string' || s.endpoint.length > 1000 || typeof s.keys.p256dh !== 'string' || s.keys.p256dh.length > 200 || typeof s.keys.auth !== 'string' || s.keys.auth.length > 100)
      throw new HttpError(400, 'Нет подписки на уведомления');
    let host = '';
    try {
      host = new URL(s.endpoint).hostname.toLowerCase();
    } catch {
      /* не адрес */
    }
    if (!pushHostOk(host)) throw new HttpError(400, 'Неизвестный сервис уведомлений');
    // только с входом: иначе кто угодно мог бы завалить очередь напоминаний
    const userId = (await userOf(request)).id;
    const secret = newToken();
    const rows = await sql.query(
      `INSERT INTO devices (secret_hash, user_id, endpoint, p256dh, auth, platform)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (endpoint) DO UPDATE SET secret_hash = EXCLUDED.secret_hash, user_id = EXCLUDED.user_id,
         p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth, platform = EXCLUDED.platform, last_seen = now()
       RETURNING id`,
      [tokenHash(secret), userId, s.endpoint, s.keys.p256dh, s.keys.auth, String(b.platform ?? '').slice(0, 40)],
    );
    // не больше 10 устройств на аккаунт: самые давние уходят
    await sql.query(
      `DELETE FROM devices WHERE user_id = $1 AND id NOT IN (SELECT id FROM devices WHERE user_id = $1 ORDER BY last_seen DESC LIMIT $2)`,
      [userId, MAX_DEVICES],
    );
    return json({ deviceId: rows[0][0], secret });
  }

  async function deviceOf(id: string, secret: string | undefined) {
    if (!/^[0-9a-f-]{36}$/i.test(id) || !secret) throw new HttpError(401, 'Устройство не найдено');
    const rows = await sql.query(
      `UPDATE devices SET last_seen = now() WHERE id = $1 AND secret_hash = $2 RETURNING id, endpoint, p256dh, auth`,
      [id, tokenHash(secret)],
    );
    if (!rows[0]) throw new HttpError(401, 'Устройство не найдено — включите уведомления заново');
    const [, endpoint, p256dh, auth] = rows[0] as string[];
    return { id, endpoint, p256dh, auth };
  }

  /** Полностью заменяет будущие напоминания устройства (клиент присылает расписание на 3 недели). */
  async function schedule(request: Request, id: string) {
    const b = await body<{ secret?: string; items?: { id: string; at: number; title: string; body?: string; data?: object }[] }>(
      request,
    );
    await deviceOf(id, b.secret);
    const t = now();
    const items = (b.items ?? [])
      .filter((i) => i && typeof i.id === 'string' && i.id.length <= 300 && Number.isFinite(i.at) && i.at > t - 60_000)
      .slice(0, MAX_SCHEDULE);
    await sql.query(`DELETE FROM push_queue WHERE device_id = $1 AND sent_at IS NULL`, [id]);
    if (items.length) {
      // одна вставка: расписание передаём JSON-массивом
      await sql.query(
        `INSERT INTO push_queue (device_id, item_id, fire_at, payload)
         SELECT $1::uuid, x->>'i', to_timestamp((x->>'a')::float8 / 1000), x->'p'
         FROM jsonb_array_elements($2::jsonb) AS x
         ON CONFLICT (device_id, item_id) DO NOTHING`,
        [
          id,
          JSON.stringify(
            items.map((i) => ({
              // время входит в ключ: перенесённое напоминание — новое, уже отправленное не повторится
              i: `${i.id}@${Math.round(i.at)}`,
              a: i.at,
              // данные действия (id задачи, дата) — маленькие; лишнее не храним
              p: { title: String(i.title).slice(0, 200), body: String(i.body ?? '').slice(0, 500), data: JSON.stringify(i.data ?? {}).length <= 2000 ? (i.data ?? {}) : {} },
            })),
          ),
        ],
      );
    }
    await refreshNextDue({ lowerOnly: true });
    return json({ scheduled: items.length });
  }

  async function testPush(request: Request, id: string) {
    const b = await body<{ secret?: string }>(request);
    const device = await deviceOf(id, b.secret);
    const result = await push(
      device,
      { title: 'SuperMind', body: 'Уведомления работают — напоминания придут, даже когда приложение закрыто', data: {} },
      await vapidKeys(),
    );
    if (result.gone) await sql.query(`DELETE FROM devices WHERE id = $1`, [id]);
    // код ответа push-сервиса наружу не отдаём
    return json({ ok: result.status < 300 });
  }

  async function removeDevice(request: Request, id: string) {
    const b = await body<{ secret?: string }>(request);
    await deviceOf(id, b.secret);
    await sql.query(`DELETE FROM devices WHERE id = $1`, [id]);
    return json({ ok: true });
  }

  /** Раз в минуту: отправить наступившие напоминания (не старше 6 часов). */
  async function cron() {
    let mark: NextDueMark | undefined;
    if (nextDue) {
      mark = nextDueBroken ? undefined : await nextDue.get();
      const age = mark?.at === undefined ? Infinity : now() - mark.at;
      const settled = age >= NEXT_DUE_SETTLE && age < NEXT_DUE_MAX_AGE;
      const next = !mark ? 'неизвестно' : mark.next === null ? 'нет' : new Date(mark.next).toISOString();
      // ничего не наступило — базу не трогаем
      if (mark && settled && (mark.next === null || mark.next > now() + 20_000)) {
        console.log(`cron: пропуск, ближайшее ${next}`);
        return json({ skipped: true, next: mark.next });
      }
      console.log(`cron: проверка базы (ближайшее ${next}${mark && !settled ? ', отметка не отстоялась' : ''})`);
    }
    await init();
    const keys = await vapidKeys();
    const due = await sql.query(
      `UPDATE push_queue q SET sent_at = now()
       FROM devices d
       WHERE q.device_id = d.id AND q.sent_at IS NULL AND q.fire_at <= now() AND q.fire_at > now() - interval '6 hours'
         AND (q.device_id, q.item_id) IN (
           -- не больше 10 за раз с одного устройства: одно устройство с сотнями напоминаний не задержит остальных
           SELECT device_id, item_id FROM (
             SELECT device_id, item_id, fire_at, row_number() OVER (PARTITION BY device_id ORDER BY fire_at) AS rn
             FROM push_queue WHERE sent_at IS NULL AND fire_at <= now() AND fire_at > now() - interval '6 hours') x
           WHERE rn <= 10 ORDER BY fire_at LIMIT 300)
       RETURNING d.id, d.endpoint, d.p256dh, d.auth, q.payload`,
    );
    let sent = 0;
    const gone = new Set<string>();
    await Promise.all(
      due.map(async ([deviceId, endpoint, p256dh, auth, payload]) => {
        if (gone.has(deviceId!)) return;
        try {
          const r = await push({ endpoint: endpoint!, p256dh: p256dh!, auth: auth! }, JSON.parse(payload!), keys);
          if (r.gone) gone.add(deviceId!);
          else if (r.status < 300) sent++;
        } catch {
          /* сеть push-сервиса — напоминание пропускаем, следующие уйдут */
        }
      }),
    );
    for (const id of gone) await sql.query(`DELETE FROM devices WHERE id = $1`, [id]);
    // уборка: старые отправленные и просроченные
    await sql.query(`DELETE FROM push_queue WHERE fire_at < now() - interval '2 days'`);
    await sql.query(`DELETE FROM auth_failures WHERE at < now() - interval '1 day'`);
    await sql.query(`DELETE FROM password_resets WHERE created_at < now() - interval '1 day'`);
    await sql.query(`DELETE FROM sso_codes WHERE created_at < now() - interval '1 hour'`);
    await sql.query(`DELETE FROM rate_hits WHERE at < now() - interval '2 days'`);
    await sql.query(`DELETE FROM client_errors WHERE last_at < now() - interval '90 days'`);
    await refreshNextDue({ mark });
    console.log(`cron: наступило ${due.length}, отправлено ${sent}`);
    return json({ due: due.length, sent, removedDevices: gone.size });
  }

  async function route(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';
    const m = request.method;
    if (m === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    if (m === 'GET' && path === '/') return json({ ok: true, service: 'supermind' });

    // Function Trigger: прокси Neon удаляет клиентские x-neon-*, значит заголовок — от Neon.
    // До init(): обычно проверка не трогает базу вовсе
    if (m === 'POST' && path === '/cron') {
      const id = request.headers.get('x-neon-trigger-invocation-id');
      const b = await body<{ invocation_id?: string }>(request);
      if (!id || b.invocation_id !== id) throw new HttpError(401, 'Только для расписания');
      return cron();
    }
    // тоже до init(): пустой опрос не будит базу
    if (m === 'GET' && path === '/sync') {
      const none = await pullQuiet(request, url);
      if (none) return none;
    }
    await init();
    if (m === 'POST' && path === '/auth/register') return register(request);
    if (m === 'POST' && path === '/auth/login') return login(request);
    if (m === 'POST' && path === '/auth/logout') return logout(request);
    if (m === 'POST' && path === '/auth/forgot') return forgot(request);
    if (m === 'POST' && path === '/feedback') return sendFeedback(request);
    if (m === 'GET' && path === '/feedback') return myFeedback(request);
    if (m === 'POST' && path === '/errors') return reportErrors(request);
    if (m === 'POST' && path === '/telegram') return telegramWebhook(request);
    const own = path.match(/^\/feedback\/(\d{1,18})\/messages$/);
    if (own && m === 'POST') return userFeedbackMessage(request, own[1]);
    if (m === 'POST' && path === '/ai/command') return aiCommand(request);
    if (m === 'POST' && path === '/ai/chat') return aiChat(request);
    if (m === 'POST' && path === '/ai/ocr') return aiOcr(request);
    if (m === 'POST' && path === '/web/page') return webPage(request);
    if (m === 'POST' && path === '/auth/reset') return reset(request);
    if (m === 'POST' && path === '/auth/password') return changePassword(request);
    if (m === 'GET' && path === '/auth/me') {
      const user = await userOf(request);
      return json({ user, password: await hasPassword(user.id), ...(admins.has(user.email.toLowerCase()) ? { admin: true } : {}) });
    }
    const sso = /^\/auth\/sso\/(google|apple|[a-z]{1,20})$/.exec(path);
    if (sso && m === 'GET') return ssoStart(request, url, sso[1]);
    if (m === 'POST' && path === '/auth/sso/callback') return ssoCallback(request);
    if (m === 'POST' && path === '/auth/sso/redeem') return ssoRedeem(request);
    if (m === 'POST' && path === '/auth/sso/native') return ssoNative(request);
    if (m === 'GET' && path === '/admin/feedback') return adminFeedback(request, url);
    const fb = path.match(/^\/admin\/feedback\/(\d{1,18})(\/image|\/reply|\/diag)?$/);
    if (fb && m === 'GET' && fb[2] === '/image') return adminFeedbackImage(request, fb[1]);
    if (fb && m === 'GET' && fb[2] === '/diag') return adminFeedbackDiag(request, fb[1]);
    if (fb && m === 'PATCH' && !fb[2]) return adminFeedbackPatch(request, fb[1]);
    if (fb && m === 'POST' && fb[2] === '/reply') return adminFeedbackReply(request, fb[1]);
    if (m === 'GET' && path === '/admin/errors') return adminErrors(request, url);
    const er = path.match(/^\/admin\/errors\/(\d{1,18})$/);
    if (er && m === 'PATCH') return adminErrorPatch(request, er[1]);
    if (m === 'DELETE' && path === '/account') return deleteAccount(request);
    if (m === 'GET' && path === '/sync') return pull(request, url);
    if (m === 'POST' && path === '/sync') return pushItems(request);
    if (m === 'POST' && path === '/shares') return createShare(request);
    if (m === 'GET' && path === '/shares') return listShares(request, url);
    const sh = /^\/shares\/([A-Za-z0-9_-]{10,64})$/.exec(path);
    if (sh && m === 'DELETE') return revokeShare(request, sh[1]);
    const sl = /^\/s\/([A-Za-z0-9_-]{10,64})$/.exec(path);
    if (sl && m === 'GET') return openShare(request, sl[1]);
    if (sl && m === 'PUT') return saveShared(request, sl[1]);
    if (m === 'GET' && path === '/shared') return sharedWithMe(request);
    const sw = /^\/shared\/([A-Za-z0-9_-]{10,64})$/.exec(path);
    if (sw && m === 'DELETE') return leaveShare(request, sw[1]);
    if (m === 'GET' && path === '/snapshots') return listSnapshots(request);
    if (m === 'POST' && path === '/snapshots') return manualSnapshot(request);
    const snap = /^\/snapshots\/([^/]+)$/.exec(path);
    if (snap && m === 'GET') return getSnapshot(request, snap[1]);
    if (m === 'GET' && path === '/push/key') return json({ publicKey: (await vapidKeys()).publicKey });
    if (m === 'POST' && path === '/devices') return registerDevice(request);
    const dev = /^\/devices\/([^/]+)(\/schedule|\/test)?$/.exec(path);
    if (dev) {
      if (m === 'PUT' && dev[2] === '/schedule') return schedule(request, dev[1]);
      if (m === 'POST' && dev[2] === '/test') return testPush(request, dev[1]);
      if (m === 'DELETE' && !dev[2]) return removeDevice(request, dev[1]);
    }
    throw new HttpError(404, 'Не найдено');
  }

  return {
    async fetch(request: Request): Promise<Response> {
      try {
        return await route(request);
      } catch (e) {
        if (e instanceof HttpError) return json({ error: e.message }, e.status);
        console.error(e);
        return json({ error: 'Ошибка сервера — попробуйте ещё раз' }, 500);
      }
    },
  };
}
