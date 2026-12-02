/** «Разбить на шаги с ИИ» из быстрого ввода: задача уже создана, ИИ дописывает ей подзадачи (3–8 шагов) */
import { t } from '../../../i18n/index';
import { toast } from '../../../store/appStore';
import { uid } from '../../../utils/tree';
import type { TaskItem } from '../../model';
import { updateTask, useTasks } from '../../store';

/** Ответ ИИ → шаги: по строке, без нумерации и маркеров */
export function stepsOf(answer: string): string[] {
  return answer
    .split('\n')
    .map((s) => s.replace(/^[\s\-–•*\d.)]+/, '').trim())
    .filter(Boolean)
    .slice(0, 12);
}

export async function addAiSteps(task: TaskItem) {
  toast(t('ИИ разбивает «{title}» на шаги…', { title: task.title }));
  try {
    const { streamText } = await import('../../../ai/claude');
    const answer = await streamText({
      system: 'Ты помощник по планированию. Разбей задачу на 3–8 конкретных выполнимых шагов. Ответ — только список шагов, по одному на строку, без нумерации и пояснений.',
      messages: [{ role: 'user', content: `Задача: ${task.title}${task.notes ? `\nОписание: ${task.notes}` : ''}` }],
      effort: 'low',
    });
    const steps = stepsOf(answer);
    // задачу могли уже поменять — дописываем к тому, что есть сейчас
    const now = useTasks.getState().data?.tasks.find((x) => x.id === task.id);
    if (!now || !steps.length) return;
    updateTask(task.id, { checklist: [...now.checklist, ...steps.map((text) => ({ id: uid(), text, done: false }))] });
    toast(t('Добавлено подзадач: {n}', { n: steps.length }));
  } catch (e) {
    toast(e instanceof Error ? e.message : String(e));
  }
}
