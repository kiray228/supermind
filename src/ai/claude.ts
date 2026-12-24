/**
 * ИИ приложения — бесплатная модель на сервере SuperMind (POST /ai/chat). Своего ключа больше нет (1.64);
 * имя файла осталось прежним, чтобы не ломать импорты параллельных веток.
 */
import type { Sheet, Topic } from '../types';
import { sheetToMarkdown } from '../io/markdown';
import { isEn, isEs, isKk, more, t } from '../i18n/index';

export class AIError extends Error {}

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

interface StreamOpts {
  system: string;
  messages: ChatTurn[];
  onText?: (full: string) => void;
  signal?: AbortSignal;
  /** насколько долго модели думать; сервер пока этого не различает */
  effort?: 'low' | 'medium' | 'high';
}

/** Бесплатный ИИ на сервере (Gemini): нужен вход в аккаунт, есть дневной лимит на пользователя */
async function serverText({ system, messages, onText, signal }: StreamOpts): Promise<string> {
  const { api, useCloud } = await import('../store/cloud');
  // без входа сервер откажет: не спрашиваем согласие и никуда ничего не отправляем
  if (!useCloud.getState().account) throw new AIError(t('Войдите в аккаунт, чтобы пользоваться ИИ.'));
  await (await import('./consent')).requireAiConsent();
  try {
    const r = await api<{ text: string }>('/ai/chat', { method: 'POST', body: JSON.stringify({ system, messages }), signal });
    const text = r.text ?? '';
    onText?.(text);
    return text;
  } catch (e) {
    if (signal?.aborted || (e instanceof DOMException && e.name === 'AbortError')) throw new AIError(t('Остановлено'));
    const status = (e as { status?: number }).status;
    if (status === 429) throw new AIError(t('Бесплатный ИИ на сегодня исчерпан. Попробуйте завтра.'));
    if (status === 401) throw new AIError(t('Войдите в аккаунт, чтобы пользоваться ИИ.'));
    if (status === 502 || status === 503) throw new AIError(t('ИИ сейчас недоступен. Попробуйте позже.'));
    throw new AIError(e instanceof Error ? e.message : String(e));
  }
}

/** Английский/казахский/испанский интерфейс: подсказки ИИ написаны по-русски, поэтому язык ответа задаётся отдельным правилом в конце */
const langRule = (name: string) =>
  `\n\nIMPORTANT: the user's app is in ${name}. Write all human-readable text of your answer (titles, steps, explanations, headings) in ${name}, unless the user explicitly writes in another language. Keep the requested output format exactly: JSON keys, field names, line prefixes and markers must stay character-for-character as specified above, even if they are in Russian.`;
export const EN_RULE = langRule('English');
export const KK_RULE = langRule('Kazakh');
export const ES_RULE = langRule('Spanish');

/** Запрос к ИИ, возвращает итоговый текст; onText получает ответ, когда он готов */
export async function streamText(opts: StreamOpts): Promise<string> {
  if (isEn || isKk || isEs || more) opts = { ...opts, system: opts.system + (more ? langRule(more.en) : isEn ? EN_RULE : isKk ? KK_RULE : ES_RULE) };
  return serverText(opts);
}

// ---------- Промпты ----------

const OUTLINE_RULES = `Формат ответа — ТОЛЬКО Markdown-структура без пояснений до или после:
- центральная тема — строка «# Название»;
- ветви — маркированный список «- », вложенность — 2 пробела на уровень;
- формулировки краткие (2–7 слов), без точки в конце;
- для задач можно использовать «- [ ] задача».
Пиши на языке запроса пользователя (по умолчанию — русский).`;

export function mapContext(sheet: Sheet): string {
  const md = sheetToMarkdown(sheet);
  return md.length > 60000 ? md.slice(0, 60000) + '\n…' : md;
}

