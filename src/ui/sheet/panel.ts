/**
 * Поведение одного окна (DOM, без React): вход и уход, жест, клавиатура, смена высоты, закрытие с проверками.
 * До 640px — лист от нижнего края, шире — окно по центру. Разметку рисует Sheet.tsx.
 */
import type { RefObject } from 'react';
import { t } from '../../i18n/index';
import { askChoice } from '../dialogQueue';
import { hapticTick } from '../haptics';
import { isTextField, viewport } from '../keyboard';
import { motionLevel, track, type GoOpts, type MotionName } from '../motion/motion';
import { focusQuiet } from '../overlay/modality';
import { backdropPress } from '../overlay/press';
import { isTopLayer, openLayer } from '../overlay/stack';
import { attachDrag, closeDistance, FLICK_V, flipShift, releaseSheet, type Edges } from './gesture';

export interface SheetConfig {
  /** родитель убирает окно — сразу, без ожидания анимации */
  onClose: () => void;
  onSave?: () => void;
  dirty?: boolean;
  locked?: boolean;
  initialFocus?: 'primary' | 'secondary' | RefObject<HTMLElement | null>;
  /** Escape и «назад»: сначала шаг назад внутри окна (свернуть раскрытое). true — шаг сделан, окно остаётся */
  back?: () => boolean;
}

/** Тень над листом тоже прячем за край, px */
const SHADOW = 24;
/** Уход целится дальше края: медленного «хвоста» пружины не видно, px */
const PAST = 48;
/** Запас «юбки» под нижним краем листа (как в sheet.css), px */
const SKIRT = 120;
/** Лист почти сел — можно ставить курсор и поднимать клавиатуру, мс */
const LAND_MS = 340;
/** Родитель не убрал окно за это время — значит, закрыть не дал: возвращаемся, мс */
const REFUSED_MS = 350;
/** Мелкие изменения высоты чаще этого — чужая покадровая анимация: свою пружину не добавляем */
const STREAM_MS = 50;
const STREAM_PX = 24;
/** Отступ вокруг активного поля, px */
const FIELD_GAP = 16;

/** Здесь свои жесты: лист за это не тянут */
const NO_DRAG = '[data-no-drag], [draggable="true"], [role="slider"], input[type="range"], audio, video, iframe';

const media = (q: string) => window.matchMedia(q).matches;
const isSheet = () => media('(max-width: 640px)');
const coarse = () => media('(pointer: coarse)');
const moveY = (y: number) => (y ? `translate3d(0, ${y}px, 0)` : 'none');
const unit = (x: number) => String(Math.max(0, Math.min(1, x)));

/** Листы, которые сейчас уезжают: открыли такой же снова — он продолжает с их места */
const going = new Map<string, { at: number; take: () => { top: number; v: number } }>();

