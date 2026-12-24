/** Не гасить экран, пока открыт проход привычек: в приложении — системный флаг окна, в браузере — Wake Lock */
import { keepScreenOn } from '../native/focusGuard';

type Lock = { release(): Promise<void> };

/** Включить; возвращает «отпустить» */
export function holdAwake(): () => void {
  let off = false;
  let lock: Lock | null = null;
  let native = false;
  const take = async () => {
    const nav = navigator as Navigator & { wakeLock?: { request(type: 'screen'): Promise<Lock> } };
    if (off || native || !nav.wakeLock || document.visibilityState !== 'visible') return;
    try {
      const l = await nav.wakeLock.request('screen');
      if (off) void l.release().catch(() => {});
      else lock = l;
    } catch {
      /* не поддерживается или экономия батареи — не страшно */
    }
  };
  void keepScreenOn(true).then((ok) => {
    native = ok;
    if (ok && off) void release();
    else if (!ok) void take();
  });
  // система отпускает блокировку, когда приложение уходит в фон, — взять снова при возврате
  document.addEventListener('visibilitychange', take);
  const release = async () => {
    // идёт фокус — экран держит он
    const { useFocus } = await import('../tasks/focusTimer');
    if (!useFocus.getState().running) void keepScreenOn(false);
  };
  return () => {
    off = true;
    document.removeEventListener('visibilitychange', take);
    if (native) void release();
    void lock?.release().catch(() => {});
    lock = null;
  };
}
