import { useState } from 'react';
import { Sheet } from '../../ui/sheet/Sheet';
import { t } from '../../i18n/index';
import { BookOpenText, GraduationCap, Loader2, RotateCcw, Save, Square } from 'lucide-react';
import { toast } from '../../store/appStore';
import { closeDigest, digestCards, runDigest, saveDigest, stopDigest, useDigest } from '../digest';
import { openCardsReview } from '../cards';
import { openItem } from '../brain';
import { parseItemId } from '../brainDocs';
import { CitedText } from './CitedText';
import { KIND_ICON } from './kindIcons';
import { ReportAI } from '../../ui/ReportAI';

function openSource(id: string) {
  closeDigest();
  void openItem(id);
}

/** Конспект темы: ИИ собирает записи темы в обзор со ссылками на источники */
export function TopicDigest() {
  const st = useDigest();
  const [srcOpen, setSrcOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [carding, setCarding] = useState(false);


  if (!st.open) return null;
  const busy = st.state === 'collect' || st.state === 'write';

  const save = async () => {
    setSaving(true);
    try {
      const id = await saveDigest();
      if (id) toast(t('Конспект сохранён заметкой'));
    } catch {
      toast(t('Не удалось сохранить конспект'));
    } finally {
      setSaving(false);
    }
  };

  const cards = async () => {
    setCarding(true);
    try {
      const r = await digestCards();
      if (!r) return;
      if (r.added)
        toast(t('Карточек по теме: {n}. Конспект сохранён заметкой', { n: r.added }), {
          label: t('Повторить'),
          run: () => {
            closeDigest();
            openCardsReview();
          },
        });
      else toast(t('Новых карточек не получилось — всё главное уже есть'));
    } catch (e) {
      toast(e instanceof Error ? e.message : t('Не удалось сделать карточки'));
    } finally {
      setCarding(false);
    }
  };

  const FOOT = (
    <div className="nt-digest-actions">
      {busy ? (
        <button className="nt-ai-btn" onClick={stopDigest}>
          <Square size={14} /> {t('Остановить')}
        </button>
      ) : (
        <>
          <button className="nt-ai-btn nt-digest-save" disabled={st.state !== 'done' || saving} onClick={() => void save()}>
            {saving ? <Loader2 size={15} className="spin" /> : <Save size={15} />} {t('Сохранить заметкой')}
          </button>
          <button className="nt-ai-btn" disabled={st.state !== 'done' || carding || saving} onClick={() => void cards()} title={t('ИИ сделает карточки для повторения по конспекту')}>
            {carding ? <Loader2 size={15} className="spin" /> : <GraduationCap size={15} />} {t('Карточки')}
          </button>
          <button className="nt-ai-undo" onClick={() => void runDigest()}>
            <RotateCcw size={14} /> {t('Заново')}
          </button>
        </>
      )}
    </div>
  );

  return (
    <Sheet
      title={t('Конспект: {topic}', { topic: st.topic })}
      onClose={closeDigest}
      className="nt-ask nt-digest"
      width={680}
      size="tall"
      lead={<BookOpenText size={19} className="nt-ask-logo" aria-hidden="true" />}
      foot={FOOT}
    >
        <div className="nt-ask-body">
          {st.sources.length > 0 && (
            <div className="nt-ask-sources">
              <button className="nt-ask-src-toggle" onClick={() => setSrcOpen(!srcOpen)} aria-expanded={srcOpen}>
                {t('Записей темы: {n}', { n: st.sources.length })}
              </button>
              {(srcOpen ? st.sources : st.sources.slice(0, 4)).map((s) => {
                const Icon = KIND_ICON[parseItemId(s.id).kind];
                return (
                  <button key={s.n} className="nt-ask-src" onClick={() => openSource(s.id)} title={`${s.kind} «${s.title}»`}>
                    <span className="nt-ask-src-n">{s.n}</span>
                    <Icon size={13} />
                    <span className="ellipsis">{s.title || t('Без названия')}</span>
                  </button>
                );
              })}
              {!srcOpen && st.sources.length > 4 && (
                <button className="nt-ask-src-more" onClick={() => setSrcOpen(true)}>
                  {t('ещё {n}', { n: st.sources.length - 4 })}
                </button>
              )}
            </div>
          )}
          {st.state === 'collect' && (
            <div className="nt-ask-status">
              <Loader2 size={15} className="spin" /> {t('Собираю записи темы…')}
            </div>
          )}
          {st.state === 'write' && !st.text && (
            <div className="nt-ask-status">
              <Loader2 size={15} className="spin" /> {t('Составляю конспект…')}
            </div>
          )}
          {st.text && <CitedText text={st.text} sources={st.sources} onOpen={openSource} />}
          {st.state === 'done' && st.text && <ReportAI text={st.text} where={`Конспект темы «${st.topic}»`} />}
          {st.state === 'error' && <div className="nt-ask-error">{st.error}</div>}
        </div>
    </Sheet>
  );
}
