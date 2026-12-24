/**
 * Навигация раздела: раздел сам описывает свои вкладки и главное действие (useSectionNav),
 * а нижняя панель телефона и боковая панель компьютера рисуются по этому описанию — о содержимом они не знают.
 */
import { useLayoutEffect, useRef } from 'react';
import { create } from 'zustand';
import { useApp, type View } from '../store/appStore';
import { CATALOG } from './catalog';
import type { NavSpec, NavTab, SectionNav } from './types';

export type { NavSpec, NavTab, SectionNav };

interface NavState {
  specs: Partial<Record<View, NavSpec>>;
  /** открыт лист «Все разделы» */
  sheet: boolean;
}

export const useNav = create<NavState>(() => ({ specs: {}, sheet: false }));
export const openSections = () => useNav.setState({ sheet: true });
export const closeSections = () => useNav.setState({ sheet: false });

interface Live {
  select(id: string): void;
  act(): void;
}
const live = new Map<View, Live>();
/** нажали, пока раздел ещё загружается, — сработает, как только он появится */
let wanted: { view: View; tab?: string } | null = null;

const early = new Map<View, NavSpec>();
/** Панель раздела; пока он не открылся — по каталогу. Один и тот же объект, пока ничего не менялось */
export function navSpec(s: NavState, view: View): NavSpec {
  const now = s.specs[view];
  if (now) return now;
  let e = early.get(view);
  if (!e) {
    const c = CATALOG[view];
    early.set(view, (e = { tabs: c?.tabs ?? [], deep: false, hidden: false, action: c?.action ? { label: c.action } : undefined }));
  }
  return e;
}

const sameTabs = (a: readonly NavTab[], b: readonly NavTab[]) =>
  a === b || (a.length === b.length && a.every((x, i) => x.id === b[i].id && x.label === b[i].label && x.icon === b[i].icon && !!x.phoneOnly === !!b[i].phoneOnly));

export function specOf(nav: SectionNav): NavSpec {
  return {
    tabs: nav.tabs ?? [],
    active: nav.active,
    deep: !!nav.deep,
    action: nav.action && { label: nav.action.label, icon: nav.action.icon },
    hidden: !!nav.hidden,
  };
}

export const sameSpec = (a: NavSpec | undefined, b: NavSpec): boolean =>
  !!a && a.active === b.active && a.deep === b.deep && a.hidden === b.hidden && a.action?.label === b.action?.label && a.action?.icon === b.action?.icon && sameTabs(a.tabs, b.tabs);

/** Описание панели раздела. Вызывать на каждой отрисовке раздела: функции всегда берутся свежие */
export function useSectionNav<T extends string>(view: View, nav: SectionNav<T>): void {
  const cur = useRef(nav);
  useLayoutEffect(() => {
    cur.current = nav;
    const spec = specOf(nav as unknown as SectionNav);
    if (!sameSpec(useNav.getState().specs[view], spec)) useNav.setState((s) => ({ specs: { ...s.specs, [view]: spec } }));
  });
  useLayoutEffect(() => {
    const me: Live = { select: (id) => cur.current.onSelect?.(id as T), act: () => cur.current.action?.run() };
    live.set(view, me);
    const w = wanted;
    wanted = null;
    if (w?.view === view) {
      if (w.tab) me.select(w.tab);
      else me.act();
    }
    return () => {
      if (live.get(view) === me) live.delete(view);
    };
  }, [view]);
}

/** Прокрутить раздел к началу (повторное нажатие на открытую вкладку) */
export function scrollToTop(root: ParentNode = document): void {
  const calm = document.documentElement.dataset.motion === 'lite' || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  root.querySelectorAll<HTMLElement>('.app-main .page-body, .app-main [data-navscroll]').forEach((el) => {
    if (el.scrollTop > 0) el.scrollTo({ top: 0, behavior: calm ? 'auto' : 'smooth' });
  });
}

/** Нажатие на вкладку раздела в панели */
export function selectTab(view: View, id: string): void {
  const spec = navSpec(useNav.getState(), view);
  if (spec.active === id && !spec.deep) return scrollToTop();
  const now = live.get(view);
  if (now) now.select(id);
  else wanted = { view, tab: id };
}

/** Открыть раздел сразу на нужной вкладке — откуда угодно */
export function openSection(view: View, tab: string): void {
  const now = live.get(view);
  if (now) now.select(tab);
  else wanted = { view, tab };
  useApp.getState().go(view);
}

/** Главное действие раздела («+») */
export function runAction(view: View): void {
  const now = live.get(view);
  if (now) now.act();
  else wanted = { view };
}
