/**
 * Telegram-бот поддержки SuperMind — свой бот владельца (создаётся у @BotFather, подключается server/set-telegram-bot.ps1).
 *   TELEGRAM_BOT_TOKEN — токен бота; TELEGRAM_CHAT_ID — чат владельца (несколько — через запятую).
 *
 * Новые обращения (проблема, идея, вопрос) и сообщения в них приходят в чат владельца карточкой с меткой #fb<номер>.
 * Ответ реплаем на карточку уходит пользователю тем же путём, что ответ из «Входящих поддержки»:
 * в переписку «Мои обращения» в приложении и письмом. Кнопки под карточкой меняют статус.
 * Вебхук — POST /telegram; подлинность — заголовок X-Telegram-Bot-Api-Secret-Token, он выводится из токена
 * (webhookSecret), отдельный секрет хранить не нужно. Сообщения из чужих чатов бот не исполняет.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

/** Вызов Bot API: JSON или multipart (снимок экрана); ошибка Telegram — исключение */
export type TgApi = (method: string, body: Record<string, unknown> | FormData) => Promise<unknown>;

export interface TgConfig {
  api: TgApi;
  /** чаты владельца: только из них принимаются ответы и команды */
  chats: number[];
  /** ожидаемый X-Telegram-Bot-Api-Secret-Token */
  secret: string;
}

/** Секрет вебхука из токена: тот же считает скрипт подключения (HMAC-SHA256, hex) */
export function webhookSecret(token: string): string {
  return createHmac('sha256', token).update('supermind-telegram-webhook').digest('hex');
}

export function botApi(token: string): TgApi {
  return async (method, body) => {
    const multipart = body instanceof FormData;
    const r = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST',
      headers: multipart ? undefined : { 'Content-Type': 'application/json' },
      body: multipart ? body : JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    const j = (await r.json().catch(() => ({}))) as { ok?: boolean; result?: unknown; description?: string };
    if (!j.ok) throw new Error(`telegram ${method}: ${j.description ?? r.status}`);
    return j.result;
  };
}

export function envTelegram(env: Record<string, string | undefined> = process.env): TgConfig | null {
  const token = (env.TELEGRAM_BOT_TOKEN ?? '').trim();
  const chats = (env.TELEGRAM_CHAT_ID ?? '')
    .split(',')
    .map((x) => Number(x.trim()))
    .filter((n) => Number.isSafeInteger(n) && n !== 0);
  if (!token || !chats.length) return null;
  return { api: botApi(token), chats, secret: webhookSecret(token) };
}

export function sameSecret(header: string | null, secret: string): boolean {
  if (!header) return false;
  const a = Buffer.from(header);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n) + '…' : s);

export const tag = (id: string) => `#fb${id}`;
const TAG = /#fb(\d{1,18})\b/;

export const KIND_ICON: Record<string, string> = { problem: '🆘', idea: '💡', question: '❓' };
export const KIND_NAME: Record<string, string> = { problem: 'Проблема', idea: 'Идея', question: 'Вопрос' };
export const STATUS_NAME: Record<string, string> = {
  new: '🔴 новое',
  seen: '👀 прочитано',
  planned: '🗓 в планах',
  answered: '💬 отвечено',
  done: '✅ решено',
  rejected: '🚫 отклонено',
};

export type TgMessage = {
  message_id: number;
  chat: { id: number; type?: string };
  text?: string;
  caption?: string;
  photo?: unknown;
  voice?: unknown;
  document?: unknown;
  reply_to_message?: { message_id: number; text?: string; caption?: string };
};
export type TgCallback = { id: string; data?: string; from?: { id: number }; message?: { message_id: number; chat: { id: number } } };
export type TgUpdate = { update_id?: number; message?: TgMessage; callback_query?: TgCallback };

/** К какому обращению ответ: метка #fb<номер> в тексте или подписи сообщения бота */
export function feedbackOfReply(msg: TgMessage): string | null {
  const r = msg.reply_to_message;
  const m = (r?.text ?? r?.caption ?? '').match(TAG);
  return m ? m[1] : null;
}

/** Кнопки статуса под карточкой; текущий отмечен точкой. «Решено + письмо» — только проблемам и идеям */
export function statusKeyboard(id: string, kind: string, status: string) {
  const b = (st: string, text: string, mail = false) => ({
    text: (status === st && !mail ? '• ' : '') + text,
    callback_data: `st:${id}:${st}${mail ? ':m' : ''}`,
  });
  const rows = [
    [b('seen', '👀 Прочитано'), b('planned', '🗓 В планы')],
    [b('done', '✅ Решено'), b('rejected', '🚫 Отклонить')],
  ];
  if (kind !== 'question' && status !== 'done') rows.push([b('done', '📨 Решено + письмо «обновите приложение»', true)]);
  return { inline_keyboard: rows };
}

export function parseStatusCallback(data: string | undefined): { id: string; status: string; mail: boolean } | null {
  const m = /^st:(\d{1,18}):(seen|planned|done|rejected)(:m)?$/.exec(data ?? '');
  return m ? { id: m[1], status: m[2], mail: !!m[3] } : null;
}

