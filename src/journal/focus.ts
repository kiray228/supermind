/** Поставить курсор в поле дневника после вставки и вернуть фокус (на телефоне клавиатура остаётся) */
export function focusAt(el: HTMLTextAreaElement | null, caret: number) {
  if (!el) return;
  el.focus({ preventScroll: true });
  requestAnimationFrame(() => {
    el.setSelectionRange(caret, caret);
    // курсор у конца длинного текста — прокрутить поле
    el.scrollTop = el.scrollHeight;
  });
}
