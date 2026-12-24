import { Component, Suspense, type ReactNode } from 'react';
import { t } from '../i18n/index';
import { toast } from '../store/appStore';
import { chunkFailed, isChunkError, saveAndReload } from './chunkGuard';
import { recordError } from './errorReport';

/**
 * Окно поверх разделов (задача, быстрый ввод, голос, поиск…): ошибка в нём не должна уносить с собой всё приложение —
 * без этой обёртки React убирает экран целиком, остаётся пустая страница. onFail — закрыть то, что не открылось.
 */
export class HostBoundary extends Component<{ children: ReactNode; onFail?: () => void }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error) {
    this.props.onFail?.();
    if (isChunkError(error)) return chunkFailed(error);
    console.error('Окно не отрисовалось', error);
    recordError(error, 'crash');
    toast(t('Это окно не открылось. Ваши данные на месте'), { label: t('Перезапустить'), run: () => void saveAndReload() });
  }

  render() {
    return this.state.failed ? null : <Suspense fallback={null}>{this.props.children}</Suspense>;
  }
}

/** Ошибка в самом каркасе приложения: вместо пустой страницы — сообщение и перезапуск */
export class RootBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error) {
    console.error('Приложение не отрисовалось', error);
    recordError(error, 'crash');
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="view-crash" role="alert">
        <h2>{t('Приложение остановилось')}</h2>
        <p className="muted">{t('Произошла ошибка, но ваши данные на месте. Перезапустите приложение.')}</p>
        <div className="row view-crash-acts">
          <button className="btn btn-primary" onClick={() => void saveAndReload()}>
            {t('Перезапустить')}
          </button>
        </div>
      </div>
    );
  }
}
