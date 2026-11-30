/**
 * Заготовка на время загрузки: 'list' — строки списка, 'cards' — карточки.
 * Появляется через ~150 мс — быстрая загрузка проходит без мигания. Диктору — обычное «Загрузка…».
 * page — на весь раздел (с местом под заголовок), без него — внутри .page-body.
 */
import { useEffect, useLayoutEffect, useState } from 'react';
import { t } from '../i18n/index';
import './skeleton.css';

const WAIT = 150;
/** заготовок на экране сейчас и когда пропала последняя: следующая (код раздела → его данные) продолжает без паузы */
let visible = 0;
let hiddenAt = -Infinity;

export function Skeleton({ kind, page = false }: { kind: 'list' | 'cards'; page?: boolean }) {
  const [show, setShow] = useState(() => visible > 0 || performance.now() - hiddenAt < WAIT);
  useEffect(() => {
    if (show) return;
    const id = setTimeout(() => setShow(true), WAIT);
    return () => clearTimeout(id);
  }, [show]);
  useLayoutEffect(() => {
    if (!show) return;
    visible++;
    return () => {
      visible--;
      hiddenAt = performance.now();
    };
  }, [show]);
  return (
    <div className={page ? 'skl-page' : undefined}>
      {/* область объявлений на месте сразу, текст — вместе с заготовкой: иначе диктор его не прочитает */}
      <span className="sr-only" role="status">
        {show ? t('Загрузка…') : ''}
      </span>
      {show && (
        <div className="skl-in" aria-hidden="true">
          {page && <div className="skl-title" />}
          <div className={`skl-${kind}`}>
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} className="skl-item">
                <i />
                <span>
                  <b />
                  <b />
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
