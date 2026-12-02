/**
 * Движение списков: появление, удаление, перенос, возврат и перестановка строк. Список меняется сразу,
 * движение догоняет: снимок мест до изменения → изменение → строки едут со старых мест на новые
 * (только transform, без пересчёта раскладки на каждом кадре). Новое изменение подхватывает идущее движение.
 *
 * Разметка: корень (его дети едут) и вложенные контейнеры data-lm (их дети — тоже);
 * data-lm="box" — контейнер с фоном: его нижний край едет вместе со строками.
 * data-flip="id" — ключ строки: по нему узнаём строку, если React создал её заново.
 * В React — <ListMotion> (ListMotion.tsx), вокруг одного изменения — moveAround().
 */
import { flushSync } from 'react-dom';
import { hiddenPart, ownShift, runs } from './listCore.ts';
import { motionLevel, track, type Track } from './motion.ts';

/** Сколько элементов двигать одновременно и сколько появлений и уходов показывать: больше — это уже другой список */
const MAX_MOVES = 40;
const MAX_CHANGES = 14;
/** Насколько выше строки искать соседей, если раздел не подключён к ListMotion */
const LEVELS = 5;

interface Unit {
  el: HTMLElement;
  id?: string;
  list: HTMLElement;
  top: number;
  left: number;
  width: number;
  /** видимая высота: у контейнера с фоном — вместе с краем, который ещё едет */
  height: number;
}
export interface ListShot {
  root: HTMLElement;
  extra: HTMLElement[];
  units: Unit[];
  /** места контейнеров: уходящая строка встаёт относительно своего */
  lists: Map<HTMLElement, DOMRect>;
}

const moves = new WeakMap<HTMLElement, Track<{ x: number; y: number }>>();
const edges = new WeakMap<HTMLElement, { t: Track<{ b: number }>; stop: () => void }>();
/** появление и уход: 0 — строки не видно, 1 — видна целиком */
const shows = new WeakMap<HTMLElement, Track<{ p: number }>>();
const ghosts = new Map<HTMLElement, { id?: string; root: HTMLElement; drop: () => void }>();

const onScreen = (u: Unit) => u.height > 0 && u.top + u.height > -80 && u.top < innerHeight + 80;
const kids = (list: HTMLElement) => Array.from(list.children) as HTMLElement[];
/** Внешние контейнеры — раньше вложенных */
const listsOf = (root: HTMLElement, extra: HTMLElement[]) => [...new Set([root, ...extra, ...root.querySelectorAll<HTMLElement>('[data-lm]')])];
const isBox = (el: HTMLElement, extra: HTMLElement[]) =>
  el.dataset.lm === 'box' || (extra.includes(el) && !/^(transparent|rgba\(0, 0, 0, 0\))$/.test(getComputedStyle(el).backgroundColor));

function collect(root: HTMLElement, extra: HTMLElement[]) {
  const units: Unit[] = [];
  for (const list of listsOf(root, extra)) {
    for (const el of kids(list)) {
      if (ghosts.has(el) || el.matches('.lm-skirt, .modal-backdrop')) continue;
      const r = el.getBoundingClientRect();
      const edge = edges.get(el)?.t.read().x.b ?? 0;
      units.push({ el, id: el.dataset.flip, list, top: r.top, left: r.left, width: r.width, height: r.height + edge });
    }
  }
  return units;
}

/** Снимок мест до изменения. null — двигать не нужно (лёгкий режим, скрытая вкладка, открыто окно внутри списка) */
export function captureList(root: HTMLElement | null, extra: HTMLElement[] = []): ListShot | null {
  if (!root?.isConnected || motionLevel() === 'lite' || document.visibilityState === 'hidden') return null;
  // сдвиг родителя сместил бы закреплённое окно, которое нарисовано внутри списка
  if (root.querySelector('.modal-backdrop')) return null;
  return { root, extra, units: collect(root, extra), lists: new Map(listsOf(root, extra).map((el) => [el, el.getBoundingClientRect()])) };
}

