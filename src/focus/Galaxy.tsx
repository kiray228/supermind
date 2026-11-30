/** Вкладка «Галактика»: планеты за период на орбитах, итоги и коллекция типов. Всё вычисляется из сессий фокуса */
import { useEffect, useMemo, useRef, useState } from 'react';
import { CaretLeft, CaretRight, Clock, LockSimple, Meteor, Planet, Play, Trophy, X } from '@phosphor-icons/react';
import { durationLabel, type TasksData } from '../tasks/model';
import { addDaysYmd, fromYmd, todayYmd, toYmd } from '../utils/mapTasks';
import { LOCALE, t, tn } from '../i18n/index';
import { fmtDate } from '../i18n/dates';
import { PlanetCanvas, PlanetThumb } from './PlanetCanvas';
import { buildGalaxy, galaxyLayout, galaxyStats, hash2, hoursLeft, periodRange, planetName, planetTraits, PLANETS, planetType, rng, totalMinutes, type GalaxyItem, type Period, type PlanetId } from './planets';
import { asteroidSprite, forgetSprites, paintStars, planetSprite, reducedMotion, shadowSprite, SPRITE_PAD } from './render';
import { setFocusTab } from './tab';
import './galaxy.css';

const PERIODS: { v: Period; label: string }[] = [
  { v: 'day', label: t('День') },
  { v: 'week', label: t('Неделя') },
  { v: 'month', label: t('Месяц') },
  { v: 'year', label: t('Год') },
  { v: 'all', label: t('Всё') },
];
const PERIOD_KEY = 'sm-galaxy-period';
const PAGE = 36;
/** Спрайтами рисуются последние столько планет, остальные — звёздочками */
const MAX_SPRITES = 700;
const MAX_ROCKS = 40;

function readPeriod(): Period {
  try {
    return PERIODS.find((x) => x.v === localStorage.getItem(PERIOD_KEY))?.v ?? 'month';
  } catch {
    return 'month';
  }
}

const fmt = (ymd: string, o: Intl.DateTimeFormatOptions) => fmtDate(fromYmd(ymd), o);

function periodLabel(kind: Period, from: string, to: string, today: string): string {
  if (kind === 'all') return t('Всё время');
  if (kind === 'year') return from.slice(0, 4);
  if (kind === 'month') return fmt(from, { month: 'long', year: 'numeric' });
  const year = to.slice(0, 4) === today.slice(0, 4) ? {} : ({ year: 'numeric' } as const);
  if (kind === 'week') return `${fmt(from, { day: 'numeric', month: 'short' })} – ${fmt(to, { day: 'numeric', month: 'short', ...year })}`;
  if (from === today) return t('Сегодня');
  if (from === addDaysYmd(today, -1)) return t('Вчера');
  return fmt(from, { day: 'numeric', month: 'long', ...year });
}

