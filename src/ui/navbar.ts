/**
 * Панель навигации как в iOS: большой заголовок раздела, который при прокрутке
 * сворачивается в компактный (17 pt) внутри стеклянной полосы.
 *
 * Телефон: высота шапки постоянна (одна полоса), большой заголовок и сегменты свисают под ней на место,
 * оставленное в начале прокрутки (--nb-zone), и уезжают вместе со списком — область прокрутки не меняется.
 *
 * Работает для всех разделов сразу: слушаем прокрутку `.page-body` (или любого
 * элемента с атрибутом `data-navscroll`) и ставим разделу класс `is-scrolled`.
 * Внешний вид — в src/app.css и src/ui/appearance.css.
 */

const SCROLLERS = '.page-body, [data-navscroll]';

function update(el: HTMLElement) {
  const page = el.closest<HTMLElement>('.page');
  const header = page?.querySelector<HTMLElement>(':scope > .page-header');
  if (!page || !header) return;
  const was = page.classList.contains('is-scrolled');
  const y = el.scrollTop;
  const zone = parseFloat(getComputedStyle(page).getPropertyValue('--nb-zone')) || 0;
  // сворачиваем, когда большой заголовок уже уехал; без него — почти сразу, но не в короткой прокрутке
  const next = zone ? y >= zone - (was ? 8 : 0) : was ? y > 4 : y > 14 && el.scrollHeight - el.clientHeight > 72;
  if (next !== was) {
    if (next) fitCompactTitle(header);
    page.classList.toggle('is-scrolled', next);
  }
  followScroll(header, zone && !next ? y : 0);
}

/** Большой заголовок и сегменты едут вместе со списком и уходят под край полосы */
function followScroll(header: HTMLElement, y: number) {
  if (!y && !header.classList.contains('nb-moved')) return;
  header.classList.toggle('nb-moved', !!y);
  for (const el of Array.from(header.children) as HTMLElement[]) {
    const below = el.offsetTop - header.clientHeight;
    const on = !!y && below > -8;
    el.style.transform = on ? `translate3d(0, ${-y}px, 0)` : '';
    el.style.clipPath = on ? `inset(${Math.max(0, y - below)}px -12px -12px)` : '';
  }
}

const TITLE = ':scope > h1, :scope > .tk-title-btn, :scope > .nt-title-btn';

/** Компактный заголовок — по центру, но не наезжая на кнопки; если места мало — слева */
function fitCompactTitle(header: HTMLElement) {
  if (!window.matchMedia('(max-width: 760px)').matches) return;
  const title = header.querySelector(TITLE);
  const hr = header.getBoundingClientRect();
  const mid = hr.left + hr.width / 2;
  let left = 16;
  let right = 16;
  for (const c of Array.from(header.children)) {
    if (c === title || c.classList.contains('grow') || c.classList.contains('segmented')) continue;
    const r = c.getBoundingClientRect();
    if (!r.width || r.top > hr.top + hr.height * 0.6) continue;
    if (r.left >= mid) right = Math.max(right, hr.right - r.left + 8);
    else left = Math.max(left, r.right - hr.left + 8);
  }
  const centered = hr.width - Math.max(left, right) * 2;
  const narrow = centered < 110;
  const max = narrow ? hr.width - right - 16 : centered;
  header.style.setProperty('--nb-max', `${Math.max(0, Math.round(max))}px`);
  header.classList.toggle('nb-left', narrow);
}

let started = false;

export function initLargeTitles(): void {
  if (started) return;
  started = true;
  let frame = 0;
  let target: HTMLElement | null = null;
  document.addEventListener(
    'scroll',
    (e) => {
      const el = e.target;
      if (!(el instanceof HTMLElement) || !el.matches(SCROLLERS)) return;
      target = el;
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (target) update(target);
      });
    },
    { capture: true, passive: true },
  );
  // вкладка внутри раздела могла сменить содержимое и место прокрутки без события scroll
  document.addEventListener('click', () => {
    requestAnimationFrame(() => document.querySelectorAll<HTMLElement>(SCROLLERS).forEach((el) => el.clientHeight && update(el)));
  });
}
