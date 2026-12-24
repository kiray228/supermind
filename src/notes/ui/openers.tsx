/** Листы заметок, которые открываются из любого раздела: рисуются в своём корне React поверх приложения */
import type { ReactNode } from 'react';
import type { Root } from 'react-dom/client';
import { t } from '../../i18n/index';

let root: Root | null = null;
let host: HTMLDivElement | null = null;

function closeSheet() {
  root?.unmount();
  host?.remove();
  root = null;
  host = null;
}

export async function mountNoteSheet(render: (onClose: () => void) => ReactNode) {
  const { createRoot } = await import('react-dom/client');
  closeSheet();
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  const mine = root;
  // закрытие приходит из обработчика внутри этого же корня — размонтировать после него
  root.render(render(() => setTimeout(() => root === mine && closeSheet(), 0)));
}

/** «Создать → Заметка»: та же строка быстрой записи маленьким листом. Сохранили — лист закрылся, заметку можно открыть */
export async function openQuickNote() {
  const [{ Sheet }, { QuickLine }, { ensureNotes, openNote }, { nav }, { toast }] = await Promise.all([
    import('../../ui/sheet/Sheet'),
    import('./QuickLine'),
    import('../store'),
    import('../../search/sources'),
    import('../../store/appStore'),
    import('../../views/notes.css'),
  ]);
  await ensureNotes();
  const show = (id: string) => void openNote(id).then(() => nav('notes'));
  await mountNoteSheet((close) => (
    <Sheet title={t('Новая заметка')} onClose={close} width={460} className="nt-quick-sheet">
      <QuickLine
        autoFocus
        onSaved={(m) => {
          close();
          toast(t('Заметка сохранена'), { label: t('Открыть'), run: () => show(m.id) });
        }}
        onExpand={(m) => {
          close();
          show(m.id);
        }}
      />
      <p className="nt-quick-hint small faint">{t('Первая строка станет заголовком, строки с «- » — чек-листом')}</p>
    </Sheet>
  ));
}
