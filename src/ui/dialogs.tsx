import { useId, useRef, useState, type ComponentProps } from 'react';
import { t } from '../i18n/index';
import { pushDialog as push, settleDialog, useDialogs, type DialogReq } from './dialogQueue';
import { primeKeyboard } from './keyboard';
import { AskTree } from './kit/AskTree';
import { closeTopLayer, hasLayers } from './overlay/stack';
import { Sheet } from './sheet/Sheet';
import './dialogs.css';

// вопрос с несколькими ответами: askChoice('Удалить повтор?', undefined, [{ id: 'one', label: 'Только эту', primary: true }, …])
export { askChoice } from './dialogQueue';

/** iPhone и iPad (iPadOS выдаёт себя за Mac, но с пальцем) */
const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/**
 * Запросить строку у пользователя. null — отмена.
 * Звать прямо в обработчике касания: на iPhone клавиатура поднимается только от фокуса, поставленного в касании, —
 * askText сразу ставит его в поле-заглушку, окно потом переносит курсор в своё поле.
 */
export function askText(
  title: string,
  opts: { value?: string; placeholder?: string; message?: string; okText?: string; multiline?: boolean } = {},
): Promise<string | null> {
  if (isIOS()) primeKeyboard();
  return push({ kind: 'prompt', title, ...opts }) as Promise<string | null>;
}

export function askPassword(title: string, message?: string): Promise<string | null> {
  return push({ kind: 'password', title, message, okText: t('Открыть') }) as Promise<string | null>;
}

/** Что удалится и что останется: карточка объекта, а при двух последствиях и больше — дерево (kit/AskTree) */
export type AskTreeProps = ComponentProps<typeof AskTree>;

/**
 * Вопрос «да/нет». danger — опасное действие (красная кнопка, фокус на «Отмене»).
 * tree — объект и последствия: confirmDialog('Удалить список «Работа»?', '30 дней его можно вернуть из Корзины.',
 *   { danger: true, okText: t('Удалить'), cancelText: t('Оставить'), tree: { root: { icon, title, sub }, lose: [...], keep: [...] } })
 */
export function confirmDialog(
  title: string,
  message?: string,
  opts: { okText?: string; cancelText?: string; danger?: boolean; tree?: AskTreeProps } = {},
): Promise<boolean> {
  return push({ kind: 'confirm', title, message, ...opts }).then((v) => v === true);
}

/** Полноэкранный слой (фокус) перекрывает окна: Escape и «назад» достаются ему, а окна под ним не закрываются */
let cover: (() => void) | null = null;
export function coverScreen(fn: () => void): () => void {
  cover = fn;
  return () => {
    if (cover === fn) cover = null;
  };
}
/** Слой перекрыт экраном замка или входа — Escape и «назад» не для него */
export const coverHidden = () => !!document.querySelector('.lock-screen, .auth-gate');
/** Экран замка выше всех окон: пока он открыт, окна под ним не закрываются (иначе пропал бы недописанный ввод) */
const underLock = () => !!document.querySelector('.lock-screen');

/** Есть ли открытое окно/меню поверх экрана */
export function hasOverlay(): boolean {
  return !!cover || hasLayers();
}

/** Закрыть верхнее окно/меню — ровно одно, с его проверками. true — было что закрывать (окно могло в ответ спросить) */
export function closeTopOverlay(): boolean {
  if (underLock()) return false;
  if (cover && !coverHidden()) {
    cover();
    return true;
  }
  return closeTopLayer();
}

/** Обработчики «назад» (кнопка Android, Escape): последний зарегистрированный — первый */
const backHandlers: (() => boolean)[] = [];
export function onBack(fn: () => boolean): () => void {
  backHandlers.push(fn);
  return () => {
    const i = backHandlers.lastIndexOf(fn);
    if (i >= 0) backHandlers.splice(i, 1);
  };
}
export function runBack(): boolean {
  if (underLock()) return true;
  if (closeTopOverlay()) return true;
  for (let i = backHandlers.length - 1; i >= 0; i--) if (backHandlers[i]()) return true;
  return false;
}

