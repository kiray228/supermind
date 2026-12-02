/**
 * Быстрый ввод задачи: окно (QuickAddHost) и строка ввода в списке задач (SmartInput).
 * Окно всегда в DOM (скрыто, пока закрыто): на iPhone клавиатура поднимается, только если фокус ставится
 * в уже существующее поле прямо в обработчике касания «+» (openQuickAdd → focusQuickInput).
 * Само устройство окна — quick/QuickPanel.tsx; здесь — появление, уход, затемнение и смахивание вниз.
 */
import { useLayoutEffect, useRef, useState } from 'react';
import { t } from '../../i18n/index';
import { useTasks } from '../store';
import type { QuickPreset } from '../quickResolve';
import type { TaskItem } from '../model';
import { track, type Track } from '../../ui/motion/motion';
import { backdropPress } from '../../ui/overlay/press';
import { attachDrag, releaseSheet } from '../../ui/sheet/gesture';
import { QuickPanel } from './quick/QuickPanel';
import { TaskTemplatesSheet } from './TaskTemplatesSheet';

export { SmartInput } from './quick/InlineAdd';

type V = { y: number; p: number };
const desk = () => matchMedia('(min-width: 700px)').matches;
const unit = (x: number) => String(Math.max(0, Math.min(1, x)));
/** Тень над панелью тоже уводим за край, px */
const PAST = 40;
const EMPTY: QuickPreset = {};
/** Где стоит поле закрытой панели: ниже выреза iPhone, выше любой клавиатуры, px */
const HIDDEN_TOP = 80;

export function QuickAddHost() {
  const preset = useTasks((s) => s.quickAdd);
  const open = !!preset;
  // последнее место открытия живёт, пока окно уходит
  const [place, setPlace] = useState<QuickPreset>(preset ?? EMPTY);
  if (preset && preset !== place) setPlace(preset);
  const [shown, setShown] = useState(open);
  if (open && !shown) setShown(true);
  // новое поле после ухода окна (черновик уже сохранён — панель возьмёт его сама)
  const [round, setRound] = useState(0);
  const [tpl, setTpl] = useState<Partial<TaskItem> | null>(null);

  const root = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const dim = useRef<HTMLDivElement>(null);
  const mv = useRef<Track<V> | null>(null);
  const flingV = useRef(0);
  const motion = () =>
    (mv.current ??= track<V>({ y: 0, p: 1 }, [
      {
        el: host.current!,
        css: (v) =>
          desk()
            ? { transform: v.p >= 1 ? 'none' : `translate3d(0, ${(1 - v.p) * 14}px, 0) scale(${0.97 + 0.03 * v.p})`, opacity: unit(v.p) }
            : { transform: v.y ? `translate3d(0, ${v.y}px, 0)` : 'none', opacity: '1' },
      },
      { el: dim.current!, css: (v) => ({ opacity: unit(v.p) }) },
    ]));
  const away = () => (host.current?.offsetHeight ?? 500) + PAST;

  const close = (v = 0) => {
    if (!useTasks.getState().quickAdd) return;
    flingV.current = v;
    // клавиатура уходит вместе с окном
    const a = document.activeElement as HTMLElement | null;
    if (a && root.current?.contains(a)) a.blur();
    useTasks.setState({ quickAdd: null });
  };

  // появление и уход
  useLayoutEffect(() => {
    if (!host.current || !dim.current) return;
    const tr = motion();
    if (open) {
      // открыли снова, пока окно уходило, — возвращается с того места, где его видно
      if (!tr.moving) tr.set({ y: away(), p: 0 });
      void tr.go({ y: 0, p: 1 }, 'sheet', { fade: 'in' });
      return;
    }
    if (!shown) return;
    const v = flingV.current;
    flingV.current = 0;
    void tr.go({ y: away(), p: 0 }, 'leave', { velocity: v ? { y: v } : undefined, untilCross: true, near: 24, fade: 'out' }).then((ok) => {
      if (!ok || useTasks.getState().quickAdd) return;
      setShown(false);
      setRound((n) => n + 1);
    });
    // motion и away читают только refs
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Закрытая (невидимая) панель поднята к верху экрана: фокус в её поле от касания «+» не заставит iPhone прокручивать
  // страницу к клавиатуре. Поднимаем весь слой сдвигом, а не раскладкой: место панели на странице то же, что у открытой,
  // и инструмент при открытии не примет переезд за скачок (иначе первое открытие летело от верха экрана вниз)
  useLayoutEffect(() => {
    const r = root.current;
    const h = host.current;
    if (!r || !h) return;
    if (shown) return void r.style.removeProperty('transform');
    if (mv.current && !mv.current.moving) mv.current.set({ y: 0, p: 0 });
    r.style.removeProperty('transform');
    const field = h.querySelector('textarea')?.getBoundingClientRect().top ?? h.offsetTop;
    r.style.transform = `translate3d(0, ${Math.min(0, HIDDEN_TOP - field)}px, 0)`;
  }, [shown]);

  // фон и смахивание вниз (за ручку, текст, строку шага и док; страницы поля — со своими жестами)
  useLayoutEffect(() => {
    const d = dim.current;
    const h = host.current;
    if (!d || !h) return;
    const offBack = backdropPress(d, () => close());
    const drag = attachDrag(h, {
      begin: (target) => {
        if (desk() || !useTasks.getState().quickAdd || target.closest('.kt-fa, .kt-rcp')) return null;
        const ta = target.closest('textarea');
        if (ta && ta.scrollHeight > ta.clientHeight + 1) return null;
        return { up: false, loose: !target.closest('[data-grip]') };
      },
      catching: () => !!mv.current?.moving,
      locked: () => false,
      grab: () => motion().grab().x.y,
      move: (y) => motion().set({ y, p: 1 - Math.max(0, y) / away() }),
      end: (res) => {
        const tr = motion();
        const y = tr.read().x.y;
        if (res && releaseSheet(y, res.path, res.v, h.offsetHeight) === 'close') return close(res.v);
        void tr.go({ y: 0, p: 1 }, res && Math.abs(res.v) > 500 ? 'fling' : 'sheet', { velocity: res ? { y: res.v } : undefined, maxOver: 24 });
      },
    });
    return () => {
      offBack();
      drag.detach();
    };
    // close и motion читают только refs и стор
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <>
      <div ref={root} className={'kt-qa-root' + (shown ? '' : ' is-hidden qa-hidden')} data-qa-root="" data-layer="" aria-hidden={!open}>
        <div ref={dim} className="kt-qa-dim" aria-hidden="true" />
        <div ref={host} className="kt-qa-host" role="dialog" aria-modal={open || undefined} aria-label={t('Новая задача')}>
          <QuickPanel
            key={round}
            preset={place}
            open={open}
            onClose={() => close()}
            onTemplates={(p) => {
              close();
              setTpl(p);
            }}
          />
        </div>
      </div>
      {tpl && <TaskTemplatesSheet preset={tpl} onClose={() => setTpl(null)} />}
    </>
  );
}
