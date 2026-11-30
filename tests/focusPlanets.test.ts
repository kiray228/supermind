/** Галактика фокуса: типы и их открытие, облик по зерну, периоды, итоги, расположение в сцене */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/appHooks.ts';
import type { FocusSession } from '../src/tasks/model.ts';

const P = await import('../src/focus/planets.ts');
const { liveState } = await import('../src/native/focusLiveCore.ts');

const at = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h).getTime();
const s = (start: number, minutes: number, extra: Partial<FocusSession> = {}): FocusSession => ({ id: `focus:pomo:${start}`, start, minutes, kind: 'pomo', ...extra });

test('типы открываются за общее время; выбранный закрытый — случайный из открытых', () => {
  assert.deepEqual(P.unlockedTypes(0).map((x) => x.id), ['basalt', 'oasis']);
  assert.equal(P.unlockedTypes(59).length, 2);
  assert.equal(P.unlockedTypes(60).length, 3);
  assert.equal(P.unlockedTypes(1e6).length, P.PLANETS.length);
  assert.equal(P.hoursLeft(P.planetType('frost')!, 61), 2);
  assert.deepEqual(P.newlyUnlocked(50, 75).map((x) => x.id), ['amber']);
  assert.equal(P.pickPlanet('eclipse', 9000, 1), 'eclipse');
  for (let i = 0; i < 40; i++) assert.ok(['basalt', 'oasis'].includes(P.pickPlanet('eclipse', 0, i * 7919)));
  assert.equal(P.pickPlanet(undefined, 500, 12345), P.pickPlanet(undefined, 500, 12345));
});

test('облик одинаков для одного зерна; дольше — крупнее', () => {
  assert.deepEqual(P.planetTraits('azure', 1_800_000_000_000, 45), P.planetTraits('azure', 1_800_000_000_000, 45));
  assert.notDeepEqual(P.planetTraits('azure', 1, 45), P.planetTraits('azure', 2, 45));
  assert.ok(P.planetTraits('azure', 1, 90).size > P.planetTraits('azure', 1, 25).size);
  assert.ok(P.planetTraits('azure', 1, 120).moons.length >= 2);
  assert.ok(P.planetTraits('crown', 5, 10).ring);
  // зерно — начало сессии в мс: соседние миллисекунды и большие числа дают разные планеты
  assert.equal(new Set(Array.from({ length: 200 }, (_, i) => P.hash2(1_800_000_000_000 + i))).size, 200);
});

test('старые сессии от 10 минут — планеты; рассыпавшиеся — нет; неизвестный тип не роняет', () => {
  const focus = [
    s(at(2026, 11, 3), 25),
    s(at(2026, 11, 1), 9),
    s(at(2026, 11, 2), 10, { kind: 'stopwatch' }),
    s(at(2026, 11, 4), 20, { planet: 'azure', broken: true }),
    s(at(2026, 11, 5), 5, { planet: 'frost' }),
    s(at(2026, 11, 6), 30, { planet: 'из-будущего' }),
  ];
  const g = P.buildGalaxy(focus);
  assert.deepEqual(g.planets.map((p) => p.minutes), [10, 25, 5, 30], 'по времени; короткая полная — тоже');
  assert.equal(g.planets[2].type, 'frost');
  assert.ok(P.planetType(g.planets[3].type));
  assert.equal(g.broken.length, 1);
  // порядок сессий в данных (после слияния) на галактику не влияет
  assert.deepEqual(P.buildGalaxy([...focus].reverse()), g);
  assert.match(P.planetName(g.planets[2]), /^Изморозь-\d{3}$/);
});

test('периоды: неделя с понедельника, месяц и год — календарные', () => {
  assert.deepEqual(P.periodRange('day', 1, '2026-03-01'), { from: '2026-02-28', to: '2026-02-28' });
  assert.deepEqual(P.periodRange('week', 0, '2026-11-29'), { from: '2026-11-23', to: '2026-11-29' });
  assert.deepEqual(P.periodRange('week', 1, '2026-11-30'), { from: '2026-11-23', to: '2026-11-29' });
  assert.deepEqual(P.periodRange('month', 1, '2026-03-31'), { from: '2026-02-01', to: '2026-02-28' });
  assert.deepEqual(P.periodRange('month', 11, '2026-11-30'), { from: '2025-12-01', to: '2025-12-31' });
  assert.deepEqual(P.periodRange('year', 1, '2026-11-30'), { from: '2025-01-01', to: '2025-12-31' });
});

test('итоги периода: минуты — все, планеты и обломки отдельно, лучший день', () => {
  const focus = [s(at(2026, 11, 1), 25), s(at(2026, 11, 2), 8), s(at(2026, 11, 2, 15), 40), s(at(2026, 11, 2, 18), 7, { broken: true }), s(at(2026, 10, 30), 120)];
  assert.deepEqual(P.galaxyStats(focus, '2026-11-01', '2026-11-30'), { planets: 2, minutes: 80, broken: 1, bestDay: { day: '2026-11-02', minutes: 55 } });
  assert.equal(P.galaxyStats(focus, '2025-01-01', '2025-12-31').bestDay, null);
});

test('в сцене место есть каждой планете: от нуля до тысяч', () => {
  for (const n of [0, 1, 2, 5, 6, 14, 15, 36, 37, 90, 91, 400, 3000]) {
    const l = P.galaxyLayout(Array.from({ length: n }, (_, i) => 1e12 + i * 5e6));
    assert.equal(l.spots.length, n, `мест ${n}`);
    assert.ok(l.spots.every((p) => p.a > 0 && p.a <= 1 && Number.isFinite(p.angle) && Number.isFinite(p.speed)));
  }
});

test('экран блокировки: строгость видна только в идущей рабочей фазе', () => {
  const base = {
    mode: 'pomo' as const, phase: 'work' as const, running: true, endAt: 9e6, remaining: null, total: 1.5e6,
    startedAt: null, acc: 0, sessionStart: 1, completedPomos: 0, noise: 'none' as const, volume: 0.5, now: 0, strict: true,
  };
  assert.equal(liveState(base, undefined, 5)!.strict, true);
  assert.equal('strict' in liveState({ ...base, strict: false }, undefined, 5)!, false);
  assert.equal('strict' in liveState({ ...base, phase: 'short' as const }, undefined, 5)!, false);
});
