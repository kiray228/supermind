/** Окно «Доступно обновление»: всплывает при заходе в приложение; «Позже» (и Escape, фон, «Назад») прячет до следующего захода */
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { applyUpdate, laterUpdate, useAppUpdate } from './appUpdate';
import { useApp } from '../store/appStore';
import { useVoice } from '../voice/state';
import { promptBlocked, type PromptBlockers } from './updateCheck';
import { t } from '../i18n/index';
import './updateDialog.css';

/** Что сейчас открыто поверх экрана: вход и замок, знакомство и «Что нового», окна и меню */
const OVERLAYS = '.modal-backdrop, .menu-layer, .kb-menu-backdrop, .auth-gate, .lock-screen, .ob-root, [aria-modal="true"]';
/**
 * Открыто ли что-то, кроме самого окна обновления (иначе оно прятало бы само себя).
 * Быстрый ввод закрытым остаётся в DOM (.qa-hidden), и пометка aria-modal от менеджера фокуса на нём может сохраниться.
 */
const covered = () => [...document.querySelectorAll(OVERLAYS)].some((el) => !el.closest('.upd-backdrop, .qa-hidden'));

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
  const goRef = useRef<HTMLButtonElement>(null);
  const laterRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const id = setTimeout(() => goRef.current?.focus({ preventScroll: true }), 30);
    return () => clearTimeout(id);
  }, []);
  const go = async () => {
    setBusy(true);
    setError('');
    const err = await applyUpdate({ quiet: true });
    // сайт при успехе перезагружается сам; тут — только если не вышло
    if (err) setError(err);
    setBusy(false);
  };
  // Tab ходит по кругу между двумя кнопками
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') return laterUpdate();
    if (e.key !== 'Tab') return;
    const a = document.activeElement;
    if (e.shiftKey ? a === goRef.current : a === laterRef.current) {
      e.preventDefault();
      (e.shiftKey ? laterRef : goRef).current?.focus();
    }
  };
  const apk = kind === 'apk';
  const text = apk ? t('Новая версия ставится поверх — карты и задачи останутся') : kind === 'store' ? t('Новая версия уже в магазине приложений. Всё, что вы сделали, останется на месте') : t('Несохранённое сохранится само, всё останется на месте');
  return (
    <div className="modal-backdrop upd-backdrop" onPointerDown={(e) => e.target === e.currentTarget && !busy && laterUpdate()}>
      <div className="modal upd-modal" role="dialog" aria-modal="true" aria-labelledby="upd-title" aria-describedby="upd-text" onKeyDown={onKey}>
        <img className="upd-app" src="./icon.svg" alt="" width={72} height={72} />
        <h2 id="upd-title">{t('Доступно обновление')}</h2>
        {version && <div className="upd-ver">{t('Версия {version}', { version })}</div>}
        <p id="upd-text">{text}</p>
        {error && (
          <p className="upd-error" role="alert">
            {error}
          </p>
        )}
        <div className="upd-actions">
          <button ref={goRef} className="btn btn-primary" onClick={() => void go()} disabled={busy}>
            {busy ? t('Обновляю…') : apk ? t('Скачать') : t('Обновить')}
          </button>
          <button ref={laterRef} className="btn" onClick={laterUpdate} disabled={busy}>
            {t('Позже')}
          </button>
        </div>
      </div>
    </div>
  );
}
