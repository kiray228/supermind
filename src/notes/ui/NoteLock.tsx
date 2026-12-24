/** Окна замка на заметку: закрыть (с честным описанием, что он защищает и чего нет) и открыть кодом */
import { useState } from 'react';
import { Lock } from 'lucide-react';
import { t } from '../../i18n/index';
import { toast } from '../../store/appStore';
import { useTasks } from '../../tasks/store';
import type { ID } from '../../types';
import { CodeSheet } from '../../ui/CodeSheet';
import { lockConfig, setPin } from '../../ui/lock';
import { PinSetup } from '../../ui/LockSettings';
import { Sheet } from '../../ui/sheet/Sheet';
import { closeNotes, notesOpen, openNotes } from '../noteLock';
import { openNote, setNoteLocked, useNotes } from '../store';
import { tasksByBlock } from '../taskLinkCore';
import { mountNoteSheet } from './openers';
import './note-lock.css';

/** код только для заметок: при запуске приложения не спрашивается */
const savePin = (pin: string) => setPin(pin, 1, true);

async function lockNote(id: ID) {
  // открытая заметка закрывается целиком, а не сменяется окном кода
  if (useNotes.getState().openId === id) await openNote(null);
  await setNoteLocked(id, true);
  closeNotes();
  // без «Отменить»: такая кнопка сняла бы замок без кода
  toast(t('Заметка закрыта кодом'));
}

/** «Закрыть кодом»: что скрывается, что нет; кода на устройстве ещё нет — придумать */
function LockNoteSheet({ noteId, onClose }: { noteId: ID; onClose: () => void }) {
  const [setup, setSetup] = useState(false);
  const cfg = lockConfig();
  const has = !!cfg;
  const daily = useNotes((s) => !!s.data?.notes.find((n) => n.id === noteId)?.day);
  const linked = useTasks((s) => tasksByBlock(s.data?.tasks, noteId).size > 0);
  const lock = () => {
    onClose();
    void lockNote(noteId);
  };
  if (setup) return <PinSetup save={savePin} onClose={onClose} onDone={lock} />;
  return (
    <Sheet title={t('Закрыть заметку кодом')} onClose={onClose} width={460} primary={{ label: has ? t('Закрыть кодом') : t('Придумать код'), onClick: has ? lock : () => setSetup(true) }}>
      <div className="nl">
        <h3>{t('Что скрывает замок')}</h3>
        <ul>
          <li>{t('Текста не видно в списке, в поиске и на «Сегодня», ИИ сам его не читает')}</li>
          <li>{t('Свернули приложение на минуту — заметка закроется сама')}</li>
        </ul>
        <h3>{t('Чего он не делает')}</h3>
        <ul>
          <li>{t('Это замок на экране, а не шифрование: текст хранится на устройстве, в облаке, в копиях и выгрузках, как у других заметок')}</li>
          <li>{t('Название заметки видно всегда')}</li>
          {daily && <li>{t('Поле «Как прошёл день» видно и в «Привычках»')}</li>}
          {linked && <li>{t('Задачи из её пунктов остаются в списке задач')}</li>}
          <li>{t('В версиях приложения до 1.64 замок не действует')}</li>
          <li>{t('Код на каждом устройстве свой. Где его ещё нет, заметку откроет тот, кто первым его придумает')}</li>
        </ul>
        <p>{cfg ? (cfg.notesOnly ? t('Откроется кодом, который вы уже придумали.') : t('Откроется тем же кодом, что и приложение.')) : t('Сначала придумаем код. При запуске приложения он не спрашивается.')}</p>
      </div>
    </Sheet>
  );
}

/** Ввод кода к закрытой заметке; кода на устройстве нет — придумать */
export function UnlockNoteSheet({ onClose, onOpen }: { onClose: () => void; onOpen?: () => void }) {
  const [has] = useState(() => !!lockConfig());
  const ok = () => {
    openNotes();
    onOpen?.();
  };
  if (!has) return <PinSetup save={savePin} hint={t('На этом устройстве кода ещё нет. От 4 до 6 цифр')} onClose={onClose} onDone={ok} />;
  return <CodeSheet title={t('Заметка закрыта')} reason={t('Открыть заметку')} onOk={ok} onClose={onClose} />;
}

/** Меню заметки: «Закрыть кодом» */
export const askLockNote = (id: ID) => mountNoteSheet((close) => <LockNoteSheet noteId={id} onClose={close} />);

/** Меню заметки: «Снять замок» — сначала код, если заметки сейчас закрыты */
export async function askUnlockNote(id: ID) {
  const off = () => void setNoteLocked(id, false).then(() => toast(t('Замок снят')));
  if (notesOpen()) return off();
  await mountNoteSheet((close) => (
    <UnlockNoteSheet
      onClose={close}
      onOpen={() => {
        close();
        off();
      }}
    />
  ));
}

/** Место закрытой заметки в редакторе, под окном кода */
export const LockedPlace = ({ title }: { title: string }) => (
  <div className="nl-place">
    <Lock size={26} aria-hidden="true" />
    <b>{title || t('Без названия')}</b>
    <span>{t('Заметка закрыта')}</span>
  </div>
);
