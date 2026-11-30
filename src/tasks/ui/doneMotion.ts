/**
 * Плавное исчезновение выполненной задачи. Список перерисовывается сразу по новым данным; если строки в нём
 * больше нет, на её месте ненадолго остаётся копия, которая гаснет и схлопывается. Настоящие строки
 * не прячутся: выполненная на виду, следующий повтор и «Отменить» видны сразу.
 */
import type { RefObject } from 'react';
import { flushSync } from 'react-dom';
import { motionLite } from '../../ui/motionMode';
import { getTask, toggleDone, useTasks } from '../store';
import { createDoneQueue } from './doneQueue';

/** галочка рисуется и видна до изменения списка, мс */
const CHECK_MS = 240;
const COLLAPSE_MS = 240;
/** вместе с последней строкой исчезает и её группа с заголовком; выше этого — сменился весь список, копия не нужна */
const MAX_EXTRA = 120;
const LEVELS = 4;

const still = () => motionLite() || matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Строки задач на экране */
const rows = new Map<string, Set<RefObject<HTMLElement | null>>>();

export function registerRow(id: string, ref: RefObject<HTMLElement | null>) {
  const set = rows.get(id) ?? new Set<RefObject<HTMLElement | null>>();
  rows.set(id, set.add(ref));
  return () => {
    set.delete(ref);
    if (!set.size && rows.get(id) === set) rows.delete(id);
  };
}

/** Где стоит элемент: родитель и соседи перед ним (ближайший — первым) */
interface Spot {
  node: HTMLElement;
  parent: HTMLElement;
  before: Element[];
}

/** Место строки и нескольких её обёрток — до изменения списка */
function trail(row: HTMLElement): Spot[] {
  const out: Spot[] = [];
  for (let node = row; out.length < LEVELS; ) {
    const parent = node.parentElement;
    if (!parent || parent === document.body) break;
    const before: Element[] = [];
    for (let p = node.previousElementSibling; p; p = p.previousElementSibling) before.push(p);
    out.push({ node, parent, before });
    if (parent.classList.contains('page-body')) break;
    node = parent;
  }
  return out;
}

/** Копия исчезнувшей строки (или её группы): гаснет и схлопывается. Возвращает «убрать сейчас» */
function leaveGhost(spots: Spot[], rowHeight: number): (() => void) | null {
  // что именно убрал список: строку, её обёртку или всю опустевшую группу
  const spot = spots.find((s) => s.parent.isConnected);
  if (!spot || spot.node.isConnected) return null;
  const { parent, node, before } = spot;
  const ghost = node.cloneNode(true) as HTMLElement;
  if (typeof ghost.animate !== 'function') return null;
  // линия «сейчас» и подсказка в списке уже на новом месте
  ghost.querySelectorAll('.td-nowline, .tkd-hint').forEach((x) => x.remove());
  ghost.querySelectorAll('[id]').forEach((x) => x.removeAttribute('id'));
  ghost.classList.add('tkd-ghost');
  ghost.setAttribute('aria-hidden', 'true');
  ghost.inert = true;
  const prev = before.find((x) => x.parentNode === parent);
  if (prev) prev.after(ghost);
  else parent.prepend(ghost);

  const h = ghost.offsetHeight;
  const ps = getComputedStyle(parent);
  if (!h || h > rowHeight + MAX_EXTRA || (ps.display.includes('flex') && ps.flexDirection.startsWith('row'))) {
    ghost.remove();
    return null;
  }
  const cs = getComputedStyle(ghost);
  const gap = /flex|grid/.test(ps.display) ? parseFloat(ps.rowGap) || 0 : 0;
  const a = ghost.animate(
    [
      { height: `${h}px`, marginTop: cs.marginTop, marginBottom: cs.marginBottom, paddingTop: cs.paddingTop, paddingBottom: cs.paddingBottom, opacity: 1 },
      { opacity: 0, offset: 0.7 },
      // отступ списка между строками уходит вместе со строкой
      { height: '0px', marginTop: '0px', marginBottom: `${-gap}px`, paddingTop: '0px', paddingBottom: '0px', opacity: 0 },
    ],
    { duration: COLLAPSE_MS, easing: 'cubic-bezier(.2, .8, .2, 1)', fill: 'forwards' },
  );
  const drop = () => {
    clearTimeout(timer);
    ghost.remove();
  };
  // конец анимации может не прийти (скрытая вкладка) — запасной таймер
  const timer = setTimeout(drop, COLLAPSE_MS + 80);
  a.onfinish = drop;
  return drop;
}

/** Изменить данные и оставить копии исчезнувших строк задачи */
function smoothly(id: string, apply: () => void) {
  if (still() || document.visibilityState === 'hidden') return apply();
  const was = getTask(id);
  const spots: { path: Spot[]; height: number }[] = [];
  for (const r of rows.get(id) ?? []) {
    const el = r.current;
    if (el?.isConnected && el.offsetHeight) spots.push({ path: trail(el), height: el.offsetHeight });
  }
  if (!spots.length) return apply();
  // список перерисован сразу — копия встаёт на место до показа кадра, соседи не прыгают
  flushSync(apply);
  const drops = spots.map((s) => leaveGhost(s.path, s.height)).filter((d) => d !== null);
  if (!drops.length) return;
  // «Отменить» посреди анимации: настоящая строка вернулась — копия не нужна
  const unsub = useTasks.subscribe(() => {
    const x = getTask(id);
    if (x && was && x.done === was.done && x.date === was.date) drops.forEach((d) => d());
  });
  setTimeout(unsub, COLLAPSE_MS + 80);
}

export const doneQueue = createDoneQueue({ get: getTask, mark: toggleDone, hold: CHECK_MS, around: smoothly });

if (typeof window !== 'undefined') {
  // сворачивают или закрывают — записать раньше общего сохранения (App.tsx), поэтому capture
  window.addEventListener('pagehide', () => doneQueue.flush(), true);
  window.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && doneQueue.flush(), true);
}
