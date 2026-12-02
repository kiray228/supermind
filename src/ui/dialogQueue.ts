/** Очередь диалогов (вопрос, ввод строки, пароль). Показывает dialogs.tsx: на экране — первый в очереди и вопросы поверх него */
import type { ReactNode } from 'react';
import { create } from 'zustand';

export interface Choice<T extends string = string> {
  id: T;
  label: string;
  /** главная кнопка */
  primary?: boolean;
  danger?: boolean;
}

export interface DialogReq {
  /** свой у каждого: следующий диалог — всегда новое окно, даже с тем же заголовком */
  id: number;
  kind: 'prompt' | 'confirm' | 'password' | 'choice';
  title: string;
  message?: string;
  value?: string;
  placeholder?: string;
  okText?: string;
  cancelText?: string;
  danger?: boolean;
  multiline?: boolean;
  options?: Choice[];
  /** вопрос об удалении: объект и последствия (рисует dialogs.tsx через kit/AskTree) */
  tree?: { root: { icon?: ReactNode; title: string; sub?: string }; lose: string[]; keep?: string[] };
  /** спросить сразу, не дожидаясь очереди: вопрос о том окне, которое сейчас открыто (в том числе о диалоге) */
  over?: boolean;
  resolve: (v: string | boolean | null) => void;
}

export const useDialogs = create<{ queue: DialogReq[] }>(() => ({ queue: [] }));

let lastId = 0;

/** signal — вопрос больше не нужен (окно, о котором спрашивали, убрали): он уходит с ответом null */
export function pushDialog(req: Omit<DialogReq, 'id' | 'resolve'>, signal?: AbortSignal): Promise<string | boolean | null> {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve(null);
    const r: DialogReq = { ...req, id: ++lastId, resolve };
    useDialogs.setState((s) => ({ queue: [...s.queue, r] }));
    signal?.addEventListener('abort', () => settleDialog(r, null), { once: true });
  });
}

/** Ответить на диалог. Ровно один раз: повторное нажатие не отвечает за следующий диалог в очереди */
export function settleDialog(req: DialogReq, v: string | boolean | null) {
  const { queue } = useDialogs.getState();
  if (!queue.includes(req)) return;
  useDialogs.setState({ queue: queue.filter((x) => x !== req) });
  req.resolve(v);
}

/** Вопрос с несколькими ответами (главный — первым). null — закрыли, не ответив */
export function askChoice<T extends string>(
  title: string,
  message: string | undefined,
  options: Choice<T>[],
  o: { signal?: AbortSignal } = {},
): Promise<T | null> {
  return pushDialog({ kind: 'choice', title, message, options, over: true }, o.signal).then((v) => (options.some((c) => c.id === v) ? (v as T) : null));
}
