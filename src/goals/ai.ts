/** «Разбить на шаги»: просьба к ИИ и разбор ответа. Окно — ui/StepsSheet.tsx */
import { AIError, streamText } from '../ai/claude';
import { daysBetween } from '../tasks/model';
import { todayYmd } from '../utils/mapTasks';
import type { Goal, LifeArea } from './model';
import { lang, t } from '../i18n/index';
import { LANG_RU } from '../ai/lang';

/** Больше семи шагов сразу пугают — остальное добавят по ходу */
export const AI_STEPS_MAX = 7;

const SYSTEM = `Ты помогаешь человеку начать двигаться к цели. Разбей цель на маленькие шаги.
Ответ — ТОЛЬКО JSON без пояснений и без Markdown, строго в формате:
{"steps":["Шаг 1","Шаг 2"]}
Правила:
- от 3 до 7 шагов по порядку;
- каждый шаг — одно конкретное действие, которое можно сделать за один подход; результат виден сразу;
- первый шаг — самый лёгкий, на 10–15 минут, чтобы начать сегодня;
- шаг начинается с глагола, 2–8 слов, без нумерации и точек в конце;
- не выдумывай факты о человеке: имена, суммы, адреса;
- язык — как у цели (по умолчанию — ${LANG_RU[lang]}).`;

/** Запрос о цели: у ещё не созданной цели известны только название и, может быть, срок */
export function stepsPrompt(goal: Pick<Goal, 'title'> & Partial<Goal>, area: LifeArea | undefined, have: string[], today = todayYmd()): string {
  const old = (goal.stages ?? []).flatMap((s) => [s.title, ...s.steps.map((x) => `${x.title}${x.done ? ' (сделано)' : ''}`)]);
  const known = [...old, ...have].filter((x) => x.trim()).slice(0, 40);
  return [
    `Цель: ${goal.title}`,
    area ? `Сфера жизни: ${area.name}` : '',
    goal.why?.trim() ? `Зачем это нужно: ${goal.why.trim()}` : '',
    goal.deadline ? `Срок: до ${goal.deadline} (осталось дней: ${Math.max(0, daysBetween(today, goal.deadline))})` : 'Срок не задан',
    goal.mode === 'target' && goal.target ? `Числовая цель: ${goal.target.target} ${goal.target.unit}` : '',
    goal.mode === 'savings' && goal.savings ? `Накопить: ${goal.savings.amount} ${goal.savings.currency} (деньги копятся на отдельном счёте)` : '',
    known.length ? `Уже есть (не повторяй, продолжи с этого места): ${known.join('; ')}` : '',
    goal.notes?.trim() ? `Заметки: ${goal.notes.trim().slice(0, 2000)}` : '',
    `Сегодня: ${today}`,
  ]
    .filter(Boolean)
    .join('\n');
}

/** Попросить ИИ предложить маленькие шаги; have — уже записанные в окне */
export async function aiSteps(goal: Pick<Goal, 'title'> & Partial<Goal>, area: LifeArea | undefined, have: string[] = [], signal?: AbortSignal): Promise<string[]> {
  const text = await streamText({ system: SYSTEM, messages: [{ role: 'user', content: stepsPrompt(goal, area, have) }], signal, effort: 'low' });
  const known = new Set([...have, ...(goal.stages ?? []).flatMap((s) => s.steps.map((x) => x.title))].map(norm));
  const steps = parseSteps(text).filter((x) => !known.has(norm(x)));
  if (!steps.length) throw new AIError(t('Не удалось разобрать ответ ИИ. Попробуйте ещё раз.'));
  return steps.slice(0, AI_STEPS_MAX);
}

const norm = (s: string) => s.trim().toLowerCase();

/** Текст шага из строки или объекта: {"title":…}, {"step":…}, {"steps":[…]} (этап с шагами — его шаги) */
function texts(v: unknown): string[] {
  if (typeof v === 'string') return [v];
  if (Array.isArray(v)) return v.flatMap(texts);
  if (!v || typeof v !== 'object') return [];
  const o = v as Record<string, unknown>;
  const list = o.steps ?? o.stages ?? o['шаги'] ?? o['этапы'];
  if (Array.isArray(list) && list.length) return texts(list);
  return texts(o.title ?? o.text ?? o.name ?? o.step ?? '');
}

const tidy = (s: string) =>
  s
    .replace(/^\s*(?:#+|\d+[.)]|[-*•]|\[[ x]\])\s*/i, '')
    .replace(/^\[[ x]\]\s*/i, '')
    .replace(/\*\*/g, '')
    .replace(/\s+/g, ' ')
    .replace(/[.;]\s*$/, '')
    .trim()
    .slice(0, 200);

/** Разобрать ответ: JSON (в том числе внутри ```), иначе — список строками. Повторы и пустое убираются */
export function parseSteps(text: string): string[] {
  const clean = text.replace(/```(?:json)?/gi, '').trim();
  let raw: string[] = [];
  const a = clean.search(/[[{]/);
  const b = Math.max(clean.lastIndexOf('}'), clean.lastIndexOf(']'));
  if (a >= 0 && b > a) {
    try {
      raw = texts(JSON.parse(clean.slice(a, b + 1)));
    } catch {
      /* ниже — разбор как текста */
    }
  }
  // запасной вариант: только строки списка, вступление и пояснения не берём
  if (!raw.length) raw = clean.split('\n').filter((l) => /^\s*(?:\d+[.)]|[-*•])\s+\S/.test(l));
  const out: string[] = [];
  for (const x of raw.map(tidy)) if (x && !out.some((y) => norm(y) === norm(x))) out.push(x);
  return out;
}
