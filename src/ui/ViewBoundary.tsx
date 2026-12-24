import { Component, type ReactNode } from 'react';
import { useApp } from '../store/appStore';
import { isChunkError, reloadForChunk, saveAndReload } from './chunkGuard';
import { recordError } from './errorReport';
import { Skeleton } from './Skeleton';
import { t } from '../i18n/index';

/**
 * Ошибка при отрисовке раздела (например, повреждённая карта из файла) — вместо белого экрана
 * сообщение и выход: «На главную» или «Перезапустить». Сбрасывается при смене раздела (key = раздел).
 * Раздел не догрузился (на сайте новая версия) — один раз тихая перезагрузка, потом понятное сообщение (chunkGuard.ts).
 */
export class ViewBoundary extends Component<{ children: ReactNode }, { error: Error | null; stuck: boolean }> {
  state = { error: null as Error | null, stuck: false };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error) {
    if (isChunkError(error)) {
      if (reloadForChunk(error)) return;
      this.setState({ stuck: true });
      // сеть есть, перезагрузка уже была, а файла всё нет — об этом стоит узнать
      if (navigator.onLine !== false) recordError(new Error(`Раздел не загрузился: ${error.message.replace(/^.*\//, '')}`), 'crash');
      return;
    }
    console.error('Раздел не отрисовался', error);
    recordError(error, 'crash');
  }

  render() {
    const { error, stuck } = this.state;
    if (!error) return this.props.children;
    const chunk = isChunkError(error);
    // страница сейчас перезагрузится — та же заготовка, что и при загрузке раздела
    if (chunk && !stuck) return <Skeleton page kind="cards" />;
    const home = () => {
      const app = useApp.getState();
      if (app.view === 'editor') void import('../store/docStore').then((m) => m.useDoc.getState().close());
      app.go('home');
    };
    return (
      <div className="view-crash" role="alert">
        <h2>{chunk ? t('Раздел не загрузился') : t('Этот раздел не открылся')}</h2>
        <p className="muted">
          {chunk
            ? t('Проверьте интернет и попробуйте ещё раз. Ваши данные на месте.')
            : t('Что-то в данных помешало его показать. Ваши данные на месте — попробуйте вернуться на главную или перезапустить приложение.')}
        </p>
        {!chunk && <p className="tiny faint view-crash-msg copyable">{String(error.message || error).slice(0, 200)}</p>}
        <div className="row view-crash-acts">
          <button className={chunk ? 'btn btn-primary' : 'btn'} onClick={() => void saveAndReload()}>
            {chunk ? t('Попробовать ещё раз') : t('Перезапустить')}
          </button>
          <button className={chunk ? 'btn' : 'btn btn-primary'} onClick={home}>
            {t('На главную')}
          </button>
        </div>
      </div>
    );
  }
}
