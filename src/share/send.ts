/** Отправить ссылку: на телефоне — системное меню «Поделиться», на компьютере — в буфер обмена */
import { isNative } from '../platform';
import { toast } from '../store/appStore';
import { t } from '../i18n/index';

export async function copyLink(url: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(url);
    toast(t('Ссылка скопирована'));
    return true;
  } catch {
    toast(t('Не удалось скопировать'));
    return false;
  }
}

export async function sendLink(url: string, text: string) {
  if (isNative()) {
    try {
      const { Share } = await import('@capacitor/share');
      await Share.share({ title: text, text, url });
      return;
    } catch {
      /* отменили или нет меню — копируем */
    }
  } else if (typeof navigator.share === 'function' && window.matchMedia('(pointer: coarse)').matches) {
    try {
      await navigator.share({ title: text, url });
      return;
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return;
    }
  }
  await copyLink(url);
}
