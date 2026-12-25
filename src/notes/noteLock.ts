/**
 * Замок на заметку (NoteMeta.locked): текст не показывается, пока не введён код. Это замок на экране, а не шифрование:
 * сам текст хранится и синхронизируется, как у других заметок, — так и написано в окне замка (ui/NoteLock.tsx).
 * Код — тот же, что у приложения (ui/lock.ts); здесь только «открыто или закрыто сейчас».
 */
import { create } from 'zustand';

/** через сколько после ухода из приложения открытые заметки закрываются снова */
export const RELOCK_MS = 60_000;

export const useNoteLock = create<{ open: boolean }>(() => ({ open: false }));
export const notesOpen = () => useNoteLock.getState().open;

let hiddenAt = 0;
let timer: ReturnType<typeof setTimeout> | null = null;
let watching = false;

/** Есть ли закрытые заметки (и в корзине): от этого зависит, можно ли менять код без старого */
export async function hasLockedNotes(): Promise<boolean> {
  const { ensureNotes } = await import('./store');
  return (await ensureNotes()).notes.some((n) => n.locked);
}

export function closeNotes() {
  if (notesOpen()) useNoteLock.setState({ open: false });
}

/** Код введён: закрытые заметки открываются, пока приложение на экране */
export function openNotes() {
  useNoteLock.setState({ open: true });
  if (watching || typeof document === 'undefined') return;
  watching = true;
  document.addEventListener('visibilitychange', () => {
    if (timer) clearTimeout(timer);
    timer = null;
    if (document.visibilityState === 'hidden') {
      hiddenAt = Date.now();
      // в фоне таймер может не сработать — тогда закроется при возвращении
      timer = setTimeout(closeNotes, RELOCK_MS);
    } else if (hiddenAt && Date.now() - hiddenAt >= RELOCK_MS) closeNotes();
  });
}
