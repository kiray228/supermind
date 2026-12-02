/**
 * Реестр открытых окон и меню: что сейчас сверху, что закрывают Escape и «назад», кому ловить Tab.
 * Новые слои (Sheet, Menu) записываются сами и выходят из реестра в момент закрытия, не дожидаясь ухода с экрана.
 * Старые окна (без data-layer) находим в DOM — временно, пока не переведены все.
 */
export interface Layer {
  /** корень слоя на весь экран, с data-layer: у окна — .modal-backdrop, у меню — его слой */
  el: HTMLElement;
  kind: 'window' | 'menu';
  /** номер открытия из nextOrder(): больше — выше */
  order: number;
  /** закрыть со всеми проверками — как крестик */
  close: () => void;
  /** Escape и «назад»: сначала шаг назад внутри слоя (свернуть раскрытое). true — шаг сделан, слой остаётся */
  back?: () => boolean;
  /** где был фокус до открытия: туда он и вернётся */
  opener?: Element | null;
}
interface Entry extends Layer {
  old?: boolean;
  /** z-index из стилей: свой inline ставим, только если его не хватает */
  z: number;
}

/** Старые окна и меню: закрываются по pointerdown на этом элементе */
export const OLD_LAYERS = '.modal-backdrop:not([data-layer]), .menu-layer:not([data-layer]), .kb-menu-backdrop:not([data-layer])';

let layers: Entry[] = [];
let last = 0;

type Watcher = (event: 'open' | 'close', layer: Layer) => void;
const watchers = new Set<Watcher>();
export function watchLayers(fn: Watcher): () => void {
  watchers.add(fn);
  return () => void watchers.delete(fn);
}

/**
 * Номер нового слоя. Брать при отрисовке — useState(nextOrder): родитель рисуется раньше вложенного окна,
 * а эффекты идут наоборот, и окно в окне оказалось бы под ним.
 */
export function nextOrder(): number {
  sync();
  return ++last;
}

/** Слой открылся. Возвращает «закрылся» — можно звать повторно */
export function openLayer(layer: Layer): () => void {
  sync();
  const entry = add(layer);
  return () => drop(entry);
}

export function topLayer(): Layer | undefined {
  sync();
  return layers[layers.length - 1];
}
export const isTopLayer = (el: Element) => topLayer()?.el === el;
export const hasLayers = () => !!topLayer();

/** Верхнее окно (меню не в счёт) — в нём живёт фокус */
export function topWindowLayer(): Layer | undefined {
  sync();
  return layers.filter((l) => l.kind === 'window').pop();
}
export const topWindow = (): HTMLElement | null => topWindowLayer()?.el ?? null;

/**
 * Шаги назад внутри слоёв: страница поля под доком, цифровой блок, вложенная полка. Пока шаг включён, Escape и «назад»
 * у его слоя делают его, а не закрывают слой. Последний включённый — первый. el — элемент внутри слоя
 */
let steps: { el: Element; fn: () => void }[] = [];
export function addBackStep(el: Element, fn: () => void): () => void {
  const step = { el, fn };
  steps = [...steps, step];
  return () => void (steps = steps.filter((s) => s !== step));
}

/**
 * Escape и «назад» — верхнему слою: шаг назад внутри него (addBackStep, затем свой back), а если шагать некуда — закрыть.
 * true — было что делать, даже если окно в ответ спросило про несохранённое
 */
export function closeTopLayer(): boolean {
  const top = topLayer();
  if (!top) return false;
  const step = steps.filter((s) => s.el.isConnected && top.el.contains(s.el)).pop();
  if (step) step.fn();
  else if (!top.back?.()) top.close();
  return true;
}

function add(layer: Layer & { old?: boolean }): Entry {
  const entry = { ...layer, z: Number(getComputedStyle(layer.el).zIndex) || 0 };
  layers = [...layers, entry].sort((a, b) => a.order - b.order);
  restack();
  watchers.forEach((fn) => fn('open', entry));
  return entry;
}

function drop(entry: Entry) {
  if (!layers.includes(entry)) return;
  layers = layers.filter((l) => l !== entry);
  watchers.forEach((fn) => fn('close', entry));
}

/** Сверить старые окна с DOM: они появляются и исчезают сами */
function sync() {
  if (typeof document === 'undefined') return;
  const found = Array.from(document.querySelectorAll<HTMLElement>(OLD_LAYERS));
  for (const l of layers.filter((x) => x.old && !found.includes(x.el))) drop(l);
  for (const el of found) {
    if (layers.some((l) => l.el === el)) continue;
    const close = () => void el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
    add({ el, kind: el.matches('.modal-backdrop') ? 'window' : 'menu', order: ++last, close, old: true });
  }
}

/** Открытое позже — выше, где бы ни стояло в DOM: новые окна живут в body, старые — внутри раздела */
function restack() {
  let below: { el: HTMLElement; z: number } | null = null;
  for (const l of layers) {
    // у старого меню щит и само меню — два элемента, порядок у них свой
    if (l.old && l.kind === 'menu') continue;
    const after = !!below && !!(below.el.compareDocumentPosition(l.el) & Node.DOCUMENT_POSITION_FOLLOWING);
    const z: number = below ? Math.max(l.z, after ? below.z : below.z + 1) : l.z;
    if (z !== l.z) l.el.style.zIndex = String(z);
    below = { el: l.el, z };
  }
}

let watching = false;
/** Замечать старые окна сразу, а не при следующем вопросе к реестру. Один раз при запуске */
export function watchOldLayers() {
  if (watching || typeof document === 'undefined') return;
  watching = true;
  const has = (nodes: NodeList) =>
    Array.from(nodes).some((n) => n instanceof HTMLElement && (n.matches(OLD_LAYERS) || !!n.querySelector(OLD_LAYERS)));
  new MutationObserver((list) => {
    if (list.some((m) => has(m.addedNodes) || has(m.removedNodes))) sync();
  }).observe(document.body, { childList: true, subtree: true });
}
