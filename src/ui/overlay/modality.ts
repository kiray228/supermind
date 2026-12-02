/**
 * Чем сейчас управляют: клавиатурой (Tab, стрелки, Escape, Enter на кнопке) или пальцем и мышью. Кольцо фокуса —
 * только для клавиатуры: в стилях это :focus-visible, а фокус, который ставит сама программа (вход в окно, возврат
 * к кнопке), после касания или мыши его не включает — { focusVisible: false } (Chrome, Firefox, Safari 18.4+;
 * где не поддерживается — как раньше).
 */
const NAV = new Set(['Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown', 'Escape', 'F6']);
let keys = false;

const typing = (el: EventTarget | null) => el instanceof Element && el.matches('input, textarea, select, [contenteditable]:not([contenteditable="false"])');

if (typeof window !== 'undefined') {
  window.addEventListener(
    'keydown',
    (e) => {
      // Enter на экранной клавиатуре телефона — из поля, это ещё не управление с клавиатуры
      if (NAV.has(e.key) || ((e.key === 'Enter' || e.key === ' ') && !typing(e.target))) keys = true;
    },
    true,
  );
  window.addEventListener('pointerdown', () => void (keys = false), true);
}

/** Последнее действие — управление с клавиатуры */
export const byKeyboard = () => keys;

/** Поставить фокус из программы: после клавиатуры — с кольцом, после касания и мыши — без */
export function focusQuiet(el: HTMLElement | null | undefined) {
  el?.focus(keys ? { preventScroll: true } : { preventScroll: true, focusVisible: false });
}