/** Двинуть со старых мест на новые. quiet — без появлений и уходов (показали другую страницу) */
export function playList({ root, extra, units: was, lists }: ListShot, quiet = false) {
  if (!root.isConnected || root.querySelector('.modal-backdrop')) return;
  const level = motionLevel();
  // остановить идущее и вернуть всё на настоящие места (записи), потом измерить (чтения)
  const speed = new Map<HTMLElement, { x: number; y: number }>();
  const rolling = new Map<HTMLElement, number>();
  for (const el of listsOf(root, extra).flatMap(kids)) {
    const m = moves.get(el);
    if (m) {
      speed.set(el, m.grab().v);
      moves.delete(el);
      el.style.transform = '';
    }
    const e = edges.get(el);
    if (e) {
      rolling.set(el, e.t.grab().v.b);
      e.stop();
    }
  }
  const now = collect(root, extra);

  // та же строка: тот же элемент или тот же id в том же контейнере (React создал строку заново)
  const byEl = new Map(was.map((u) => [u.el, u]));
  const byId = new Map(was.filter((u) => u.id && !u.el.isConnected).map((u) => [u.id, u]));
  const before = new Map<Unit, Unit>();
  for (const u of now) {
    const a = byEl.get(u.el) ?? byId.get(u.id);
    if (a?.list === u.list) before.set(u, a);
  }
  const kept = new Set(before.values());

  // ---------- переезд ----------
  const shifts = new Map<HTMLElement, { x: number; y: number }>();
  /** на сколько сейчас сдвинут ближайший едущий родитель */
  const carried = (el: HTMLElement) => {
    for (let p = el.parentElement; p && p !== root; p = p.parentElement) {
      const s = shifts.get(p);
      if (s) return s;
    }
    return { x: 0, y: 0 };
  };
  if (level === 'full') {
    for (const [u, a] of before) {
      if (!u.height || !(onScreen(a) || onScreen(u))) continue;
      const base = carried(u.el);
      const x = ownShift(a.left, u.left, base.x);
      const y = ownShift(a.top, u.top, base.y);
      if (Math.abs(x) + Math.abs(y) >= 0.5 && shifts.size < MAX_MOVES) {
        shifts.set(u.el, { x: base.x + x, y: base.y + y });
        moveFrom(u.el, { x, y }, speed.get(u.el));
      }
      if (isBox(u.el, extra)) rollEdge(u.el, a.height - u.height, rolling.get(u.el));
    }
  }
  if (quiet) return dropGhosts(root);

  // ---------- появление и уход ----------
  // вложенное появляется и уходит вместе со своим контейнером
  const outer = (all: Unit[]) => all.filter((u) => onScreen(u) && !all.some((p) => p !== u && p.el.contains(u.el)));
  const came = outer(now.filter((u) => !before.has(u) && !shows.get(u.el)?.moving));
  const left = outer(was.filter((u) => !kept.has(u) && !u.el.isConnected));
  if (came.length + left.length > MAX_CHANGES) return;
  if (level === 'reduced') return came.forEach((u) => u.el.animate?.([{ opacity: 0 }, {}], 150));
  const next = (all: Unit[]) => (a: Unit, b: Unit) => a.list === b.list && all[all.indexOf(a) + 1] === b;
  for (const { item, offset, total } of runs(came, next(now))) appear(root, item, offset, total);
  for (const { item, offset, total } of runs(left, next(was))) leave(root, item, lists, offset, total);
}

function moveFrom(el: HTMLElement, from: { x: number; y: number }, velocity?: { x: number; y: number }) {
  const m = track(from, [{ el, css: (v) => ({ transform: v.x || v.y ? `translate3d(${v.x}px, ${v.y}px, 0)` : 'none' }) }]);
  moves.set(el, m);
  void m.go({ x: 0, y: 0 }, 'move', { velocity }).then((ok) => {
    if (!ok || moves.get(el) !== m) return;
    moves.delete(el);
    el.style.transform = '';
  });
}

/** Пока внутри едет край или уходит строка, контейнер — их система отсчёта и отдельный слой (z-index −1 — над его фоном) */
const held = new WeakMap<HTMLElement, { n: number; position: string; isolation: string }>();
function hold(el: HTMLElement) {
  const s = el.style;
  const h = held.get(el) ?? { n: 0, position: s.position, isolation: s.isolation };
  held.set(el, { ...h, n: h.n + 1 });
  if (getComputedStyle(el).position === 'static') s.position = 'relative';
  s.isolation = 'isolate';
  let done = false;
  return () => {
    const q = held.get(el);
    if (done || !q) return;
    done = true;
    if (--q.n > 0) return;
    held.delete(el);
    s.position = q.position;
    s.isolation = q.isolation;
  };
}

/** Нижний край контейнера с фоном едет вместе со строками: сам он уже нового размера, лишнее обрезано или закрыто «юбкой» */
function rollEdge(el: HTMLElement, from: number, velocity = 0) {
  if (Math.abs(from) < 0.5) return;
  const s = el.style;
  const radius = getComputedStyle(el).borderBottomLeftRadius;
  const { overflow } = s;
  const release = hold(el);
  s.overflow = 'visible';
  const skirt = document.createElement('div');
  skirt.className = 'lm-skirt';
  skirt.style.height = `${Math.max(0, from) + 24}px`;
  el.append(skirt);
  const t = track({ b: from }, [{ el, css: (v) => ({ 'clip-path': `inset(0px 0px ${-v.b}px 0px round ${radius})` }) }], { b: 0.3 });
  const stop = () => {
    edges.delete(el);
    skirt.remove();
    release();
    s.overflow = overflow;
    s.clipPath = '';
  };
  edges.set(el, { t, stop });
  void t.go({ b: 0 }, 'move', { velocity: { b: velocity } }).then((ok) => ok && edges.get(el)?.t === t && stop());
}

