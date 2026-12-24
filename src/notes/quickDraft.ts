/** Черновик строки быстрой записи: один на устройство, переживает уход из раздела и перезапуск приложения */
import { create } from 'zustand';
import type { ID } from '../types';
import { quickNote } from './quickCore';
import { createNote, flushNotes } from './store';
import { type Block, type NoteMeta } from './model';

const KEY = 'sm-note-draft';

function read(): string {
  try {
    return localStorage.getItem(KEY) ?? '';
  } catch {
    return '';
  }
}

export const useQuickDraft = create<{ text: string }>(() => ({ text: read() }));

function store(text: string) {
  try {
    if (text) localStorage.setItem(KEY, text);
    else localStorage.removeItem(KEY);
  } catch {
    /* хранилище недоступно — черновик живёт до перезапуска */
  }
}

export function setQuickDraft(text: string) {
  useQuickDraft.setState({ text });
  store(text);
}

/**
 * Черновик → заметка (extra — фото к нему). Поле очищается сразу, а запись черновика на устройстве —
 * только когда заметка уже в базе: приложение закрыли в эту секунду — текст не пропал.
 */
export function saveQuickDraft(p: { folderId?: ID; pinned?: boolean } = {}, extra: Block[] = []): NoteMeta | null {
  const text = useQuickDraft.getState().text;
  const q = quickNote(text);
  if (!q && !extra.length) return null;
  const m = createNote({ ...p, title: q?.title ?? '', blocks: [...(q?.blocks ?? []), ...extra] });
  if (!m) return null;
  useQuickDraft.setState({ text: '' });
  void flushNotes().then(() => {
    if (!useQuickDraft.getState().text) store('');
  });
  return m;
}
