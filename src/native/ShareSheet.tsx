import { useEffect, useRef, useState } from 'react';
import { CheckSquare, Loader2, Network, Newspaper, NotebookPen, PenLine, ScanText, StickyNote } from 'lucide-react';
import { firstUrl } from '../notes/articleCore';
import type { ArticleStage } from '../notes/article';
import { cleanupSharedImages, loadSharedImages, shareAppend, shareToDaily, shareToMap, shareToNote, shareToTask, suggestNotes, type SharedText } from './share';
import { t } from '../i18n/index';
import { Sheet } from '../ui/sheet/Sheet';
import './shareSheet.css';

/** Окно «Сохранить в SuperMind»: задача / заметка / в заметку дня / дописать в заметку / карта «Входящие» */
export default function ShareSheet({ shared, onClose }: { shared: SharedText; onClose: () => void }) {
  const [text, setText] = useState(shared.text);
  const [busy, setBusy] = useState(false);
  const images = shared.images ?? [];
  const [pics, setPics] = useState<string[] | null>(images.length ? null : []);
  const [suggest, setSuggest] = useState<{ id: string; title: string }[]>([]);
  const [stage, setStage] = useState<ArticleStage | null>(null);
  const ac = useRef<AbortController | null>(null);
  useEffect(() => () => ac.current?.abort(), []);
  const url = images.length ? null : firstUrl(text);

  // статья: окно остаётся открытым, пока страница читается и ИИ выделяет главное
  const article = async () => {
    if (!url || stage) return;
    const c = (ac.current = new AbortController());
    setStage('fetch');
    const { saveArticleAndOpen } = await import('../notes/article');
    const ok = await saveArticleAndOpen(url, { signal: c.signal, onStage: setStage });
    if (c.signal.aborted) return;
    setStage(null);
    if (ok) onClose();
  };

  // картинки — прочитать и сжать; копии на диске больше не нужны
  useEffect(() => {
    if (!images.length) return;
    let alive = true;
    void loadSharedImages(images)
      .then((p) => alive && setPics(p))
      .catch(() => alive && setPics([]))
      .finally(() => void cleanupSharedImages(images));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // куда дописать: заметки по словам текста
  useEffect(() => {
    let alive = true;
    const t = setTimeout(() => {
      void suggestNotes(text)
        .then((s) => alive && setSuggest(s))
        .catch(() => undefined);
    }, 300);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [text]);

  const loading = pics === null;
  const hasText = !!text.trim();
  const hasPics = !!pics?.length;
  const run = (fn: (s: SharedText, pics: string[]) => Promise<void>) => async () => {
    if ((!hasText && !hasPics) || busy || loading) return;
    setBusy(true);
    try {
      await fn({ text: text.trim(), title: shared.title }, pics ?? []);
    } finally {
      onClose();
    }
  };
  const off = busy || loading || (!hasText && !hasPics);
  const close = () => {
    ac.current?.abort();
    onClose();
  };

  return (
    <Sheet title={t('Сохранить в SuperMind')} onClose={close} width={480} className="ssh" rootClassName="ssh-root">
      {shared.title && <p className="ssh-sub">{shared.title}</p>}
      {images.length > 0 && (
        <div className="ssh-pics">
          {loading ? (
            <span className="ssh-muted">
              <Loader2 size={15} className="spin" aria-hidden="true" /> {t('Фото: {n}', { n: images.length })}
            </span>
          ) : hasPics ? (
            pics!.map((p, i) => <img key={i} src={p} alt="" />)
          ) : (
            <span className="ssh-muted">{t('Фото не удалось открыть')}</span>
          )}
        </div>
      )}
      <textarea className="textarea ssh-text" rows={hasPics ? 2 : 4} value={text} placeholder={images.length ? t('Подпись (необязательно)') : ''} onChange={(e) => setText(e.target.value)} />
      {url && (
        <button type="button" className="btn btn-primary ssh-article" disabled={busy || !!stage} onClick={() => void article()}>
          {stage ? <Loader2 size={18} className="spin" aria-hidden="true" /> : <Newspaper size={18} aria-hidden="true" />}
          {stage === 'fetch' ? t('Читаю статью…') : stage === 'summary' ? t('ИИ выделяет главное…') : stage === 'save' ? t('Сохраняю…') : t('Статья: главное от ИИ')}
        </button>
      )}
      <div className="ssh-acts">
        <button type="button" className={url ? 'btn ssh-act' : 'btn btn-primary ssh-act'} disabled={off || !!stage} onClick={run(shareToNote)}>
          <StickyNote size={20} aria-hidden="true" />
          {t('Заметка')}
        </button>
        <button type="button" className="btn ssh-act" disabled={off || !!stage} onClick={run(shareToDaily)}>
          <NotebookPen size={20} aria-hidden="true" />
          {t('В заметку дня')}
        </button>
        {images.length > 0 && (
          <button
            type="button"
            className="btn ssh-act"
            disabled={busy || loading || !hasPics || !!stage}
            onClick={() => {
              const p = pics ?? [];
              onClose();
              void import('../notes/photoText').then((m) => m.openPhotoText({ images: p }));
            }}
          >
            <ScanText size={20} aria-hidden="true" />
            {t('Распознать текст')}
          </button>
        )}
        {!images.length && (
          <>
            <button type="button" className="btn ssh-act" disabled={off || !!stage} onClick={run((s) => shareToTask(s))}>
              <CheckSquare size={20} aria-hidden="true" />
              {t('Задача')}
            </button>
            <button type="button" className="btn ssh-act" disabled={off || !!stage} onClick={run((s) => shareToMap(s))}>
              <Network size={20} aria-hidden="true" />
              {t('В карту')}
            </button>
          </>
        )}
      </div>
      {suggest.length > 0 && (
        <>
          <div className="ssh-label">{t('Дописать в заметку')}</div>
          <div className="ssh-notes">
            {suggest.map((n) => (
              <button key={n.id} type="button" className="btn ssh-note" disabled={off || !!stage} onClick={run((s, p) => shareAppend(n.id, s, p))}>
                <PenLine size={14} aria-hidden="true" />
                <span className="ellipsis">{n.title}</span>
              </button>
            ))}
          </div>
        </>
      )}
    </Sheet>
  );
}