export interface CardInfo {
  id: string;
  kind: string;
  text: string;
  email: string;
  name: string;
  meta: string;
  status: string;
  hasDiag: boolean;
  /** автоответ ИИ на вопрос */
  ai?: string;
  /** ИИ направил в «Ассистент» */
  assistant?: boolean;
}

const HINT = 'ответьте реплаем — ответ уйдёт в приложение и на почту';

/** Карточка нового обращения (HTML, укладывается в лимит Telegram 4096) */
export function newCard(f: CardInfo): string {
  const who = [f.name && `<b>${esc(f.name)}</b>`, esc(f.email)].filter(Boolean).join(' · ');
  const lines = [
    `${KIND_ICON[f.kind] ?? '✉️'} <b>${KIND_NAME[f.kind] ?? 'Обращение'} №${f.id}</b>`,
    who,
    f.meta ? `<i>${esc(cut(f.meta, 200))}</i>` : '',
    '',
    esc(cut(f.text, 2800)),
  ];
  if (f.ai) lines.push('', `🤖 <i>${f.assistant ? 'ИИ направил в «Ассистент»' : 'ИИ ответил'}:</i>`, `<blockquote expandable>${esc(cut(f.ai, 700))}</blockquote>`);
  if (f.hasDiag) lines.push('', '🔧 есть диагностика — во «Входящих поддержки» в приложении');
  lines.push('', `${tag(f.id)} · ${HINT}`);
  return lines.filter((l, i, a) => !(l === '' && a[i - 1] === '')).join('\n');
}

/** Пользователь дописал в своё обращение */
export function followUpCard(f: { id: string; kind: string; email: string; original: string; text: string }): string {
  return [
    `💬 <b>Новое сообщение · ${(KIND_NAME[f.kind] ?? 'обращение').toLowerCase()} №${f.id}</b>`,
    esc(f.email),
    '',
    esc(cut(f.text, 2800)),
    '',
    `<i>Обращение:</i> ${esc(cut(f.original, 300))}`,
    '',
    `${tag(f.id)} · ${HINT}`,
  ].join('\n');
}

export type ThreadMsg = { author: string; text: string; at: number };
const AUTHOR: Record<string, string> = { user: '👤', support: '🛠 Вы', ai: '🤖 ИИ' };

/** Обращение целиком с перепиской (/fb123): самые новые сообщения важнее — при нехватке места режем старые */
export function threadCard(f: CardInfo, msgs: ThreadMsg[]): string {
  const head = [
    `${KIND_ICON[f.kind] ?? '✉️'} <b>${KIND_NAME[f.kind] ?? 'Обращение'} №${f.id}</b> · ${STATUS_NAME[f.status] ?? esc(f.status)}`,
    [f.name && `<b>${esc(f.name)}</b>`, esc(f.email)].filter(Boolean).join(' · '),
    f.meta ? `<i>${esc(cut(f.meta, 200))}</i>` : '',
    '',
    esc(cut(f.text, 1500)),
  ]
    .filter((l, i) => l !== '' || i === 3)
    .join('\n');
  const tail = `\n\n${tag(f.id)} · ${HINT}`;
  const parts: string[] = [];
  let room = 3800 - head.length - tail.length;
  for (const m of [...msgs].reverse()) {
    const date = new Date(m.at).toISOString().slice(0, 16).replace('T', ' ');
    const line = `\n\n${AUTHOR[m.author] ?? esc(m.author)} <i>${date}</i>\n${esc(cut(m.text, 1200))}`;
    if (line.length > room) {
      parts.unshift(`\n\n… ещё ${msgs.length - parts.length} сообщ. раньше`);
      break;
    }
    parts.unshift(line);
    room -= line.length;
  }
  return head + parts.join('') + tail;
}

export const HELP = [
  '<b>Бот поддержки SuperMind</b>',
  '',
  '• Сюда приходят новые обращения из приложения: проблемы 🆘, идеи 💡 и вопросы ❓, а также новые сообщения в них.',
  '• Чтобы ответить пользователю — ответьте <b>реплаем</b> на карточку обращения: ответ появится у него в приложении («Мои обращения») и придёт письмом.',
  '• Кнопки под карточкой меняют статус. «Решено + письмо» — письмо «исправлено, обновите приложение».',
  '• /open — открытые обращения; /fb123 — обращение №123 с перепиской.',
  '',
  'Сюда же сессии Claude присылают видео, отчёты и файлы (scripts/tg-send.mjs).',
].join('\n');

/** Снимок экрана из обращения (base64 JPEG/PNG) → multipart для sendPhoto */
export function photoForm(chatId: number, base64: string, caption: string, replyTo?: number): FormData {
  const png = base64.startsWith('iVBOR');
  const form = new FormData();
  form.set('chat_id', String(chatId));
  form.set('caption', caption);
  if (replyTo) form.set('reply_parameters', JSON.stringify({ message_id: replyTo, allow_sending_without_reply: true }));
  form.set('photo', new Blob([Buffer.from(base64, 'base64')], { type: png ? 'image/png' : 'image/jpeg' }), png ? 'screenshot.png' : 'screenshot.jpg');
  return form;
}
