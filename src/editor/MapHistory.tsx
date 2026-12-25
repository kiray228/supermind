/** «История версий» карты: снимки с этого устройства, просмотр структуры и восстановление. */
import { useEffect, useMemo, useState } from 'react';
import { ClockCounterClockwise } from '@phosphor-icons/react';
import { CaretLeft } from '../ui/dirIcons';
import { useDoc } from '../store/docStore';
import { saveDoc } from '../store/db';
import { toast, useApp } from '../store/appStore';
import { diffVersion, listVersions, sameContent, snapshot, type MapVersion } from '../store/mapHistory';
import { confirmDialog } from '../ui/dialogs';
import { Sheet } from '../ui/sheet/Sheet';
import { clone, countTopics, uid } from '../utils/tree';
import type { MindDoc, Topic } from '../types';
import { versionDay, versionDayInline, versionGroups, versionTime } from '../ui/versionDates';
import { t, tn, nw, quoted } from '../i18n/index';
import './map-history.css';

const topicsWord = (n: number) => `${nw(n, 'тема', 'темы', 'тем')}`;
const untitled = () => t('Без названия');

const PREVIEW_LIMIT = 400;

export default function MapHistory({ onClose }: { onClose(): void }) {
  const doc = useDoc((s) => s.doc);
  const password = useDoc((s) => s.password);
  const [list, setList] = useState<MapVersion[] | null>(null);
  const [selAt, setSelAt] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const docId = doc?.id;

  useEffect(() => {
    if (!docId) return;
    let off = false;
    void listVersions(docId).then((l) => !off && setList(l));
    return () => {
      off = true;
    };
  }, [docId]);

  // версии, совпадающие с тем, что сейчас на экране, не показываем — это «Сейчас»
  const versions = useMemo(() => (doc && list ? list.filter((v) => !sameContent(v.doc, doc)) : []), [list, doc]);
  const sel = versions.find((v) => v.at === selAt) ?? null;
  const diff = useMemo(() => (sel && doc ? diffVersion(sel.doc, doc) : null), [sel, doc]);
  const groups = useMemo(() => versionGroups(versions), [versions]);

  if (!doc) return null;
  const current = doc.sheets.reduce((n, s) => n + countTopics(s), 0);

  const restore = async (v: MapVersion) => {
    if (!(await confirmDialog(t('Восстановить версию?'), t('Карта станет такой, какой была {day} в {time}. Текущее состояние останется в истории, а сразу после — можно отменить.', { day: versionDayInline(v.at), time: versionTime(v.at) }), { okText: t('Восстановить') }))) return;
    setBusy(true);
    try {
      const cur = useDoc.getState().doc;
      if (cur) await snapshot(cur);
      const old = clone(v.doc);
      useDoc.getState().mutateDoc((d) => {
        d.title = old.title;
        d.sheets = old.sheets;
        d.activeSheet = old.sheets.some((s) => s.id === d.activeSheet) ? d.activeSheet : old.activeSheet;
      });
      useDoc.setState({ selection: [], editingId: null, pendingText: null, selectedRel: null });
      toast(t('Версия восстановлена'), { label: t('Отменить'), run: () => useDoc.getState().undo() });
      onClose();
    } finally {
      setBusy(false);
    }
  };

  const saveCopy = async (v: MapVersion) => {
    setBusy(true);
    try {
      const now = Date.now();
      const copy: MindDoc = { ...clone(v.doc), id: uid(), title: t('{title} ({day}, {time})', { title: v.doc.title || t('Карта'), day: versionDayInline(v.at), time: versionTime(v.at) }), createdAt: now, updatedAt: now };
      await saveDoc(copy);
      useApp.setState({ docsVersion: now });
      toast(t('Копия сохранена в «Мои карты»'));
    } finally {
      setBusy(false);
    }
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
      secondary={sel && !password ? { label: t('Сохранить копией'), onClick: () => void saveCopy(sel), disabled: busy } : undefined}
      primary={sel && !password ? { label: t('Восстановить'), onClick: () => void restore(sel), busy } : undefined}
    >
        {password ? (
          <p className="mh-empty">{t('Для карт с паролем история не ведётся: снимки хранились бы без шифрования.')}</p>
        ) : (
          <div className="mh-body">
            <div className="mh-list">
              <div className="mh-row mh-now">
                <span className="mh-time">{t('Сейчас')}</span>
                <span className="mh-meta">{topicsWord(current)}</span>
              </div>
              {list === null ? (
                <p className="mh-empty">{t('Загрузка…')}</p>
              ) : versions.length === 0 ? (
                <p className="mh-empty">{t('Других версий пока нет. Версия сохраняется, когда вы открываете карту, и каждые 10 минут правок — на этом устройстве.')}</p>
              ) : (
                groups.map((g) => (
                  <div key={g.day}>
                    <div className="mh-day">{g.day}</div>
                    {g.items.map((v) => (
                      <button key={v.at} className={`mh-row${v.at === selAt ? ' active' : ''}`} onClick={() => setSelAt(v.at)}>
                        <span className="mh-time">{versionTime(v.at)}</span>
                        <span className="mh-meta">
                          {topicsWord(v.topics)}
                          {v.title !== doc.title && <> · {quoted(v.title)}</>}
                        </span>
                      </button>
                    ))}
                  </div>
                ))
              )}
              <p className="mh-foot">{t('Хранится на этом устройстве: последние 2 часа — все версии, двое суток — по одной в час, дальше — по одной в день.')}</p>
            </div>

            <div className="mh-preview">
              {sel && diff ? (
                <>
                  <div className="mh-pv-head">
                    <div className="mh-pv-title">{versionDay(sel.at)}, {versionTime(sel.at)}</div>
                    <div className="mh-diff">
                      {diff.removed > 0 && <span className="mh-plus">{t('{verb} {count}', { verb: tn(diff.removed, 'вернётся', 'вернутся', 'вернутся'), count: topicsWord(diff.removed) })}</span>}
                      {diff.added > 0 && <span className="mh-minus">{t('{verb} {count}', { verb: tn(diff.added, 'пропадёт', 'пропадут', 'пропадут'), count: topicsWord(diff.added) })}</span>}
                      {diff.changed > 0 && <span>{t('{verb} {count}', { verb: tn(diff.changed, 'изменится', 'изменятся', 'изменятся'), count: topicsWord(diff.changed) })}</span>}
                      {!diff.removed && !diff.added && !diff.changed && <span>{t('отличается оформлением')}</span>}
                    </div>
                  </div>
                  <Outline version={sel.doc} current={doc} />
                </>
              ) : (
                <p className="mh-empty mh-pick">{t('Выберите версию, чтобы посмотреть, какой была карта.')}</p>
              )}
            </div>
          </div>
        )}
    </Sheet>
  );
}

