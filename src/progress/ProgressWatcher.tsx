/**
 * Поздравления в любом разделе: новый уровень (анимация LevelUp), достижения, вехи серии (3, 7, 14… дней),
 * изредка — конфетти за выполненную задачу. Ничего не рисует; подключается в App один раз.
 */
import { useEffect } from 'react';
import { toast, useApp } from '../store/appStore';
import { useTasks } from '../tasks/store';
import { daysBetween } from '../tasks/model';
import { t, tn, nw } from '../i18n/index';
import { todayYmd } from '../utils/mapTasks';
import { celebrate, celebrateTask, celebrationsOn } from '../ui/celebrate';
import { achievementStates } from './achievements';
import { useProgress } from './hooks';
import type { ProgressStats } from './model';
import { LevelUpHost } from './LevelUp';
import { LEVELUP_MS, showLevelUp } from './levelUpState';
import { addFresh, readMilestones, readSeen, STREAK_MILESTONES, writeMilestones, writeSeen } from './seen';
import { growPlanet, usePlanet, type PlanetView } from '../planet/store';
import { lookOf, STAGES } from '../planet/model';
import { sleptBefore, takeRise } from '../planet/seen';
import { StageUpHost } from '../planet/ui/StageUp';
import { showStageUp, STAGEUP_MS } from '../planet/ui/stageUpState';

// ---------- Очередь поздравлений: не перебивать «Отменить» и друг друга ----------

interface Cheer {
  run: () => void;
  /** сколько держится до следующего поздравления, мс */
  ms: number;
}
const queue: Cheer[] = [];
let busy = false;

/** идёт рабочая фаза фокуса или открыт его полноэкранный режим (он закрыл бы анимацию уровня) — поздравления ждут */
async function focusing(): Promise<boolean> {
  if (document.querySelector('.foz-layer')) return true;
  try {
    const { useFocus } = await import('../tasks/focusTimer');
    const f = useFocus.getState();
    return f.running && f.phase === 'work';
  } catch {
    return false;
  }
}

function pump() {
  if (busy) return;
  const next = queue.shift();
  if (!next) return;
  busy = true;
  const run = async (tries: number) => {
    // открыто уведомление с кнопкой («Отменить») — подождать, пока закроется
    if (useApp.getState().toastAction && tries < 16) return void setTimeout(() => void run(tries + 1), 500);
    // фокус: не мешать, пока идёт рабочая фаза
    if (await focusing()) return void setTimeout(() => void run(tries), 2000);
    next.run();
    setTimeout(() => {
      busy = false;
      pump();
    }, next.ms);
  };
  void run(0);
}

function cheer(msg: string, big = false) {
  queue.push({
    run: () => {
      toast(msg);
      celebrate({ big });
    },
    ms: 2800,
  });
  pump();
}

/** Новый уровень — анимация (если анимации успехов выключены — обычное уведомление) */
function cheerLevel(from: number, p: ProgressStats) {
  const { level, title, pct } = p.level;
  queue.push({
    run: () => {
      if (celebrationsOn()) showLevelUp({ from, to: level, title, pct });
      else toast(t('🎉 Новый уровень {n} — «{title}»!', { n: level, title }));
    },
    ms: celebrationsOn() ? LEVELUP_MS + 300 : 2800,
  });
  pump();
}

/** На планете новая ступень — карточка с самой планетой; уровень, если вырос тогда же, — в ней же */
async function cheerPlanet(v: PlanetView, stars: boolean, level?: number) {
  const { got } = STAGES[v.growth.stage];
  const text = stars ? t('Над планетой загорелась новая звезда') : got;
  const src = celebrationsOn() && !stars ? await import('../planet/sprite').then((m) => m.planetSprite(lookOf(v.deeds, v.seed), { w: 108, h: 92, big: true })).catch(() => null) : null;
  queue.push({
    run: () => {
      if (src) showStageUp({ name: v.name, got, src, level });
      else toast(level ? `🪐 ${text}. ${t('И новый уровень: {n}', { n: level })}` : `🪐 ${text}`);
    },
    ms: src ? STAGEUP_MS + 300 : 2800,
  });
  pump();
}

