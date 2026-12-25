import { memo, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, forwardRef } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { Check, Plus } from '@phosphor-icons/react';
import { ArrowElbowDownRight, ArrowElbowLeftUp } from '../ui/dirIcons';
import type { ID, Sheet, Topic } from '../types';
import { layoutSheet, mapSides, subtreeBounds, type LayoutResult, type LNode } from '../layout/layout';
import { dragBase, findGuides, planDrop, previewDrop, type DropPlan, type Guide } from '../layout/drop';
import { useDoc, flushSave, takeDroppedEdit } from '../store/docStore';
import { writeText } from '../store/mapTitle';
import { AddHandle, BoundaryView, DropGhost, NodeView, RelationshipView, SummaryView, Toggle } from './render';
import { FONT_FAMILY } from '../layout/measure';
import { findInSheet } from '../utils/tree';
import { primeKeyboard } from '../ui/keyboard';
import { haptic, isTouchUI, keyboardInset, useKeyboardInset, visibleViewport } from './touch';
import { t } from '../i18n/index';
import { hapticSelect } from '../ui/haptics';
import { motionLevel } from '../ui/motion/motion';
import { drawnBounds } from './groups';
import { CULL_FROM, edgeIn, nextCull, nodeIn, viewBox, type Box } from './cull';
import { clampZoom, looksLikeMouse, PAD_HOLD_MS, wheelPixels, wheelZoomFactor } from './wheel';

const viewTransform = (v: View) => `translate(${v.x},${v.y}) scale(${v.k})`;

/** Нижний край верхней стеклянной панели относительно карты (чтобы не прятать под ней тему) */
function topChrome(el: HTMLElement): number {
  const top = el.closest('.editor')?.querySelector('.ed-top');
  if (!top) return 12;
  return Math.max(12, top.getBoundingClientRect().bottom - el.getBoundingClientRect().top + 8);
}

export interface View {
  x: number;
  y: number;
  k: number;
}

export interface MapCanvasHandle {
  fit(animate?: boolean): void;
  zoomBy(f: number): void;
  setZoom(k: number): void;
  centerOn(id: ID, zoom?: number): void;
  fitBounds(b: { x: number; y: number; w: number; h: number }, animate?: boolean, maxK?: number): void;
  svg(): SVGSVGElement | null;
  layout(): LayoutResult | null;
  view(): View;
  screenToWorld(x: number, y: number): { x: number; y: number };
}

interface Props {
  sheet: Sheet;
  /** режим создания связи: следующий клик по теме — цель */
  relMode: boolean;
  onRelTarget(id: ID): void;
  onContextMenu(e: { x: number; y: number; topicId: ID | null; worldX: number; worldY: number }): void;
  onOpenNote(id: ID): void;
  onOpenLink(url: string): void;
  /** презентация: id видимого поддерева (остальное приглушено) */
  pitchFocus?: ID | null;
  readOnly?: boolean;
  searchHits?: Set<ID>;
  onViewChange?(v: View): void;
}

type Drag =
  | { kind: 'pan'; sx: number; sy: number; vx: number; vy: number; moved: boolean; onTopic?: boolean; topicId?: ID; wasSelected?: boolean; touch?: boolean; /** нажали на подпись границы или итог этой темы */ pick?: ID }
  | { kind: 'topic'; id: ID; sx: number; sy: number; wx: number; wy: number; offX: number; offY: number; active: boolean; floating: boolean; armed?: boolean; cx?: number; cy?: number }
  | { kind: 'pinch'; d0: number; k0: number; cx: number; cy: number; vx: number; vy: number }
  | { kind: 'select'; sx: number; sy: number; x: number; y: number };

/** Предпросмотр переноса: будущая раскладка и направляющие — или «ветка отсоединится» */
type Ghost = { detach: true; lay?: undefined } | { detach?: undefined; lay: LayoutResult; id: ID; moved: LNode[]; guides: Guide[] };

