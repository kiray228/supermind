/** Фокус в окнах и листах для клавиатуры и экранного диктора */
import { topWindow, topWindowLayer, watchLayers, watchOldLayers, type Layer } from './overlay/stack';
import { focusQuiet } from './overlay/modality';

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]):not([type=hidden]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
const coarse = () => window.matchMedia?.('(pointer: coarse)').matches;
let focusManaged = false;

/**
 * Tab не уходит из верхнего окна, а после закрытия фокус сразу (не дожидаясь ухода окна с экрана) возвращается туда,
 * где был. Что открыто — знает реестр (overlay/stack): уходящие окна в нём уже не числятся.
 * Новые окна сами ставят фокус внутрь и называют себя. Старые — здесь: окно без роли получает role="dialog",
 * а на сенсорных экранах в поле сами не встаём (иначе выскакивала бы клавиатура).
 */
export function installFocusManager() {
  if (focusManaged || typeof document === 'undefined') return;
  focusManaged = true;
  /** окно → где был фокус до него */
  const back = new WeakMap<Element, Element>();

  const opened = ({ el, opener }: Layer) => {
    const from = opener ?? document.activeElement;
    if (from && from !== document.body && !el.contains(from)) back.set(el, from);
    if (!el.hasAttribute('data-layer')) prepareOld(el);
  };
  const closed = ({ el, order }: Layer) => {
    const target = comeBack(el);
    const top = topWindowLayer();
    if (!top) return focusQuiet(target);
    const inside = target && top.el.contains(target);
    // окно сразу сменилось другим — вернуть фокус предстоит уже ему, а в себя новое встаёт само
    if (target && !inside && !back.has(top.el)) back.set(top.el, target);
    if (top.order >= order || top.el.contains(document.activeElement)) return;
    // закрылось окно поверх окна — фокус в нижнее, но клавиатуру сами не поднимаем
    const to = inside && !(coarse() && target.matches('input, textarea, select')) ? target : top.el.querySelector<HTMLElement>('.sh-panel');
    focusQuiet(to);
  };
  /** Окно могли открыть из другого, которое тоже уже закрыто (одно сменилось другим): тогда — туда, откуда открыли то */
  const comeBack = (layer: Element): HTMLElement | undefined => {
    let el = back.get(layer);
    for (let i = 0; el && i < 8; i++) {
      const from: Element | null = el.closest('.modal-backdrop');
      if (el.isConnected && !from?.classList.contains('is-leaving')) return el instanceof HTMLElement ? el : undefined;
      el = from ? back.get(from) : undefined;
    }
    return undefined;
  };

  watchLayers((event, layer) => {
    if (layer.kind !== 'window') return;
    if (event === 'open') opened(layer);
    // после коммита React: во время него он вернул бы фокус по-своему
    else queueMicrotask(() => closed(layer));
  });
  watchOldLayers();

  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key !== 'Tab') return;
      const ov = topWindow();
      if (!ov) return;
      const items = [...ov.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.offsetParent !== null || x === document.activeElement);
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      const now = document.activeElement;
      // фокус на самом окне (его туда ставит вход) — первый Tab идёт к первой кнопке, Shift+Tab — к последней
      const inside = items.some((x) => x === now) || (ov.contains(now) && !now?.matches('.sh-panel'));
      if (!inside || (e.shiftKey && now === first)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      } else if (!e.shiftKey && now === last) {
        e.preventDefault();
        first.focus();
      }
    },
    true,
  );
}

/** Временно, для старых окон: роль и первый фокус */
function prepareOld(ov: HTMLElement) {
  const box = ov.querySelector<HTMLElement>('.modal, [role=dialog], [role=alertdialog]') ?? ov;
  if (!box.getAttribute('role')) box.setAttribute('role', 'dialog');
  if (!box.hasAttribute('aria-modal')) box.setAttribute('aria-modal', 'true');
  // окно само ставит фокус (autofocus, свой эффект) — не мешаем
  setTimeout(() => {
    if (!ov.isConnected || ov.contains(document.activeElement) || coarse()) return;
    const first = box.querySelector<HTMLElement>('[autofocus]') ?? box.querySelector<HTMLElement>(FOCUSABLE);
    if (first) focusQuiet(first);
    else {
      box.tabIndex = -1;
      focusQuiet(box);
    }
  }, 60);
}