const showCss = (height: number, offset: number, total: number, solid: boolean) => (v: { p: number }) => {
  const p = Math.max(0, Math.min(1, v.p));
  return { opacity: String(solid ? Math.min(1, p * 4) : p), 'clip-path': `inset(0px 0px ${hiddenPart(height, offset, total, p)}px 0px)` };
};

function appear(root: HTMLElement, u: Unit, offset: number, total: number) {
  // вернули то, что ещё исчезает, — продолжить с того же места
  const old = u.id && [...ghosts].find(([, g]) => g.root === root && g.id === u.id);
  const from = old ? shows.get(old[0])?.read() : undefined;
  if (old) old[1].drop();
  const t = track({ p: from?.x.p ?? 0 }, [{ el: u.el, css: showCss(u.height, offset, total, false) }]);
  shows.set(u.el, t);
  void t.go({ p: 1 }, 'move', { velocity: from?.v }).then((ok) => {
    if (!ok || shows.get(u.el) !== t) return;
    shows.delete(u.el);
    u.el.style.opacity = u.el.style.clipPath = '';
  });
}

/** Исчезнувшая строка (сам её узел, React его уже отпустил) уходит на прежнем месте под соседями */
function leave(root: HTMLElement, u: Unit, lists: ListShot['lists'], offset: number, total: number) {
  const { el } = u;
  const host = u.list.isConnected ? u.list : root;
  const at = lists.get(host);
  if (!at) return;
  const from = shows.get(el)?.grab();
  moves.get(el)?.grab();
  moves.delete(el);
  edges.get(el)?.stop();
  el.querySelectorAll('.modal-backdrop').forEach((x) => x.remove());
  el.classList.add('lm-ghost');
  el.inert = true;
  el.setAttribute('aria-hidden', 'true');
  Object.assign(el.style, {
    transform: '',
    left: `${u.left - at.left - host.clientLeft + host.scrollLeft}px`,
    top: `${u.top - at.top - host.clientTop + host.scrollTop}px`,
    width: `${u.width}px`,
    height: `${u.height}px`,
  });
  const release = hold(host);
  host.append(el);
  // строку смахнули — она уезжает сама, гасить её не нужно
  const solid = el.dataset.lmOut === 'solid';
  const t = track({ p: from?.x.p ?? 1 }, [{ el, css: showCss(u.height, offset, total, solid) }]);
  shows.set(el, t);
  const drop = () => {
    if (!ghosts.delete(el)) return;
    el.remove();
    release();
  };
  ghosts.set(el, { id: u.id, root, drop });
  void t.go({ p: 0 }, 'move', { velocity: from?.v }).then(drop);
}

/** Убрать уходящие строки сразу (показали другой список) */
export function dropGhosts(root: HTMLElement | null) {
  for (const g of [...ghosts.values()]) if (g.root === root) g.drop();
}

/** Пока список двигает moveAround, <ListMotion> молчит */
let busy = 0;
export const listBusy = () => busy > 0;

/** Список вокруг элемента: подключённый к ListMotion или цепочка контейнеров до прокрутки раздела */
function listAround(el: HTMLElement): { root: HTMLElement; extra: HTMLElement[] } | null {
  const own = el.closest<HTMLElement>('[data-lm-root]');
  if (own) return { root: own, extra: [] };
  const chain: HTMLElement[] = [];
  for (let p = el.parentElement; p && p !== document.body && chain.length < LEVELS; p = p.parentElement) {
    chain.unshift(p);
    if (p.matches('.page-body, [data-navscroll]')) break;
  }
  return chain.length ? { root: chain[0], extra: chain.slice(1) } : null;
}

/** Изменить данные (сразу) и плавно передвинуть список вокруг элементов */
export function moveAround(els: (Element | null | undefined)[], apply: () => void) {
  const shots: ListShot[] = [];
  for (const el of els) {
    const at = el instanceof HTMLElement && el.isConnected ? listAround(el) : null;
    const shot = at && !shots.some((s) => s.root === at.root) ? captureList(at.root, at.extra) : null;
    if (shot) shots.push(shot);
  }
  if (!shots.length) return apply();
  busy++;
  try {
    flushSync(apply);
  } finally {
    busy--;
  }
  shots.forEach((s) => playList(s));
}

/** Где элемент остановится: его место без движений, которые сейчас идут вокруг него */
export function restRect(el: HTMLElement): DOMRect {
  const r = el.getBoundingClientRect();
  let { x, y } = r;
  for (let p: HTMLElement | null = el; p; p = p.parentElement) {
    const v = moves.get(p)?.read().x;
    x -= v?.x ?? 0;
    y -= v?.y ?? 0;
  }
  return new DOMRect(x, y, r.width, r.height);
}
