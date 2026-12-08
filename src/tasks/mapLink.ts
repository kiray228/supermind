/** Задача в карте: выбор карты и ветки, положить задачу в ветку и убрать оттуда (чистая часть — mapLinkCore) */
import type { DocMeta, ID, MindDoc } from '../types';
import { listDocs, loadDoc } from '../store/db';
import { editMapDoc } from '../utils/mapTasks';
import { findInSheet } from '../utils/tree';
import { t } from '../i18n/index';
import { branchesOf, insertTaskTopic, orderMaps, pushRecent, removeTaskTopic, suggestBranch, type Branch, type MapTarget } from './mapLinkCore';
import { getTask, updateTask } from './store';

export type { Branch, MapTarget };

const RECENT = 'sm-map-recent';

function recent(): ID[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(RECENT) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is ID => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function remember(id: ID) {
  try {
    localStorage.setItem(RECENT, JSON.stringify(pushRecent(recent(), id)));
  } catch {
    /* не запомнилось — порядок просто по дате изменения */
  }
}

/** Карты, в которые можно положить задачу (без корзины и запертых паролем) */
export async function mapChoices(): Promise<DocMeta[]> {
  const all = await listDocs();
  return orderMaps(
    all.filter((m) => !m.trashed && !m.locked),
    recent(),
  );
}

/** Карта для выбора ветки: открытая в редакторе — её свежая версия */
async function readMap(docId: ID): Promise<MindDoc | null> {
  const { useDoc } = await import('../store/docStore');
  const open = useDoc.getState().doc;
  if (open?.id === docId) return open;
  const raw = await loadDoc(docId);
  return raw && !('locked' in raw) ? raw : null;
}

export async function mapBranches(docId: ID): Promise<{ title: string; branches: Branch[]; suggested?: Branch } | null> {
  const doc = await readMap(docId);
  if (!doc) return null;
  const branches = branchesOf(doc, t('Без названия'));
  return { title: doc.title || t('Без названия'), branches, suggested: suggestBranch(doc, branches) };
}

/** Положить задачу в ветку карты: в карте — тема-задача, у задачи — связь с ней. false — не вышло (ветки больше нет) */
export async function placeInMap(taskId: ID, target: MapTarget): Promise<boolean> {
  const x = getTask(taskId);
  if (!x || x.source) return false;
  let made: ID | null = null;
  await editMapDoc(
    target.docId,
    (d) => d.sheets.some((sh) => findInSheet(sh, target.topicId)),
    (d) => {
      made = insertTaskTopic(d, target.topicId, { title: x.title, date: x.date, priority: x.priority, done: x.done });
      return !!made;
    },
  );
  if (!made) return false;
  updateTask(taskId, { source: { docId: target.docId, topicId: made, docTitle: target.docTitle, added: true, branch: target.topicId } });
  remember(target.docId);
  return true;
}

/** Убрать задачу из карты: тему, которую она сама создала, — и из карты (если в неё ничего не положили) */
export async function removeFromMap(taskId: ID): Promise<void> {
  const src = getTask(taskId)?.source;
  if (!src) return;
  updateTask(taskId, { source: undefined });
  if (!src.added) return;
  await editMapDoc(
    src.docId,
    (d) => d.sheets.some((sh) => findInSheet(sh, src.topicId)),
    (d) => removeTaskTopic(d, src.topicId),
  );
}

const hasIn = (topicId: ID) => (d: MindDoc) => d.sheets.some((sh) => findInSheet(sh, topicId));

/** Задачу удалили в корзину: её темы в карте больше нет (если в тему ничего не положили) */
export async function hideInMap(taskId: ID): Promise<void> {
  const src = getTask(taskId)?.source;
  if (!src?.added) return;
  await editMapDoc(src.docId, hasIn(src.topicId), (d) => removeTaskTopic(d, src.topicId));
}

/** Задачу вернули из корзины: тема снова в своей ветке (если ветка ещё есть) */
export async function showInMap(taskId: ID): Promise<void> {
  const x = getTask(taskId);
  const src = x?.source;
  if (!x || !src?.added || !src.branch) return;
  const branch = src.branch;
  let made: ID | null = null;
  await editMapDoc(
    src.docId,
    (d) => hasIn(src.topicId)(d) || hasIn(branch)(d),
    (d) => {
      if (hasIn(src.topicId)(d)) return false;
      made = insertTaskTopic(d, branch, { title: x.title, date: x.date, priority: x.priority, done: x.done });
      return !!made;
    },
  );
  if (made) updateTask(taskId, { source: { ...src, topicId: made } });
}
