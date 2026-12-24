/**
 * Набранное, но не сохранённое: телефон закрыл приложение посреди ввода — текст не пропадает.
 * Пока форма открыта, её текст лежит на устройстве; форму закрыли или отправили — запись стирается.
 * После перезапуска открыли ту же форму с пустым полем — текст возвращается сам.
 * Поля, которые сохраняются сами (заметка, быстрый ввод задачи), пароли, поиск и настройки не участвуют.
 */
import { t } from '../i18n/index';
import { isNative } from '../platform';
import { toast, useApp } from '../store/appStore';

const KEY = 'sm-typed';
/** короче — не жалко набрать заново */
const MIN = 3;
/** вернулись позже — текст уже не к месту */
const KEEP = 60 * 60_000;
const SKIP = '.nt-editor, .kt-qa-root, .auth-gate, .lock-screen, [data-autosave]';

type Field = HTMLInputElement | HTMLTextAreaElement;
export interface Typed {
  at: number;
  /** поле → текст */
  f: Record<string, string>;
}

export function parseTyped(raw: string | null, now: number): Record<string, string> {
  try {
    const v = JSON.parse(raw ?? 'null') as Typed | null;
    if (!v || !Number.isFinite(v.at) || now - v.at > KEEP || v.at > now + 60_000 || !v.f || typeof v.f !== 'object') return {};
    return Object.fromEntries(Object.entries(v.f).filter(([k, s]) => k && typeof s === 'string' && s.trim().length >= MIN));
  } catch {
    return {};
  }
}

/** Имя поля: раздел и подпись. Без подписи поле не узнать — его не запоминаем */
export const fieldKey = (view: string, label: string | null | undefined) => (label?.trim() ? `${view}|${label.trim().slice(0, 80)}` : '');

const storage = () => (isNative() ? localStorage : sessionStorage);

function keyOf(el: Field): string {
  const label = el.placeholder || el.getAttribute('aria-label');
  if (/^(поиск|найти|search|find)/i.test(label ?? '') || label?.startsWith(t('Поиск'))) return '';
  return fieldKey(useApp.getState().view, label);
}

function watched(x: EventTarget | null): x is Field {
  if (x instanceof HTMLInputElement ? x.type !== 'text' : !(x instanceof HTMLTextAreaElement)) return false;
  const el = x as Field;
  return !el.readOnly && !el.closest(SKIP) && useApp.getState().view !== 'settings';
}

/** Записать значение так, чтобы React увидел ввод */
function put(el: Field, text: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, text);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

let installed = false;
export function installTyped() {
  if (installed) return;
  installed = true;
  let saved: Record<string, string> = {};
  try {
    saved = parseTyped(storage().getItem(KEY), Date.now());
  } catch {
    /* хранилище недоступно */
  }
  const live = new Map<Field, string>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let written = Object.keys(saved).length > 0;

  const write = () => {
    const f = { ...saved };
    for (const [el, key] of live) {
      if (!el.isConnected || el.value.trim().length < MIN) live.delete(el);
      else f[key] = el.value.slice(0, 20_000);
    }
    const any = Object.keys(f).length > 0;
    if (!any && !written) return;
    written = any;
    try {
      if (any) storage().setItem(KEY, JSON.stringify({ at: Date.now(), f } satisfies Typed));
      else storage().removeItem(KEY);
    } catch {
      /* места нет */
    }
  };
  const later = (ms: number) => {
    clearTimeout(timer);
    timer = setTimeout(write, ms);
  };

  document.addEventListener(
    'input',
    (e) => {
      if (!watched(e.target)) return;
      const key = keyOf(e.target);
      if (!key) return;
      delete saved[key];
      live.set(e.target, key);
      later(300);
    },
    true,
  );
  // форму закрыли или отправили: поле ушло со страницы или опустело — запись больше не нужна
  const settle = () => live.size && later(700);
  document.addEventListener('click', settle, true);
  document.addEventListener('focusout', settle, true);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && live.size && write());

  if (!Object.keys(saved).length) return;
  document.addEventListener(
    'focusin',
    (e) => {
      const el = e.target;
      if (!watched(el) || el.value) return;
      const key = keyOf(el);
      const text = key ? saved[key] : undefined;
      if (!text) return;
      delete saved[key];
      // после эффектов React: поле только что появилось
      setTimeout(() => {
        if (!el.isConnected || el.value) return;
        put(el, text);
        toast(t('Вернули текст, который не успел сохраниться'));
      }, 0);
    },
    true,
  );
}
