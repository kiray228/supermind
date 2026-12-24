/** Строка в карточке задачи «Из заметки «…»»: открывает заметку, из пункта которой задача сделана */
import { useEffect } from 'react';
import { ArrowElbowLeftUp } from '../../ui/dirIcons';
import { t } from '../../i18n/index';
import type { ID } from '../../types';
import { ensureNotes, useNotes } from '../store';
import { openNoteOf } from '../taskLink';

export function FromNote({ id, onOpen }: { id: ID; onOpen: () => void }) {
  const note = useNotes((s) => s.data?.notes.find((n) => n.id === id && !n.trashed));
  useEffect(() => void ensureNotes().catch(() => undefined), []);
  if (!note) return null;
  return (
    <button
      type="button"
      className="tdx-parent"
      onClick={() => {
        onOpen();
        void openNoteOf({ id });
      }}
    >
      <ArrowElbowLeftUp /> {t('Из заметки «{title}»', { title: note.title || t('Без названия') })}
    </button>
  );
}