export const PROMPTS = {
  generate: (idea: string, depth: 'brief' | 'normal' | 'deep') => ({
    system: `Ты — эксперт по интеллект-картам (mind maps), как в Xmind. Строишь логичные, хорошо структурированные карты.\n${OUTLINE_RULES}`,
    user: `Построй интеллект-карту по теме/описанию:\n"""${idea}"""\n\n${
      depth === 'brief' ? '4–5 основных ветвей, по 2–3 подтемы, 2 уровня.' : depth === 'deep' ? '6–8 основных ветвей, по 3–5 подтем, до 4 уровней вложенности, с конкретикой.' : '5–7 основных ветвей, по 3–4 подтемы, до 3 уровней.'
    }`,
  }),
  expand: (sheet: Sheet, path: string[], existing: string[], extra: string) => ({
    system: `Ты помогаешь развивать интеллект-карту. Вот вся карта для контекста:\n${mapContext(sheet)}\n\nФормат ответа — ТОЛЬКО маркированный список «- » новых подтем (можно с одним вложенным уровнем через 2 пробела). Без заголовков и пояснений. Язык — как в карте.`,
    user: `Тема: ${path.join(' → ')}\nУже есть подтемы: ${existing.length ? existing.join('; ') : 'нет'}\nПредложи 4–7 новых, не повторяющих существующие подтем.${extra ? '\nПожелание: ' + extra : ''}`,
  }),
  tasks: (sheet: Sheet, path: string[]) => ({
    system: `Ты — менеджер проектов. Контекст — интеллект-карта:\n${mapContext(sheet)}\n\nФормат ответа — ТОЛЬКО список задач «- [ ] задача», можно с подзадачами (2 пробела). Задачи конкретные, начинаются с глагола. Без пояснений.`,
    user: `Разбей на конкретные выполнимые шаги: ${path.join(' → ')}`,
  }),
  textToMap: (text: string) => ({
    system: `Ты превращаешь тексты (статьи, конспекты, заметки, транскрипты) в интеллект-карты, сохраняя ключевые идеи и факты.\n${OUTLINE_RULES}`,
    user: `Преврати этот текст в интеллект-карту:\n"""${text}"""`,
  }),
  summarize: (sheet: Sheet) => ({
    system: 'Ты кратко и ясно резюмируешь интеллект-карты. Пиши связным текстом, 1–3 абзаца, затем 3–5 ключевых выводов списком. Язык — как в карте.',
    user: `Сделай резюме этой карты:\n${mapContext(sheet)}`,
  }),
  explain: (sheet: Sheet, path: string[]) => ({
    system: `Контекст — интеллект-карта:\n${mapContext(sheet)}\n\nОтвечай кратко (до 150 слов), по делу, простым языком. Язык — как в карте.`,
    user: `Объясни подробнее тему «${path[path.length - 1]}» (путь: ${path.join(' → ')}). Это будет заметка к теме.`,
  }),
  chat: (sheet: Sheet) =>
    `Ты — ИИ-помощник в приложении интеллект-карт SuperMind. Пользователь работает с картой ниже. Помогай думать, отвечай на вопросы, предлагай идеи. Если просят идеи для карты — давай их маркированным списком «- », чтобы их можно было вставить в карту. Отвечай на языке пользователя.\n\nТекущая карта:\n${mapContext(sheet)}`,
};

/** Переписать тексты тем (улучшить, перевести, сократить…) с сохранением структуры */
export async function transformTopics(topics: Topic[], instruction: string, onText?: (s: string) => void, signal?: AbortSignal): Promise<Map<string, string>> {
  const lines = topics.map((t, i) => `${i + 1}|${t.text.replace(/\n/g, ' ')}`).join('\n');
  const out = await streamText({
    system: 'Ты редактируешь тексты тем интеллект-карты. На вход — строки «номер|текст». Верни ТОЛЬКО строки в том же формате «номер|новый текст» для каждой входной строки, в том же порядке, без пояснений. Сохраняй краткость тем.',
    messages: [{ role: 'user', content: `Задача: ${instruction}\n\n${lines}` }],
    onText,
    signal,
    effort: 'low',
  });
  const res = new Map<string, string>();
  for (const line of out.split('\n')) {
    const m = line.match(/^\s*(\d+)\s*\|\s*(.*)$/);
    if (!m) continue;
    const t = topics[Number(m[1]) - 1];
    if (t && m[2].trim()) res.set(t.id, m[2].trim());
  }
  return res;
}