export function createSheet(root: HTMLElement, order: number, opener: Element | null, config: () => SheetConfig) {
  const part = (name: string) => root.querySelector<HTMLElement>(`.sh-${name}`)!;
  const [dim, panel, head, body, foot, skirt, end] = ['dim', 'panel', 'head', 'body', 'foot', 'skirt', 'end'].map(part);

  let sheet = isSheet();
  /** весь путь листа за край и та часть сдвига, что пришла от смены высоты: затемнение от неё не мигает */
  let travel = 1;
  let lag = 0;
  let edges: Edges = { top: 0, bottom: 0, buttons: 0 };
  let changedAt = 0;
  /** видимый ход (вход, возврат) — его можно поймать пальцем; смена высоты — нет, иначе она мешала бы прокрутке */
  let rolling = false;
  let armed = false;
  let tail = 0;
  /** идёт вопрос «Сохранить изменения?»; окно убрали без него — вопрос уходит тоже */
  let asking: AbortController | null = null;
  let entered = false;
  let closing = false;
  let leaving: Promise<boolean> | null = null;
  /** выйти из реестра; null — окно закрыто */
  let unlist: (() => void) | null = null;
  let focusTimer: ReturnType<typeof setTimeout> | undefined;

  type V = { y: number; p: number };
  // y — сдвиг листа вниз, p — «открытость»: затемнение, а у окна по центру ещё и масштаб
  const look = (v: V): Record<string, string> =>
    sheet ? { transform: moveY(v.y) } : { transform: v.p === 1 ? 'none' : `scale(${0.96 + 0.04 * v.p})`, opacity: unit(v.p) };
  const main = track<V>({ y: 0, p: 1 }, [
    { el: panel, css: look },
    { el: dim, css: (v) => ({ opacity: unit(v.p) }) },
  ]);
  // низ с кнопками: пока лист меняет высоту, стоит на месте
  const feet = track({ f: 0 }, [{ el: foot, css: (v) => ({ transform: moveY(-v.f) }) }], { f: 0.3 });

  const lift = (on: boolean) => {
    panel.style.willChange = on ? 'transform' : '';
  };
  const measure = (): Edges => {
    const bottom = root.getBoundingClientRect().bottom - parseFloat(getComputedStyle(root).paddingBottom);
    const top = bottom - (sheet ? panel.getBoundingClientRect().height : panel.offsetHeight);
    return { top, bottom, buttons: bottom - parseFloat(getComputedStyle(foot).paddingBottom) };
  };
  const anchor = ({ y, p }: V) => {
    // по дороге путь не меняем: затемнение считается от него
    if (p === 1) travel = edges.bottom - edges.top + viewport.kb + SHADOW;
    lag = y - (1 - p) * travel;
  };
  const shade = (y: number) => 1 - (y - lag) / travel;
  const speedOf = (v: number): V => ({ y: v, p: -v / travel });
  const settled = (ok: boolean) => {
    if (!ok || closing) return;
    rolling = false;
    lift(false);
    skirt.style.height = '';
  };
  /** Насколько низ ещё не доехал: до него продолжается содержимое, а не пустая полоса */
  const setTail = (px: number) => {
    tail = Math.max(0, px);
    panel.style.setProperty('--sh-tail', `${tail}px`);
    panel.toggleAttribute('data-tail', tail > 0);
  };
  /** Ехать на место */
  const home = (name: MotionName, o?: GoOpts<V>) => {
    rolling = true;
    lift(true);
    void main.go({ y: 0, p: 1 }, name, o).then(settled);
  };

  // ---------- вход и уход ----------

  const twinKey = () => `${panel.className}|${head.textContent}`;
  const enter = () => {
    sheet = isSheet();
    edges = measure();
    if (entered) return;
    entered = true;
    if (!sheet) {
      main.set({ y: 0, p: 0 });
      return home('pop', { fade: 'in' });
    }
    // закрыли и тут же открыли снова — лист разворачивается на ходу. Сменился другим в тот же миг — это новый лист
    const twin = going.get(twinKey());
    const from = twin && performance.now() - twin.at > 32 ? twin.take() : null;
    anchor({ y: 0, p: 1 });
    const y = from ? Math.max(0, Math.min(travel, from.top - edges.top)) : travel;
    main.set({ y, p: shade(y) });
    home('sheet', { velocity: speedOf(from?.v ?? 0), fade: 'in' });
  };

  const PINNED = ['position', 'margin', 'left', 'top', 'width', 'height', 'max-width', 'max-height', '--kb'];
  /** Уходящий лист не зависит от страницы: клавиатура уберётся, а он не прыгнет */
  const pin = () => {
    const page = root.getBoundingClientRect();
    const r = panel.getBoundingClientRect();
    const at = [edges.top - page.top, r.left - page.left, r.width, r.height].map((n) => `${n}px`);
    const css = ['absolute', '0', at[1], at[0], at[2], at[3], 'none', 'none', `${viewport.kb}px`];
    PINNED.forEach((name, i) => panel.style.setProperty(name, css[i]));
    foot.style.paddingBottom = getComputedStyle(foot).paddingBottom;
  };

  /** Уйти с экрана с текущего места; v — скорость пальца. Второй вызов не начинает уход заново */
  const leave = (v?: number): Promise<boolean> => {
    asking?.abort();
    if (leaving) return leaving;
    closing = true;
    clearTimeout(focusTimer);
    lift(true);
    if (!sheet) return (leaving = main.go({ p: 0 }, 'pop', { fade: 'out' }));
    pin();
    const key = twinKey();
    const self = {
      at: performance.now(),
      take: () => {
        const now = main.grab();
        return { top: edges.top + now.x.y, v: now.v.y };
      },
    };
    going.set(key, self);
    // клавиатура, сжимавшая страницу, тоже уйдёт — ехать до настоящего края экрана
    const y = Math.max(root.clientHeight, viewport.full) - edges.top + PAST;
    anchor(main.read().x);
    leaving = main.go({ y, p: shade(y) }, 'leave', { velocity: v === undefined ? undefined : speedOf(v), near: SHADOW, untilCross: true, fade: 'out' });
    void leaving.then(() => going.get(key) === self && going.delete(key));
    return leaving;
  };

  // ---------- закрытие ----------

  const list = () => {
    unlist?.();
    unlist = openLayer({ el: root, kind: 'window', order, opener, close, back: () => !!config().back?.() });
  };
  const finish = (v?: number) => {
    // уход — прямо в касании, не дожидаясь React; Escape и «назад» уже не для этого окна
    drag?.drop();
    void leave(v);
    // поле успевает сохранить введённое по потере фокуса, клавиатура уходит вместе с листом
    const el = document.activeElement;
    if (el instanceof HTMLElement && root.contains(el)) el.blur();
    unlist?.();
    unlist = null;
    config().onClose();
    setTimeout(() => {
      if (!root.isConnected || root.classList.contains('is-leaving')) return;
      closing = false;
      leaving = null;
      PINNED.forEach((name) => panel.style.removeProperty(name));
      foot.style.paddingBottom = '';
      edges = measure();
      list();
      home('sheet');
      // реестр успел вернуть фокус туда, откуда открыли, — окно снова на экране, фокус снова в нём
      if (!root.contains(document.activeElement)) focusQuiet(panel);
    }, REFUSED_MS);
  };
  const ask = async () => {
    if (asking) return;
    const me = (asking = new AbortController());
    const typed = document.activeElement;
    const save = config().onSave;
    const answer = await askChoice(
      save ? t('Сохранить изменения?') : t('Закрыть без сохранения?'),
      save ? undefined : t('Введённое пропадёт.'),
      [...(save ? [{ id: 'save', label: t('Сохранить'), primary: true }] : []), { id: 'drop', label: t('Не сохранять'), danger: true }, { id: 'stay', label: t('Продолжить@@edit') }],
      { signal: me.signal },
    );
    if (asking === me) asking = null;
    // пока спрашивали, окно закрыли без нас
    if (!unlist) return;
    if (answer === 'save') config().onSave?.();
    else if (answer === 'drop') finish();
    // продолжает с того же места: курсор в том же поле, клавиатура снова на экране
    else if (typed instanceof HTMLElement && body.contains(typed)) typed.focus({ preventScroll: true });
  };
  /** Закрыть с проверками: крестик, фон, Escape, «назад» */
  const close = () => {
    if (closing) return;
    const c = config();
    if (c.locked) {
      if (sheet) home('fling', { velocity: { y: -500 }, maxOver: 8 });
    } else if (c.dirty) void ask();
    else finish();
  };

  // ---------- жест ----------

  const begin = (target: Element) => {
    if (!sheet || closing || !isTopLayer(root) || target.closest(NO_DRAG)) return null;
    // в активном поле палец двигает курсор
    const field = document.activeElement;
    if (isTextField(field) && field.contains(target)) return null;
    let up = true;
    for (let el: Element | null = target; el && el !== panel; el = el.parentElement) {
      if (el.scrollHeight - el.clientHeight < 2 || !/auto|scroll/.test(getComputedStyle(el).overflowY)) continue;
      // прокрученное содержимое палец сначала прокручивает обратно
      if (el.scrollTop > 0) return null;
      up = false;
    }
    return { up, loose: body.contains(target) };
  };
  const dragOptions = {
    begin,
    catching: () => sheet && rolling && !closing && Math.abs(main.read().x.y) > 8,
    locked: () => !!config().locked,
    // палец ведёт «оттяжку» — сдвиг от своего места (без lag): «резинка» и порог закрытия считаются от него,
    // даже если место листа на экране сменилось посреди жеста (ушла клавиатура, выросло содержимое)
    grab() {
      rolling = false;
      lift(true);
      const { x } = main.grab();
      anchor(x);
      return x.y - lag;
    },
    move(pull: number) {
      const y = pull + lag;
      main.set({ y, p: shade(y) });
      const past = !config().locked && pull >= closeDistance(edges.bottom - edges.top);
      if (past === armed) return;
      armed = past;
      hapticTick();
    },
    end(r: { path: number; v: number } | null) {
      armed = false;
      const pull = main.read().x.y - lag;
      const v = r?.v ?? 0;
      const { locked, dirty } = config();
      // «резинка» гасит скорость пальца — иначе сильный рывок вверх показал бы щель под листом
      const speed = pull < 0 || locked ? Math.max(-600, Math.min(600, v * 0.3)) : v;
      const back = { velocity: speedOf(speed), maxOver: 24 };
      if (!r || locked || !isTopLayer(root) || releaseSheet(pull, r.path, v, edges.bottom - edges.top) === 'back') {
        home(Math.abs(speed) >= FLICK_V ? 'fling' : 'move', back);
      } else if (dirty) {
        home('sheet', back);
        setTimeout(() => !closing && void ask(), 120);
      } else finish(v);
    },
  };
  let drag: ReturnType<typeof attachDrag> | null = null;

  // ---------- место на экране ----------

  /** Активное поле — в видимой части содержимого */
  const reveal = () => {
    const el = document.activeElement;
    if (closing || !isTextField(el) || !body.contains(el)) return;
    const r = el.getBoundingClientRect();
    const b = body.getBoundingClientRect();
    // видно до низа с кнопками там, где он сейчас на экране (он может ещё ехать), — по замеру, а не по --sh-tail:
    // содержимое под ним может и не продолжаться (окно на всю высоту), а без движения (reduce) низ уже на месте
    const end = Math.min(b.bottom, foot.getBoundingClientRect().top || b.bottom);
    // в поле выше окна за курсором следит сам браузер
    if (r.height > end - b.top - 2 * FIELD_GAP) return;
    const below = r.bottom + FIELD_GAP - end;
    const above = r.top - FIELD_GAP - b.top;
    const by = below > 0 ? below : Math.min(0, above);
    if (Math.abs(by) > 1) body.scrollBy({ top: by, behavior: motionLevel() === 'full' ? 'smooth' : 'auto' });
  };

  /** Изменилась высота окна или видимой области. Вызывается до отрисовки — глаз видит только плавный переезд */
  const relayout = () => {
    if (closing) return;
    const was = edges;
    const now = performance.now();
    const often = now - changedAt < STREAM_MS;
    edges = measure();
    if (sheet !== isSheet()) {
      // повернули экран или сменили ширину окна; палец, державший лист, его больше не ведёт
      drag?.drop();
      armed = false;
      main.grab();
      panel.style.opacity = '';
      sheet = isSheet();
      main.set({ y: 0, p: 1 });
      feet.set({ f: 0 });
      setTail(0);
      edges = measure();
      return settled(true);
    }
    // Android: клавиатура сжала саму страницу, когда уже поднялась, — прежнее место кнопок под ней. Низ сразу над
    // клавиатурой, движется только верх (iPhone: клавиатура ещё едет поверх страницы — низ едет вместе с ней)
    const from = viewport.kb < 1 && edges.bottom < was.bottom ? { ...was, buttons: Math.min(was.buttons, edges.buttons) } : was;
    const { y, f } = flipShift(from, edges);
    if (!sheet || Math.abs(y) + Math.abs(f) < 0.5) {
      // окно стоит, а видимая часть сменилась (окно по центру, клавиатура) — поле в фокусе всё равно на виду
      if (was.bottom !== edges.bottom) reveal();
      return;
    }
    changedAt = now;
    const smooth = !often || Math.abs(y) + Math.abs(f) > STREAM_PX;
    if (drag?.active) {
      // под пальцем лист остаётся на месте, оттяжка та же
      main.shift({ y });
      lag += y;
    } else if (smooth) {
      const v = main.shift({ y });
      skirt.style.height = `calc(var(--kb, 0px) + ${SKIRT + Math.max(0, -main.read().x.y)}px)`;
      lift(true);
      // посреди входа затемнение тоже доходит до конца
      void main.go({ y: 0, p: 1 }, rolling ? 'sheet' : 'move', { velocity: v }).then(settled);
    }
    if (f && smooth) {
      const v = feet.shift({ f });
      setTail(-feet.read().x.f);
      void feet.go({ f: 0 }, 'move', { velocity: v }).then((ok) => ok && setTail(0));
    }
    if (was.bottom !== edges.bottom) reveal();
  };

  const focusIn = () => {
    const want = config().initialFocus;
    const el = typeof want === 'string' ? foot.querySelector<HTMLElement>(`[data-role="${want}"]:not(:disabled)`) : want?.current;
    const now = document.activeElement;
    // autoFocus внутри уже сработал
    if (root.contains(now)) return;
    if (!coarse() || !isTextField(el)) {
      // окну без своего поля клавиатура ни к чему; поле с tabIndex −1 — заглушка, она держит клавиатуру нарочно
      if (!coarse() || !isTextField(now) || now.tabIndex >= 0) focusQuiet(el ?? panel);
      return;
    }
    // клавиатура — когда лист сел: два движения не накладываются
    focusTimer = setTimeout(() => {
      const at = document.activeElement;
      if (!closing && isTopLayer(root) && (at === panel || !root.contains(at))) el.focus({ preventScroll: true });
    }, LAND_MS);
  };

  /** Окно появилось. Возвращает «отключить» (React может вызвать дважды, пока окно на экране) */
  const open = () => {
    const onScroll = () => panel.toggleAttribute('data-scrolled', body.scrollTop > 1);
    const onFocus = () => requestAnimationFrame(reveal);
    const more = new IntersectionObserver((seen) => panel.toggleAttribute('data-more', !seen[seen.length - 1].isIntersecting), { root: body });
    const size = new ResizeObserver(relayout);
    list();
    enter();
    const offBack = backdropPress(dim, close);
    drag = attachDrag(panel, dragOptions);
    body.addEventListener('scroll', onScroll, { passive: true });
    panel.addEventListener('focusin', onFocus);
    more.observe(end);
    size.observe(root);
    size.observe(panel);
    focusIn();
    return () => {
      clearTimeout(focusTimer);
      asking?.abort();
      offBack();
      drag?.detach();
      drag = null;
      body.removeEventListener('scroll', onScroll);
      panel.removeEventListener('focusin', onFocus);
      more.disconnect();
      size.disconnect();
      unlist?.();
      unlist = null;
    };
  };

  return { open, close, leave: () => leave() };
}
export type SheetControl = ReturnType<typeof createSheet>;