export const MapCanvas = forwardRef<MapCanvasHandle, Props>(function MapCanvas(props, ref) {
  const { sheet, relMode, onRelTarget, onContextMenu, onOpenNote, onOpenLink, pitchFocus, readOnly, searchHits, onViewChange } = props;
  const layRef = useRef<LayoutResult>(null!);
  // размеры неизменившихся тем — из прошлой раскладки: на большой карте правка одной темы не измеряет остальные
  const lay = useMemo(() => layoutSheet(sheet, layRef.current ?? undefined), [sheet]);
  layRef.current = lay;
  const selection = useDoc((s) => s.selection);
  const editingId = useDoc((s) => s.editingId);
  const selectedRel = useDoc((s) => s.selectedRel);
  const focusReq = useDoc((s) => s.focusReq);
  const editingParent = editingId ? lay.nodes.get(editingId)?.parentId : null;

  const wrapRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const gRef = useRef<SVGGElement>(null);
  const [view, setView] = useState<View>({ x: 0, y: 0, k: 1 });
  /** актуальный вид — всегда самый свежий; состояние `view` догоняет его раз в кадр */
  const viewRef = useRef(view);
  const viewRaf = useRef(0);
  /**
   * Сдвиг/масштаб карты: трансформация пишется в SVG сразу (без React), а перерисовка
   * зависящих от масштаба мелочей (кнопки, поле ввода, бейдж) — не чаще раза в кадр.
   */
  const applyView = (nv: View) => {
    viewRef.current = nv;
    gRef.current?.setAttribute('transform', viewTransform(nv));
    if (!viewRaf.current)
      viewRaf.current = requestAnimationFrame(() => {
        viewRaf.current = 0;
        setView(viewRef.current);
      });
  };
  useEffect(
    () => () => {
      cancelAnimationFrame(viewRaf.current);
      viewRaf.current = 0;
    },
    [],
  );
  const [animating, setAnimating] = useState(false);
  /** размер холста: читать его из страницы на каждом кадре дорого */
  const sizeRef = useRef({ w: 0, h: 0 });
  /** большая карта: какая её часть сейчас нарисована */
  const cullRef = useRef<Box | null>(null);
  /** нарисовать всю карту — на время экспорта */
  const [drawAll, setDrawAll] = useState(false);
  const [hover, setHover] = useState<ID | null>(null);
  const [drag, setDragState] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const setDrag = (d: Drag | null) => {
    dragRef.current = d;
    setDragState(d);
  };
  const [dropTarget, setDropTargetState] = useState<{ id: ID; zone: 'child' | 'before' | 'after' } | null>(null);
  const dropRef = useRef(dropTarget);
  /** цель переноса меняется редко — не перерисовывать карту на каждом движении пальца */
  const setDropTarget = (t: { id: ID; zone: 'child' | 'before' | 'after' } | null) => {
    const p = dropRef.current;
    if (p === t || (p && t && p.id === t.id && p.zone === t.zone)) return;
    dropRef.current = t;
    setDropTargetState(t);
  };
  /** перетаскиваемая ветвь (нельзя бросить тему внутрь самой себя) */
  const dragExclude = useRef<Set<ID> | null>(null);
  // полусвободный перенос: где ветка встанет, если отпустить её на пустом месте
  const base = useRef<LayoutResult | null>(null);
  const [ghost, setGhost] = useState<Ghost | null>(null);
  const ghostRef = useRef<{ key: string; snap: string } | null>(null);
  const ghostAt = useRef<{ id: ID; x: number; y: number } | null>(null);
  const ghostRaf = useRef(0);
  const planFor = (id: ID, x: number, y: number): DropPlan | null => {
    const n = lay.nodes.get(id);
    return n && base.current ? planDrop(base.current, sheet, n, x, y, !!useDoc.getState().focusId) : null;
  };
  const clearGhost = () => {
    if (ghostRaf.current) cancelAnimationFrame(ghostRaf.current);
    ghostRaf.current = 0;
    ghostAt.current = null;
    ghostRef.current = null;
    setGhost(null);
  };
  /** предпросмотр — раз в кадр, раскладка — только когда место изменилось */
  const showGhost = (id: ID, x: number, y: number) => {
    ghostAt.current = { id, x, y };
    if (ghostRaf.current) return;
    ghostRaf.current = requestAnimationFrame(() => {
      ghostRaf.current = 0;
      const at = ghostAt.current;
      const plan = at && planFor(at.id, at.x, at.y);
      if (!at || !plan) return clearGhost();
      if (plan.kind === 'detach') {
        if (ghostRef.current?.key !== 'detach') {
          ghostRef.current = { key: 'detach', snap: '' };
          setGhost({ detach: true });
          haptic();
        }
        return;
      }
      const key = plan.kind === 'auto' ? `${plan.index} ${plan.side}` : JSON.stringify([...plan.pos]);
      if (ghostRef.current?.key === key) return;
      const next = layoutSheet(previewDrop(sheet, at.id, plan), lay);
      const guides = findGuides(next, at.id);
      // «примагнитилось» к новому месту в ряду или к новой направляющей — лёгкая вибрация
      const snap = plan.kind === 'auto' ? 'auto' + key : guides.map((g) => g.kind + Math.round(g.x1 === g.x2 ? g.x1 : g.y1)).join();
      if (snap && snap !== ghostRef.current?.snap) haptic(6);
      ghostRef.current = { key, snap };
      const parent = next.nodes.get(plan.parentId);
      const moved = (parent?.topic.children ?? []).flatMap((c) => {
        const a = lay.nodes.get(c.id);
        const b = next.nodes.get(c.id);
        return a && b && c.id !== at.id && Math.hypot(a.x - b.x, a.y - b.y) > 2 ? [b] : [];
      });
      setGhost({ lay: next, id: at.id, moved, guides });
    });
  };
  useEffect(() => () => cancelAnimationFrame(ghostRaf.current), []);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const lastTap = useRef<{ id: string; t: number }>({ id: '', t: 0 });
  const pendingAdd = useRef<{ id: string; side?: 'left' | 'right' } | null>(null);
  /** время последнего отпускания пальца: следом Android присылает «мышиные» события */
  const lastTouchUp = useRef(0);
  const lastPointerType = useRef('mouse');
  const longPress = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [dragWorld, setDragWorld] = useState<{ x: number; y: number } | null>(null);
  // инерция прокрутки и подсказка масштаба
  const samples = useRef<{ x: number; y: number; t: number }[]>([]);
  const inertia = useRef(0);
  const stopInertia = () => {
    if (inertia.current) cancelAnimationFrame(inertia.current);
    inertia.current = 0;
  };
  const [zoomBadge, setZoomBadge] = useState(false);
  const zoomBadgeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flashZoom = () => {
    setZoomBadge(true);
    if (zoomBadgeTimer.current) clearTimeout(zoomBadgeTimer.current);
    zoomBadgeTimer.current = setTimeout(() => setZoomBadge(false), 900);
  };
  // ушли из карты посреди жеста — не оставлять таймеры и инерцию работать вхолостую
  useEffect(
    () => () => {
      if (inertia.current) cancelAnimationFrame(inertia.current);
      if (longPress.current) clearTimeout(longPress.current);
      if (zoomBadgeTimer.current) clearTimeout(zoomBadgeTimer.current);
      if (animTimer.current) clearTimeout(animTimer.current);
    },
    [],
  );

  useEffect(() => {
    onViewChange?.(viewRef.current);
  }, [view, onViewChange]);

  const rect = () => wrapRef.current!.getBoundingClientRect();
  const toWorld = useCallback((cx: number, cy: number) => {
    const r = wrapRef.current!.getBoundingClientRect();
    const v = viewRef.current;
    return { x: (cx - r.left - v.x) / v.k, y: (cy - r.top - v.y) / v.k };
  }, []);

  const animTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const animateTo = (v: View, animate = true, mark = true) => {
    if (mark) interacted.current = true;
    if (animate) {
      // плавный переход: CSS-анимация трансформации, включается до её смены
      if (gRef.current) gRef.current.style.transition = 'transform .4s cubic-bezier(.2,.8,.2,1)';
      setAnimating(true);
      if (animTimer.current) clearTimeout(animTimer.current);
      animTimer.current = setTimeout(() => {
        if (gRef.current) gRef.current.style.transition = '';
        setAnimating(false);
      }, 420);
    }
    applyView(v);
  };
  const stopAnimation = () => {
    if (animTimer.current) clearTimeout(animTimer.current);
    animTimer.current = null;
    if (gRef.current) gRef.current.style.transition = '';
    setAnimating(false);
  };

  const fitBounds = useCallback((b: { x: number; y: number; w: number; h: number }, animate = true, maxK = 1.15) => {
    const el = wrapRef.current;
    if (!el) return;
    const W = el.clientWidth;
    const H = el.clientHeight;
    const pad = Math.min(80, W * 0.08);
    const k = Math.max(0.1, Math.min(maxK, (W - pad * 2) / Math.max(1, b.w), (H - pad * 2) / Math.max(1, b.h)));
    animateTo({ k, x: W / 2 - (b.x + b.w / 2) * k, y: H / 2 - (b.y + b.h / 2) * k }, animate);
  }, []);

  const fit = useCallback((animate = true) => fitBounds(drawnBounds(lay, sheet), animate), [lay, sheet, fitBounds]);

  const centerOn = useCallback(
    (id: ID, zoom?: number) => {
      const n = lay.nodes.get(id);
      const el = wrapRef.current;
      if (!n || !el) return;
      const k = zoom ?? viewRef.current.k;
      animateTo({ k, x: el.clientWidth / 2 - (n.x + n.w / 2) * k, y: el.clientHeight / 2 - (n.y + n.h / 2) * k });
    },
    [lay],
  );

  /** вид с масштабом k, при котором точка экрана (px, py) остаётся на месте */
  const zoomAround = (k: number, px: number, py: number): View => {
    const v = viewRef.current;
    const wx = (px - v.x) / v.k;
    const wy = (py - v.y) / v.k;
    return { k, x: px - wx * k, y: py - wy * k };
  };
  const zoomAt = (f: number, cx?: number, cy?: number, animate = false) => {
    const el = wrapRef.current!;
    const k = clampZoom(viewRef.current.k * f);
    animateTo(zoomAround(k, cx ?? el.clientWidth / 2, cy ?? el.clientHeight / 2), animate);
  };

  /**
   * Колесо мыши: плавный масштаб вокруг курсора. Щелчки копятся в цели, вид догоняет её
   * за ~0,2 с; если карту тем временем сдвинули иначе (палец, «Вписать»), догонялка сдаётся.
   */
  const wheelZoom = useRef({ k: 1, px: 0, py: 0, raf: 0, last: 0, view: null as View | null });
  const stopWheelZoom = () => {
    const w = wheelZoom.current;
    if (w.raf) cancelAnimationFrame(w.raf);
    w.raf = 0;
    w.view = null;
  };
  const wheelZoomBy = (f: number, px: number, py: number) => {
    const w = wheelZoom.current;
    const v = viewRef.current;
    const running = !!w.raf && w.view === v;
    w.k = clampZoom((running ? w.k : v.k) * f);
    w.px = px;
    w.py = py;
    interacted.current = true;
    flashZoom();
    if (running) return;
    stopWheelZoom();
    stopAnimation();
    stopInertia();
    if (motionLevel() === 'reduced') return applyView(zoomAround(w.k, px, py));
    w.view = v;
    w.last = 0;
    const step = (now: number) => {
      const cur = viewRef.current;
      if (cur !== w.view) return stopWheelZoom();
      const dt = w.last ? Math.min(64, now - w.last) : 16;
      w.last = now;
      const gap = Math.log(w.k / cur.k);
      const done = Math.abs(gap) < 0.002;
      const nv = zoomAround(done ? w.k : cur.k * Math.exp(gap * (1 - Math.exp(-dt / 70))), w.px, w.py);
      applyView(nv);
      if (done) return stopWheelZoom();
      w.view = nv;
      w.raf = requestAnimationFrame(step);
    };
    w.raf = requestAnimationFrame(step);
  };

  useImperativeHandle(ref, () => ({
    fit,
    zoomBy: (f) => zoomAt(f, undefined, undefined, true),
    setZoom: (k) => zoomAt(k / viewRef.current.k, undefined, undefined, true),
    centerOn,
    fitBounds,
    // картинка снимается с экрана — большую карту на этот миг рисуем целиком
    svg: () => {
      if (lay.order.length > CULL_FROM) {
        flushSync(() => setDrawAll(true));
        setTimeout(() => setDrawAll(false), 0);
      }
      return svgRef.current;
    },
    layout: () => lay,
    view: () => viewRef.current,
    screenToWorld: toWorld,
  }));

  // первичное центрирование (повторяется при изменении размера, пока пользователь не двигал карту)
  const didFit = useRef<string | null>(null);
  const interacted = useRef(false);
  const ready = useRef(false);
  const initialFit = useCallback(() => {
    const el = wrapRef.current;
    if (!el || !el.clientWidth) return;
    const b = drawnBounds(lay, sheet);
    const small = el.clientWidth < 600;
    const pad = small ? 24 : 60;
    const fitsK = Math.min((el.clientWidth - pad) / b.w, (el.clientHeight - pad) / b.h);
    const r = lay.nodes.get(sheet.root.id)!;
    // слишком большая карта — не мельчим, а центрируем на главной теме
    const minK = small ? 0.48 : 0.5;
    const at = (k: number, cx: number, cy: number): View => ({ k, x: el.clientWidth / 2 - cx * k, y: el.clientHeight / 2 - cy * k });
    const atRoot = (k: number) => at(k, r.x + r.w / 2, r.y + r.h / 2);
    const whole = (v: View) => v.x + b.x * v.k >= 8 && v.x + (b.x + b.w) * v.k <= el.clientWidth - 8 && v.y + b.y * v.k >= 8 && v.y + (b.y + b.h) * v.k <= el.clientHeight - 8;
    // небольшая карта — главная тема в середине, если при этом видно всё: у карты «вправо» ветки уходили за край
    const v = fitsK < minK ? atRoot(minK) : fitsK >= 1 && whole(atRoot(1)) ? atRoot(1) : at(Math.min(1, fitsK), b.x + b.w / 2, b.y + b.h / 2);
    applyView(v);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lay, sheet.root.id]);
  // до первого показа: иначе большая карта сначала рисовалась бы не в том месте
  useLayoutEffect(() => {
    if (didFit.current === sheet.id) return;
    didFit.current = sheet.id;
    interacted.current = false;
    sizeRef.current = { w: wrapRef.current!.clientWidth, h: wrapRef.current!.clientHeight };
    cullRef.current = null;
    initialFit();
    setView({ ...viewRef.current });
    ready.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheet.id]);
  useEffect(() => {
    const el = wrapRef.current!;
    let last = { w: el.clientWidth, h: el.clientHeight };
    const ro = new ResizeObserver(() => {
      const w = el.clientWidth, h = el.clientHeight;
      if (w === last.w && h === last.h) return;
      sizeRef.current = { w, h };
      if (!interacted.current) initialFit();
      else {
        const v = viewRef.current;
        let nv = { ...v, x: v.x + (w - last.w) / 2, y: v.y + (h - last.h) / 2 };
        // выбранная тема не должна прятаться под верхней панелью, когда снизу открылась панель свойств
        const st = useDoc.getState();
        const id = st.selection[st.selection.length - 1];
        const n = id ? layRef.current.nodes.get(id) : undefined;
        if (n) {
          const sy = n.y * nv.k + nv.y;
          const sh = n.h * nv.k;
          const top = 76;
          if (sy < top || sy + sh > h - 12) nv = { ...nv, y: nv.y + (top + (h - top) / 2 - (sy + sh / 2)) };
          const sx = n.x * nv.k + nv.x;
          const sw = n.w * nv.k;
          if (sx < 8 || sx + sw > w - 8) nv = { ...nv, x: nv.x + (w / 2 - (sx + sw / 2)) };
        }
        applyView(nv);
      }
      last = { w, h };
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [initialFit]);

  // на телефоне редактируемая тема поднимается в верхнюю часть экрана (над клавиатурой)
  // клавиатура открывается/закрывается с анимацией — место пересчитывается по visualViewport
  useEffect(() => {
    if (!editingId || !isTouchUI()) return;
    let lastY = NaN;
    const place = () => {
      const n = layRef.current.nodes.get(editingId);
      const el = wrapRef.current;
      if (!n || !el) return;
      const v = viewRef.current;
      const k = v.k < 0.55 ? 0.75 : v.k;
      const r = el.getBoundingClientRect();
      const top = topChrome(el);
      const vis = visibleViewport();
      // видимая часть карты над клавиатурой и панелью над ней
      const bottom = Math.min(el.clientHeight, vis.top + vis.height - r.top) - (keyboardInset() > 60 ? 64 : 0);
      const targetY = keyboardInset() > 60
        ? top + Math.max(24, (bottom - top) * 0.42)
        : Math.max(top + 30, el.clientHeight * 0.28);
      const cx = n.x + n.w / 2;
      const sxOld = cx * v.k + v.x;
      const halfW = (n.w * k) / 2;
      // поле растёт вправо вместе с текстом — место под него нужно сразу
      const grown = Math.max(n.w * k, Math.min(240, el.clientWidth * 0.62));
      const keepX = sxOld - halfW > 8 && sxOld - halfW + grown < el.clientWidth - 8;
      const nx = keepX ? sxOld - cx * k : Math.min(el.clientWidth / 2 - cx * k, el.clientWidth - 16 - grown - n.x * k);
      const ny = targetY - (n.y + n.h / 2) * k;
      if (Math.abs(ny - lastY) < 2 && k === v.k) return;
      lastY = ny;
      animateTo({ k, x: nx, y: ny }, true, false);
    };
    place();
    const t = setTimeout(place, 450);
    const vv = window.visualViewport;
    let t2: ReturnType<typeof setTimeout> | undefined;
    const onVV = () => {
      clearTimeout(t2);
      t2 = setTimeout(place, 80);
    };
    vv?.addEventListener('resize', onVV);
    return () => {
      clearTimeout(t);
      clearTimeout(t2);
      vv?.removeEventListener('resize', onVV);
    };
    // тему подняли на уровень выше прямо во время ввода — она переехала
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingId, editingParent]);

  // запрос фокуса на теме
  useEffect(() => {
    // найденную тему показываем читаемо: из мелкого масштаба — приблизить
    if (focusReq) setTimeout(() => centerOn(focusReq.id, viewRef.current.k < 0.6 ? 0.9 : undefined), 30);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusReq?.n]);

  // держать выделенную тему в зоне видимости (только если она действительно ушла за экран)
  useEffect(() => {
    const id = selection[selection.length - 1];
    const n = id && lay.nodes.get(id);
    const el = wrapRef.current;
    if (!n || !el || dragRef.current || !ready.current) return;
    const v = viewRef.current;
    const sx = n.x * v.k + v.x;
    const sy = n.y * v.k + v.y;
    const sw = n.w * v.k;
    const sh = n.h * v.k;
    const W = el.clientWidth;
    const H = el.clientHeight;
    const bottom = 84; // нижняя панель
    const top = 72; // верхняя стеклянная панель
    const outside = sx + sw < 12 || sx > W - 12 || sy + sh < top || sy > H - bottom;
    const partly = sx < 8 || sx + sw > W - 8 || sy < top - 8 || sy + sh > H - bottom;
    if (!outside && !(partly && lastPointerType.current === 'mouse')) return;
    const m = 40;
    let dx = 0;
    let dy = 0;
    if (sx < m) dx = m - sx;
    else if (sx + sw > W - m) dx = W - m - sx - sw;
    if (sy < top + 8) dy = top + 8 - sy;
    else if (sy + sh > H - bottom - 16) dy = H - bottom - 16 - sy - sh;
    if (dx || dy) animateTo({ ...v, x: v.x + dx, y: v.y + dy }, true, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selection]);

  // колесо мыши (и Ctrl+колесо) — масштаб вокруг курсора, Shift+колесо — вбок;
  // тачпад: два пальца двигают карту, щипок масштабирует
  useEffect(() => {
    const el = wrapRef.current!;
    const wz = wheelZoom.current;
    /** когда последний раз видели признаки тачпада: его разгон не должен стать масштабом */
    let padAt = -Infinity;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      interacted.current = true;
      const r = el.getBoundingClientRect();
      const px = e.clientX - r.left;
      const py = e.clientY - r.top;
      const unit = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? el.clientHeight : 1;
      const v = viewRef.current;
      if (e.shiftKey && !e.ctrlKey && !e.metaKey) {
        stopWheelZoom();
        applyView({ ...v, x: v.x - (e.deltaX || e.deltaY) * unit });
        return;
      }
      const now = performance.now();
      const mouseLike = looksLikeMouse(e);
      if (!mouseLike) padAt = now;
      if (mouseLike && now - padAt > PAD_HOLD_MS) return wheelZoomBy(wheelZoomFactor(wheelPixels(e)), px, py);
      stopWheelZoom();
      if (e.ctrlKey || e.metaKey) {
        zoomAt(Math.exp(-e.deltaY * unit * 0.01), px, py);
        flashZoom();
      } else {
        applyView({ ...v, x: v.x - e.deltaX * unit, y: v.y - e.deltaY * unit });
      }
    };
    // Safari: щипок не должен масштабировать страницу — только карту
    const onGesture = (e: Event) => e.preventDefault();
    const onTouchMove = (e: TouchEvent) => {
      if ((e.target as HTMLElement).closest?.('textarea')) return;
      e.preventDefault();
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('gesturestart', onGesture);
    el.addEventListener('gesturechange', onGesture);
    el.addEventListener('gestureend', onGesture);
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    return () => {
      if (wz.raf) cancelAnimationFrame(wz.raf);
      wz.raf = 0;
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('gesturestart', onGesture);
      el.removeEventListener('gesturechange', onGesture);
      el.removeEventListener('gestureend', onGesture);
      el.removeEventListener('touchmove', onTouchMove);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---------- поиск цели под курсором ----------
  const hitTopic = (wx: number, wy: number, exclude?: Set<ID> | null): LNode | null => {
    for (let i = lay.order.length - 1; i >= 0; i--) {
      const n = lay.order[i];
      if (exclude?.has(n.id)) continue;
      if (wx >= n.x - 6 && wx <= n.x + n.w + 6 && wy >= n.y - 6 && wy <= n.y + n.h + 6) return n;
    }
    return null;
  };

  const zoneFor = (n: LNode, wx: number, wy: number): 'child' | 'before' | 'after' => {
    if (!n.parentId) return 'child';
    const vertical = n.att
      ? n.att === 'v'
      : sheet.structure === 'org' || (sheet.structure === 'tree' && n.depth === 1) || (sheet.structure === 'timeline' && n.depth === 1);
    const t = vertical ? (wx - n.x) / n.w : (wy - n.y) / n.h;
    if (t < 0.28) return 'before';
    if (t > 0.72) return 'after';
    return 'child';
  };

  const clearLongPress = () => {
    if (longPress.current) clearTimeout(longPress.current);
    longPress.current = null;
  };

  // ---------- указатель ----------
  const onPointerDown = (e: React.PointerEvent) => {
    interacted.current = true;
    lastPointerType.current = e.pointerType;
    stopInertia();
    if (animating) stopAnimation();
    samples.current = [{ x: e.clientX, y: e.clientY, t: performance.now() }];
    if ((e.target as HTMLElement).closest('textarea')) return;
    if (e.button === 2) return;
    try {
      wrapRef.current!.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const r = rect();
    if (pointers.current.size === 2) {
      clearLongPress();
      const [a, b] = [...pointers.current.values()];
      setDrag({
        kind: 'pinch',
        d0: Math.hypot(a.x - b.x, a.y - b.y),
        k0: viewRef.current.k,
        cx: (a.x + b.x) / 2 - r.left,
        cy: (a.y + b.y) / 2 - r.top,
        vx: viewRef.current.x,
        vy: viewRef.current.y,
      });
      setDropTarget(null);
      clearGhost();
      return;
    }
    if (e.button === 2) return;
    const target = e.target as Element;
    const st = useDoc.getState();
    const addEl = target.closest('[data-add]');
    if (addEl && !readOnly) {
      // добавление — по отпусканию пальца (жест пользователя, клавиатура откроется)
      pendingAdd.current = { id: addEl.getAttribute('data-add')!, side: (addEl.getAttribute('data-side') as 'left' | 'right' | null) ?? undefined };
      return;
    }
    const toggleEl = target.closest('[data-toggle]');
    if (toggleEl) {
      if (!readOnly) st.toggleCollapse(toggleEl.getAttribute('data-toggle')!);
      return;
    }
    const relEl = target.closest('[data-rel]');
    const topicEl = target.closest('[data-topic]');
    if (topicEl) {
      const id = topicEl.getAttribute('data-topic')!;
      if (relMode) {
        onRelTarget(id);
        return;
      }
      if (target.closest('[data-task-toggle]') && !readOnly) {
        const f = lay.nodes.get(id);
        const cur = f?.topic.task?.status ?? 'todo';
        const next = cur === 'done' ? 'todo' : 'done';
        st.updateTopic(id, { task: { ...f!.topic.task!, status: next, progress: next === 'done' ? 100 : f!.topic.task?.progress } });
        return;
      }
      const icon = target.closest('[data-icon]')?.getAttribute('data-icon');
      if (icon === 'note') {
        st.select(id);
        onOpenNote(id);
        return;
      }
      if (icon === 'link') {
        const n = lay.nodes.get(id);
        if (n?.topic.link) onOpenLink(n.topic.link);
        return;
      }
      if (editingId && editingId !== id) st.setEditing(null);
      const wasSelected = selection.length === 1 && selection[0] === id;
      const additive = e.shiftKey || e.metaKey || e.ctrlKey;
      const touchDown = e.pointerType !== 'mouse';
      // на телефоне выделяем по отпусканию пальца, чтобы свайп по карте не выделял темы
      if (additive) st.select(id, true);
      else if (!touchDown && (!selection.includes(id) || selection.length > 1)) st.select(id);
      // двойной тап / двойной клик — редактирование
      const now = Date.now();
      if (lastTap.current.id === id && now - lastTap.current.t < 350 && !readOnly) {
        st.select(id);
        primeKeyboard();
        st.setEditing(id);
        lastTap.current = { id: '', t: 0 };
        return;
      }
      lastTap.current = { id, t: now };
      const w = toWorld(e.clientX, e.clientY);
      const n = lay.nodes.get(id)!;
      const isRoot = id === sheet.root.id;
      const floating = sheet.floating.some((f) => f.id === id);
      const touch = e.pointerType !== 'mouse';
      if (isRoot || readOnly || touch) {
        // на телефоне свайп по теме прокручивает карту, перенос — после долгого нажатия
        setDrag({ kind: 'pan', sx: e.clientX, sy: e.clientY, vx: viewRef.current.x, vy: viewRef.current.y, moved: false, onTopic: true, topicId: id, wasSelected, touch });
      } else {
        setDrag({ kind: 'topic', id, sx: e.clientX, sy: e.clientY, wx: w.x, wy: w.y, offX: w.x - n.x, offY: w.y - n.y, active: false, floating });
      }
      if (touch) {
        clearLongPress();
        longPress.current = setTimeout(() => {
          const d = dragRef.current;
          if (!d || d.kind !== 'pan' || d.moved) return;
          st.select(id);
          if (isRoot || readOnly) {
            setDrag(null);
            onContextMenu({ x: e.clientX, y: e.clientY, topicId: id, worldX: w.x, worldY: w.y });
            return;
          }
          // «взяли» тему: можно тянуть; если отпустить — откроется меню
          hapticSelect();
          setDrag({ kind: 'topic', id, sx: d.sx, sy: d.sy, wx: w.x, wy: w.y, offX: w.x - n.x, offY: w.y - n.y, active: false, floating, armed: true, cx: e.clientX, cy: e.clientY });
        }, 420);
      }
      return;
    }
    if (relEl) {
      st.selectRel(relEl.getAttribute('data-rel'));
      return;
    }
    // подпись границы и итог — часть своей темы: касание выбирает её и открывает свойства
    const groupOf = target.closest('[data-group]')?.getAttribute('data-group');
    if (groupOf && !relMode && !readOnly) {
      if (editingId) st.setEditing(null);
      setDrag({ kind: 'pan', sx: e.clientX, sy: e.clientY, vx: viewRef.current.x, vy: viewRef.current.y, moved: false, onTopic: true, pick: groupOf });
      return;
    }
    // фон
    if (relMode) return;
    const now = Date.now();
    if (lastTap.current.id === '__bg' && now - lastTap.current.t < 350) {
      lastTap.current = { id: '', t: 0 };
      if (e.pointerType !== 'mouse') {
        // двойной тап по пустому месту: приблизить, а если уже крупно — показать всю карту
        const r = rect();
        if (viewRef.current.k < 0.95) zoomAt(Math.min(2.5, 1.6), e.clientX - r.left, e.clientY - r.top, true);
        else fit();
        return;
      }
      if (!readOnly) {
        const w = toWorld(e.clientX, e.clientY);
        st.addFloating(w.x, w.y);
      }
      return;
    }
    lastTap.current = { id: '__bg', t: now };
    if (e.shiftKey && !readOnly) {
      const w = toWorld(e.clientX, e.clientY);
      setDrag({ kind: 'select', sx: w.x, sy: w.y, x: w.x, y: w.y });
      return;
    }
    if (editingId) st.setEditing(null);
    setDrag({ kind: 'pan', sx: e.clientX, sy: e.clientY, vx: viewRef.current.x, vy: viewRef.current.y, moved: false });
    if (e.pointerType === 'touch') {
      clearLongPress();
      longPress.current = setTimeout(() => {
        const d = dragRef.current;
        if (d?.kind === 'pan' && !d.moved) {
          setDrag(null);
          const w = toWorld(e.clientX, e.clientY);
          onContextMenu({ x: e.clientX, y: e.clientY, topicId: null, worldX: w.x, worldY: w.y });
        }
      }, 560);
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const d = dragRef.current;
    if (!d) {
      if (e.pointerType === 'mouse') {
        const el = (e.target as Element).closest('[data-topic]');
        const id = el?.getAttribute('data-topic') ?? null;
        if (id !== hover) setHover(id);
      }
      return;
    }
    if (d.kind === 'pinch') {
      if (pointers.current.size < 2) return;
      const [a, b] = [...pointers.current.values()];
      const r = rect();
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const k = Math.max(0.08, Math.min(4, (d.k0 * dist) / d.d0));
      const cx = (a.x + b.x) / 2 - r.left;
      const cy = (a.y + b.y) / 2 - r.top;
      const wx = (d.cx - d.vx) / d.k0;
      const wy = (d.cy - d.vy) / d.k0;
      applyView({ k, x: cx - wx * k, y: cy - wy * k });
      flashZoom();
      return;
    }
    if (d.kind === 'pan') {
      const dx = e.clientX - d.sx;
      const dy = e.clientY - d.sy;
      if (!d.moved && Math.hypot(dx, dy) > 4) {
        d.moved = true;
        clearLongPress();
      }
      if (d.moved) {
        applyView({ ...viewRef.current, x: d.vx + dx, y: d.vy + dy });
        const now = performance.now();
        samples.current.push({ x: e.clientX, y: e.clientY, t: now });
        while (samples.current.length > 2 && now - samples.current[0].t > 100) samples.current.shift();
      }
      return;
    }
    if (d.kind === 'select') {
      const w = toWorld(e.clientX, e.clientY);
      setDrag({ ...d, x: w.x, y: w.y });
      return;
    }
    if (d.kind === 'topic') {
      const dist = Math.hypot(e.clientX - d.sx, e.clientY - d.sy);
      if (!d.active && dist > (d.armed ? 4 : 6)) {
        d.active = true;
        clearLongPress();
        // ветвь, которую несём: внутрь неё бросить нельзя
        const ex = new Set<ID>();
        const rec = (t: Topic) => {
          ex.add(t.id);
          t.children.forEach(rec);
        };
        const dn = lay.nodes.get(d.id);
        if (dn) rec(dn.topic);
        dragExclude.current = ex;
        base.current = dn ? dragBase(sheet, dn, lay) : null;
        useDoc.getState().setEditing(null);
        setDrag({ ...d });
      }
      if (d.active) {
        const w = toWorld(e.clientX, e.clientY);
        setDragWorld(w);
        const t = hitTopic(w.x, w.y, dragExclude.current);
        setDropTarget(t ? { id: t.id, zone: zoneFor(t, w.x, w.y) } : null);
        const dn = lay.nodes.get(d.id);
        if (t || !dn || !base.current) {
          if (ghostRef.current || ghostAt.current) clearGhost();
        } else showGhost(d.id, w.x - d.offX + dn.w / 2, w.y - d.offY + dn.h / 2);
        // автопрокрутка у краёв
        const r = rect();
        const m = 30;
        const v = viewRef.current;
        let dx = 0, dy = 0;
        if (e.clientX - r.left < m) dx = 8;
        else if (r.right - e.clientX < m) dx = -8;
        if (e.clientY - r.top < m) dy = 8;
        else if (r.bottom - e.clientY < m) dy = -8;
        if (dx || dy) applyView({ ...v, x: v.x + dx, y: v.y + dy });
      }
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (e.pointerType !== 'mouse') lastTouchUp.current = performance.now();
    clearLongPress();
    if (pendingAdd.current) {
      const { id, side } = pendingAdd.current;
      pendingAdd.current = null;
      primeKeyboard();
      useDoc.getState().addChild(id, undefined, side);
      haptic();
      return;
    }
    const d = dragRef.current;
    if (!d) return;
    if (d.kind === 'pinch') {
      if (pointers.current.size === 1) {
        const [p] = [...pointers.current.values()];
        // замеры скорости — заново от оставшегося пальца, иначе после щипка карта «улетала» по инерции
        samples.current = [{ x: p.x, y: p.y, t: performance.now() }];
        setDrag({ kind: 'pan', sx: p.x, sy: p.y, vx: viewRef.current.x, vy: viewRef.current.y, moved: true });
      } else setDrag(null);
      return;
    }
    if (pointers.current.size > 0) return;
    const st = useDoc.getState();
    if (d.kind === 'pan' && d.moved && e.pointerType !== 'mouse') {
      // инерция: карта плавно докатывается после свайпа
      const sm = samples.current;
      const a = sm[0];
      const b = sm[sm.length - 1];
      const dt = b && a ? b.t - a.t : 0;
      if (dt > 0 && performance.now() - b.t < 80) {
        let vx = (b.x - a.x) / dt;
        let vy = (b.y - a.y) / dt;
        if (Math.hypot(vx, vy) > 0.25) {
          let last = performance.now();
          const step = () => {
            const now = performance.now();
            const ms = Math.min(32, now - last);
            last = now;
            const v = viewRef.current;
            applyView({ ...v, x: v.x + vx * ms, y: v.y + vy * ms });
            const f = Math.pow(0.94, ms / 16);
            vx *= f;
            vy *= f;
            inertia.current = Math.hypot(vx, vy) > 0.02 ? requestAnimationFrame(step) : 0;
          };
          inertia.current = requestAnimationFrame(step);
        }
      }
    }
    if (d.kind === 'pan') {
      if (!d.moved && !d.onTopic) {
        st.select(null);
        st.selectRel(null);
      } else if (!d.moved && d.pick) {
        st.select(d.pick);
        onOpenNote(d.pick);
      } else if (!d.moved && d.touch && d.topicId) {
        if (d.wasSelected && !readOnly) {
          // тап по уже выбранной теме — редактирование (как в Xmind на телефоне)
          primeKeyboard();
          st.setEditing(d.topicId);
          lastTap.current = { id: '', t: 0 };
        } else st.select(d.topicId);
      }
    } else if (d.kind === 'select') {
      const x0 = Math.min(d.sx, d.x), x1 = Math.max(d.sx, d.x), y0 = Math.min(d.sy, d.y), y1 = Math.max(d.sy, d.y);
      const ids = lay.order.filter((n) => n.x < x1 && n.x + n.w > x0 && n.y < y1 && n.y + n.h > y0).map((n) => n.id);
      st.select(ids);
    } else if (d.kind === 'topic' && d.armed && !d.active) {
      onContextMenu({ x: d.cx ?? e.clientX, y: d.cy ?? e.clientY, topicId: d.id, worldX: d.wx, worldY: d.wy });
    } else if (d.kind === 'topic' && d.active) {
      const w = toWorld(e.clientX, e.clientY);
      const dt = dropRef.current;
      if (dt) {
        const tn = lay.nodes.get(dt.id)!;
        if (dt.zone === 'child') st.move(d.id, dt.id, tn.topic.children.length);
        else if (tn.parentId) {
          // рядом с основной темой карты — встать на её сторону
          const side = tn.parentId === sheet.root.id && sheet.structure === 'map' ? mapSides(sheet.root).get(tn.id) : undefined;
          st.move(d.id, tn.parentId, tn.index + (dt.zone === 'after' ? 1 : 0), side);
        }
      } else {
        const n = lay.nodes.get(d.id)!;
        const nx = w.x - d.offX + n.w / 2;
        const ny = w.y - d.offY + n.h / 2;
        const plan = planFor(d.id, nx, ny);
        // плавающая хранит центр корня
        if (d.floating) st.moveFloating(d.id, nx, ny);
        // ветка остаётся у родителя и встаёт туда, где был призрак
        else if (plan) st.place(d.id, plan);
        else if (!useDoc.getState().focusId) st.detach(d.id, nx, ny);
        // в фокусе на ветке плавающих тем нет: оторванная тема пропала бы из вида — остаётся на месте
      }
      st.select(d.id);
    }
    setDrag(null);
    setDropTarget(null);
    setDragWorld(null);
    dragExclude.current = null;
    base.current = null;
    clearGhost();
  };

  const onContext = (e: React.MouseEvent) => {
    e.preventDefault();
    // на сенсорных экранах меню открывает наш обработчик долгого нажатия
    if (lastPointerType.current !== 'mouse') return;
    const el = (e.target as Element).closest('[data-topic]');
    const id = el?.getAttribute('data-topic') ?? null;
    if (id && !useDoc.getState().selection.includes(id)) useDoc.getState().select(id);
    const w = toWorld(e.clientX, e.clientY);
    onContextMenu({ x: e.clientX, y: e.clientY, topicId: id, worldX: w.x, worldY: w.y });
  };

  const onDoubleClick = (e: React.MouseEvent) => {
    // мышь: двойной клик обработан в pointerdown; это для надёжности на десктопе
    const el = (e.target as Element).closest('[data-topic]');
    if (el && !readOnly) useDoc.getState().setEditing(el.getAttribute('data-topic'));
  };

  const theme = lay.theme;
  const bg = sheet.background ?? theme.background;
  const selSet = useMemo(() => new Set(selection), [selection]);
  const dimSet = useMemo(() => {
    if (!pitchFocus) return null;
    const keep = new Set<ID>();
    const n = lay.nodes.get(pitchFocus);
    if (!n) return null;
    // предки
    let p: LNode | undefined = n;
    while (p) {
      keep.add(p.id);
      p = p.parentId ? lay.nodes.get(p.parentId) : undefined;
    }
    const rec = (id: ID) => {
      keep.add(id);
      lay.nodes.get(id)?.topic.children.forEach((c) => rec(c.id));
    };
    rec(pitchFocus);
    return keep;
  }, [pitchFocus, lay]);

  const draggingId = drag?.kind === 'topic' && drag.active ? drag.id : null;
  const dragNode = draggingId ? lay.nodes.get(draggingId) : null;
  const vertical = sheet.structure === 'org' || sheet.structure === 'tree';
  const v = viewRef.current;
  // большая карта: рисуем только видимое с запасом (до первого измерения холста — ничего)
  let cull: Box | null = null;
  if (lay.order.length > CULL_FROM && !drawAll) {
    const { w, h } = sizeRef.current;
    cull = w ? (cullRef.current = nextCull(cullRef.current, viewBox(v, w, h), animating)) : NOWHERE;
  }
  const touchUI = isTouchUI();
  const selNode = selection.length === 1 ? lay.nodes.get(selection[0]) : undefined;
  const moving = !!drag && (drag.kind === 'pinch' || (drag.kind === 'pan' && drag.moved) || (drag.kind === 'topic' && drag.active));
  const showAdd = !readOnly && !relMode && !!selNode && !editingId && !(drag?.kind === 'topic' && drag.active);

  return (
    <div
      ref={wrapRef}
      className="map-canvas"
      style={{ background: bg, cursor: relMode ? 'crosshair' : drag?.kind === 'pan' && drag.moved ? 'grabbing' : 'default' }}
      onPointerDown={onPointerDown}
      // запоздалый «клик мышью» после касания уводил фокус из только что открытого поля темы
      onMouseDown={(e) => {
        if (performance.now() - lastTouchUp.current < 800) e.preventDefault();
      }}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onContextMenu={onContext}
      onDoubleClick={onDoubleClick}
    >
      <svg ref={svgRef} width="100%" height="100%" style={{ display: 'block', touchAction: 'none', userSelect: 'none' }}>
        <g ref={gRef} data-export-root transform={viewTransform(v)} fontFamily={FONT_FAMILY}>
          <Backdrop lay={lay} boundaries={sheet.boundaries} dim={!!dimSet} />
          <Edges lay={lay} cull={cull} dimSet={dimSet} draggingId={draggingId} />
          <Summaries lay={lay} list={sheet.summaries} vertical={vertical} />
          <Nodes lay={lay} cull={cull} selSet={selSet} editingId={editingId} dimSet={dimSet} draggingId={draggingId} dropTarget={dropTarget} searchHits={searchHits} />
          <Toggles order={lay.order} cull={cull} k={Math.round(v.k * 40) / 40} hover={hover} selSet={selSet} readOnly={!!readOnly} />
          {showAdd && !touchUI && (
            <AddHandle k={v.k} n={selNode} structure={selNode.level === 'floating' || lay.nodes.get(selNode.rootId)?.level === 'floating' ? 'logic-right' : sheet.structure} />
          )}
          <Relations lay={lay} rels={sheet.relationships} selectedRel={selectedRel} color={theme.relColor} />
          {dragNode && ghost?.lay && <DropGhost lay={ghost.lay} id={ghost.id} moved={ghost.moved} guides={ghost.guides} />}
          {dragNode && dragWorld && drag?.kind === 'topic' && (
            <g className="no-export" transform={`translate(${dragWorld.x - drag.offX - dragNode.x},${dragWorld.y - drag.offY - dragNode.y})`} opacity={0.75} pointerEvents="none">
              <NodeView n={dragNode} selected editing={false} />
            </g>
          )}
          {drag?.kind === 'select' && (
            <rect className="no-export" x={Math.min(drag.sx, drag.x)} y={Math.min(drag.sy, drag.y)} width={Math.abs(drag.x - drag.sx)} height={Math.abs(drag.y - drag.sy)} fill="rgba(0,122,255,.08)" stroke="#007aff" strokeDasharray="4 3" />
          )}
        </g>
        <defs>
          <marker id="arrow-spine" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" fill={theme.lineColor} />
          </marker>
        </defs>
      </svg>
      {dragNode && ghost?.detach && (
        <div className="drag-hint" role="status">
          {t('Отпустите — ветка отсоединится')}
        </div>
      )}
      {zoomBadge && <div className="zoom-badge">{Math.round(v.k * 100)}%</div>}
      {showAdd && touchUI && !moving && !animating && !searchHits?.size && wrapRef.current && (
        <QuickAdd
          n={selNode}
          order={lay.order}
          view={v}
          isRoot={!lay.nodes.get(selNode.id)?.parentId}
          wrap={wrapRef.current}
          onAdd={(kind) => {
            primeKeyboard();
            const st = useDoc.getState();
            if (kind === 'child') st.addChild(selNode.id);
            else st.addSibling(selNode.id);
            haptic();
          }}
        />
      )}
      {editingId && lay.nodes.get(editingId) && <InlineEditor key={editingId} n={lay.nodes.get(editingId)!} view={v} animating={animating} />}
    </div>
  );
});

// ---------- Слои карты (не перерисовываются при сдвиге и масштабе; выделение темы трогает только слой тем) ----------

const NOWHERE: Box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };

const Backdrop = memo(function Backdrop({ lay, boundaries, dim }: { lay: LayoutResult; boundaries: Sheet['boundaries']; dim: boolean }) {
  return (
    <>
      {boundaries.map((b) => (
        <BoundaryView key={b.id} lay={lay} b={b} />
      ))}
      {lay.extras.map((x, i) => (
        <path key={'x' + i} d={x.d} fill={x.filled ? x.color : 'none'} stroke={x.filled ? 'none' : x.color} strokeWidth={x.width} strokeLinecap="round" markerEnd={x.arrow ? 'url(#arrow-spine)' : undefined} opacity={dim ? 0.25 : 1} />
      ))}
    </>
  );
});

const Edge = memo(function Edge({ d, color, width, filled, opacity }: { d: string; color: string; width: number; filled: boolean; opacity: number }) {
  return (
    <path
      d={d}
      fill={filled ? color : 'none'}
      stroke={filled ? 'none' : color}
      strokeWidth={filled ? 0 : width}
      strokeLinecap="round"
      strokeLinejoin="round"
      opacity={opacity}
      className="ed-edge"
    />
  );
});

const Edges = memo(function Edges({ lay, cull, dimSet, draggingId }: { lay: LayoutResult; cull: Box | null; dimSet: Set<ID> | null; draggingId: ID | null }) {
  return (
    <>
      {lay.edges.map((ed) =>
        cull && !edgeIn(ed, lay, cull) ? null : (
          <Edge key={ed.to} d={ed.d} color={ed.color} width={ed.width} filled={!!ed.filled} opacity={dimSet && !dimSet.has(ed.to) ? 0.12 : draggingId === ed.to ? 0.3 : 1} />
        ),
      )}
    </>
  );
});

const Summaries = memo(function Summaries({ lay, list, vertical }: { lay: LayoutResult; list: Sheet['summaries']; vertical: boolean }) {
  return (
    <>
      {list.map((s) => (
        <SummaryView key={s.id} lay={lay} s={s} vertical={vertical} />
      ))}
    </>
  );
});

interface NodesProps {
  lay: LayoutResult;
  cull: Box | null;
  selSet: Set<ID>;
  editingId: ID | null;
  dimSet: Set<ID> | null;
  draggingId: ID | null;
  dropTarget: { id: ID; zone: 'child' | 'before' | 'after' } | null;
  searchHits?: Set<ID>;
}

const Nodes = memo(function Nodes({ lay, cull, selSet, editingId, dimSet, draggingId, dropTarget, searchHits }: NodesProps) {
  return (
    <>
      {lay.order.map((n) =>
        cull && !nodeIn(n, cull) ? null : (
          <NodeView
            key={n.id}
            n={n}
            selected={selSet.has(n.id)}
            editing={editingId === n.id}
            dim={dimSet ? !dimSet.has(n.id) : draggingId === n.id}
            dropHint={dropTarget?.id === n.id ? dropTarget.zone : null}
            highlight={!!searchHits?.has(n.id)}
          />
        ),
      )}
    </>
  );
});

const Toggles = memo(function Toggles({ order, cull, k, hover, selSet, readOnly }: { order: LNode[]; cull: Box | null; k: number; hover: ID | null; selSet: Set<ID>; readOnly: boolean }) {
  return (
    <>
      {order.map((n) =>
        n.toggle && (!cull || nodeIn(n, cull)) ? <Toggle key={'t' + n.id} k={k} n={n} visible={!readOnly && (hover === n.id || selSet.has(n.id))} /> : null,
      )}
    </>
  );
});

const Relations = memo(function Relations({ lay, rels, selectedRel, color }: { lay: LayoutResult; rels: Sheet['relationships']; selectedRel: ID | null; color: string }) {
  return (
    <>
      {rels.map((r) => (
        <RelationshipView key={r.id} lay={lay} r={r} selected={selectedRel === r.id} color={color} />
      ))}
    </>
  );
});

// ---------- «+» у выбранной темы на телефоне ----------

/** Плавающая стеклянная панель над выбранной темой (как контекстная панель во Freeform): подтема / тема рядом */
function QuickAdd({ n, order, view, isRoot, wrap, onAdd }: { n: LNode; order: LNode[]; view: View; isRoot: boolean; wrap: HTMLElement; onAdd(kind: 'child' | 'sibling'): void }) {
  const W = wrap.clientWidth;
  const H = wrap.clientHeight;
  const sx = n.x * view.k + view.x;
  const sy = n.y * view.k + view.y;
  const sw = n.w * view.k;
  const sh = n.h * view.k;
  const top = topChrome(wrap);
  const bottomBar = 92; // нижняя панель инструментов
  const capW = isRoot ? 132 : 232;
  const capH = 44;
  const gap = 12;
  // тема за пределами экрана — панель не нужна
  if (sx + sw < 0 || sx > W || sy + sh < top || sy > H - bottomBar) return null;
  // ветка растёт вверх — сверху кнопка свёртки, её не закрываем
  const up = !!n.grow && !!n.toggle && n.toggle.y < n.y;
  const below = sy + sh + gap;
  const x = Math.max(8, Math.min(W - capW - 8, sx + sw / 2 - capW / 2));
  /** сколько площади чужих тем закроет панель на высоте y */
  const hides = (y: number) => {
    let sum = 0;
    for (const o of order) {
      if (o === n) continue;
      const ow = Math.min(x + capW, (o.x + o.w) * view.k + view.x) - Math.max(x, o.x * view.k + view.x);
      const oh = Math.min(y + capH, (o.y + o.h) * view.k + view.y) - Math.max(y, o.y * view.k + view.y);
      if (ow > 0 && oh > 0) sum += ow * oh;
    }
    return sum;
  };
  let y = sy - gap - capH;
  if (up) y = below + capH <= H - bottomBar ? below : y - 24;
  // сверху соседняя тема, а снизу свободно — встаём снизу
  else if (y < top || (below + capH <= H - bottomBar && hides(below) < hides(y))) y = below;
  if (y + capH > H - bottomBar || (up && y < top)) return null;
  return (
    <div
      className="quick-add glass"
      style={{ left: x, top: y, width: capW }}
      onPointerDown={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.stopPropagation()}
    >
      <button onClick={() => onAdd('child')} aria-label={t('Добавить подтему')}>
        <ArrowElbowDownRight weight="bold" />
        <span>{t('Подтема')}</span>
      </button>
      {!isRoot && (
        <>
          <span className="quick-add-sep" />
          <button onClick={() => onAdd('sibling')} aria-label={t('Добавить тему рядом')}>
            <Plus weight="bold" />
            <span>{t('Рядом')}</span>
          </button>
        </>
      )}
    </div>
  );
}

// ---------- Редактор текста поверх темы ----------

function InlineEditor({ n, view, animating }: { n: LNode; view: View; animating?: boolean }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const initial = useRef(useDoc.getState().pendingText ?? n.topic.text);
  /** текст темы до начала ввода */
  const startText = useRef(n.topic.text);
  const [text, setText] = useState(initial.current);
  const done = useRef(false);
  /** в этом поле хоть что-то набрали */
  const touched = useRef(initial.current !== n.topic.text);
  const textRef = useRef(text);
  textRef.current = text;

  // iOS Safari не присылает blur, когда поле удаляется из DOM, — сохраняем при размонтировании
  useEffect(
    () => () => {
      // ввод отменили «Отменить» — набранное не возвращать (отметку снимаем в любом случае, чтобы она не «залипла»)
      const dropped = takeDroppedEdit(n.id);
      // текст не меняли — не трогаем (иначе «Отменить» во время ввода тут же возвращал бы отменённое)
      if (dropped || done.current) return;
      if (textRef.current === startText.current) {
        // касание мимо закрыло нетронутую тему, созданную цепочкой, — она лишняя
        if (!touched.current && useDoc.getState().editingId !== n.id) useDoc.getState().dropChained(n.id);
        return;
      }
      const st = useDoc.getState();
      // тема могла остаться на другом листе (переключили лист, не закрыв поле)
      const has = st.doc?.sheets.some((sh) => {
        const cur = findInSheet(sh, n.id)?.topic;
        return !!cur && cur.text !== textRef.current;
      });
      if (has)
        st.mutateDoc((d) => {
          for (const sh of d.sheets) {
            if (findInSheet(sh, n.id)) return writeText(d, sh, n.id, textRef.current);
          }
        });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  // приложение свернули посреди ввода (iPhone может выгрузить его в фоне) — записать текст, не закрывая поле
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState !== 'hidden' || done.current) return;
      const st = useDoc.getState();
      const sh = st.sheet();
      const cur = sh ? findInSheet(sh, n.id)?.topic : null;
      if (!cur || cur.text === textRef.current) return;
      st.setText(n.id, textRef.current);
      void flushSave();
    };
    document.addEventListener('visibilitychange', onHide);
    return () => document.removeEventListener('visibilitychange', onHide);
  }, [n.id]);

  useEffect(() => {
    const el = ref.current!;
    // без прокрутки страницы: iOS иначе сдвигает всё окно к полю ввода
    el.focus({ preventScroll: true });
    if (useDoc.getState().pendingText != null) {
      el.setSelectionRange(el.value.length, el.value.length);
      useDoc.setState({ pendingText: null });
    } else el.select();
  }, []);

  const commit = (after?: 'child' | 'sibling') => {
    if (done.current) return;
    done.current = true;
    if (after) primeKeyboard(); // клавиатура не закрывается между темами
    const st = useDoc.getState();
    // последний Enter создал ещё одну тему, а писать в ней нечего
    if (!after && !touched.current && st.dropChained(n.id)) return;
    if (text !== n.topic.text) st.setText(n.id, text);
    st.setEditing(null);
    if (after) st.chain(n.id, after);
  };
  /** На уровень выше, не прерывая ввод */
  const canRaise = n.depth > 1 && n.parentId !== useDoc.getState().focusId;
  const raise = () => {
    if (!canRaise) return;
    const st = useDoc.getState();
    if (text !== n.topic.text) st.setText(n.id, text);
    startText.current = text;
    touched.current = true;
    st.outdent(n.id);
  };

  const s = n.style;
  const k = view.k;
  const fs = s.fontSize * k;
  const minW = Math.max(n.w * k, 80);
  return (
    <>
    {isTouchUI() && <EditAccessory isRoot={!n.parentId} onAction={commit} onRaise={canRaise ? raise : undefined} />}
    <textarea
      ref={ref}
      className="inline-editor"
      value={text}
      onChange={(e) => {
        touched.current = true;
        setText(e.target.value);
      }}
      onBlur={() => commit()}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
          e.preventDefault();
          commit('sibling');
        } else if (e.key === 'Tab') {
          e.preventDefault();
          if (e.shiftKey) raise();
          else commit('child');
        } else if (e.key === 'Escape') {
          e.preventDefault();
          commit();
        }
      }}
      rows={Math.max(1, text.split('\n').length)}
      style={{
        left: n.x * k + view.x,
        top: n.y * k + view.y,
        minWidth: minW,
        minHeight: n.h * k,
        fontSize: fs,
        fontWeight: s.bold ? 700 : 400,
        fontStyle: s.italic ? 'italic' : undefined,
        color: s.textColor === '#ffffff' && (s.fill === 'transparent' || s.fill === 'none') ? '#111' : s.textColor,
        background: s.fill === 'transparent' || s.fill === 'none' ? 'var(--surface)' : s.fill,
        padding: `${(n.h * k - fs * 1.32 * Math.max(1, text.split('\n').length)) / 2}px ${10 * k}px`,
        lineHeight: 1.32,
        borderRadius: Math.min(10, (n.h * k) / 2.6),
        // карта доезжает до места плавно — поле ввода едет вместе с ней
        transition: animating ? 'left .4s cubic-bezier(.2,.8,.2,1), top .4s cubic-bezier(.2,.8,.2,1), font-size .4s cubic-bezier(.2,.8,.2,1), min-width .4s, min-height .4s, padding .4s' : undefined,
      }}
      spellCheck
      placeholder={t('Введите текст')}
    />
    </>
  );
}

/**
 * Панель над клавиатурой (как accessory view в iOS): на экранной клавиатуре нет Tab,
 * поэтому подтему/тему рядом/«Готово» — отсюда. Касание не забирает фокус у поля.
 */
function EditAccessory({ isRoot, onAction, onRaise }: { isRoot: boolean; onAction(after?: 'child' | 'sibling'): void; onRaise?(): void }) {
  const { inset } = useKeyboardInset();
  const keep = (e: React.PointerEvent | React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };
  const act = (after?: 'child' | 'sibling') => {
    if (after) haptic();
    onAction(after);
  };
  return createPortal(
    <div
      className={`edit-accessory glass${inset > 0 ? ' kb' : ''}`}
      style={{ bottom: inset > 0 ? inset + 8 : undefined }}
      onPointerDown={keep}
      onMouseDown={keep}
    >
      <button onClick={() => act('child')}>
        <ArrowElbowDownRight weight="bold" />
        {t('Подтема')}
      </button>
      {!isRoot && (
        <button onClick={() => act('sibling')}>
          <Plus weight="bold" />
          {t('Рядом')}
        </button>
      )}
      {onRaise && (
        <button
          className="only-icon"
          onClick={() => {
            haptic();
            onRaise();
          }}
          title={t('На уровень выше')}
          aria-label={t('На уровень выше')}
        >
          <ArrowElbowLeftUp weight="bold" />
        </button>
      )}
      <span className="grow" />
      <button className="done" onClick={() => act()}>
        <Check weight="bold" />
        {t('Готово')}
      </button>
    </div>,
    document.body,
  );
}

export function topicBoundsForPitch(lay: LayoutResult, id: ID) {
  return subtreeBounds(lay, id);
}