/** Структура версии; темы, которых сейчас нет в карте, выделены цветом */
function Outline({ version, current }: { version: MindDoc; current: MindDoc }) {
  const rows = useMemo(() => {
    const now = new Set<string>();
    const mark = (t: Topic) => {
      now.add(t.id);
      t.children.forEach(mark);
    };
    for (const s of current.sheets) {
      mark(s.root);
      s.floating.forEach(mark);
    }
    const out: { id: string; text: string; depth: number; isNew: boolean; sheet?: boolean }[] = [];
    const multi = version.sheets.length > 1;
    const rec = (t: Topic, depth: number) => {
      if (out.length >= PREVIEW_LIMIT) return;
      out.push({ id: t.id, text: t.text.trim() || untitled(), depth, isNew: !now.has(t.id) });
      t.children.forEach((c) => rec(c, depth + 1));
    };
    for (const s of version.sheets) {
      if (multi) out.push({ id: `sheet-${s.id}`, text: s.title, depth: 0, isNew: false, sheet: true });
      rec(s.root, 0);
      s.floating.forEach((f) => rec(f, 0));
    }
    return out;
  }, [version, current]);
  const total = version.sheets.reduce((n, s) => n + countTopics(s), 0);
  const shown = rows.filter((r) => !r.sheet).length;
  return (
    <div className="mh-outline">
      {rows.map((r) => (
        <div key={r.id} className={`mh-ol${r.sheet ? ' sheet' : ''}${r.isNew ? ' new' : ''}${r.depth === 0 && !r.sheet ? ' root' : ''}`} style={{ paddingLeft: 4 + r.depth * 16 }}>
          {r.text}
        </div>
      ))}
      {total > shown && <div className="mh-ol more">{t('…и ещё {count}', { count: topicsWord(total - shown) })}</div>}
    </div>
  );
}
