/**
 * iOS Safari (и часть Android WebView) открывают экранную клавиатуру, только если
 * фокус ставится синхронно в обработчике касания. Поле редактирования темы появляется
 * позже (после рендера), поэтому в момент касания фокусируем скрытое поле-«заглушку»,
 * а редактор потом забирает фокус себе — клавиатура остаётся открытой.
 */
let proxy: HTMLInputElement | null = null;

/** Поле быстрого ввода задачи: всегда в DOM, чтобы фокус ставился прямо в касании */
let quickInput: HTMLInputElement | HTMLTextAreaElement | null = null;
export function registerQuickInput(el: HTMLInputElement | HTMLTextAreaElement | null) {
  quickInput = el;
}
/** Поставить курсор в поле быстрого ввода (синхронно, в обработчике нажатия) */
export function focusQuickInput() {
  if (quickInput) quickInput.focus({ preventScroll: true });
  else primeKeyboard();
}

/** hold — сколько ждать поле ввода, мс (дольше — когда открывается целый экран) */
export function primeKeyboard(hold = 900) {
  if (!window.matchMedia('(pointer: coarse)').matches) return;
  if (!proxy) {
    proxy = document.createElement('input');
    proxy.type = 'text';
    proxy.setAttribute('aria-hidden', 'true');
    proxy.tabIndex = -1;
    Object.assign(proxy.style, {
      position: 'fixed', top: '30%', left: '0', width: '1px', height: '1px', opacity: '0',
      fontSize: '16px', border: '0', padding: '0', pointerEvents: 'none',
    });
    document.body.appendChild(proxy);
  }
  proxy.focus({ preventScroll: true });
  // если редактор так и не открылся — убрать клавиатуру
  const el = proxy;
  setTimeout(() => {
    if (document.activeElement === el) el.blur();
  }, hold);
}

/** Меньше этого клавиатуры не бывает: после скрытия iOS 26 оставляет около 24 px, панели браузера — до 70 */
const KB_MIN = 80;
/** Настолько страница короче обычной, когда клавиатура Android сжимает её саму */
const KB_SHRINK = 120;

export interface ViewMetrics {
  /** высота страницы (innerHeight) и наибольшая при этой ширине — без клавиатуры */
  inner: number;
  full: number;
  /** visualViewport: видимая высота, сдвиг и масштаб щипком */
  height: number;
  top: number;
  scale: number;
  /** курсор стоит в поле ввода */
  typing: boolean;
}

/**
 * Что видно над клавиатурой. iPhone: страница прежняя, меняется только видимая часть; Android: обычно короче сама страница.
 * kb — сколько закрыто снизу поверх страницы, vvh и vvt — видимая высота и её сдвиг, open — клавиатура на экране.
 */
export function keyboardArea({ inner, full, height, top, scale, typing }: ViewMetrics) {
  // щипок тоже уменьшает видимую часть, но это не клавиатура
  const zoomed = scale > 1.02;
  const hidden = inner - height * scale;
  if (!typing && hidden < KB_MIN) return { kb: 0, vvh: inner, vvt: 0, open: false };
  const vvt = zoomed ? 0 : Math.max(0, top);
  const vvh = Math.min(inner, height * scale);
  return { kb: Math.max(0, inner - vvh - vvt), vvh, vvt, open: hidden >= KB_MIN || (typing && full - inner >= KB_SHRINK) };
}

const NO_TEXT = ['button', 'submit', 'reset', 'checkbox', 'radio', 'range', 'color', 'file', 'image', 'hidden'];
/** Поле, у которого появляется клавиатура */
export function isTextField(el: Element | null | undefined): el is HTMLElement {
  if (el instanceof HTMLInputElement) return !NO_TEXT.includes(el.type) && !el.readOnly;
  return el instanceof HTMLTextAreaElement || (el instanceof HTMLElement && el.isContentEditable);
}

/** Последнее измеренное (обновляет platform.ts): для движения окон. full — высота страницы без клавиатуры */
export const viewport = { kb: 0, full: 0 };
