/** «История версий» заметки: версии с этого устройства, просмотр и возврат. Окно — то же, что у карт (.mh) */
import { useEffect, useMemo, useState } from 'react';
import { ClockCounterClockwise } from '@phosphor-icons/react';
import { quoted, t } from '../../i18n/index';
import { toast } from '../../store/appStore';
import { tasksData } from '../../tasks/store';
import { confirmDialog } from '../../ui/dialogs';
import { CaretLeft } from '../../ui/dirIcons';
import { Sheet } from '../../ui/sheet/Sheet';
import { versionDay, versionDayInline, versionGroups, versionTime } from '../../ui/versionDates';
import type { ID } from '../../types';
import { bodyOfVersion, diffNote, type NoteHistory as History, type NoteVersion, sameAsBody } from '../historyCore';
import { keepVersion, noteHistory } from '../history';
import { type NoteBody, stripInline } from '../model';
import { createNote, editOpenBody, undoOpenBody, useNotes } from '../store';
import { tasksByBlock } from '../taskLinkCore';
import { NotePaper } from './NotePaper';
import '../../editor/map-history.css';

const firstLine = (v: NoteVersion) => v.title.trim() || stripInline(v.blocks.find((b) => b.text?.trim())?.text ?? '').trim() || t('Без названия');

/** «+4 −1»: сколько строк вернётся и пропадёт с этой версией */
function Delta({ v, body }: { v: NoteVersion; body: NoteBody }) {
  const d = diffNote(v, body);
  return (
    <>
      {d.back > 0 && <span className="mh-plus">+{d.back} </span>}
      {d.gone > 0 && <span className="mh-minus">−{d.gone} </span>}
      {d.changed > 0 && t('изменено: {n}', { n: d.changed })}
    </>
  );
}

