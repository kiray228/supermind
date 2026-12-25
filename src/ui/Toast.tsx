/**
 * Уведомление внизу («Задача удалена · Вернуть») в виде дока: тёмная плашка, у «Вернуть» — шкала из рисок, тающая
 * за время, пока можно вернуть. Входит и уходит пружиной, новый текст не скачет размером, его можно смахнуть вниз или вбок.
 * Зона нажатия стоит на своём месте с первого кадра — двигается только внутренний слой. Не закрывает «+», а у открытого
 * окна — его содержимое (spotFor). Под пальцем, мышью и в фокусе не исчезает — успеть нажать «Вернуть».
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from 'react';
import { holdToast, useApp } from '../store/appStore';
import { isTextField } from './keyboard';
import { track, type Track } from './motion/motion';
import { fingerVelocity, project, rubber, type Pt } from './motion/springCore';
import { topWindow, watchLayers } from './overlay/stack';
import './kit/tokens.css';
import './toast.css';
import { dropToastRoom, takeToastRoom } from './toastRoom';
import { SX } from './dir';

/** Что нельзя закрывать, если нет окна */
const FABS = '.tk-fab, .cv-fab, .nt-fab, .fn-fab, .gl-fab, .tk-bulk';
const GAP = 12;
/** Откуда входит и куда уходит */
const AWAY = 28;
/** Смахнули, если с учётом скорости ушло дальше */
const SWIPE_OUT = 44;
/** Сколько живёт уведомление с «Вернуть» и сколько — после того, как его отпустили (как в appStore), мс */
const UNDO_MS = 6000;
const AFTER_HOLD_MS = 2500;
/** Окно короткое, если его верх ниже этой доли видимой высоты: уведомление встаёт над ним */
const SHORT_AT = 0.55;
/** Меньше места — уведомление прячется, пока окно открыто (высота плашки с «Вернуть»), px */
const MIN_ROOM = 64;
/** Обычный отступ снизу на компьютере (как в toast.css), px */
const DESK_BOTTOM = 24;

type V = { x: number; y: number; o: number };
type Size = { w: number; h: number };
/** bottom — отступ снизу, px (null — обычное место из стилей); hide — места нет, пока окно открыто */
type Spot = { bottom: number | null; hide: boolean };

/** Верх элемента без сдвигов (окно может ещё въезжать или менять высоту): по раскладке, от ancestor */
function restTop(el: HTMLElement, ancestor: HTMLElement): number {
  let y = 0;
  for (let at: HTMLElement | null = el; at && at !== ancestor; at = at.offsetParent as HTMLElement | null) y += at.offsetTop;
  return y;
}

/**
 * Где встать уведомлению. Содержимое открытого окна оно не закрывает: короткое окно (верх ниже 55 % видимой высоты) —
 * над его верхним краем, высокое — над закреплённым низом; места меньше 64 px (или там поле, в которое пишут) — прячется, пока окно открыто
 * (appStore держит «Вернуть» свои 6 с: окно закрыли раньше — уведомление снова на экране).
 * Без окна — над «+» раздела. Всё — по месту окна в раскладке: getBoundingClientRect и position: fixed считают от одной страницы.
 */
