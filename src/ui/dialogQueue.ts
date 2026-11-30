/** Очередь диалогов (вопрос, ввод строки, пароль). Показывает dialogs.tsx: на экране — первый в очереди */
import { create } from 'zustand';

export interface DialogReq {
  /** свой у каждого: следующий диалог — всегда новое окно, даже с тем же заголовком */
  id: number;
  kind: 'prompt' | 'confirm' | 'password';
  title: string;
  message?: string;
  value?: string;
  placeholder?: string;
  okText?: string;
  cancelText?: string;
  danger?: boolean;
  multiline?: boolean;
  resolve: (v: string | boolean | null) => void;
}

export const useDialogs = create<{ queue: DialogReq[] }>(() => ({ queue: [] }));

let lastId = 0;

export function pushDialog(req: Omit<DialogReq, 'id' | 'resolve'>): Promise<string | boolean | null> {
  return new Promise((resolve) => {
    useDialogs.setState((s) => ({ queue: [...s.queue, { ...req, id: ++lastId, resolve }] }));
  });
}

/** Ответить на диалог. Ровно один раз: повторное нажатие не отвечает за следующий диалог в очереди */
export function settleDialog(req: DialogReq, v: string | boolean | null) {
  const { queue } = useDialogs.getState();
  if (!queue.includes(req)) return;
  useDialogs.setState({ queue: queue.filter((x) => x !== req) });
  req.resolve(v);
}
