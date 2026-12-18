/**
 * Папки внутри папок: дерево из плоского списка (у папки — parentId).
 * Данные приходят с разных устройств и старых версий, поэтому всё терпит ошибки:
 * родитель удалён или ещё не пришёл, петля (A в B, B в A) — такая папка показывается на верхнем уровне.
 */
import type { ID } from '../types';
import type { Folder } from './model';

type F = Pick<Folder, 'id' | 'order'> & { parentId?: ID };

/** Действующий родитель папки: есть в списке и не замыкает петлю, иначе undefined (папка на верхнем уровне) */
export function parentOf<T extends F>(folders: readonly T[], id: ID, byId: Map<ID, T> = new Map(folders.map((f) => [f.id, f]))): ID | undefined {
  const p = byId.get(id)?.parentId;
  if (!p || p === id || !byId.has(p)) return undefined;
  // поднимаемся вверх: снова встретили себя — папка в петле, она на верхнем уровне;
  // петля выше (без этой папки) — её родители сами станут верхними, а эта остаётся внутри своего родителя
  const seen = new Set<ID>([id]);
  for (let cur: ID | undefined = p; cur; ) {
    if (cur === id) return undefined;
    if (seen.has(cur)) return p;
    seen.add(cur);
    const up: ID | undefined = byId.get(cur)?.parentId;
    cur = up && byId.has(up) ? up : undefined;
  }
  return p;
}

export interface TreeRow<T> {
  folder: T;
  depth: number;
  /** есть вложенные папки */
  hasKids: boolean;
}

/** Папки по порядку дерева (родитель, затем его вложенные) с глубиной. collapsed — свёрнутые: их вложенные не показываются */
export function folderRows<T extends F>(folders: readonly T[], collapsed?: ReadonlySet<ID>): TreeRow<T>[] {
  const byId = new Map(folders.map((f) => [f.id, f]));
  const kids = new Map<ID | undefined, T[]>();
  for (const f of folders) {
    const p = parentOf(folders, f.id, byId);
    const list = kids.get(p);
    if (list) list.push(f);
    else kids.set(p, [f]);
  }
  for (const list of kids.values()) list.sort((a, b) => a.order - b.order);
  const out: TreeRow<T>[] = [];
  const walk = (p: ID | undefined, depth: number) => {
    for (const f of kids.get(p) ?? []) {
      const hasKids = !!kids.get(f.id)?.length;
      out.push({ folder: f, depth, hasKids });
      if (hasKids && !collapsed?.has(f.id)) walk(f.id, depth + 1);
    }
  };
  walk(undefined, 0);
  return out;
}

/** Вложенные папки (прямые), по порядку */
export function childFolders<T extends F>(folders: readonly T[], id: ID | undefined): T[] {
  const byId = new Map(folders.map((f) => [f.id, f]));
  return folders.filter((f) => parentOf(folders, f.id, byId) === id).sort((a, b) => a.order - b.order);
}

/** Путь от верхней папки до этой (включительно) */
export function folderPath<T extends F>(folders: readonly T[], id: ID): T[] {
  const byId = new Map(folders.map((f) => [f.id, f]));
  const out: T[] = [];
  for (let cur: ID | undefined = id; cur && byId.has(cur) && out.length <= folders.length; cur = parentOf(folders, cur, byId)) out.unshift(byId.get(cur)!);
  return out;
}

/** Папка и все её вложенные (на любой глубине) */
export function subtreeIds<T extends F>(folders: readonly T[], id: ID): Set<ID> {
  const byId = new Map(folders.map((f) => [f.id, f]));
  const res = new Set<ID>([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const f of folders) {
      if (res.has(f.id)) continue;
      const p = parentOf(folders, f.id, byId);
      if (p && res.has(p)) {
        res.add(f.id);
        grew = true;
      }
    }
  }
  return res;
}

/** Можно ли положить папку id в папку target (undefined — на верхний уровень): не в себя и не в свою вложенную */
export function canNest<T extends F>(folders: readonly T[], id: ID, target: ID | undefined): boolean {
  if (!target) return true;
  if (!folders.some((f) => f.id === target)) return false;
  return !subtreeIds(folders, id).has(target);
}

/**
 * Тетрадь (как в OneNote): папка с отметкой notebook — её вложенные папки становятся разделами-вкладками, заметки — страницами.
 * Для открытой папки: ближайшая тетрадь среди неё самой и её родителей, раздел (прямая вложенная папка тетради на пути к открытой
 * или сама тетрадь) и разделы-вкладки. Не в тетради — undefined.
 */
export function notebookOf<T extends F & { notebook?: boolean }>(folders: readonly T[], id: ID | undefined): { book: T; section: T; sections: T[] } | undefined {
  if (!id) return undefined;
  const path = folderPath(folders, id);
  for (let i = path.length - 1; i >= 0; i--) {
    if (!path[i].notebook) continue;
    return { book: path[i], section: path[i + 1] ?? path[i], sections: childFolders(folders, path[i].id) };
  }
  return undefined;
}
