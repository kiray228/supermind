/**
 * Телефон: пока внизу уведомление, у страницы есть запас прокрутки — последнюю строку можно поднять над ним.
 * Запас уходит, когда это ничего не сдвинет на экране: прокрутили выше или сменили раздел.
 */
import { useApp } from '../store/appStore';

const VAR = '--toast-room';
const GAP = 8;
let off: (() => void) | null = null;

const root = () => document.documentElement;
const page = () => document.querySelector<HTMLElement>('.app-main .page-body');
const room = () => parseFloat(root().style.getPropertyValue(VAR)) || 0;

const clear = () => {
  off?.();
  off = null;
  root().style.removeProperty(VAR);
};

/** top — верх уведомления на экране */
export function takeToastRoom(top: number) {
  const el = page();
  if (!el || innerWidth > 760) return;
  off?.();
  off = null;
  const own = (parseFloat(getComputedStyle(el).paddingBottom) || 0) - room();
  const need = Math.max(0, Math.ceil(innerHeight - top + GAP - own));
  if (need !== room()) root().style.setProperty(VAR, `${need}px`);
}

export function dropToastRoom() {
  const px = room();
  if (!px) return clear();
  const el = page();
  const free = () => !el || !el.isConnected || el.scrollHeight - el.clientHeight - el.scrollTop >= px;
  if (free()) return clear();
  const check = () => free() && clear();
  el!.addEventListener('scroll', check, { passive: true });
  const un = useApp.subscribe((s, p) => s.view !== p.view && clear());
  off = () => {
    el!.removeEventListener('scroll', check);
    un();
  };
}
