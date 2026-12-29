/** «Прогресс» → «Обзор»: своя планета крупно. Крутится сама и пальцем, новое вырастает на глазах */
import { useEffect, useRef, useState } from 'react';
import { PencilSimple, Play, ShareFat } from '@phosphor-icons/react';
import { t } from '../../i18n/index';
import type { ProgressStats } from '../../progress/model';
import { paintStars } from '../../focus/stars';
import { motionLite } from '../../ui/motionMode';
import { askText } from '../../ui/dialogs';
import { Button } from '../../ui/kit/Button';
import { AREAS7, characterLine, NAME_MAX, nextLine, STAGES } from '../model';
import { PlanetScene } from '../scene';
import { dawnDue, dawnShown, markSeen, seenDeeds } from '../seen';
import { setPlanetName, usePlanet, type PlanetView } from '../store';
import { PlanetShare } from './PlanetShare';
import './planet.css';

/** С какой ступени показывать рост с самого начала: раньше показывать почти нечего */
const REVEAL_FROM = 3;

const reduced = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

async function rename(v: PlanetView) {
  const name = await askText(t('Имя планеты'), { value: v.named ? v.name : '', placeholder: v.name, okText: t('Сохранить') });
  if (name !== null) setPlanetName([...name.trim()].slice(0, NAME_MAX).join(''));
}

export function PlanetHero({ p }: { p: ProgressStats }) {
  const v = usePlanet(p);
  // место под планету занято сразу: экран не прыгает, пока она считается
  if (!v) return <section className="card pn-card is-empty" aria-hidden="true"><div className="pn-scene" /><div className="pn-body" /></section>;
  return <Hero key={v.seed} v={v} p={p} />;
}

function Hero({ v, p }: { v: PlanetView; p: ProgressStats }) {
  const { deeds, growth } = v;
  const box = useRef<HTMLDivElement>(null);
  const sky = useRef<HTMLCanvasElement>(null);
  const cv = useRef<HTMLCanvasElement>(null);
  const scene = useRef<PlanetScene | null>(null);
  const now = useRef(v);
  const [ready, setReady] = useState(false);
  const [caption, setCaption] = useState<{ top: string; sub?: string } | null>(null);
  const [share, setShare] = useState(false);
  const [dawn] = useState(() => dawnDue(p));
  const day = useRef(p);
  /** первый показ, рост с прошлого раза и рассвет — один раз, а не при каждой смене размера */
  const greeted = useRef(false);

  const reveal = () => {
    const x = now.current;
    scene.current?.reveal(
      x.deeds,
      x.growth.stage,
      (i) => setCaption({ top: t('Вот что вы вырастили'), sub: STAGES[i].name }),
      () => setCaption(null),
    );
  };

  useEffect(() => {
    const el = box.current;
    if (!el || !cv.current || !sky.current) return;
    let stop = () => {};
    let width = 0;
    let timer = 0;
    const build = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (!w || Math.abs(w - width) < 8) return;
      width = w;
      stop();
      setReady(false);
      const x = now.current;
      const lite = motionLite();
      const still = lite || reduced();
      paintStars(sky.current!, w, h, x.seed % 1000, null);
      const seen = greeted.current ? x.deeds : seenDeeds(x.seed);
      const first = !seen && x.growth.stage >= REVEAL_FROM;
      const fresh = !!seen && AREAS7.some((a) => seen[a] < x.deeds[a]);
      const from = fresh ? { ...x.deeds, ...Object.fromEntries(AREAS7.map((a) => [a, Math.min(seen[a], x.deeds[a])])) } : x.deeds;
      const ids: number[] = [];
      const at = (ms: number, f: () => void) => void ids.push(window.setTimeout(f, ms));
      const sleepy = dawn && !greeted.current;
      const s = new PlanetScene(
        cv.current!,
        {
          seed: x.seed,
          w,
          h,
          still,
          lite,
          day: sleepy ? 0 : 1,
          onReady: () => {
            setReady(true);
            greeted.current = true;
            markSeen(x.seed, now.current.deeds);
            if (sleepy) {
              setCaption({ top: t('С возвращением') });
              at(900, () => {
                dawnShown(day.current);
                s.wake();
              });
              at(4600, () => setCaption(null));
            }
            // показ роста: с самого начала — впервые, с прошлого раза — потом
            if (first && !still && !sleepy) at(500, reveal);
            else if (first) {
              setCaption({ top: t('Вот что вы вырастили') });
              at(4600, () => setCaption(null));
            } else at(sleepy ? 4200 : 700, () => s.setDeeds(now.current.deeds, 1100));
          },
        },
        from,
      );
      scene.current = s;
      stop = () => {
        ids.forEach(clearTimeout);
        s.destroy();
        scene.current = null;
        setCaption(null);
      };
    };
    build();
    const ro = new ResizeObserver(() => {
      clearTimeout(timer);
      timer = window.setTimeout(build, 250);
    });
    ro.observe(el);
    const skyCv = sky.current;
    return () => {
      clearTimeout(timer);
      ro.disconnect();
      stop();
      skyCv.width = skyCv.height = 0;
    };
  }, [dawn]);

  // дело сделано, пока экран открыт
  useEffect(() => {
    const same = now.current.deeds === deeds;
    now.current = v;
    if (same || !greeted.current) return;
    scene.current?.setDeeds(deeds);
    markSeen(v.seed, deeds);
  }, [v, deeds]);

  const stage = STAGES[growth.stage].name;
  return (
    <section className="card pn-card">
      <div className={`pn-scene${ready ? ' is-ready' : ''}`} ref={box} onClick={() => scene.current?.endReveal()}>
        <canvas ref={sky} className="pn-sky" aria-hidden="true" />
        <canvas ref={cv} className="pn-globe" role="img" aria-label={t('Ваша планета {name}: {stage}', { name: v.name, stage })} />
        <div className="pn-caption" role="status">
          {caption && (
            <>
              <b>{caption.top}</b>
              {caption.sub && <span key={caption.sub}>{caption.sub}</span>}
            </>
          )}
        </div>
        {!caption && growth.stage >= REVEAL_FROM && (
          <button type="button" className="pn-round" onClick={reveal} aria-label={t('Показать, как она росла')} title={t('Показать, как она росла')}>
            <Play size={17} weight="fill" />
          </button>
        )}
        {!caption && (
          <div className="pn-title">
            <button type="button" className="pn-name" onClick={() => void rename(v)} aria-label={t('Имя планеты: {name}. Изменить', { name: v.name })}>
              <span dir="auto">{v.name}</span>
              <PencilSimple size={15} weight="bold" aria-hidden="true" />
            </button>
            <span className="pn-sub">
              {stage} · {t('день {n}', { n: v.day })}
            </span>
          </div>
        )}
      </div>
      <div className="pn-body">
        <div className="pn-row">
          <div className="pn-next">
            <b>{nextLine(growth)}</b>
            <div className="pg-xpbar thin">
              <span style={{ width: `${Math.max(2, growth.pct * 100)}%` }} />
            </div>
          </div>
          <Button size="m" icon={<ShareFat size={18} weight="fill" />} label={t('Поделиться')} onClick={() => setShare(true)}>
            <span className="pn-share">{t('Поделиться')}</span>
          </Button>
        </div>
        <p className="pn-hint">{characterLine(deeds)}</p>
      </div>
      {share && <PlanetShare v={v} onClose={() => setShare(false)} />}
    </section>
  );
}
