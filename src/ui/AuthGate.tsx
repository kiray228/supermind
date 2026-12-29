/**
 * Вход обязателен: пока нет аккаунта, вместо приложения — экран входа.
 * Кроме iPhone: App Store не разрешает требовать вход, если приложение работает и без него (правило 5.1.1) —
 * там можно «Продолжить без аккаунта» (данные только на устройстве, войти можно позже в Настройках).
 * Данные на устройстве при этом не трогаются: после входа они уходят в аккаунт.
 *
 * Вид: сверху — заставка (логотип и «карта» разделов вокруг него), снизу под пальцем — способы входа:
 * Apple, Google (src/store/sso.ts) и почта. Почта открывает форму: регистрация / вход, «Забыли пароль?» —
 * код на почту (POST /auth/forgot), затем код + новый пароль (POST /auth/reset).
 */
import { useEffect, useState, type CSSProperties } from 'react';
import { openExternal, PRIVACY_URL } from './links';
import { Eye, EyeOff } from 'lucide-react';
import { EnvelopeSimple, LinkSimple, UsersThree } from '@phosphor-icons/react';
import { ArrowLeft } from './dirIcons';
import { InstallAppButton } from './InstallAppButton';
import { IconTile } from './icons';
import type { SectionId } from './sections';
import { login, register, requestReset, resetPassword, useCloud } from '../store/cloud';
import { consumeSsoHash, signInWith, ssoLabel, ssoProviders, useSso, type SsoProvider } from '../store/sso';
import { isIOSApp, isNative } from '../platform';
import { PENDING_INVITE_EVENT, PENDING_MAP_EVENT } from '../share/link';
import { quoted, t } from '../i18n/index';
import './auth.css';

type Mode = 'register' | 'login' | 'forgot' | 'reset';

const SUB: Record<Mode, string> = {
  register: t('Создайте аккаунт — карты, задачи и привычки будут в безопасности и на всех ваших устройствах.'),
  login: t('Войдите — ваши данные загрузятся с сервера.'),
  forgot: t('Укажите email аккаунта — пришлём код для нового пароля.'),
  reset: '',
};

const BUTTON: Record<Mode, string> = {
  register: t('Создать аккаунт'),
  login: t('Войти'),
  forgot: t('Отправить код'),
  reset: t('Сохранить и войти'),
};

const digits = (s: string) => s.replace(/\D/g, '');

const LOCAL_ONLY = 'sm-local-only';
export const LOCAL_ONLY_EVENT = 'sm-local-only';
/** Без аккаунта (iPhone: «Продолжить без аккаунта»): данные только на устройстве */
export function localOnly(): boolean {
  try {
    // тестовая сборка (самопроверка в CI) работает без аккаунта и на Android
    return (isIOSApp() || import.meta.env.VITE_SELFTEST === '1') && localStorage.getItem(LOCAL_ONLY) === '1';
  } catch {
    return false;
  }
}

