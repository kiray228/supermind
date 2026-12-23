/**
 * «В карту» (по желанию): сначала карта, потом ветка — задача встанет в неё рядом с другими задачами.
 * Страница поля быстрого ввода (из «Куда») и содержимое окна «Добавить в карту» у задачи.
 * Строка MapLine под списками в «Куда»: выбранная карта (крестик — не добавлять) или «И в карту…».
 */
import { useEffect, useMemo, useState } from 'react';
import { Graph, MagnifyingGlass, X } from '@phosphor-icons/react';
import { CaretLeft, CaretRight } from '../../../ui/dirIcons';
import { t, tn } from '../../../i18n/index';
import type { DocMeta } from '../../../types';
import { mapBranches, mapChoices, type Branch, type MapTarget } from '../../mapLink';
import './pages.css';

/** Поиск по картам появляется, когда их много */
const SEARCH_FROM = 7;

export function MapPage({ value, onChange, none = true }: { value?: MapTarget | null; onChange(v: MapTarget | null): void; none?: boolean }) {
  const [maps, setMaps] = useState<DocMeta[] | null>(null);
  const [open, setOpen] = useState<{ id: string; title: string } | null>(value ? { id: value.docId, title: value.docTitle } : null);
  const [q, setQ] = useState('');

  useEffect(() => {
    let live = true;
    void mapChoices().then((m) => live && setMaps(m));
    return () => {
      live = false;
    };
  }, []);

  if (open) return <BranchList map={open} value={value} onBack={() => setOpen(null)} onChange={onChange} />;

  const needle = q.trim().toLowerCase();
  const shown = maps?.filter((m) => !needle || (m.title || '').toLowerCase().includes(needle)) ?? [];
  return (
    <div className="kt-pg-map">
      <p className="kt-pg-map-hint">{t('Задача встанет в ветку карты рядом с другими задачами. Это по желанию.')}</p>
      {(maps?.length ?? 0) >= SEARCH_FROM && (
        <label className="kt-pg-map-q">
          <MagnifyingGlass aria-hidden="true" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Найти карту')} aria-label={t('Найти карту')} />
        </label>
      )}
      <div className="kt-pg-map-rows" role="list">
        {none && !needle && (
          <button type="button" role="listitem" className={'kt-pg-map-row' + (!value ? ' is-on' : '')} onClick={() => onChange(null)}>
            <X aria-hidden="true" />
            <span>
              <b>{t('Не добавлять в карту')}</b>
            </span>
          </button>
        )}
        {shown.map((m) => (
          <button key={m.id} type="button" role="listitem" className={'kt-pg-map-row' + (value?.docId === m.id ? ' is-on' : '')} onClick={() => setOpen({ id: m.id, title: m.title || t('Без названия') })}>
            <Graph aria-hidden="true" style={m.accent ? { color: m.accent } : undefined} />
            <span>
              <b>{m.title || t('Без названия')}</b>
              {value?.docId === m.id ? <small>{value.branch}</small> : !!m.topicCount && <small>{`${m.topicCount} ${tn(m.topicCount, 'тема', 'темы', 'тем')}`}</small>}
            </span>
            <CaretRight aria-hidden="true" />
          </button>
        ))}
        {maps && !maps.length && <p className="kt-pg-empty">{t('Карт пока нет — создайте карту в разделе «Карты», и задачи можно будет класть в её ветки.')}</p>}
        {maps && !!maps.length && !shown.length && <p className="kt-pg-empty">{t('Ничего не нашлось')}</p>}
      </div>
    </div>
  );
}

function BranchList({ map, value, onBack, onChange }: { map: { id: string; title: string }; value?: MapTarget | null; onBack(): void; onChange(v: MapTarget): void }) {
  const [data, setData] = useState<Awaited<ReturnType<typeof mapBranches>> | undefined>(undefined);
  useEffect(() => {
    let live = true;
    void mapBranches(map.id).then((d) => live && setData(d));
    return () => {
      live = false;
    };
  }, [map.id]);

  const title = data?.title ?? map.title;
  const pick = (b: Branch) => onChange({ docId: map.id, topicId: b.id, docTitle: title, branch: b.text });
  const sheets = useMemo(() => new Set(data?.branches.map((b) => b.sheet)).size > 1, [data]);
  const chosen = value?.docId === map.id ? value.topicId : undefined;

  return (
    <div className="kt-pg-map">
      <button type="button" className="kt-pg-map-back" onClick={onBack}>
        <CaretLeft aria-hidden="true" /> {t('Все карты')}
      </button>
      <h4 className="kt-pg-map-title">{title}</h4>
      {data === null && <p className="kt-pg-empty">{t('Эту карту не открыть: она заперта паролем или удалена.')}</p>}
      {data && (
        <>
          {data.suggested && (
            <button type="button" className={'kt-pg-map-sug' + (chosen === data.suggested.id ? ' is-on' : '')} onClick={() => pick(data.suggested!)}>
              <span>
                <small>{data.suggested.tasks ? t('Туда, где уже есть задачи') : t('В центр карты')}</small>
                <b>{data.suggested.text}</b>
              </span>
              <CaretRight aria-hidden="true" />
            </button>
          )}
          <p className="kt-pg-map-hint">{t('Или выберите ветку:')}</p>
          <div className="kt-pg-map-tree" role="list">
            {data.branches.map((b, i) => (
              <div key={b.id} role="listitem">
                {sheets && b.sheet !== data.branches[i - 1]?.sheet && <p className="kt-pg-map-sheet">{b.sheet}</p>}
                <button
                  type="button"
                  className={'kt-pg-map-br' + (chosen === b.id ? ' is-on' : '') + (b.depth ? '' : ' is-root')}
                  style={{ paddingLeft: 12 + Math.min(b.depth, 5) * 16 }}
                  aria-label={[...b.path, b.text].join(' › ')}
                  onClick={() => pick(b)}
                >
                  <span>{b.text}</span>
                  {!!b.tasks && <small>{`${b.tasks} ${tn(b.tasks, 'задача', 'задачи', 'задач')}`}</small>}
                </button>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/** Строка под списками в «Куда»: куда в карте ляжет задача */
export function MapLine({ value, onOpen, onClear }: { value?: MapTarget | null; onOpen(): void; onClear(): void }) {
  if (!value)
    return (
      <button type="button" className="kt-pg-mapline" onClick={onOpen}>
        <Graph aria-hidden="true" />
        <span>
          <b>{t('И в карту…')}</b>
          <small>{t('По желанию: положить задачу в ветку интеллект-карты')}</small>
        </span>
        <CaretRight aria-hidden="true" />
      </button>
    );
  return (
    <div className="kt-pg-mapline is-set">
      <button type="button" onClick={onOpen}>
        <Graph weight="fill" aria-hidden="true" />
        <span>
          <b>{value.docTitle}</b>
          <small>{value.branch}</small>
        </span>
      </button>
      <button type="button" className="kt-pg-mapline-x" aria-label={t('Не добавлять в карту')} onClick={onClear}>
        <X aria-hidden="true" />
      </button>
    </div>
  );
}
