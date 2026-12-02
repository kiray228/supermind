/** Окно «Доступно обновление»: всплывает при заходе в приложение; «Позже» (и Escape, фон, «Назад») прячет до следующего захода */
import { useEffect, useState } from 'react';
import { applyUpdate, laterUpdate, useAppUpdate } from './appUpdate';
import { useApp } from '../store/appStore';
import { useVoice } from '../voice/state';
import { promptBlocked, type PromptBlockers } from './updateCheck';
import { t } from '../i18n/index';
import { Sheet } from './sheet/Sheet';
import './updateDialog.css';

/** Что сейчас открыто поверх экрана: вход и замок, знакомство и «Что нового», окна и меню (уходящие — уже нет) */
const OVERLAYS = '.modal-backdrop, .menu-layer, .kb-menu-backdrop, .auth-gate, .lock-screen, .ob-root, [aria-modal="true"]';
/**
 * Открыто ли что-то, кроме самого окна обновления (иначе оно прятало бы само себя).
 * Быстрый ввод закрытым остаётся в DOM (.qa-hidden), и пометка aria-modal от менеджера фокуса на нём может сохраниться.
 */
const covered = () => [...document.querySelectorAll(OVERLAYS)].some((el) => !el.closest('.upd-backdrop, .qa-hidden, .is-leaving'));

async function blockers(): Promise<PromptBlockers> {
  let focus = false;
  try {
    // таймер фокуса грузится после запуска; пока его нет — сессии нет
    const { useFocus } = await import('../tasks/focusTimer');
    focus = useFocus.getState().sessionStart != null;
  } catch {
    /* нет таймера — нет и сессии */
  }
  return {
    overlay: covered(),
    editor: useApp.getState().view === 'editor',
    focus,
    voice: useVoice.getState().open,
    hidden: document.visibilityState !== 'visible',
  };
}

/** Следит, когда можно показать окно, и показывает его */
export function UpdatePrompt() {
  const update = useAppUpdate((s) => s.update);
  const due = useAppUpdate((s) => s.due);
  return due && update ? <Waiter kind={update.kind} version={update.version} /> : null;
}

/** Ждёт, пока вход, знакомство, редактор, фокус и другие окна уйдут, и только тогда открывает окно */
function Waiter({ kind, version }: { kind: 'reload' | 'apk' | 'store'; version: string }) {
  const [free, setFree] = useState(false);
  useEffect(() => {
    let alive = true;
    // уже показанное не прячем, когда приложение свернули; а под «Что нового» или вход — уступаем место
    const check = () => void blockers().then((b) => alive && setFree((was) => !promptBlocked(was ? { ...b, hidden: false } : b)));
    check();
    // пока что-то открыто — ждём и спрашиваем снова
    const id = setInterval(check, 1200);
    document.addEventListener('visibilitychange', check);
    return () => {
      alive = false;
      clearInterval(id);
      document.removeEventListener('visibilitychange', check);
    };
  }, []);
  return free ? <UpdateDialog kind={kind} version={version} /> : null;
}

function UpdateDialog({ kind, version }: { kind: 'reload' | 'apk' | 'store'; version: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const go = async () => {
    setBusy(true);
    setError('');
    const err = await applyUpdate({ quiet: true });
    // сайт при успехе перезагружается сам; тут — только если не вышло
    if (err) setError(err);
    setBusy(false);
  };
  const apk = kind === 'apk';
  const text = apk ? t('Новая версия ставится поверх — карты и задачи останутся') : kind === 'store' ? t('Новая версия уже в магазине приложений. Всё, что вы сделали, останется на месте') : t('Несохранённое сохранится само, всё останется на месте');
  return (
    <Sheet
      label={t('Доступно обновление')}
      rootClassName="upd-backdrop"
      className="upd-modal"
      width={380}
      closeButton={false}
      onClose={laterUpdate}
      locked={busy}
      describedBy="upd-text"
      initialFocus="primary"
      head={
        <div className="upd-head">
          <img className="upd-app" src="./icon.svg" alt="" width={72} height={72} />
          <h2 id="upd-title">{t('Доступно обновление')}</h2>
          {version && <div className="upd-ver">{t('Версия {version}', { version })}</div>}
        </div>
      }
      secondary={{ label: t('Позже'), onClick: laterUpdate, disabled: busy }}
      primary={{ label: busy ? t('Обновляю…') : apk ? t('Скачать') : t('Обновить'), onClick: () => void go(), busy }}
    >
      <p id="upd-text">{text}</p>
      {error && (
        <p className="upd-error" role="alert">
          {error}
        </p>
      )}
    </Sheet>
  );
}
