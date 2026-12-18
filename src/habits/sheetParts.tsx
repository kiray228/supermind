/**
 * Общие части окон привычек, целей и фокуса: вопрос об удалении деревом последствий и строка с переключателем.
 *   {ask && <DeleteAsk title={t('Удалить цель?')} root={{ icon, title, sub }} lose={[…]} keep={[…]} onYes={…} onClose={() => setAsk(false)} />}
 */
import type { ReactNode } from 'react';
import { Trash } from '@phosphor-icons/react';
import { FileText } from 'lucide-react';
import { t } from '../i18n/index';
import { noteFirstLine } from './note';
import { AskTree } from '../ui/kit/AskTree';
import { Switch } from '../ui/kit/Switch';
import { Sheet } from '../ui/sheet/Sheet';
import './sheetParts.css';

/** Вопрос «Удалить …?»: карточка объекта, что удалится (красное) и что останется (зелёное). Фокус — на «Оставить» */
export function DeleteAsk({
  title,
  root,
  lose,
  keep,
  note,
  onYes,
  onClose,
}: {
  title: string;
  root: { icon?: ReactNode; title: string; sub?: string };
  lose: string[];
  keep?: string[];
  /** под деревом: подсказка или тихая кнопка («В архив») */
  note?: ReactNode;
  onYes: () => void;
  onClose: () => void;
}) {
  return (
    <Sheet
      role="alertdialog"
      title={title}
      width={420}
      className="hgf-ask"
      closeButton={false}
      onClose={onClose}
      initialFocus="secondary"
      secondary={{ label: t('Оставить'), onClick: onClose }}
      primary={{
        label: (
          <>
            <Trash size={18} weight="bold" aria-hidden="true" /> {t('Удалить')}
          </>
        ),
        danger: true,
        onClick: () => {
          onClose();
          onYes();
        },
      }}
    >
      <AskTree root={root} lose={lose} keep={keep} />
      {note && <div className="hgf-ask-note">{note}</div>}
    </Sheet>
  );
}

/** Строка формы «подпись … переключатель»: касание подписи тоже переключает */
export function SwitchLine({ label, sub, checked, onChange, disabled }: { label: ReactNode; sub?: ReactNode; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className={'hgf-sw' + (disabled ? ' is-off' : '')}>
      <span className="hgf-sw-text">
        <span>{label}</span>
        {sub && <small>{sub}</small>}
      </span>
      <Switch checked={checked} onChange={onChange} disabled={disabled} />
    </label>
  );
}

/** Подпись раздела формы (13/600, --ink-2) */
export function FormLabel({ children, id }: { children: ReactNode; id?: string }) {
  return (
    <div className="hgf-label" id={id}>
      {children}
    </div>
  );
}

/** Первая строка описания привычки одной подписью с значком (под названием в списках) */
export function NoteLine({ note }: { note?: string }) {
  const line = noteFirstLine(note);
  if (!line) return null;
  return (
    <span className="hb-noteline" title={t('Описание')}>
      <FileText size={13} aria-hidden />
      <span>{line}</span>
    </span>
  );
}
