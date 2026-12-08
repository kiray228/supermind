/**
 * Задача в карте (по желанию): из окна новой задачи или из самой задачи её можно положить в ветку интеллект-карты —
 * рядом с другими задачами этой ветки. В карте появляется тема-задача, задача помнит её (source), выполнение,
 * название, срок и важность идут в карту сами. Здесь — чистая часть (без хранилища), её проверяют тесты.
 */
import type { ID, MindDoc, TaskInfo, Topic } from '../types';
import { findInSheet, newTopic, sheetRoots } from '../utils/tree';

/** Куда положить: карта и тема-ветка (тексты — для подписи, пока карта не открыта) */
export interface MapTarget {
  docId: ID;
  topicId: ID;
  docTitle: string;
  /** название ветки */
  branch: string;
}

/** Ветка карты для выбора */
export interface Branch {
  id: ID;
  text: string;
  /** 0 — центральная тема (или плавающая) */
  depth: number;
  /** путь к ветке без неё самой: «Проект › Этап 1» */
  path: string[];
  /** сколько задач уже лежит прямо в этой ветке */
  tasks: number;
  /** лист карты (если листов несколько) */
  sheet?: string;
}

const MAX_DEPTH = 6;
/** Длинные темы в списке веток обрезаются */
const clip = (s: string, n = 60) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);
const textOf = (tp: Topic, untitled: string) => clip((tp.text || '').replace(/\s+/g, ' ').trim()) || untitled;

/**
 * Все ветки карты сверху вниз (как в дереве). Темы-задачи — не ветки: в них не кладём (это дела, а не разделы),
 * но их видно по счётчику задач ветки.
 */
export function branchesOf(doc: MindDoc, untitled: string): Branch[] {
  const out: Branch[] = [];
  const many = doc.sheets.length > 1;
  for (const sheet of doc.sheets) {
    const rec = (tp: Topic, depth: number, path: string[]) => {
      if (tp.task && depth > 0) return;
      const text = textOf(tp, untitled);
      out.push({ id: tp.id, text, depth, path, tasks: tp.children.filter((c) => c.task).length, ...(many ? { sheet: sheet.title } : {}) });
      if (depth >= MAX_DEPTH) return;
      for (const c of tp.children) rec(c, depth + 1, [...path, text]);
    };
    for (const r of sheetRoots(sheet)) rec(r, 0, []);
  }
  return out;
}

/**
 * Ветка «по умолчанию» для карты: та, где уже больше всего задач (задачи — к задачам), иначе центральная тема
 * активного листа.
 */
export function suggestBranch(doc: MindDoc, list: Branch[]): Branch | undefined {
  let best: Branch | undefined;
  for (const b of list) if (b.tasks > 0 && (!best || b.tasks > best.tasks)) best = b;
  if (best) return best;
  const sheet = doc.sheets.find((s) => s.id === doc.activeSheet) ?? doc.sheets[0];
  return list.find((b) => b.id === sheet?.root.id) ?? list[0];
}

export interface TaskForMap {
  title: string;
  date?: string;
  priority?: number;
  done?: boolean;
}

/** Задача темы по задаче из списка */
export function taskInfoOf(x: TaskForMap): TaskInfo {
  return {
    status: x.done ? 'done' : 'todo',
    ...(x.done ? { progress: 100 } : {}),
    ...(x.priority ? { priority: x.priority } : {}),
    ...(x.date ? { due: x.date } : {}),
  };
}

/** Положить задачу в ветку (последней среди детей, ветка раскрывается). Вернёт id новой темы; нет ветки — null */
export function insertTaskTopic(doc: MindDoc, branchId: ID, x: TaskForMap): ID | null {
  for (const sheet of doc.sheets) {
    const f = findInSheet(sheet, branchId);
    if (!f) continue;
    const tp = newTopic(x.title.trim());
    tp.task = taskInfoOf(x);
    f.topic.children.push(tp);
    if (f.topic.collapsed) f.topic.collapsed = false;
    return tp.id;
  }
  return null;
}

/** Убрать тему (только лист без детей — тему, в которую уже что-то положили в карте, не трогаем). true — убрана */
export function removeTaskTopic(doc: MindDoc, topicId: ID): boolean {
  for (const sheet of doc.sheets) {
    const f = findInSheet(sheet, topicId);
    if (!f || !f.parent) continue;
    if (f.topic.children.length) return false;
    f.parent.children = f.parent.children.filter((c) => c.id !== topicId);
    return true;
  }
  return false;
}

/** Порядок карт в выборе: недавно выбранные для задач — первыми, дальше недавно изменённые */
export function orderMaps<T extends { id: ID; updatedAt: number }>(maps: T[], recent: ID[]): T[] {
  const rank = (id: ID) => {
    const i = recent.indexOf(id);
    return i < 0 ? Infinity : i;
  };
  return [...maps].sort((a, b) => rank(a.id) - rank(b.id) || b.updatedAt - a.updatedAt);
}

/** Запомнить карту как недавнюю (не больше 5) */
export function pushRecent(recent: ID[], id: ID): ID[] {
  return [id, ...recent.filter((x) => x !== id)].slice(0, 5);
}