export default function Galaxy({ data }: { data: TasksData }) {
  const today = todayYmd();
  const [period, setPeriodState] = useState<Period>(readPeriod);
  const [back, setBack] = useState(0);
  const [limit, setLimit] = useState(PAGE);
  const [open, setOpen] = useState<GalaxyItem | null>(null);

  const galaxy = useMemo(() => buildGalaxy(data.focus), [data.focus]);
  const { from, to } = periodRange(period, back, today);
  const view = useMemo(() => {
    const within = (x: { start: number }) => {
      const d = toYmd(new Date(x.start));
      return d >= from && d <= to;
    };
    return { planets: galaxy.planets.filter(within), broken: galaxy.broken.filter(within), stats: galaxyStats(data.focus, from, to) };
  }, [galaxy, data.focus, from, to]);
  const first = useMemo(() => {
    const start = Math.min(...[galaxy.planets[0], galaxy.broken[0]].map((x) => x?.start ?? Infinity));
    return Number.isFinite(start) ? toYmd(new Date(start)) : today;
  }, [galaxy, today]);

  const setPeriod = (v: Period) => {
    setPeriodState(v);
    setBack(0);
    setLimit(PAGE);
    try {
      localStorage.setItem(PERIOD_KEY, v);
    } catch {
      /* без сохранения */
    }
  };
  const move = (d: number) => {
    setBack((b) => Math.max(0, b + d));
    setLimit(PAGE);
  };
  const { planets, broken, stats } = view;
  const taskTitle = (id?: string) => (id ? data.tasks.find((x) => x.id === id)?.title || '' : '');

  return (
    <div className="gx">
      <div className="segmented gx-periods" role="group" aria-label={t('Период')}>
        {PERIODS.map((p) => (
          <button key={p.v} className={period === p.v ? 'active' : ''} aria-pressed={period === p.v} onClick={() => setPeriod(p.v)}>
            {p.label}
          </button>
        ))}
      </div>

      <div className="gx-scene">
        <Scene planets={planets} brokenStarts={broken} onPick={setOpen} />
        <div className="gx-nav">
          {period !== 'all' && (
            <button onClick={() => move(1)} disabled={from <= first} aria-label={t('Предыдущий период')}>
              <CaretLeft size={18} weight="bold" />
            </button>
          )}
          <b aria-live="polite">{periodLabel(period, from, to, today)}</b>
          {period !== 'all' && (
            <button onClick={() => move(-1)} disabled={back === 0} aria-label={t('Следующий период')}>
              <CaretRight size={18} weight="bold" />
            </button>
          )}
        </div>
        {!planets.length && (
          <div className="gx-empty">
            <b>{galaxy.planets.length ? t('В этом периоде планет ещё нет') : t('Здесь родится ваша галактика')}</b>
            <span>{t('Каждая сессия фокуса от 10 минут становится новой планетой.')}</span>
            <button onClick={() => setFocusTab('pomo')}>
              <Play size={15} weight="fill" /> {t('К таймеру')}
            </button>
          </div>
        )}
      </div>

      <div className="card gx-stats">
        <Stat icon={<Planet size={16} weight="fill" />} value={stats.planets} label={tn(stats.planets, 'планета', 'планеты', 'планет')} />
        <Stat icon={<Clock size={16} weight="fill" />} value={durationLabel(stats.minutes)} label={t('фокуса')} />
        <Stat icon={<Meteor size={16} weight="fill" />} value={stats.broken} label={t('рассыпалось')} />
        <Stat
          icon={<Trophy size={16} weight="fill" />}
          value={stats.bestDay ? durationLabel(stats.bestDay.minutes) : '—'}
          label={stats.bestDay ? t('лучший день, {date}', { date: fmt(stats.bestDay.day, { day: 'numeric', month: 'short' }) }) : t('лучший день')}
        />
      </div>

      {planets.length > 0 && (
        <section className="card gx-panel">
          <h3>{t('Планеты')}</h3>
          <div className="gx-list">
            {planets
              .slice(-limit)
              .reverse()
              .map((p) => (
                <button key={p.id} onClick={() => setOpen(p)} aria-label={`${planetName(p)}, ${durationLabel(p.minutes)}, ${fmt(toYmd(new Date(p.start)), { day: 'numeric', month: 'long' })}`}>
                  <PlanetThumb type={p.type} seed={p.start} minutes={p.minutes} size={56} />
                  <span>{durationLabel(p.minutes)}</span>
                </button>
              ))}
          </div>
          {planets.length > limit && (
            <button className="btn gx-more" onClick={() => setLimit((n) => n + PAGE * 2)}>
              {t('Показать ещё')}
            </button>
          )}
        </section>
      )}

      <Collection galaxy={galaxy.planets} minutes={totalMinutes(data.focus)} />

      {open && <PlanetCard item={open} task={taskTitle(open.taskId)} onClose={() => setOpen(null)} />}
    </div>
  );
}

function Stat({ icon, value, label }: { icon: React.ReactNode; value: React.ReactNode; label: string }) {
  return (
    <div className="gx-stat">
      <b>{value}</b>
      <span>
        {icon}
        {label}
      </span>
    </div>
  );
}

// ---------- Коллекция типов ----------

