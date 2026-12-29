import { t } from '../i18n/index';

/** Ответ сервера — на языке приложения (сервер отвечает по-русски, перевод — в словаре) */
export const errText = (e: unknown): string => t(e instanceof Error ? e.message : String(e));
