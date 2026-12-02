/**
 * «Сделать с ИИ»: встроенный ИИ сразу делает результат (презентацию, текст, письмо…) и кладёт его в заметки.
 * Окно — Sheet: шапка со сферой и задачей, главная кнопка внизу всегда видна (Сделать / Остановить / Открыть).
 */
import { useEffect, useRef, useState } from 'react';
import { Check, Copy, NotePencil, Sparkle } from '@phosphor-icons/react';
import { closeAiDo, useAiDo } from '../aiDoState';
import { aiNoteAlive, doTaskWithAi, openAiNote } from '../aiRun';
import { toggleDone, useTasks } from '../store';
import { whenLabel } from '../model';
import { toast } from '../../store/appStore';
import { Markdown } from '../../assistant/Markdown';
import { Orb } from '../../voice/Orb';
import { ReportAI } from '../../ui/ReportAI';
import { t } from '../../i18n/index';
import { Sheet } from '../../ui/sheet/Sheet';
import '../../views/assistant.css';
import './aido.css';

export default function AiDoHost() {
  const id = useAiDo((s) => s.taskId);
  const task = useTasks((s) => (id ? s.data?.tasks.find((x) => x.id === id) : undefined));
  if (!id || !task) return null;
  return <AiDoSheet key={id} taskId={id} />;
}

async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

function AiDoSheet({ taskId }: { taskId: string }) {
  const task = useTasks((s) => s.data?.tasks.find((x) => x.id === taskId))!;
  const [wish, setWish] = useState('');
  const [busy, setBusy] = useState(false);
  const [out, setOut] = useState('');
  const [noteId, setNoteId] = useState<string | null>(null);
  const [prevNote, setPrevNote] = useState(false);
  const [error, setError] = useState('');
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    void aiNoteAlive(task.aiNoteId).then(setPrevNote);
    return () => abort.current?.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const run = async () => {
    // прошлый вариант — вернуть на экран, если новый остановили или он не получился
    const prev = { out, noteId };
    setBusy(true);
    setError('');
    setOut('');
    setNoteId(null);
    const ac = new AbortController();
    abort.current = ac;
    try {
      const r = await doTaskWithAi(task, wish, setOut, ac.signal);
      // «Ещё вариант» заменяет прошлый вариант из этого окна (он уходит в корзину — его можно вернуть), а не плодит дубли
      if (prev.noteId && prev.noteId !== r.noteId) void import('../../notes/store').then((m) => m.trashNote(prev.noteId!));
      setOut(r.text);
      setNoteId(r.noteId);
    } catch (e) {
      if (!ac.signal.aborted) setError(e instanceof Error ? e.message : String(e));
      setOut(prev.out);
      setNoteId(prev.noteId);
    } finally {
      setBusy(false);
      abort.current = null;
    }
  };

  const idle = !out && !busy;
  const primary = busy
    ? { label: t('Остановить'), onClick: () => abort.current?.abort() }
    : noteId
      ? { label: t('Открыть'), onClick: () => (closeAiDo(), void openAiNote(noteId)) }
      : { label: error && !out ? t('Попробовать ещё раз') : t('Сделать сейчас'), onClick: () => void run() };
  const secondary = !busy && noteId ? { label: t('Ещё вариант'), onClick: () => void run() } : undefined;

  return (
    <Sheet
      onClose={closeAiDo}
      className="aid-sheet"
      width={520}
      label={t('Сделать с ИИ')}
      head={
        <div className="aid-head">
          <Orb size={44} state={busy ? 'thinking' : 'idle'} className="aid-orb" />
          <div className="aid-head-x">
            <small>{t('ИИ сделает за вас')}</small>
            <b>{task.title || t('Без названия')}</b>
            {task.date && <span className="aid-when">{whenLabel(task)}</span>}
          </div>
        </div>
      }
      primary={primary}
      secondary={secondary}
    >
      <div className="aid-in">
        {idle && (
          <>
            <textarea
              className="aid-wish"
              rows={2}
              value={wish}
              aria-label={t('Пожелания')}
              onChange={(e) => setWish(e.target.value)}
              placeholder={t('Пожелания, если есть: «10 слайдов, для начальства», «коротко и по делу»…')}
            />
            <p className="aid-note">
              <Sparkle weight="fill" aria-hidden="true" /> {t('Встроенный ИИ SuperMind · результат сохранится в заметки')}
            </p>
            {prevNote && task.aiNoteId && (
              <button type="button" className="aid-link" onClick={() => (closeAiDo(), void openAiNote(task.aiNoteId!))}>
                <NotePencil aria-hidden="true" /> {t('Открыть прошлый результат')}
              </button>
            )}
          </>
        )}

        {(busy || out) && (
          <div className="aid-out" aria-live="polite">
            {out ? <Markdown text={out} /> : <p className="aid-wait">{t('Думаю над задачей…')}</p>}
          </div>
        )}
        {error && (
          <div className="aid-error" role="alert">
            {error}
          </div>
        )}

        {!busy && noteId && (
          <div className="aid-done">
            <p className="aid-saved">
              <Check weight="bold" aria-hidden="true" /> {t('Сохранено в заметки и привязано к задаче')}
            </p>
            <button type="button" className="aid-link" onClick={() => void copy(out).then((ok) => ok && toast(t('Скопировано')))}>
              <Copy aria-hidden="true" /> {t('Копировать')}
            </button>
            <ReportAI text={out} where={t('Сделать с ИИ')} />
            {!task.done && (
              <button
                type="button"
                className="aid-link"
                onClick={() => {
                  toggleDone(task.id);
                  closeAiDo();
                }}
              >
                <Check weight="bold" aria-hidden="true" /> {t('Задача сделана — отметить')}
              </button>
            )}
          </div>
        )}
      </div>
    </Sheet>
  );
}
