/** Разрешение на уведомления: из знакомства и из «Первых шагов» */
import { isNative } from '../platform';
import { enablePush, pushActive, pushSupported } from '../store/push';
import { notifyPermission, requestNotifyPermission, syncSoon, type NotifyPermission } from '../tasks/sync';

/** Уведомления действительно дойдут: в вебе с push — только при активной подписке */
export async function notificationsReady(): Promise<boolean> {
  if (!isNative() && pushSupported()) return pushActive();
  return (await notifyPermission().catch(() => 'unsupported')) === 'granted';
}

/** Разрешение дано; подписка на push может ещё оформляться */
export const notificationsAllowed = async (): Promise<boolean> => (await notificationsReady()) || (await notifyPermission().catch(() => 'unsupported')) === 'granted';

/** Спросить разрешение (по нажатию). В браузере подписка на push оформляется следом и ждать её не надо */
export async function askNotify(): Promise<NotifyPermission> {
  const r = await requestNotifyPermission();
  // вопрос о тратах включается вместе с разрешением — пересчитать расписание (на телефоне это делает сам запрос)
  if (r === 'granted') syncSoon(300);
  if (r === 'granted' && !isNative() && pushSupported()) void enablePush().catch(() => undefined);
  return r;
}
