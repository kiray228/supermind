/**
 * Маленькая планета в шапке «Сегодня». Неподвижная картинка: считается раз на ступеньку роста, хранится между
 * запусками, поэтому видна сразу и ничего не стоит. Сделали дело — вспышка и то, что от него выросло.
 */
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Boat, CloudSun, HouseLine, Lighthouse, Mountains, TreeEvergreen, Waves, type Icon } from '@phosphor-icons/react';
import { hasOverlay } from '../../ui/dialogs';
import { t } from '../../i18n/index';
import type { AreaId } from '../../progress/model';
import { AREAS } from '../../progress/achievements';
import { useProgress } from '../../progress/hooks';
import { useApp } from '../../store/appStore';
import { whenIdle } from '../../perf';
import { AREAS7, lookOf, STAGES, type AreaXp } from '../model';
import { planetOnToday } from '../pref';
import { seenDeeds, sleptBefore } from '../seen';
import { usePlanet, type PlanetView } from '../store';
import './planet.css';

const CACHE = 'sm-planet-icon';
const SIZE = { w: 54, h: 44 };

const GROWS: Record<AreaId, Icon> = { tasks: HouseLine, habits: TreeEvergreen, goals: Lighthouse, focus: Mountains, journal: CloudSun, finance: Boat, knowledge: Waves };

interface Icon1 {
  key: string;
  seed: number;
  src: string;
}
function cached(): Icon1 | null {
  try {
    const v = JSON.parse(localStorage.getItem(CACHE) ?? 'null') as Icon1 | null;
    return v?.src ? v : null;
  } catch {
    return null;
  }
}
/** Перерисовать значок — на каждую восьмую часть ступени */
const keyOf = (v: PlanetView) => `1:${v.seed}:${Math.floor(v.growth.s * 8)}:${Math.min(3, window.devicePixelRatio || 1)}`;

export function TodayPlanet() {
  const [on, setOn] = useState(planetOnToday);
  useEffect(() => {
    const sync = () => setOn(planetOnToday());
    window.addEventListener('sm-planet-pref', sync);
    window.addEventListener('sm-prefs-changed', sync);
    return () => {
      window.removeEventListener('sm-planet-pref', sync);
      window.removeEventListener('sm-prefs-changed', sync);
    };
  }, []);
  return on ? <Mini /> : null;
}

function Mini() {
  const go = useApp((s) => s.go);
  const p = useProgress();
  const v = usePlanet(p);
  const [pic, setPic] = useState(cached);
  const [night, setNight] = useState<string | null>(null);
  const [say, setSay] = useState('');
  const [pop, setPop] = useState<{ area: AreaId; n: number } | null>(null);
  const asleep = !!p && sleptBefore(p);

  // новая картинка, когда планета подросла
  const key = v ? keyOf(v) : '';
  const view = useRef(v);
  useEffect(() => {
    view.current = v;
  });
  const old = pic?.key;
  useEffect(() => {
    if (!key || key === old) return;
    let off = false;
    whenIdle(() => {
      if (off || !view.current) return;
      const x = view.current;
      void import('../sprite')
        .then((m) => m.planetSprite(lookOf(x.deeds, x.seed), { ...SIZE, gently: true }))
        .then((src) => {
          if (off || !src) return;
          const next = { key, seed: x.seed, src };
          setPic(next);
          try {
            localStorage.setItem(CACHE, JSON.stringify(next));
          } catch {
            /* места нет — нарисуется снова */
          }
        })
        .catch(() => {});
    }, 1500);
    return () => {
      off = true;
    };
  }, [key, old]);

  // вернулся после перерыва: спящая планета, рассвет и «С возвращением»; впервые — подсказка, что это
  const ready = !!v && !!pic && pic.key === key;
  const hello = useRef('');
  const today = p?.today ?? '';
  useEffect(() => {
    if (!ready || !view.current || hello.current === today) return;
    hello.current = today;
    const x = view.current;
    const ids: number[] = [];
    const at = (ms: number, f: () => void) => void ids.push(window.setTimeout(f, ms));
    if (asleep && !greeted.has(today)) {
      greeted.add(today);
      void import('../sprite')
        .then((m) => m.planetSprite(lookOf(x.deeds, x.seed), { ...SIZE, night: true, gently: true }))
        .then((src) => {
          if (!src) return;
          setNight(src);
          at(1400, () => {
            setNight(null);
            setSay(t('С возвращением! Планета проснулась'));
          });
          at(7000, () => setSay(''));
        })
        .catch(() => {});
    } else if (x.growth.stage >= 3 && !seenDeeds(x.seed) && !toldOnce()) {
      // «Что нового» или другое окно сверху — подождём, пока закроют
      const hint = () => {
        if (hasOverlay()) return at(1500, hint);
        tell();
        setSay(t('Это ваша планета: она выросла из ваших дел'));
        at(5800, () => setSay(''));
      };
      at(1200, hint);
    }
    return () => ids.forEach(clearTimeout);
  }, [ready, asleep, today]);

  // под подсказкой — кнопки разделов: коснулись экрана или листают — она больше не нужна
  useEffect(() => {
    if (!say) return;
    const hide = () => setSay('');
    window.addEventListener('pointerdown', hide, true);
    window.addEventListener('scroll', hide, { capture: true, passive: true });
    return () => {
      window.removeEventListener('pointerdown', hide, true);
      window.removeEventListener('scroll', hide, true);
    };
  }, [say]);

  // дело сделано
  const before = useRef<AreaXp | null>(null);
  const deeds = v?.deeds;
  useEffect(() => {
    if (!p) return;
    const xp = p.byArea;
    const was = before.current;
    before.current = xp;
    if (!was || was === xp) return;
    const area = AREAS7.reduce<AreaId | null>((best, a) => (xp[a] > was[a] && (!best || xp[a] - was[a] > xp[best] - was[best]) ? a : best), null);
    if (area) setPop((x) => ({ area, n: (x?.n ?? 0) + 1 }));
  }, [p]);
  useEffect(() => {
    if (!pop) return;
    const id = setTimeout(() => setPop(null), 1800);
    return () => clearTimeout(id);
  }, [pop]);

  if (!deeds && !pic) return <span className="pt-btn" aria-hidden="true" />;
  const Grow = pop && GROWS[pop.area];
  const label = v ? t('Ваша планета {name}: {stage}', { name: v.name, stage: STAGES[v.growth.stage].name }) : t('Ваша планета');
  return (
    <button type="button" className={`pt-btn${pop ? ' is-pop' : ''}`} onClick={() => go('progress')} aria-label={label} title={label}>
      <span className="pt-pic">
        {night ? <img key="night" src={night} alt="" /> : pic && <img key={pic.key} src={pic.src} alt="" />}
      </span>
      {pop && Grow && (
        <span className="pt-pop" key={pop.n} style={{ '--c': AREAS[pop.area].color } as CSSProperties} aria-hidden="true">
          <Grow size={18} weight="fill" />
        </span>
      )}
      {say && (
        <span className="pt-say" role="status">
          {say}
        </span>
      )}
    </button>
  );
}

/** Что уже показали за этот запуск */
const greeted = new Set<string>();

/** Подсказка «это ваша планета» — один раз на устройстве */
const TOLD = 'sm-planet-told';
function toldOnce(): boolean {
  try {
    return localStorage.getItem(TOLD) === '1';
  } catch {
    return true;
  }
}
function tell() {
  try {
    localStorage.setItem(TOLD, '1');
  } catch {
    /* не сохранится — покажем ещё раз */
  }
}