// ---------- Уровень, достижения, вехи ----------

function streakText(n: number): string {
  if (n >= 365) return t('🔥 Год без перерыва! Это невероятно');
  if (n >= 100) return t('🔥 {n} дней подряд — вы в редкой лиге!', { n });
  return t('🔥 {n} {days} подряд — отличный ритм!', { n, days: tn(n, 'день', 'дня', 'дней') });
}

let lastActive: { day: string; on: boolean } | null = null;

function check(p: ProgressStats, planet: PlanetView | null) {
  sleptBefore(p);
  const rise = planet && takeRise(planet.seed, planet.growth);
  const states = achievementStates(p.counters);
  const unlocked = states.filter((s) => s.done).map((s) => s.a.id);
  const seen = readSeen();
  writeSeen({ level: Math.max(p.level.level, seen?.level ?? 0), ach: [...new Set([...(seen?.ach ?? []), ...unlocked])] });

  const streak = p.counters.streak;
  const ms = readMilestones();
  // серия прервалась — её вехи снова можно заработать
  const kept = (ms ?? []).filter((m) => m <= streak);
  const hit = ms ? STREAK_MILESTONES.filter((m) => m <= streak && !kept.includes(m)) : [];
  writeMilestones(ms ? [...kept, ...hit] : STREAK_MILESTONES.filter((m) => m <= streak));

  // сегодня впервые есть активность — убрать вечернее «серия под угрозой»
  const on = (p.dayTotal.get(p.today) ?? 0) > 0;
  if (on && lastActive && lastActive.day === p.today && !lastActive.on) void import('../tasks/sync').then((m) => m.syncSoon(800)).catch(() => {});
  lastActive = { day: p.today, on };

  // первый запуск на этом устройстве — только запомнить, без поздравлений
  if (!seen) return;
  const newAch = states.filter((s) => s.done && !seen.ach.includes(s.a.id));
  if (newAch.length) addFresh(newAch.map((s) => s.a.id));
  const up = p.level.level > seen.level;
  const many = (n: number) => `${nw(n, 'новое достижение', 'новых достижения', 'новых достижений')}`;
  if (rise && planet) void cheerPlanet(planet, rise.stars > 0, up ? p.level.level : undefined);
  else if (up) cheerLevel(seen.level, p);
  if (newAch.length === 1) cheer(t('🏆 Достижение получено: «{title}»', { title: newAch[0].a.title }));
  else if (newAch.length > 1) cheer(`🏆 ${many(newAch.length)}!`);
  if (hit.length) cheer(streakText(Math.max(...hit)), true);
}

/** Выполненная задача: конфетти изредка и всегда — за давно просроченную */
function watchTasks(): () => void {
  let prev = useTasks.getState().data;
  return useTasks.subscribe((s) => {
    const old = prev;
    const d = (prev = s.data);
    if (!d || !old || d === old) return;
    const last = d.log[d.log.length - 1];
    const before = old.log[old.log.length - 1];
    // новая запись в журнале выполнения — только что, на этом устройстве
    if (!last || (before && last.at <= before.at) || Date.now() - last.at > 4000) return;
    const today = todayYmd();
    celebrateTask(last.date && last.date < today ? daysBetween(last.date, today) : 0);
  });
}

export default function ProgressWatcher() {
  const p = useProgress();
  const planet = usePlanet(p);
  useEffect(() => {
    if (p) growPlanet(p);
  }, [p]);
  useEffect(() => {
    // планета загружается вместе с опытом: уровень и ступень, выросшие от одного дела, — одной карточкой
    if (p && planet) check(p, planet);
  }, [p, planet]);
  useEffect(watchTasks, []);
  return (
    <>
      <LevelUpHost />
      <StageUpHost />
    </>
  );
}