function spotFor(width: number, height: number): Spot {
  const phone = innerWidth <= 760;
  const win = topWindow();
  if (!win) {
    const edge = (innerWidth + width) / 2;
    const tops = [...document.querySelectorAll(FABS)]
      .map((el) => el.getBoundingClientRect())
      .filter((r) => r.height && r.left < edge + GAP)
      .map((r) => innerHeight - r.top + GAP);
    return { bottom: tops.length ? Math.max(...tops) : null, hide: false };
  }
  const panel = win.querySelector<HTMLElement>('.sh-panel, .modal') ?? win;
  const foot = panel.querySelector<HTMLElement>('.sh-foot') ?? [...panel.querySelectorAll<HTMLElement>('.modal-actions')].pop() ?? null;
  const body = panel.querySelector<HTMLElement>('.sh-body');
  const layer = win.getBoundingClientRect();
  const pad = (side: 'paddingTop' | 'paddingBottom') => parseFloat(getComputedStyle(win)[side]) || 0;
  const top = layer.top + restTop(panel, win);
  const bottom = top + panel.offsetHeight;
  // видимая часть слоя: ниже выреза, выше клавиатуры
  const ceil = layer.top + pad('paddingTop');
  const floor = layer.bottom - pad('paddingBottom');
  // компьютер: под окном хватает места — обычное место, окно не задето
  if (!phone && bottom + GAP <= innerHeight - DESK_BOTTOM - height) return { bottom: null, hide: false };
  const fit = (y: number, room: number): Spot => (room >= MIN_ROOM ? { bottom: Math.round(innerHeight - y + GAP), hide: false } : { bottom: null, hide: true });
  if (top > ceil + SHORT_AT * (floor - ceil)) return fit(top, top - GAP - ceil);
  const line = Math.min(foot?.offsetHeight ? top + restTop(foot, panel) : bottom, floor);
  // над низом закрыло бы поле, в которое сейчас пишут, — прячется, пока пишут
  const at = document.activeElement;
  if (at instanceof HTMLElement && isTextField(at) && panel.contains(at) && !foot?.contains(at)) {
    const r = at.getBoundingClientRect();
    if (r.height && r.bottom > line - GAP - height && r.top < line - GAP) return { bottom: null, hide: true };
  }
  return fit(line, line - GAP - (body ? top + restTop(body, panel) : top));
}

export function Toast() {
  const text = useApp((s) => s.toast);
  const action = useApp((s) => s.toastAction);
  // последнее сообщение живёт, пока уходит
  const [note, setNote] = useState({ text, action });
  if (text !== null && (text !== note.text || action !== note.action)) setNote({ text, action });

  return (
    <>
      {/* объявление для экранного диктора — область всегда на месте, меняется только текст */}
      <div className="sr-only" role="status" aria-live="polite">
        {text ?? ''}
      </div>
      {note.text !== null && <Pill note={{ text: note.text, action: note.action }} live={text !== null} onGone={() => setNote({ text: null, action: null })} />}
    </>
  );
}

type Note = { text: string; action: { label: string; run: () => void } | null };

const close = () => useApp.setState({ toast: null, toastAction: null });

/** Шкала-отсчёт: цветные риски тают справа налево линейно; держат уведомление — шкала стоит */
function useCountdown(on: boolean, key: string) {
  const bar = useRef<HTMLDivElement>(null);
  const anims = useRef<Animation[]>([]);
  useLayoutEffect(() => {
    const win = bar.current?.firstElementChild as HTMLElement | null;
    const ink = win?.firstElementChild as HTMLElement | null;
    if (!on || !win || !ink || !win.animate) return;
    const o: KeyframeAnimationOptions = { duration: UNDO_MS, easing: 'linear', fill: 'both' };
    // окно сдвигается влево, риски внутри — обратно: риски стоят на месте, исчезают с правого края
    const a = [win.animate([{ transform: 'translateX(0)' }, { transform: `translateX(${-100 * SX}%)` }], o), ink.animate([{ transform: 'translateX(0)' }, { transform: `translateX(${100 * SX}%)` }], o)];
    anims.current = a;
    return () => a.forEach((x) => x.cancel());
  }, [on, key]);
  /** держат — стоит; отпустили — оставшееся проходит за AFTER_HOLD_MS (столько ждёт appStore) */
  const hold = (held: boolean) => {
    for (const a of anims.current) {
      if (held) a.pause();
      else {
        const left = Math.max(0, UNDO_MS - Number(a.currentTime ?? 0));
        a.updatePlaybackRate(Math.max(0.01, left / AFTER_HOLD_MS));
        a.play();
      }
    }
  };
  return { bar, hold };
}