function Collection({ galaxy, minutes }: { galaxy: GalaxyItem[]; minutes: number }) {
  const found = useMemo(() => {
    const m = new Map<PlanetId, number>();
    for (const p of galaxy) m.set(p.type, (m.get(p.type) ?? 0) + 1);
    return m;
  }, [galaxy]);
  const openN = PLANETS.filter((p) => minutes >= p.hours * 60).length;
  const next = PLANETS.find((p) => minutes < p.hours * 60);
  const prev = next ? Math.max(...PLANETS.filter((p) => p.hours < next.hours).map((p) => p.hours)) * 60 : 0;
  return (
    <section className="card gx-panel">
      <div className="gx-panel-head">
        <h3>{t('Коллекция планет')}</h3>
        <span>{t('{n} из {total}', { n: openN, total: PLANETS.length })}</span>
      </div>
      {next && (
        <div className="gx-next">
          <span>{t('До типа «{name}»: ещё {time}', { name: next.name, time: durationLabel(next.hours * 60 - minutes) })}</span>
          <div className="gx-track">
            <i style={{ transform: `scaleX(${(minutes - prev) / (next.hours * 60 - prev)})` }} />
          </div>
        </div>
      )}
      <div className="gx-types">
        {PLANETS.map((p) => {
          const locked = minutes < p.hours * 60;
          const n = found.get(p.id) ?? 0;
          return (
            <div key={p.id} className={'gx-type' + (locked ? ' locked' : '')}>
              <PlanetThumb type={p.id} seed={7} minutes={60} size={76} />
              <b>{p.name}</b>
              <span>
                {locked ? (
                  <>
                    <LockSimple size={12} weight="fill" /> {t('ещё {n} ч', { n: hoursLeft(p, minutes) })}
                  </>
                ) : n ? (
                  `× ${n}`
                ) : (
                  p.about
                )}
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

// ---------- Карточка планеты ----------

function PlanetCard({ item, task, onClose }: { item: GalaxyItem; task: string; onClose: () => void }) {
  const type = planetType(item.type)!;
  const at = new Date(item.start);
  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal gx-card" aria-label={planetName(item)} onKeyDown={(e) => e.key === 'Escape' && onClose()}>
        <div className="gx-card-sky">
          <PlanetCanvas type={item.type} seed={item.start} minutes={item.minutes} size={Math.min(300, window.innerWidth - 60)} />
          <button className="icon-btn" onClick={onClose} aria-label={t('Закрыть')}>
            <X />
          </button>
        </div>
        <h2>{planetName(item)}</h2>
        <p className="muted small">{type.about}</p>
        <dl>
          <dt>{t('Дата')}</dt>
          <dd>
            {fmtDate(at, { day: 'numeric', month: 'long', year: 'numeric' })}, {at.toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit' })}
          </dd>
          <dt>{t('Фокус')}</dt>
          <dd>{durationLabel(item.minutes)}</dd>
          {task && (
            <>
              <dt>{t('Задача')}</dt>
              <dd>{task}</dd>
            </>
          )}
        </dl>
      </div>
    </div>
  );
}

// ---------- Сцена ----------

interface Spot {
  x: number;
  y: number;
  r: number;
}

function Scene({ planets, brokenStarts, onPick }: { planets: GalaxyItem[]; brokenStarts: { start: number }[]; onPick: (p: GalaxyItem) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const sky = useRef<HTMLCanvasElement>(null);
  const ref = useRef<HTMLCanvasElement>(null);
  /** где сейчас стоят планеты — для касания */
  const spots = useRef<Spot[]>([]);

  const layout = useMemo(() => galaxyLayout(planets.map((p) => p.start)), [planets]);
  const rocks = useMemo(
    () =>
      brokenStarts.slice(-MAX_ROCKS).map((b) => {
        const r = rng(hash2(b.start, 71));
        return { seed: hash2(b.start, 73), a: 1.0 + (r() - 0.5) * 0.09, angle: r() * Math.PI * 2, r: 2.6 + r() * 2.6 };
      }),
    [brokenStarts],
  );

  useEffect(() => {
    const el = box.current;
    const cv = ref.current;
    const ctx = cv?.getContext('2d');
    if (!el || !cv || !ctx || !sky.current) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const accent = getComputedStyle(sky.current).color;
    const still = reducedMotion();
    const spiral = layout.kind === 'spiral';
    const sizes = planets.map((p) => planetTraits(p.type, p.start, p.minutes).size);
    const firstSprite = Math.max(0, planets.length - MAX_SPRITES);
    const order = planets.map((_, i) => i);
    /** готовые спрайты (сбрасываются при смене размера) */
    let images: (HTMLCanvasElement | null)[] = [];
    let w = 0;
    let h = 0;
    let time = 0;
    let last = 0;
    let timer = 0;
    let raf = 0;
    let seen = true;
    let dead = false;

    const draw = () => {
      if (!w || dead) return;
      const cx = w / 2;
      const cy = h / 2 + 8;
      const rx = Math.min(w / 2 - 26, 430);
      const ry = Math.min(h / 2 - 44, rx * 0.8);
      const k = Math.min(1.7, Math.max(0.85, rx / 160));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(190, 202, 255, .16)';
      for (const a of layout.rings) {
        ctx.beginPath();
        ctx.ellipse(cx, cy, a * rx, a * ry, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      const pos = spots.current;
      for (let i = 0; i < planets.length; i++) {
        const s = layout.spots[i];
        const a = s.angle + s.speed * time;
        const depth = Math.sin(a);
        pos[i] = { x: cx + Math.cos(a) * s.a * rx, y: cy + depth * s.a * ry, r: layout.maxR * k * sizes[i] * (0.9 + depth * 0.1) };
      }
      pos.length = planets.length;
      if (!spiral) order.sort((a, b) => pos[a].y - pos[b].y);
      let star = false;
      for (const i of order) {
        const { x, y, r } = pos[i];
        if (!star && (spiral || y > cy)) {
          drawStar(ctx, cx, cy, Math.min(rx, ry) * (spiral ? 0.2 : 0.15), accent, time);
          star = true;
        }
        const p = planets[i];
        if (i < firstSprite) {
          ctx.fillStyle = planetType(p.type)!.color;
          ctx.fillRect(x - 0.8, y - 0.8, 1.6, 1.6);
          continue;
        }
        // в спирали планет сотни: хватает трёх видов каждого типа
        const px = spiral ? Math.round(layout.maxR * k * dpr) : Math.round(layout.maxR * k * sizes[i] * dpr);
        const img = (images[i] ??= planetSprite(p.type, spiral ? hash2(p.start, 5) % 3 : p.start, spiral ? 0 : p.minutes, px, true, onReady));
        if (img) {
          const side = r * SPRITE_PAD * 2;
          ctx.drawImage(img, x - side / 2, y - side / 2, side, side);
          if (!spiral) {
            // тень — с обратной от звезды стороны
            ctx.save();
            ctx.translate(x, y);
            ctx.rotate(Math.atan2(y - cy, x - cx));
            ctx.drawImage(shadowSprite(), -r * 1.02, -r * 1.02, r * 2.04, r * 2.04);
            ctx.restore();
          }
        } else {
          ctx.fillStyle = planetType(p.type)!.color;
          ctx.beginPath();
          ctx.arc(x, y, r * 0.8, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      if (!star) drawStar(ctx, cx, cy, Math.min(rx, ry) * 0.15, accent, time);
      for (const b of rocks) {
        const a = b.angle + time * 0.006;
        const r = b.r * k;
        const img = asteroidSprite(b.seed % 24, Math.round(5 * k * dpr), onReady);
        if (img) ctx.drawImage(img, cx + Math.cos(a) * b.a * rx - r, cy + Math.sin(a) * b.a * ry - r, r * 2, r * 2);
      }
    };
    let queued = false;
    function onReady() {
      // спрайты готовятся пачками — перерисовать один раз
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        draw();
      });
    }
    const loop = () => {
      const t0 = performance.now();
      if (last) time += Math.min(0.2, (t0 - last) / 1000);
      last = t0;
      draw();
      plan();
    };
    const plan = () => {
      clearTimeout(timer);
      cancelAnimationFrame(raf);
      if (!dead && !still && seen && document.visibilityState === 'visible') timer = window.setTimeout(() => (raf = requestAnimationFrame(loop)), 33);
      else last = 0;
    };
    const resize = () => {
      images = [];
      w = el.clientWidth;
      h = el.clientHeight;
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
      if (sky.current) paintStars(sky.current, w, h, 9, accent);
      draw();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    const io = new IntersectionObserver((e) => {
      seen = e[e.length - 1].isIntersecting;
      plan();
    });
    io.observe(el);
    resize();
    plan();
    document.addEventListener('visibilitychange', plan);
    return () => {
      dead = true;
      clearTimeout(timer);
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      document.removeEventListener('visibilitychange', plan);
      forgetSprites(onReady);
    };
  }, [planets, layout, rocks]);

  const pick = (e: React.MouseEvent) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    let best = -1;
    let dist = Infinity;
    spots.current.forEach((s, i) => {
      const d = Math.hypot(s.x - x, s.y - y);
      if (d < dist && d < Math.max(s.r + 8, 22)) {
        dist = d;
        best = i;
      }
    });
    if (best >= 0 && planets[best]) onPick(planets[best]);
  };

  return (
    <div ref={box} className="gx-space">
      <canvas ref={sky} className="gx-sky" aria-hidden="true" />
      {/* с клавиатуры планеты открываются из списка ниже */}
      <canvas ref={ref} className="gx-orbits" role="img" aria-label={t('Галактика: {n}', { n: `${planets.length} ${tn(planets.length, 'планета', 'планеты', 'планет')}` })} onClick={pick} />
    </div>
  );
}

function drawStar(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, accent: string, time: number) {
  const pulse = 1 + Math.sin(time * 0.7) * 0.04;
  const halo = ctx.createRadialGradient(x, y, 0, x, y, r * 3.4 * pulse);
  halo.addColorStop(0, accent);
  halo.addColorStop(1, 'transparent');
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = 0.6;
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(x, y, r * 3.4 * pulse, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;
  const core = ctx.createRadialGradient(x, y, 0, x, y, r);
  core.addColorStop(0, '#fff');
  core.addColorStop(0.45, '#fff');
  core.addColorStop(0.8, accent);
  core.addColorStop(1, 'transparent');
  ctx.fillStyle = core;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalCompositeOperation = 'source-over';
}