export function DialogHost() {
  const queue = useDialogs((s) => s.queue);
  const next = queue.find((r) => !r.over);
  return (
    <>
      {queue
        .filter((r) => r.over || r === next)
        .map((r) => (
          <Dialog key={r.id} req={r} />
        ))}
    </>
  );
}

function Dialog({ req }: { req: DialogReq }) {
  const { kind, title, message, danger, options = [] } = req;
  const first = req.value ?? '';
  const [value, setValue] = useState(first);
  const msgId = useId();
  const field = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  // прежнее значение выделяем один раз — чтобы сразу заменить его
  const fresh = useRef(true);
  const text = kind === 'prompt' || kind === 'password';
  // ответ — сразу, уход окна его не задерживает
  const cancel = () => settleDialog(req, kind === 'confirm' ? false : null);
  const ok = () => settleDialog(req, kind === 'confirm' ? true : value);

  const input = {
    ref: field,
    value,
    onChange: (e: { target: { value: string } }) => setValue(e.target.value),
    onFocus: () => {
      if (fresh.current) field.current?.select();
      fresh.current = false;
    },
  };
  const main = options.find((o) => o.primary) ?? options[options.length - 1];
  // главный ответ опасный (удалить все) — фокус на первом безопасном: случайный Enter ничего не удалит
  const safe = main?.danger ? options.find((o) => !o.danger) : undefined;

  return (
    <Sheet
      className={`dlg dlg-${kind}`}
      role={text ? 'dialog' : 'alertdialog'}
      title={title}
      describedBy={message ? msgId : undefined}
      width={text ? 440 : 400}
      closeButton={false}
      onClose={cancel}
      dirty={kind === 'prompt' && value !== first}
      onSave={ok}
      // опасное действие (удалить) — фокус на «Отмене»: случайный Enter ничего не удалит
      initialFocus={text ? field : danger || safe ? 'secondary' : 'primary'}
      primary={kind === 'choice' ? undefined : { label: req.okText ?? (kind === 'confirm' ? 'OK' : t('Готово')), onClick: ok, danger }}
      secondary={kind === 'choice' ? undefined : { label: req.cancelText ?? t('Отмена'), onClick: cancel }}
      foot={
        kind === 'choice' && (
          <div className="dlg-choices">
            {options.map((o) => (
              <button
                key={o.id}
                type="button"
                // главный опасный ответ — красная заливка, как «Удалить» в confirmDialog; второстепенный — красный текст на --well
                className={`btn sh-btn${o.primary ? (o.danger ? ' sh-btn-danger' : ' btn-primary') : o.danger ? ' btn-danger' : ''}`}
                data-role={o === main ? 'primary' : o === safe ? 'secondary' : undefined}
                onClick={() => settleDialog(req, o.id)}
              >
                {o.label}
              </button>
            ))}
          </div>
        )
      }
    >
      {message && (
        <p className="dlg-msg" id={msgId}>
          {message}
        </p>
      )}
      {req.tree && <AskTree {...req.tree} />}
      {text &&
        (req.multiline ? (
          <textarea {...input} className="textarea dlg-field" placeholder={req.placeholder} rows={5} />
        ) : (
          <input
            {...input}
            className="input dlg-field"
            type={kind === 'password' ? 'password' : 'text'}
            autoComplete={kind === 'password' ? 'off' : undefined}
            enterKeyHint="done"
            placeholder={req.placeholder ?? (kind === 'password' ? t('Пароль') : '')}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
              // фокус вернётся к кнопке, открывшей вопрос: без preventDefault этот же Enter нажмёт её и откроет вопрос снова
              e.preventDefault();
              ok();
            }}
          />
        ))}
    </Sheet>
  );
}
