import type { ID, MindDoc, TaskInfo, Topic } from '../types';
import { loadDoc, saveDoc } from '../store/db';
import { findInSheet, sheetRoots } from './tree';
import { isRu, t } from '../i18n/index';
import { fmtDate } from '../i18n/dates';

const untitled = () => t('Без названия');

/** Задача, привязанная к теме карты */
export interface MapTask {
  docId: ID;
  docTitle: string;
  sheetId: ID;
  topicId: ID;
  text: string;
  task: TaskInfo;
  /** тексты предков (от корня к родителю) */
  path: string[];
}

/** Собрать все темы с задачами из всех документов (все листы, включая плавающие темы) */
export function collectMapTasks(docs: MindDoc[]): MapTask[] {
  const out: MapTask[] = [];
  for (const doc of docs) {
    for (const sheet of doc.sheets) {
      const rec = (t: Topic, path: string[]) => {
        if (t.task) {
          out.push({
            docId: doc.id,
            docTitle: doc.title,
            sheetId: sheet.id,
            topicId: t.id,
            text: t.text,
            task: { ...t.task },
            path,
          });
        }
        if (t.children.length) {
          const next = [...path, t.text || untitled()];
          for (const c of t.children) rec(c, next);
        }
      };
      for (const r of sheetRoots(sheet)) rec(r, []);
    }
  }
  return out;
}

// Очередь записей по документу, чтобы быстрые последовательные изменения не перетирали друг друга
const queues: Record<string, Promise<void>> = {};

/**
 * Изменить сохранённую карту: открыта в редакторе (и тема на одном из её листов) — через редактор,
 * иначе прямо в хранилище. fn вернула false — менять нечего (тему не нашли).
 */
export function editMapDoc(docId: ID, has: (d: MindDoc) => boolean, fn: (d: MindDoc) => boolean | void): Promise<void> {
  const prev = queues[docId] ?? Promise.resolve();
  const next = prev
    .catch(() => undefined)
    .then(async () => {
      const { useDoc } = await import('../store/docStore');
      const st = useDoc.getState();
      // тема может быть и на неактивном листе: запись мимо редактора он потом перетёр бы своим сохранением
      if (st.doc?.id === docId && has(st.doc)) {
        st.mutateDoc((d) => void fn(d));
        return;
      }
      const raw = await loadDoc(docId);
      if (!raw || 'locked' in raw) return;
      if (fn(raw) === false) return;
      raw.updatedAt = Date.now();
      await saveDoc(raw);
    });
  queues[docId] = next;
  return next;
}

const hasTopic = (topicId: ID) => (d: MindDoc) => d.sheets.some((sh) => findInSheet(sh, topicId));

/** Изменить тему карты (текст и/или задачу) прямо в сохранённом документе */
export function updateMapTopic(docId: ID, topicId: ID, patch: { text?: string; task?: Partial<TaskInfo> }): Promise<void> {
  return editMapDoc(docId, hasTopic(topicId), (d) => {
    for (const sh of d.sheets) {
      const f = findInSheet(sh, topicId);
      if (!f) continue;
      if (patch.text !== undefined) f.topic.text = patch.text;
      if (patch.task) {
        const task: TaskInfo = { status: 'todo', ...f.topic.task, ...patch.task };
        for (const k of Object.keys(task) as (keyof TaskInfo)[]) if (task[k] === undefined) delete task[k];
        f.topic.task = task;
      }
      return true;
    }
    return false;
  });
}

/** Изменить задачу темы прямо в сохранённом документе */
export function updateMapTask(docId: ID, topicId: ID, patch: Partial<TaskInfo>): Promise<void> {
  return updateMapTopic(docId, topicId, { task: patch });
}

// ---------- Локальные даты (YYYY-MM-DD без перехода в UTC) ----------

const pad = (n: number) => String(n).padStart(2, '0');

export function toYmd(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function fromYmd(s: string): Date {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function todayYmd(): string {
  return toYmd(new Date());
}

export function addDaysYmd(s: string, n: number): string {
  const d = fromYmd(s);
  d.setDate(d.getDate() + n);
  return toYmd(d);
}

export const PRIORITY_META: Record<number, { label: string; color: string }> = {
  1: { label: t('Высокий'), color: '#ef4444' },
  2: { label: t('Средний'), color: '#f97316' },
  3: { label: t('Низкий'), color: '#3b82f6' },
};

/** 'overdue' | 'today' | null для срока */
export function dueState(due: string | undefined, done = false): 'overdue' | 'today' | null {
  if (!due || done) return null;
  const t = todayYmd();
  if (due < t) return 'overdue';
  if (due === t) return 'today';
  return null;
}

const MONTHS_GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];

/** «2 окт» / «2 окт 2027» */
export function formatShortDate(s: string): string {
  const d = fromYmd(s);
  if (!isRu) return fmtDate(d, { month: 'short', day: 'numeric', ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) });
  const m = MONTHS_GEN[d.getMonth()].slice(0, 3);
  const y = d.getFullYear() !== new Date().getFullYear() ? ` ${d.getFullYear()}` : '';
  return `${d.getDate()} ${m}${y}`;
}
