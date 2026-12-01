/** Действия из Siri и Spotlight iPhone (очередь виджетов → applyPending в widget.ts) */
import type { InboxEntry } from './widgetInbox';
import { alreadyMade } from './widgetInbox';
import { get } from '../store/kv';
import { toast } from '../store/appStore';
import { addTask, ensureTasks } from '../tasks/store';
import { parseTask } from '../tasks/parse';
import { syncSoon } from '../tasks/sync';
import { ensureNotes, flushNotes, mutateNotes, noteBodyKey, openNote, saveNoteBody, useNotes } from '../notes/store';
import { emptyBody, markdownToBlocks } from '../notes/model';
import { uid } from '../utils/tree';
import { noteFromSiri, taskFromSiri } from './siriCore';
import { t } from '../i18n/index';

/** Задача и заметка из Siri; id — из uid действия: повтор после сбоя не создаст вторую */
export async function applySiriRecord(e: InboxEntry) {
  const a = e.a;
  const id = 'w-' + e.uid;
  if (a.type === 'add_task') {
    const d = await ensureTasks();
    const p = taskFromSiri(a.title ?? '', (s) => parseTask(s));
    if (!p || alreadyMade(d.tasks, d.gone, id)) return;
    const task = addTask({ ...p, id });
    if (!task) throw new Error('tasks');
    syncSoon(800);
    toast(t('Задача из Siri: {title}', { title: task.title }));
  } else if (a.type === 'add_note') {
    const d = await ensureNotes();
    const n = noteFromSiri(a.text ?? '');
    if (!n || d.gone?.[id]) return;
    const made = d.notes.some((x) => x.id === id);
    // карточка сохранилась, а текст не успел — дописать текст
    if (made && (await get(noteBodyKey(id)))) return;
    const now = Date.now();
    if (!made) mutateNotes((x) => void x.notes.unshift({ id, title: n.title, preview: '', createdAt: now, updatedAt: now }));
    const blocks = n.body ? (/\n/.test(n.body) ? markdownToBlocks(n.body) : [{ id: uid(), type: 'p' as const, text: n.body }]) : [];
    saveNoteBody(id, { ...emptyBody(), title: n.title, ...(blocks.length ? { blocks } : {}) });
    if (!made) toast(t('Заметка из Siri сохранена'));
  }
}

/** Сохранить заметки; false — тексты или список не записались */
export async function saveSiriNotes(ids: string[]): Promise<boolean> {
  await flushNotes();
  const here = new Set(useNotes.getState().data?.notes.map((x) => x.id));
  const made = ids.filter((id) => here.has(id));
  if (!made.length) return true;
  const disk = new Set((await get<{ notes?: { id: string }[] }>('notes'))?.notes?.map((x) => x.id));
  const bodies = await Promise.all(made.map((id) => get(noteBodyKey(id))));
  return made.every((id, i) => disk.has(id) && !!bodies[i]);
}

/** Результат Spotlight: открыть заметку */
export async function openNoteFromSystem(id: string) {
  const d = await ensureNotes();
  if (!d.notes.some((x) => x.id === id && !x.trashed)) return;
  await openNote(id);
  const { nav } = await import('../search/sources');
  await nav('notes');
}
