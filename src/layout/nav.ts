/** Стрелки в карте с ветками, поставленными вручную: по тому, где темы стоят на экране */
import type { ID } from '../types';
import type { LayoutResult, LNode } from './layout';

export type Arrow = 'up' | 'down' | 'left' | 'right';

const BACK: Record<Arrow, Arrow> = { up: 'down', down: 'up', left: 'right', right: 'left' };
const mx = (n: LNode) => n.x + n.w / 2;
const my = (n: LNode) => n.y + n.h / 2;

/** С какой стороны родителя подвешена тема (список с отступом — справа) */
const hangs = (n: LNode): Arrow => (n.att === 'v' ? (n.ad! < 0 ? 'up' : 'down') : n.att === 'h' && n.ad! < 0 ? 'left' : 'right');

export function navigateByPlace(lay: LayoutResult, id: ID, dir: Arrow): ID | null {
  const n = lay.nodes.get(id);
  if (!n) return null;
  const flat = dir === 'left' || dir === 'right';
  const sg = dir === 'right' || dir === 'down' ? 1 : -1;
  /** вперёд по стрелке и в сторону от неё */
  const ahead = (q: LNode) => sg * (flat ? mx(q) - mx(n) : my(q) - my(n));
  const aside = (q: LNode) => Math.abs(flat ? my(q) - my(n) : mx(q) - mx(n));
  const best = (list: LNode[], score: (q: LNode) => number) =>
    list.reduce<LNode | null>((b, q) => (b && score(b) <= score(q) ? b : q), null)?.id ?? null;
  const kids = (q: LNode) => (q.topic.collapsed ? [] : q.topic.children.flatMap((c) => lay.nodes.get(c.id) ?? []));

  const parent = n.parentId ? lay.nodes.get(n.parentId) : undefined;
  if (parent && dir === BACK[hangs(n)]) return parent.id;
  const down = kids(n).filter((c) => hangs(c) === dir);
  if (down.length) return best(down, aside);
  if (parent) {
    const sibs = kids(parent).filter((s) => s.id !== id && hangs(s) === hangs(n) && ahead(s) > 1);
    // соседи по ряду или столбцу — поперёк того, как подвешена тема
    if (sibs.length && flat === (n.att === 'v')) return best(sibs, ahead);
  }
  return best(lay.order.filter((q) => ahead(q) > 1 && aside(q) <= ahead(q) * 1.5), (q) => ahead(q) + aside(q) * 2);
}
