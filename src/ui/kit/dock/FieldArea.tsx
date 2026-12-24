/**
 * Поле под доком — место клавиатуры (design-final §5, §10). 'kb' — пусто, под клавиатурой; иначе — страница.
 * Высота = запомненная высота клавиатуры (не меньше 318), поэтому верх панели не двигается.
 * Клавиатура ↔ страница: страница уже лежит под клавиатурой, движется только клавиатура.
 * Страница ↔ страница: едут рядом (move, зазор 16); третья кнопка на ходу — с того же места и скорости.
 * Страница монтируется при первом заходе и дальше живёт скрытой: её прокрутка и выбор сохраняются.
 */
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { track, type Track } from '../../motion/motion';
import { useBack } from '../../overlay/back';
import { fieldHeight, guessKb, kbState, releaseKeyboard, subscribeKb } from './kbMemory';
import './dock.css';
import { SX } from '../../dir';

/** Пока клавиатура поднимается, страница ещё видна под ней — убрать после подъёма, мс */
const KB_COVER_MS = 320;
/** Зазор между страницами, когда они едут рядом */
const GAP = 16;
/** Пауза перед тем, как заранее смонтировать следующую страницу, мс */
const WARM_MS = 500;

const DESK = '(min-width: 700px)';
const deskNow = () => matchMedia(DESK).matches;
const onDesk = (fn: () => void) => {
  const q = matchMedia(DESK);
  q.addEventListener('change', fn);
  return () => q.removeEventListener('change', fn);
};

/** Страница поля по id */
const pgEl = (root: HTMLElement | null, id: string) => root?.querySelector<HTMLElement>(`:scope > [data-page="${CSS.escape(id)}"]`) ?? null;
const show = (root: HTMLElement | null, id: string, on: boolean) => pgEl(root, id)?.toggleAttribute('data-vis', on);
/** Скрыть все страницы, кроме except */
const hideAll = (root: HTMLElement | null, except?: string) => {
  for (const el of root?.querySelectorAll<HTMLElement>(':scope > [data-page]') ?? []) if (el.dataset.page !== except) el.removeAttribute('data-vis');
};
/**
 * Хозяин поля: инструмент, а вне его (трата: док и поле в закреплённом низу окна) — окно или слой.
 * В нём ищем поле ввода, у которого забрать клавиатуру, и кнопку дока для фокуса
 */
const hostOf = (root: HTMLElement | null) => root?.closest('.kt-ins, [role="dialog"], [data-layer]') ?? root?.parentElement ?? null;
/** Нажатая кнопка дока у того же хозяина (туда уходит фокус, когда страница или поле его теряют) */
const dockButton = (root: HTMLElement | null) => {
  const host = hostOf(root);
  return host?.querySelector<HTMLElement>('.kt-dock-btn[aria-pressed="true"]') ?? host?.querySelector<HTMLElement>('.kt-dock-btn') ?? null;
};

export function FieldArea({ page, pages, onBack }: { page: string | 'kb'; pages: Record<string, ReactNode>; onBack?(): void }) {
  const ref = useRef<HTMLDivElement>(null);
  const desk = useSyncExternalStore(onDesk, deskNow);
  // страницы, которые уже открывали
  const [mounted, setMounted] = useState<string[]>([]);
  if (page !== 'kb' && page in pages && !mounted.includes(page)) setMounted([...mounted, page]);

  // остальные страницы монтируются заранее, в простое и по одной: первый переход на них без задержки
  const order = Object.keys(pages);
  const orderKey = order.join('|');
  useEffect(() => {
    const next = orderKey.split('|').find((id) => id && !mounted.includes(id));
    if (!next) return;
    let idle = 0;
    const add = () => setMounted((m) => (m.includes(next) ? m : [...m, next]));
    const t = setTimeout(() => {
      if (typeof requestIdleCallback === 'function') idle = requestIdleCallback(add, { timeout: WARM_MS * 3 });
      else add();
    }, WARM_MS);
    return () => {
      clearTimeout(t);
      if (idle) cancelIdleCallback(idle);
    };
  }, [mounted, orderKey]);

  const tracks = useRef(new Map<string, Track<{ x: number }>>());
  const prev = useRef<string>('kb');
  const cur = useRef(page);
  const apply = useRef<() => void>(() => {});
  const trackOf = (id: string) => {
    let t = tracks.current.get(id);
    const el = pgEl(ref.current, id);
    if (!t && el) {
      t = track({ x: 0 }, [{ el, css: (v) => ({ transform: v.x ? `translate3d(${SX * v.x}px, 0, 0)` : 'none' }) }]);
      tracks.current.set(id, t);
    }
    return t ?? null;
  };

  // высота пишется прямо в стиль — в том же кадре, что и замер экрана
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    let cover: ReturnType<typeof setTimeout> | undefined;
    apply.current = () => {
      const s = kbState();
      const f = fieldHeight({ ...s, page: cur.current !== 'kb', desk: deskNow(), guess: guessKb(screen.height || innerHeight) });
      el.style.height = f.safe ? `calc(${f.h}px + var(--safe-bottom, 0px))` : `${f.h}px`;
      el.style.setProperty('--kt-fa-full', `${f.full}px`);
      if (cur.current !== 'kb') return;
      // вернулись к клавиатуре: страницу убрать, когда клавиатура её закрыла (или если клавиатуры не будет)
      clearTimeout(cover);
      if (deskNow() || (!s.open && !s.expect)) hideAll(el);
      else if (s.open) cover = setTimeout(() => cur.current === 'kb' && hideAll(el), KB_COVER_MS);
    };
    apply.current();
    const off = subscribeKb(() => apply.current());
    return () => {
      off();
      clearTimeout(cover);
    };
  }, [desk]);

  // смена страницы
  useLayoutEffect(() => {
    const root = ref.current;
    const was = prev.current;
    prev.current = page;
    cur.current = page;
    apply.current();
    if (was === page || page === 'kb') return;
    const to = trackOf(page);
    if (!to) return;
    const from = was === 'kb' ? null : trackOf(was);
    if (!from) {
      // страница уже лежит под клавиатурой: показать на месте, клавиатуру убрать
      hideAll(root, page);
      to.set({ x: 0 });
      show(root, page, true);
      releaseKeyboard(hostOf(root), dockButton(root));
      return;
    }
    // фокус был на уходящей странице (чип, плитка) — она скроется, и фокус упал бы в body: отдаём его кнопке дока
    const a = document.activeElement;
    if (a && pgEl(root, was)?.contains(a)) dockButton(root)?.focus({ preventScroll: true });
    const ids = orderKey.split('|');
    const d = Math.sign(ids.indexOf(page) - ids.indexOf(was)) || 1;
    const G = (root?.offsetWidth ?? 0) + GAP;
    const now = from.grab();
    const velocity = { x: now.v.x };
    void from.go({ x: -d * G }, 'move', { velocity }).then((ok) => {
      if (ok && cur.current !== was) show(root, was, false);
    });
    to.set({ x: now.x.x + d * G });
    show(root, page, true);
    void to.go({ x: 0 }, 'move', { velocity });
    // trackOf и orderKey читаются в момент смены; перезапуск нужен только от page
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page]);

  // Escape и «назад» на странице — к клавиатуре (или к главной странице), а не закрыть окно
  useBack(ref, page !== 'kb' && !!onBack, () => onBack?.());

  return (
    <div ref={ref} className={'kt-fa' + (desk ? ' is-desk' : '')}>
      {mounted.map((id) => (
        <div key={id} className="kt-fa-pg" data-page={id}>
          {pages[id]}
        </div>
      ))}
    </div>
  );
}