function Pill({ note, live, onGone }: { note: Note; live: boolean; onGone: () => void }) {
  const root = useRef<HTMLDivElement>(null);
  const pill = useRef<HTMLDivElement>(null);
  /** двигается и проявляется только этот слой; сама зона нажатия стоит на месте */
  const layer = useRef<HTMLDivElement>(null);
  const cd = useCountdown(!!note.action && live, note.text + (note.action?.label ?? ''));
  const hold = (on: boolean) => {
    holdToast(on);
    cd.hold(on);
  };
  const skin = useRef<HTMLDivElement>(null);
  const move = useRef<Track<V> | null>(null);
  const morph = useRef<Track<{ w: number; h: number }> | null>(null);
  const size = useRef<Size | null>(null);
  const drag = useRef<{ id: number; x: number; y: number; from: V; axis: 'x' | 'y' | null; pts: Pt[] } | null>(null);
  const moved = useRef(false);
  /** смахнули — уходит туда, куда вёл палец */
  const out = useRef<Promise<boolean> | null>(null);

  // вход и уход; новое сообщение посреди ухода разворачивает то же уведомление
  useLayoutEffect(() => {
    const el = layer.current!;
    const fresh = !move.current;
    const t = (move.current ??= track<V>({ x: 0, y: AWAY, o: 0 }, [
      { el, css: (v) => ({ transform: v.x || v.y ? `translate3d(${v.x}px, ${v.y}px, 0)` : 'none', opacity: String(Math.max(0, Math.min(1, v.o))) }) },
    ], { o: 0.01 }));
    let on = true;
    if (live) {
      out.current = null;
      void t.go({ x: 0, y: 0, o: 1 }, 'move', { fade: fresh ? 'in' : undefined });
    } else {
      const gone = out.current ?? t.go({ y: t.read().x.y + AWAY, o: 0 }, 'leave', { fade: 'out' });
      void gone.then((ok) => on && ok && onGone());
    }
    return () => {
      on = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- onGone только меняет состояние родителя
  }, [live]);

  // новый текст: рамка плавно меняет размер, текст проявляется
  useLayoutEffect(() => {
    const el = layer.current!;
    const s = skin.current!;
    const now = { w: el.offsetWidth, h: el.offsetHeight };
    const rest = morph.current?.grab().x ?? { w: 0, h: 0 };
    const was = size.current && { w: size.current.w - 2 * rest.w, h: size.current.h - rest.h };
    const spread = { w: was ? Math.max(0, was.w - now.w) / 2 : 0, h: was ? Math.max(0, was.h - now.h) : 0 };
    // подложка шире и выше содержимого на столько, сколько нужно; она и текст обрезаны до прежнего размера
    s.style.inset = `${-spread.h}px ${-spread.w}px 0`;
    const full = { w: now.w + 2 * spread.w, h: now.h + spread.h };
    size.current = full;
    const cut = (h: number, w: number) => ({ 'clip-path': `inset(${Math.max(0, h)}px ${Math.max(0, w)}px 0px round 18px)` });
    const m = track(
      was ? { w: (full.w - was.w) / 2, h: full.h - was.h } : spread,
      [
        { el: s, css: (v) => cut(v.h, v.w) },
        { el: s.parentElement!.nextElementSibling as HTMLElement, css: (v) => cut(v.h - spread.h, v.w - spread.w) },
      ],
      { w: 0.3, h: 0.3 },
    );
    morph.current = m;
    if (was) void m.go(spread, 'move');
    else m.set({});
  }, [note.text, note.action?.label]);

  // место: над окном, над его низом или над «+»; места нет — прячется до закрытия окна; изменилось — доезжает
  // Уходит — не двигаем: переезд вернул бы его на экран, и оно осталось бы висеть (кнопка сменила раздел)
  useLayoutEffect(() => {
    if (!live) return;
    const r = root.current!;
    const place = () => {
      const t = move.current;
      const el = pill.current;
      if (!t || !el) return;
      const before = r.getBoundingClientRect().bottom;
      const spot = spotFor(el.offsetWidth, el.offsetHeight);
      r.classList.toggle('is-tucked', spot.hide);
      if (spot.hide) return;
      r.style.bottom = spot.bottom === null ? '' : `${spot.bottom}px`;
      if (!topWindow()) takeToastRoom(r.getBoundingClientRect().bottom - el.offsetHeight);
      const d = before - r.getBoundingClientRect().bottom;
      if (Math.abs(d) < 1 || t.read().x.o < 0.05) return;
      const v = t.shift({ y: d } as Partial<V>);
      void t.go({ x: 0, y: 0, o: 1 }, 'move', { velocity: v });
    };
    place();
    // окно открылось или закрылось — после его отрисовки; раздел сменился, появился «+» — заметим чуть позже
    const later = () => requestAnimationFrame(place);
    const off = watchLayers(later);
    const id = setInterval(place, 400);
    return () => {
      off();
      clearInterval(id);
      dropToastRoom();
    };
  }, [note.text, note.action?.label, live]);

  useEffect(
    () => () => {
      move.current?.grab();
      morph.current?.grab();
    },
    [],
  );

  const onPointerDown = (e: ReactPointerEvent) => {
    moved.current = false;
    const t = move.current;
    if (!t || !live || !e.isPrimary || (e.pointerType === 'mouse' && e.button)) return;
    hold(true);
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, from: t.moving ? t.grab().x : t.read().x, axis: null, pts: [] };
  };
  const onPointerMove = (e: ReactPointerEvent) => {
    const d = drag.current;
    const t = move.current;
    if (!d || d.id !== e.pointerId || !t) return;
    if (!d.axis) {
      const mx = Math.abs(e.clientX - d.x);
      const my = Math.abs(e.clientY - d.y);
      if (Math.max(mx, my) < 7) return;
      d.axis = mx > my ? 'x' : 'y';
      d.x = e.clientX;
      d.y = e.clientY;
      moved.current = true;
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    d.pts.push({ t: e.timeStamp, p: d.axis === 'x' ? e.clientX : e.clientY });
    if (d.axis === 'x') return t.set({ x: d.from.x + e.clientX - d.x });
    const y = d.from.y + e.clientY - d.y;
    t.set({ y: y < 0 ? rubber(y, 60) : y });
  };
  const end = (e: ReactPointerEvent, ok: boolean) => {
    const d = drag.current;
    const t = move.current;
    if (!d || d.id !== e.pointerId || !t) return;
    drag.current = null;
    // мышь ещё над уведомлением — держим, пока не уйдёт
    if (e.pointerType !== 'mouse') hold(false);
    const now = t.read().x;
    const v = ok && d.axis ? fingerVelocity(d.pts, e.timeStamp) : 0;
    const at = d.axis === 'x' ? now.x : now.y;
    const aim = at + project(v, 0.99);
    const gone = ok && !!d.axis && at * v >= 0 && (d.axis === 'x' ? Math.abs(aim) : aim) > SWIPE_OUT;
    if (!gone) return void t.go({ x: 0, y: 0, o: 1 }, 'move', d.axis ? { velocity: { [d.axis]: v } as Partial<V> } : {});
    const far = d.axis === 'x' ? { x: Math.sign(aim) * innerWidth } : { y: at + 160 };
    out.current = t.go({ ...far, o: 0 }, 'leave', { velocity: { [d.axis!]: v } as Partial<V>, fade: 'out', near: 24 });
    close();
  };

  return (
    <div ref={root} className="toast">
      <div
        ref={pill}
        className={`ts-pill${note.action ? ' has-action' : ''}${live ? '' : ' is-gone'}`}
        onPointerEnter={(e) => e.pointerType === 'mouse' && hold(true)}
        onPointerLeave={(e) => e.pointerType === 'mouse' && !drag.current && hold(false)}
        onFocus={() => hold(true)}
        onBlur={() => hold(false)}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(e) => end(e, true)}
        onPointerCancel={(e) => end(e, false)}
        onClickCapture={(e: ReactMouseEvent) => {
          // смахнули и передумали — «Вернуть» под пальцем не нажимается
          if (!moved.current) return;
          moved.current = false;
          e.preventDefault();
          e.stopPropagation();
        }}
      >
        <div ref={layer} className="ts-layer">
          <div className="ts-shadow">
            <div ref={skin} className="ts-skin" />
          </div>
          <div key={note.text} className="ts-body">
            {/* диктору текст объявляет область выше */}
            <span aria-hidden="true">{note.text}</span>
            {note.action && (
              <button
                className="toast-btn"
                disabled={!live}
                onClick={() => {
                  note.action?.run();
                  close();
                }}
              >
                {note.action.label}
              </button>
            )}
          </div>
          {note.action && (
            <div ref={cd.bar} className="ts-cd" aria-hidden="true">
              <i>
                <b />
              </i>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