export default function NoteHistory({ noteId, onClose }: { noteId: ID; onClose(): void }) {
  const body = useNotes((s) => (s.openId === noteId ? s.openBody : null));
  const meta = useNotes((s) => s.data?.notes.find((n) => n.id === noteId));
  const [hist, setHist] = useState<History | null>(null);
  const [selAt, setSelAt] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let off = false;
    void noteHistory(noteId).then((h) => !off && setHist(h));
    return () => {
      off = true;
    };
  }, [noteId]);

  // версии, совпадающие с тем, что сейчас на экране, не показываем — это «Сейчас»
  const versions = useMemo(() => (body && hist ? hist.versions.filter((v) => !sameAsBody(v, body)) : []), [hist, body]);
  const sel = versions.find((v) => v.at === selAt) ?? null;
  const shown = useMemo(() => (sel && body && hist ? bodyOfVersion(sel, hist.media, body, { kept: hist.media }) : null), [sel, body, hist]);
  const diff = useMemo(() => (sel && body ? diffNote(sel, body) : null), [sel, body]);
  if (!body || !meta) return null;
  const nowIds = new Set(body.blocks.map((b) => b.id));

  const restore = async (v: NoteVersion) => {
    if (!(await confirmDialog(t('Восстановить версию?'), t('Заметка станет такой, какой была {day} в {time}. Нынешний текст останется в истории, а сразу после — можно отменить.', { day: versionDayInline(v.at), time: versionTime(v.at) }), { okText: t('Восстановить') }))) return;
    setBusy(true);
    try {
      const cur = useNotes.getState().openBody;
      if (!cur || useNotes.getState().openId !== noteId) return;
      await keepVersion(noteId, cur);
      const kept = (await noteHistory(noteId)).media;
      const done = new Map([...tasksByBlock(tasksData()?.tasks, noteId)].map(([id, x]) => [id, !!x.done]));
      const next = bodyOfVersion(v, { ...hist?.media, ...kept }, cur, { done, kept });
      editOpenBody((b) => {
        b.title = next.title;
        b.blocks = next.blocks.length ? next.blocks : b.blocks;
      });
      toast(t('Версия восстановлена'), { label: t('Отменить'), run: undoOpenBody });
      onClose();
    } finally {
      setBusy(false);
    }
  };

  const saveCopy = (v: NoteVersion) => {
    const b = bodyOfVersion(v, hist?.media ?? {}, body, { kept: hist?.media });
    const m = createNote({ title: t('{title} ({day}, {time})', { title: firstLine(v), day: versionDayInline(v.at), time: versionTime(v.at) }), blocks: b.blocks.map((x) => ({ ...x })), folderId: meta.folderId });
    if (m) toast(t('Копия сохранена в «Заметках»'));
  };

  return (
    <Sheet
      title={t('История версий')}
      onClose={onClose}
      size="tall"
      width={780}
      className={`mh${sel ? ' mh-has-sel' : ''}`}
      lead={
        sel ? (
          <button type="button" className="icon-btn mh-back" onClick={() => setSelAt(null)} aria-label={t('К списку')}>
            <CaretLeft />
          </button>
        ) : (
          <ClockCounterClockwise className="mh-head-icon" size={22} aria-hidden="true" />
        )
      }
      secondary={sel ? { label: t('Сохранить копией'), onClick: () => saveCopy(sel), disabled: busy } : undefined}
      primary={sel ? { label: t('Восстановить'), onClick: () => void restore(sel), busy } : undefined}
    >
      <div className="mh-body">
        <div className="mh-list">
          <div className="mh-row mh-now">
            <span className="mh-time">{t('Сейчас')}</span>
            <span className="mh-meta">{t('{n} сл.', { n: meta.wordCount ?? 0 })}</span>
          </div>
          {hist === null ? (
            <p className="mh-empty">{t('Загрузка…')}</p>
          ) : versions.length === 0 ? (
            <p className="mh-empty">{t('Других версий пока нет. Версия сохраняется, когда вы открываете и закрываете заметку, и каждые 10 минут правок — на этом устройстве.')}</p>
          ) : (
            versionGroups(versions).map((g) => (
              <div key={g.day}>
                <div className="mh-day">{g.day}</div>
                {g.items.map((v) => (
                  <button key={v.at} className={`mh-row${v.at === selAt ? ' active' : ''}`} onClick={() => setSelAt(v.at)}>
                    <span className="mh-time">{versionTime(v.at)}</span>
                    <span className="mh-meta">
                      <Delta v={v} body={body} />
                      {firstLine(v) !== (body.title.trim() || firstLine(v)) && <> · {quoted(firstLine(v))}</>}
                    </span>
                  </button>
                ))}
              </div>
            ))
          )}
          <p className="mh-foot">{t('Хранится на этом устройстве: последние 2 часа — все версии, двое суток — по одной в час, дальше — по одной в день.')}</p>
        </div>

        <div className="mh-preview">
          {sel && shown && diff ? (
            <>
              <div className="mh-pv-head">
                <div className="mh-pv-title">
                  {versionDay(sel.at)}, {versionTime(sel.at)}
                </div>
                <div className="mh-diff">
                  {diff.back > 0 && <span className="mh-plus">{t('Вернётся строк: {n}', { n: diff.back })}</span>}
                  {diff.gone > 0 && <span className="mh-minus">{t('Пропадёт строк: {n}', { n: diff.gone })}</span>}
                  {diff.changed > 0 && <span>{t('Изменится строк: {n}', { n: diff.changed })}</span>}
                  {!diff.back && !diff.gone && !diff.changed && <span>{t('Отличается заголовком или порядком строк')}</span>}
                  {shown.lost > 0 && <span>{t('Не сохранилось фото и записей: {n}', { n: shown.lost })}</span>}
                </div>
              </div>
              <div className="mh-outline">
                <NotePaper title={shown.title} blocks={shown.blocks} mark={(b) => (nowIds.has(b.id) ? '' : 'is-back')} />
              </div>
            </>
          ) : (
            <p className="mh-empty mh-pick">{t('Выберите версию, чтобы посмотреть, какой была заметка.')}</p>
          )}
        </div>
      </div>
    </Sheet>
  );
}
