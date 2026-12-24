/**
 * Согласие на отправку данных ИИ (бесплатной модели через сервер SuperMind) — спрашиваем один раз перед первым
 * запросом (требование App Store 5.1.2(i) и раскрытие данных для Google Play). Отказ — запрос не уходит.
 */
import { AIError } from './claude';
import { t } from '../i18n/index';

/** Формат прежний, { server: когда разрешили }, — после обновления заново не спрашиваем */
const KEY = 'sm-ai-consent';

export function aiConsentGiven(): boolean {
  try {
    return !!(JSON.parse(localStorage.getItem(KEY) ?? '{}') as { server?: number }).server;
  } catch {
    return false;
  }
}

export function setAiConsent(on: boolean) {
  if (on) declined = false;
  try {
    localStorage.setItem(KEY, JSON.stringify(on ? { server: Date.now() } : {}));
  } catch {
    /* не страшно: спросим ещё раз */
  }
}

let pending: Promise<boolean> | null = null;
/** «Не сейчас» — до перезапуска больше не спрашиваем (фоновые функции ИИ не должны донимать окном) */
let declined = false;

/** true — можно отправлять; спрашивает, если ещё не спрашивали (несколько запросов сразу — одно окно) */
export async function askAiConsent(): Promise<boolean> {
  if (aiConsentGiven()) return true;
  if (declined) return false;
  pending ??= import('../ui/dialogs')
    .then(({ confirmDialog }) =>
      confirmDialog(
        t('Отправлять данные ИИ?'),
        t('Ваш запрос и нужные для ответа данные (например, текст карты или заметки, задачи и привычки дня) отправятся через сервер SuperMind бесплатной модели ИИ — Google Gemini или Groq. Эти сервисы могут использовать запросы для улучшения своих моделей. Финансы и настроение можно скрыть от ИИ в Настройках → «Искусственный интеллект».'),
        { okText: t('Разрешить'), cancelText: t('Не сейчас') },
      ),
    )
    .then((ok) => {
      if (ok) setAiConsent(true);
      else declined = true;
      return ok;
    })
    .finally(() => (pending = null));
  return pending;
}

/** Для запросов к ИИ: без согласия — понятная ошибка вместо отправки */
export async function requireAiConsent() {
  if (!(await askAiConsent())) throw new AIError(t('ИИ выключен: отправка данных не разрешена. Включить — Настройки → «Искусственный интеллект» → «Отправлять данные ИИ».'));
}
