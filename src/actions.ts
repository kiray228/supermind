import { deleteDoc, loadDoc, saveDoc, updateMeta } from './store/db';
import { useApp, toast, type View } from './store/appStore';
import { useDoc, flushSave } from './store/docStore';
import { decryptDoc } from './utils/crypto';
import type { MindDoc } from './types';
import { askPassword } from './ui/dialogs';
import { primeKeyboard } from './ui/keyboard';
import { isBlankMap } from './store/mapTitle';
import { t } from './i18n/index';

/**
 * Дописать то, что сейчас в поле ввода (текст темы, название, заметка): поля сохраняются по blur,
 * а iPhone не присылает blur, когда поле просто исчезает вместе с редактором.
 */
function commitActiveInput() {
  const el = document.activeElement;
  if (el instanceof HTMLElement && el.matches('input, textarea, [contenteditable=true]')) el.blur();
}

/** Открыть документ в редакторе (и, при необходимости, сфокусироваться на теме) */
export async function openDoc(id: string, focusTopicId?: string): Promise<void> {
  commitActiveInput();
  await flushSave();
  if (fresh?.id !== id) await dropBlank();
  const raw = await loadDoc(id);
  if (!raw) {
    toast(t('Документ не найден'));
    return;
  }
  let doc: MindDoc;
  let password: string | null = null;
  if ('locked' in raw) {
    for (;;) {
      const p = await askPassword(t('Документ защищён паролем'));
      if (p == null) return;
      try {
        doc = await decryptDoc(raw, p);
        password = p;
        break;
      } catch {
        toast(t('Неверный пароль'));
      }
    }
  } else doc = raw;
  useDoc.getState().open(doc!, password);
  useApp.getState().go('editor');
  if (focusTopicId) {
    const sheet = doc!.sheets.find((s) => JSON.stringify(s.root).includes(`"${focusTopicId}"`) || s.floating.some((f) => JSON.stringify(f).includes(`"${focusTopicId}"`)));
    if (sheet && sheet.id !== doc!.activeSheet) useDoc.getState().setActiveSheet(sheet.id);
    setTimeout(() => useDoc.getState().focusTopic(focusTopicId), 50);
  }
}

/** Пустая карта, созданная только что: если её закроют, ничего не написав, в списке она не нужна */
let fresh: { id: string; at: number } | null = null;

/** Создать и открыть новый документ (folder — сразу в папку списка карт) */
export async function createAndOpen(doc: MindDoc, folder?: string) {
  const blank = isBlankMap(doc);
  commitActiveInput();
  // пустую карту сразу называют: клавиатура телефона открывается только из касания, а редактор ещё не появился
  if (blank) primeKeyboard(2500);
  await dropBlank();
  await flushSave();
  await saveDoc(doc);
  if (folder) await updateMeta(doc.id, { folder });
  fresh = blank ? { id: doc.id, at: doc.updatedAt } : null;
  useDoc.getState().open(doc);
  // новая карта: центральная тема выбрана — сразу видно «+» и что нажать дальше
  const root = doc.sheets.find((x) => x.id === doc.activeSheet)?.root;
  if (root) useDoc.getState().select(root.id);
  if (root && blank) useDoc.getState().setEditing(root.id);
  useApp.getState().go('editor');
}

/** Убрать пустую карту, в которой так ничего и не сделали (открытая сейчас или закрытая — неважно) */
async function dropBlank() {
  if (!fresh) return;
  const { id, at } = fresh;
  fresh = null;
  await flushSave();
  const open = useDoc.getState().doc;
  const doc = open?.id === id ? open : await loadDoc(id);
  // хоть что-то меняли (даже одно оформление) — карта остаётся
  if (!doc || 'locked' in doc || doc.updatedAt !== at || !isBlankMap(doc)) return;
  if (open?.id === id) useDoc.getState().close();
  await deleteDoc(id);
}

/** Выйти из редактора в раздел */
export async function leaveEditor(view: Exclude<View, 'editor'> = 'home') {
  commitActiveInput();
  await flushSave();
  await dropBlank();
  useDoc.getState().close();
  useApp.getState().go(view);
}
