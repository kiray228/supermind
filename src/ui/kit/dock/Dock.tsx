/**
 * Док — тёмный пульт под большим пальцем (design-final §5): кнопки показывают заданные значения
 * («Завтра», «18:00», «Выс.»), полное — в aria-label. Над активной кнопкой, пока открыта её страница, — «колокол»
 * рисок и метка с узлом (snappy, наклон по скорости ≤ 16°). Справа действие: сфера-голос, «Отправить», «Готово»
 * или кнопка с текстом; сфера ↔ стрелка меняются pop. Без action док — только кнопки (главная кнопка окна — ниже, как у траты).
 * Кнопки дока не забирают фокус у поля ввода: клавиатура не прячется от каждого касания. onPick и action.onClick
 * зовутся синхронно в касании — в них можно звать focusKeyboard (iPhone поднимает клавиатуру только так).
 */
import { useLayoutEffect, useRef, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from 'react';
import { ArrowUp, Check } from '@phosphor-icons/react';
import { motionLevel, track, type Track } from '../../motion/motion';
import { haptic, hapticSelection } from '../../haptics';
import { t } from '../../../i18n/index';
import { Orb } from '../../../voice/Orb';
import { usePress } from '../usePress';
import { BELL, TILT_SPRING, bellPath, snapToTick, tiltKick } from './bell';
import '../../../voice/button.css';
import './dock.css';
import { SX } from '../../dir';

export interface DockItem {
  id: string;
  icon: ReactNode;
  /** короткое название, ≤ 7 знаков */
  label: string;
  /** заданное значение — показать вместо названия */
  value?: string;
  /** полностью, для диктора: «Дата: завтра, 26 ноября» */
  aria: string;
  /** значение задано: подпись ярче и жирнее */
  set?: boolean;
}
export interface DockAction {
  kind: 'voice' | 'send' | 'done' | 'text';
  label: string;
  onClick(): void;
  disabled?: boolean;
  /** удержание (голос: говорить, пока держишь) */
  onHold?(): void;
}

/** Удержание, мс */
const HOLD_MS = 450;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
/** Фокус остаётся в поле ввода */
const keepFocus = (e: MouseEvent) => e.preventDefault();

function DockButton({ it, on, onPick }: { it: DockItem; on: boolean; onPick(id: string): void }) {
  // значки дока сжимаются заметнее (.9); сдвиг пальца больше 10 px — не нажатие
  const { ref: pressRef, onPointerDown, onClickCapture } = usePress<HTMLButtonElement>({ scale: 0.9 });
  return (
    <button
      ref={pressRef}
      type="button"
      data-id={it.id}
      className={'kt-dock-btn' + (it.set ? ' is-set' : '') + (on ? ' is-on' : '')}
      aria-pressed={on}
      aria-label={it.aria}
      onMouseDown={keepFocus}
      onPointerDown={onPointerDown}
      onClickCapture={onClickCapture}
      onClick={() => {
        hapticSelection();
        onPick(it.id);
      }}
    >
      <span className="kt-dock-ic">{it.icon}</span>
      <span className="kt-dock-tx">{it.value ?? it.label}</span>
    </button>
  );
}

function DockAct({ kind, label, onClick, disabled, onHold }: DockAction) {
  const press = usePress<HTMLButtonElement>({ disabled, scale: kind === 'text' ? 0.97 : 0.94 });
  const orb = useRef<HTMLSpanElement>(null);
  const go = useRef<HTMLSpanElement>(null);
  const swap = useRef<Track<{ k: number }>>(null);
  const hold = useRef<{ timer?: ReturnType<typeof setTimeout>; fired: boolean }>({ fired: false });
  const k = kind === 'voice' ? 0 : 1;

  // сфера ↔ стрелка: одна величина k ведёт обе картинки (pop)
  useLayoutEffect(() => {
    if (!orb.current || !go.current) return;
    if (!swap.current) {
      swap.current = track({ k }, [
        { el: go.current, css: (v) => ({ opacity: String(clamp(v.k, 0, 1)), transform: `scale(${0.6 + 0.4 * v.k})` }) },
        { el: orb.current, css: (v) => ({ opacity: String(clamp(1 - v.k, 0, 1)), transform: `scale(${1 - 0.4 * v.k})` }) },
      ]);
      swap.current.set({ k });
    } else void swap.current.go({ k }, 'pop');
  }, [k]);

  const stopHold = () => clearTimeout(hold.current.timer);
  const down = (e: PointerEvent<HTMLButtonElement>) => {
    press.onPointerDown(e);
    hold.current.fired = false;
    stopHold();
    if (onHold && !disabled)
      hold.current.timer = setTimeout(() => {
        hold.current.fired = true;
        haptic('select');
        onHold();
      }, HOLD_MS);
  };
  const click = () => {
    stopHold();
    if (hold.current.fired) return void (hold.current.fired = false);
    onClick();
  };
  const common = {
    ref: press.ref,
    type: 'button' as const,
    disabled,
    onMouseDown: keepFocus,
    onPointerDown: down,
    onPointerUp: stopHold,
    onPointerCancel: stopHold,
    onPointerLeave: stopHold,
    onClickCapture: press.onClickCapture,
    onClick: click,
  };

  if (kind === 'text')
    return (
      <button {...common} className="kt-dock-act is-text">
        {label}
      </button>
    );
  return (
    <button {...common} className={'kt-dock-act is-' + kind} aria-label={label}>
      <span ref={orb} className="kt-dock-orb">
        <Orb size={50} />
      </span>
      <span ref={go} className="kt-dock-go">
        {kind === 'done' ? <Check size={26} weight="bold" /> : <ArrowUp size={26} weight="bold" />}
      </span>
    </button>
  );
}

export function Dock({ items, active, onPick, action, label }: {
  items: DockItem[];
  /** открыта страница этой кнопки */
  active?: string;
  /** нажали кнопку (повторное нажатие активной — назад к клавиатуре: решает хозяин) */
  onPick(id: string): void;
  action?: DockAction;
  label?: string;
}) {
  const root = useRef<HTMLDivElement>(null);
  const bell = useRef<HTMLDivElement>(null);
  const bellIn = useRef<HTMLElement>(null);
  const ndl = useRef<HTMLDivElement>(null);
  const ndlB = useRef<HTMLElement>(null);
  const mv = useRef<{ tr: Track<{ x: number; o: number }>; rot: Track<{ r: number }> }>(null);
  const cur = useRef(active);

  const place = (instant: boolean) => {
    const m = mv.current;
    if (!m) return;
    const b = cur.current ? root.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(cur.current)}"]`) : null;
    if (!b) return instant ? m.tr.set({ o: 0 }) : void m.tr.go({ o: 0 }, 'pop');
    const x = snapToTick(b.offsetLeft + b.offsetWidth / 2);
    if (instant) return m.tr.set({ x, o: 1 });
    const was = m.tr.read().x;
    // появилась — на месте; переезжает — колокол и метка вместе, метка качается против движения
    if (was.o < 0.05) {
      m.tr.set({ x });
      void m.tr.go({ o: 1 }, 'snappy');
      return;
    }
    void m.tr.go({ x, o: 1 }, 'snappy');
    if (motionLevel() === 'full' && Math.abs(x - was.x) > 1)
      void m.rot.go({ r: 0 }, TILT_SPRING, { velocity: { r: tiltKick(x - was.x) }, maxOver: BELL.tilt });
  };

  useLayoutEffect(() => {
    const T = (x: number) => `translate3d(${x}px, 0, 0)`;
    mv.current = {
      tr: track({ x: 0, o: 0 }, [
        { el: bell.current!, css: (v) => ({ transform: T(v.x), opacity: String(clamp(v.o, 0, 1)) }) },
        { el: bellIn.current!, css: (v) => ({ transform: T(-v.x) }) },
        { el: ndl.current!, css: (v) => ({ transform: `${T(v.x)} scaleY(${clamp(v.o, 0, 1.2)})` }) },
      ]),
      rot: track({ r: 0 }, [{ el: ndlB.current!, css: (v) => ({ transform: v.r ? `rotate(${v.r}deg)` : 'none' }) }], { r: 0.1 }),
    };
    place(true);
    const ro = new ResizeObserver(() => place(true));
    ro.observe(root.current!);
    return () => ro.disconnect();
  }, []);
  useLayoutEffect(() => {
    cur.current = active;
    place(false);
    // place читает только refs; перезапуск — от смены кнопки
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  // стрелки ходят по кнопкам дока
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const all = [...(root.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])];
    const i = all.indexOf(document.activeElement as HTMLButtonElement);
    if (i < 0) return;
    e.preventDefault();
    all[(i + (e.key === (SX > 0 ? 'ArrowRight' : 'ArrowLeft') ? 1 : all.length - 1)) % all.length]?.focus();
  };

  return (
    <div ref={root} className={'kt-dock' + (!action ? ' no-act' : action.kind === 'text' ? ' has-text' : '')} role="toolbar" aria-label={label ?? t('Параметры')} onKeyDown={onKeyDown}>
      <div className="kt-dock-rail" aria-hidden="true">
        <div ref={bell} className="kt-dock-bell" style={{ clipPath: `path('${bellPath()}')` }}>
          <i ref={bellIn} />
        </div>
        <div ref={ndl} className="kt-dock-ndl">
          <b ref={ndlB} />
        </div>
      </div>
      {items.map((it) => (
        <DockButton key={it.id} it={it} on={active === it.id} onPick={onPick} />
      ))}
      {action && <DockAct {...action} />}
    </div>
  );
}
