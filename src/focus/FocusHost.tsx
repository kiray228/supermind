import { Component, lazy, Suspense, useEffect, type ReactNode } from 'react';
import { dropResult, formatMs, initFocusTimer, isGrowing, isStrictWork, relaxStrict, remainingMs, setSmall, useFocus } from '../tasks/focusTimer';
import { recordError } from '../ui/errorReport';
import { coverBars } from '../platform';
import { t } from '../i18n/index';

const loadLayer = () => import('./FocusLayer');
const FocusLayer = lazy(loadLayer);

/** Слой ещё загружается (медленный телефон, запуск посреди сессии) — вместо пустого экрана видно время */
function Loading() {
  const f = useFocus();
  return (
    <div
      role="status"
      style={{ position: 'fixed', inset: 0, zIndex: 9000, background: '#070920', color: '#f5f6ff', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8 }}
    >
      <span style={{ opacity: 0.66 }}>{t('Фокус')}</span>
      {f.endAt != null && (
        <span aria-hidden="true" style={{ fontSize: 64, fontWeight: 200, fontVariantNumeric: 'tabular-nums' }}>
          {formatMs(remainingMs(f, Math.max(f.now, Date.now())))}
        </span>
      )}
    </div>
  );
}

/**
 * Слой не загрузился или не отрисовался: никого не запираем и не роняем приложение — строгость снята
 * (вместе с закреплением экрана), слой свёрнут, таймер идёт дальше в разделе «Фокус».
 */
class LayerBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error) {
    console.error('Полноэкранный фокус не отрисовался', error);
    recordError(error, 'crash');
    relaxStrict();
    setSmall(true);
    dropResult();
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** Показывает полноэкранный режим фокуса, когда он нужен: идёт работа (и не свёрнута) или есть итог */
export default function FocusHost() {
  const show = useFocus((s) => !!s.result || (isGrowing(s) && (isStrictWork(s) || !s.small)));
  // строгая сессия после перезапуска не ждёт отложенного запуска таймера
  useEffect(() => initFocusTimer(), []);
  // космос тёмный и в светлой теме: системные полосы и значки на них — под него
  useEffect(() => {
    if (!show) return;
    coverBars('#050715');
    return () => coverBars(null);
  }, [show]);
  return show ? (
    <LayerBoundary>
      <Suspense fallback={<Loading />}>
        <FocusLayer />
      </Suspense>
    </LayerBoundary>
  ) : null;
}