/** Карта, присланная ссылкой (ждёт входа): в адресе или уже запомнена (share/open.ts) */
function sharedToken(): string | null {
  const m = /[#?&]map=([A-Za-z0-9_-]{10,64})/.exec(location.hash);
  if (m) return m[1];
  try {
    return sessionStorage.getItem('sm-open-map');
  } catch {
    return null;
  }
}

/** Приглашение в общий список или семейный бюджет (ждёт входа): код и, когда ответит сервер, кто приглашает */
function useInvite(): { token: string; text: string } | null {
  const [got, setGot] = useState<{ token: string; text: string } | null>(null);
  useEffect(() => {
    let off = false;
    const look = () =>
      void import('../together/invites').then(async (m) => {
        const token = m.pendingInvite();
        if (off || !token) return;
        setGot({ token, text: t('Вас пригласили — приглашение откроется сразу после входа.') });
        const v = await m.previewInvite(token);
        if (off) return;
        const o = { who: v.owner, name: quoted(v.name) };
        setGot({
          token,
          text: v.kind === 'list' ? t('{who} приглашает в общий список {name} — он откроется сразу после входа.', o) : t('{who} приглашает в семейный бюджет {name} — он откроется сразу после входа.', o),
        });
      }).catch(() => {});
    look();
    window.addEventListener(PENDING_INVITE_EVENT, look);
    return () => {
      off = true;
      window.removeEventListener(PENDING_INVITE_EVENT, look);
    };
  }, []);
  return got;
}

const PLAY_URL = 'https://play.google.com/store/apps/details?id=app.twomind.mindmap';
const APP_STORE_URL = 'https://apps.apple.com/app/id6832500680';

/** Телефон в браузере: ссылку на карту можно открыть в приложении (оно есть — откроется, нет — магазин) */
function openInApp(token: string, kind: 'map' | 'join' = 'map') {
  const ua = navigator.userAgent;
  if (/Android/i.test(ua)) {
    location.href = `intent://${kind}?${kind}=${token}#Intent;scheme=supermind;package=app.twomind.mindmap;S.browser_fallback_url=${encodeURIComponent(PLAY_URL)};end`;
    return;
  }
  // iPhone: приложения нет — страница остаётся на месте, тогда App Store
  const timer = setTimeout(() => {
    if (document.visibilityState === 'visible') location.href = APP_STORE_URL;
  }, 1600);
  document.addEventListener('visibilitychange', () => clearTimeout(timer), { once: true });
  location.href = `supermind://${kind}?${kind}=${token}`;
}
const phoneBrowser = () => !isNative() && /Android|iPhone|iPad/i.test(navigator.userAgent);

/** Разделы вокруг логотипа: угол (°) и удалённость (доля радиуса) — «карта мыслей» приложения */
const ORBIT: { s: SectionId; a: number; r: number }[] = [
  { s: 'home', a: -90, r: 1 },
  { s: 'tasks', a: -28, r: 0.82 },
  { s: 'calendar', a: 32, r: 1 },
  { s: 'habits', a: 94, r: 0.84 },
  { s: 'notes', a: 150, r: 1 },
  { s: 'finance', a: 210, r: 0.8 },
];

/** Логотип и разделы на медленной орбите; связи — изгибы, как ветки карты */
function Orbit() {
  const R = 118;
  return (
    <div className="auth-orbit" aria-hidden="true">
      <div className="auth-orbit-spin">
        <svg className="auth-orbit-lines" viewBox="-150 -150 300 300">
          <defs>
            <radialGradient id="auth-line" cx="0" cy="0" r="150" gradientUnits="userSpaceOnUse">
              <stop offset="0.25" stopColor="var(--accent)" stopOpacity="0.55" />
              <stop offset="1" stopColor="var(--accent)" stopOpacity="0.12" />
            </radialGradient>
          </defs>
          <circle className="auth-ring" r={R} />
          <circle className="auth-ring is-inner" r={R * 0.58} />
          {ORBIT.map((n, i) => {
            const rad = (n.a * Math.PI) / 180;
            const x = Math.cos(rad) * R * n.r;
            const y = Math.sin(rad) * R * n.r;
            // изгиб в сторону обхода: ветки закручены, а не прямые спицы
            const bend = ((n.a + 38) * Math.PI) / 180;
            const cx = Math.cos(bend) * R * n.r * 0.55;
            const cy = Math.sin(bend) * R * n.r * 0.55;
            return <path key={i} className="auth-branch" style={{ '--i': i } as CSSProperties} d={`M0 0 Q${cx.toFixed(1)} ${cy.toFixed(1)} ${x.toFixed(1)} ${y.toFixed(1)}`} />;
          })}
        </svg>
        {ORBIT.map((n, i) => {
          const rad = (n.a * Math.PI) / 180;
          // позиция в долях контейнера (300 — размер viewBox)
          const x = 50 + ((Math.cos(rad) * R * n.r) / 300) * 100;
          const y = 50 + ((Math.sin(rad) * R * n.r) / 300) * 100;
          return (
            <span key={n.s} className="auth-sat" style={{ left: x + '%', top: y + '%', '--i': i } as CSSProperties}>
              <span className="auth-sat-in">
                <IconTile section={n.s} size="md" />
              </span>
            </span>
          );
        })}
      </div>
      <img src="./icon.svg" alt="" className="auth-core" />
    </div>
  );
}

function GoogleLogo() {
  return (
    <svg viewBox="0 0 48 48" width="20" height="20" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

function AppleLogo() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="currentColor">
      <path d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701" />
    </svg>
  );
}

function SsoButton({ p, busy, onClick }: { p: SsoProvider; busy: SsoProvider | null; onClick: () => void }) {
  const mine = busy === p;
  return (
    <button type="button" className={`auth-btn auth-${p}${mine ? ' is-busy' : ''}`} disabled={!!busy} onClick={onClick}>
      <span className="auth-btn-ico">{mine ? <span className="auth-spin" /> : p === 'google' ? <GoogleLogo /> : <AppleLogo />}</span>
      <span className="auth-btn-txt">{mine ? t('Входим…') : ssoLabel(p)}</span>
    </button>
  );
}

function Consent() {
  return (
    <p className="auth-consent">
      {t('Продолжая, вы соглашаетесь с')}{' '}
      <a
        href={PRIVACY_URL}
        target="_blank"
        rel="noreferrer"
        onClick={(e) => {
          e.preventDefault();
          void openExternal(PRIVACY_URL);
        }}
      >
        {t('Политикой конфиденциальности')}
      </a>
    </p>
  );
}

export function AuthGate() {
  const { account, ready, error } = useCloud();
  const sso = useSso();
  const [step, setStep] = useState<'start' | 'email'>('start');
  const [mode, setMode] = useState<Mode>('register');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [skipped, setSkipped] = useState(localOnly);
  const [shared, setShared] = useState(sharedToken);
  const invite = useInvite();

  // вернулись со страницы Google/Apple (сайт): код входа в адресе
  useEffect(() => consumeSsoHash(), []);
  // приложение запустили ссылкой на карту — экран входа уже на месте, карта запомнилась чуть позже
  useEffect(() => {
    const on = () => setShared(sharedToken());
    window.addEventListener(PENDING_MAP_EVENT, on);
    return () => window.removeEventListener(PENDING_MAP_EVENT, on);
  }, []);
  // вышли из аккаунта — снова все способы входа, а не прежняя форма
  const [seen, setSeen] = useState(account);
  if (seen !== account) {
    setSeen(account);
    if (!account) setStep('start');
  }

  // сессия истекла — понятное сообщение над способами входа (вход мог быть и через Google/Apple)
  useEffect(() => {
    if (ready && !account && error) {
      setMode('login');
      setMsg(error);
    }
  }, [ready, account, error]);

  if (account || skipped) return null;
  if (!ready)
    return (
      <div className="auth-gate auth-loading" aria-busy="true">
        <img src="./icon.svg" alt="" className="auth-logo" />
      </div>
    );

  const switchTo = (m: Mode) => {
    setMode(m);
    setMsg('');
    if (m !== 'reset') setCode('');
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg('');
    if ((mode === 'register' || mode === 'reset') && password.length < 8) return setMsg(t('Пароль — минимум 8 символов'));
    if (mode === 'reset' && digits(code).length !== 6) return setMsg(t('Введите 6 цифр из письма'));
    setBusy(true);
    try {
      if (mode === 'register') await register(name.trim(), email.trim(), password);
      else if (mode === 'login') await login(email.trim(), password);
      else if (mode === 'forgot') {
        await requestReset(email.trim());
        setPassword('');
        switchTo('reset');
        return;
      } else await resetPassword(email.trim(), digits(code), password);
      setPassword('');
    } catch (err) {
      setMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const skip = () => {
    try {
      localStorage.setItem(LOCAL_ONLY, '1');
    } catch {
      /* не сохранится — спросим при следующем запуске */
    }
    // знакомство с приложением ждёт входа — без аккаунта показать сразу
    window.dispatchEvent(new Event(LOCAL_ONLY_EVENT));
    setSkipped(true);
  };

  const recovering = mode === 'forgot' || mode === 'reset';
  const sub = mode === 'reset' ? t('Код отправлен на {email}. Проверьте почту и папку «Спам».', { email: email.trim() }) : SUB[mode];
  const form = step === 'email';
  const startError = sso.error || (step === 'start' ? msg : '');

  return (
    <div className={`auth-gate${form ? ' is-form' : ''}`} role="dialog" aria-modal="true" aria-labelledby="auth-title">
      <div className="auth-glow" aria-hidden="true" />
      <div className="auth-layout">
        <header className="auth-hero">
          {!form && <InstallAppButton className="auth-download" iconSize={16} />}
          <Orbit />
          <img src="./icon.svg" alt="" className="auth-logo-sm" aria-hidden="true" />
          <h1 id="auth-title" className="auth-title">
            SuperMind
          </h1>
          <p className="auth-tagline">{t('Карты мыслей, задачи, привычки и заметки — на всех ваших устройствах')}</p>
          {invite && (
            <div className="auth-shared">
              <UsersThree size={18} weight="bold" />
              <span>{invite.text}</span>
              {phoneBrowser() && (
                <button type="button" className="auth-shared-app" onClick={() => openInApp(invite.token, 'join')}>
                  {t('Открыть в приложении')}
                </button>
              )}
            </div>
          )}
          {shared && !invite && (
            <div className="auth-shared">
              <LinkSimple size={16} weight="bold" />
              <span>{t('С вами поделились картой — она откроется сразу после входа.')}</span>
              {phoneBrowser() && (
                <button type="button" className="auth-shared-app" onClick={() => openInApp(shared)}>
                  {t('Открыть в приложении')}
                </button>
              )}
            </div>
          )}
        </header>

        <section className="auth-panel" key={step}>
          {!form ? (
            <>
              {startError && (
                <p className="auth-error" role="alert">
                  {t(startError)}
                </p>
              )}
              <div className="auth-stack">
                {ssoProviders().map((p) => (
                  <SsoButton key={p} p={p} busy={sso.busy} onClick={() => void signInWith(p)} />
                ))}
                <button
                  type="button"
                  className="auth-btn auth-mail"
                  disabled={!!sso.busy}
                  onClick={() => {
                    setStep('email');
                    // после «сессия истекла» — сразу вход, иначе регистрация
                    if (!msg) setMode('register');
                    setMsg('');
                  }}
                >
                  <span className="auth-btn-ico">
                    <EnvelopeSimple size={21} weight="bold" />
                  </span>
                  <span className="auth-btn-txt">{t('Продолжить с email')}</span>
                </button>
              </div>
              <Consent />
              {isIOSApp() && (
                <div className="auth-skip">
                  <button type="button" className="auth-link" onClick={skip}>
                    {t('Продолжить без аккаунта')}
                  </button>
                  <p className="auth-note">{t('Данные останутся только на этом iPhone. Войти и включить синхронизацию можно позже в Настройках.')}</p>
                </div>
              )}
            </>
          ) : (
            <>
              <div className="auth-form-head">
                <button
                  type="button"
                  className="auth-back"
                  onClick={() => (recovering ? switchTo('login') : (setStep('start'), setMsg('')))}
                  aria-label={recovering ? t('← Назад ко входу') : t('Назад')}
                >
                  <ArrowLeft size={20} weight="bold" />
                </button>
                {recovering ? (
                  <h2 className="auth-step">{mode === 'forgot' ? t('Восстановление пароля') : t('Новый пароль')}</h2>
                ) : (
                  <div className="segmented auth-seg" role="tablist">
                    <button type="button" role="tab" aria-selected={mode === 'register'} className={mode === 'register' ? 'active' : ''} onClick={() => switchTo('register')}>
                      {t('Регистрация')}
                    </button>
                    <button type="button" role="tab" aria-selected={mode === 'login'} className={mode === 'login' ? 'active' : ''} onClick={() => switchTo('login')}>
                      {t('Вход')}
                    </button>
                  </div>
                )}
              </div>
              <p className="auth-sub">{sub}</p>

              <form className="auth-form" onSubmit={(e) => void submit(e)} noValidate>
                <div className="auth-group">
                  {mode === 'register' && (
                    <input className="auth-field" placeholder={t('Имя')} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
                  )}
                  {mode !== 'reset' && (
                    <input
                      className="auth-field"
                      type="email"
                      inputMode="email"
                      autoCapitalize="none"
                      autoCorrect="off"
                      placeholder="Email"
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      required
                    />
                  )}
                  {mode === 'reset' && (
                    <input
                      className="auth-field auth-code"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      placeholder={t('Код из письма')}
                      maxLength={7}
                      value={code}
                      onChange={(e) => setCode(e.target.value.replace(/[^\d ]/g, ''))}
                    />
                  )}
                  {mode !== 'forgot' && (
                    <div className="auth-pass">
                      <input
                        className="auth-field"
                        type={show ? 'text' : 'password'}
                        placeholder={mode === 'login' ? t('Пароль') : mode === 'reset' ? t('Новый пароль (минимум 8 символов)') : t('Пароль (минимум 8 символов)')}
                        autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        required
                      />
                      <button type="button" className="auth-eye" onClick={() => setShow(!show)} aria-label={show ? t('Скрыть пароль') : t('Показать пароль')}>
                        {show ? <EyeOff size={20} /> : <Eye size={20} />}
                      </button>
                    </div>
                  )}
                </div>

                {msg && (
                  <p className="auth-error" role="alert">
                    {t(msg)}
                  </p>
                )}

                <button className="auth-btn auth-submit" type="submit" disabled={busy || !email.trim() || (mode !== 'forgot' && !password)}>
                  {busy ? t('Подождите…') : BUTTON[mode]}
                </button>
              </form>

              <div className="auth-links">
                {mode === 'login' && (
                  <button type="button" className="auth-link" onClick={() => switchTo('forgot')}>
                    {t('Забыли пароль?')}
                  </button>
                )}
                {mode === 'reset' && (
                  <button type="button" className="auth-link" disabled={busy} onClick={() => switchTo('forgot')}>
                    {t('Отправить код ещё раз')}
                  </button>
                )}
              </div>
              {(mode === 'register' || mode === 'login') && <Consent />}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
