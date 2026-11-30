/**
 * Охрана строгой фазы: включается и снимается по состоянию таймера — конец, «Сдаться», стоп, смена режима,
 * перерыв, выход из аккаунта и перезапуск приложения снимают её сами. Решения об уходе — в focusTimer (resolveAway).
 */
import { create } from 'zustand';
import { t } from '../i18n/index';
import { guardCaps, guardPinned, guardStart, guardStop, onGuardAway, takeLastAway } from '../native/focusGuard';
import { dropResult, guardBooted, isStrictWork, relaxStrict, resolveAway, useFocus } from '../tasks/focusTimer';
import { GRACE_MS } from './strict';

/** Закреплён ли экран (Android); null — пока не известно или не нужно */
export const useGuard = create<{ pinned: boolean | null }>(() => ({ pinned: null }));

/** Конец фазы, на которую включена охрана; 0 — выключена */
let armed = 0;
/** Начало сессии, в которой человек отказался закреплять экран: в ней больше не спрашиваем */
let declined = 0;

function sync() {
  const s = useFocus.getState();
  const endAt = isStrictWork(s) ? s.endAt! : 0;
  if (endAt === armed) return;
  armed = endAt;
  useGuard.setState({ pinned: null });
  if (!endAt) return void guardStop();
  const session = s.sessionStart ?? 0;
  const { pin: can } = guardCaps();
  // время сдвинулось или помог «Щит» — сессия та же, и отказ остаётся в силе
  const pin = can && declined !== session;
  if (can && !pin) useGuard.setState({ pinned: false });
  void guardStart({
    endAt,
    pin,
    graceMs: GRACE_MS,
    warnTitle: t('Планета ждёт вас'),
    warnBody: t('Вернитесь в SuperMind, иначе планета рассыплется'),
    channel: t('Строгий фокус'),
  }).then(({ pinned }) => {
    // пока система спрашивала про закрепление, фаза могла закончиться
    if (!armed) return guardStop();
    if (armed !== endAt || !pin) return;
    if (!pinned) declined = session;
    useGuard.setState({ pinned });
  });
}

/** Человек мог открепить экран жестом — спросить заново */
export async function refreshPinned() {
  if (!armed || !guardCaps().pin) return;
  const pinned = await guardPinned();
  if (!armed) return;
  // системное окно подтвердили позже ответа
  if (pinned) declined = 0;
  useGuard.setState({ pinned });
}

/** Ответ о прошлом отсутствии; нативная часть молчит — считаем, что его не было */
const lastAway = () => Promise.race([takeLastAway().catch(() => null), new Promise<null>((r) => setTimeout(() => r(null), 8000))]);

let started = false;

/** Подключить охрану (один раз, при запуске таймера) */
export async function initGuard() {
  if (started) return;
  started = true;
  onGuardAway((a) => {
    resolveAway(a);
    void refreshPinned();
  });
  // приложение закрыли посреди строгой фазы: сперва узнать об отсутствии, потом включать охрану заново
  const strict = isStrictWork(useFocus.getState());
  const asked = lastAway();
  if (strict) {
    const away = await asked;
    if (away) resolveAway(away);
  }
  guardBooted();
  // сессии уже нет (нарушена, закончилась или её не было) — снять охрану, оставшуюся от прошлого запуска
  if (!isStrictWork(useFocus.getState())) void guardStop();
  useFocus.subscribe(sync);
  sync();
  void import('../store/cloud')
    .then(({ useCloud }) =>
      useCloud.subscribe((c, p) => {
        if (c.account || !p.account) return;
        // вышли из аккаунта: поверх — экран входа, держать телефон больше незачем
        relaxStrict();
        dropResult();
      }),
    )
    .catch(() => {});
}
