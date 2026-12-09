/**
 * «Готовые системы»: список систем → что будет создано (галочки) → «Создать».
 * Привычки, которые уже есть, не дублируются; задачи — без даты и привязаны к цели.
 */
import { useEffect, useState } from 'react';
import { Check } from '@phosphor-icons/react';
import type { Habit } from '../types';
import { Sheet } from '../ui/sheet/Sheet';
import { hapticSelect, hapticTick } from '../ui/haptics';
import { toast, useApp } from '../store/appStore';
import { loadPlanner } from '../store/db';
import { openGoal } from '../goals/store';
import { freqLabel } from '../habits/model';
import { t, tn } from '../i18n/index';
import { LIFE_SYSTEMS, newHabitsOnly, systemGoal, systemHabits, type LifeSystem } from './systems';
import { applySystem } from './apply';
import './systems.css';

/** Плитки систем (для пустого раздела и листа) */
export function SystemTiles({ onPick }: { onPick: (s: LifeSystem) => void }) {
  return (
    <div className="sy-tiles">
      {LIFE_SYSTEMS.map((s) => (
        <button key={s.id} type="button" className="sy-tile" style={{ ['--sc' as string]: s.color }} onClick={() => onPick(s)}>
          <span className="sy-tile-ic" aria-hidden="true">
            {s.emoji}
          </span>
          <b>{s.title}</b>
          <small>{s.sub}</small>
        </button>
      ))}
    </div>
  );
}

export function SystemsSheet({ initial, onClose }: { initial?: LifeSystem; onClose: () => void }) {
  const [sys, setSys] = useState<LifeSystem | null>(initial ?? null);
  return sys ? <SystemDetail sys={sys} onBack={initial ? undefined : () => setSys(null)} onClose={onClose} /> : (
    <Sheet title={t('Готовые системы')} size="tall" width={560} className="sy-sheet" onClose={onClose}>
      <p className="sy-lead">{t('Цель, привычки, задачи и карта для большой темы — одним касанием. Перед созданием можно убрать лишнее.')}</p>
      <SystemTiles onPick={setSys} />
    </Sheet>
  );
}

function SystemDetail({ sys, onBack, onClose }: { sys: LifeSystem; onBack?: () => void; onClose: () => void }) {
  const goal = systemGoal(sys);
  const [habits] = useState<Habit[]>(() => systemHabits(sys));
  const [have, setHave] = useState<Set<string> | null>(null);
  const [offH, setOffH] = useState<ReadonlySet<string>>(new Set());
  const [offT, setOffT] = useState<ReadonlySet<number>>(new Set());
  const [withGoal, setWithGoal] = useState(!!goal);
  const [withMap, setWithMap] = useState(!!sys.map);
  const [busy, setBusy] = useState(false);

  // какие привычки уже есть — их не создаём
  useEffect(() => {
    void loadPlanner()
      .then((p) => {
        const fresh = new Set(newHabitsOnly(habits, p.habits ?? []).map((h) => h.id));
        setHave(new Set(habits.filter((h) => !fresh.has(h.id)).map((h) => h.id)));
      })
      .catch(() => setHave(new Set()));
  }, [habits]);

  const pickedHabits = habits.filter((h) => !offH.has(h.id) && !have?.has(h.id));
  const pickedTasks = sys.tasks.filter((_, i) => !offT.has(i));
  const nothing = !withGoal && !pickedHabits.length && !pickedTasks.length && !withMap;

  const create = async () => {
    if (busy || nothing) return;
    setBusy(true);
    hapticSelect();
    try {
      const r = await applySystem(sys, { goal: withGoal, habits: pickedHabits, tasks: pickedTasks, map: withMap });
      const parts = [
        r.goalId ? t('цель') : '',
        r.habits ? `${r.habits} ${tn(r.habits, 'привычка', 'привычки', 'привычек')}` : '',
        r.tasks ? `${r.tasks} ${tn(r.tasks, 'задача', 'задачи', 'задач')}` : '',
        r.map ? t('карта') : '',
      ].filter(Boolean);
      toast(t('«{name}» готова: {what}', { name: sys.title, what: parts.join(', ') }));
      onClose();
      if (r.goalId) {
        useApp.getState().go('goals');
        openGoal(r.goalId);
      } else if (r.habits) useApp.getState().go('habits');
    } catch {
      toast(t('Не удалось создать систему'));
      setBusy(false);
    }
  };

  const flip = <T,>(set: ReadonlySet<T>, v: T) => {
    hapticTick();
    const s = new Set(set);
    if (!s.delete(v)) s.add(v);
    return s;
  };

  return (
    <Sheet
      title={`${sys.emoji} ${sys.title}`}
      size="tall"
      width={560}
      className="sy-sheet"
      onClose={onClose}
      locked={busy}
      back={onBack ? () => (onBack(), true) : undefined}
      secondary={onBack ? { label: t('Назад'), onClick: onBack } : undefined}
      primary={{ label: t('Создать'), onClick: () => void create(), busy, disabled: nothing }}
    >
      <p className="sy-lead">{sys.sub}</p>
      {goal && (
        <>
          <div className="sy-sec">{t('Цель')}</div>
          <Row on={withGoal} onClick={() => setWithGoal((v) => !v)} icon={goal.emoji} title={goal.title} sub={goal.why} />
        </>
      )}
      {habits.length > 0 && (
        <>
          <div className="sy-sec">{t('Привычки')}</div>
          {habits.map((h) => {
            const exists = !!have?.has(h.id);
            return (
              <Row
                key={h.id}
                on={!exists && !offH.has(h.id)}
                disabled={exists}
                onClick={() => setOffH((s) => flip(s, h.id))}
                icon={h.icon ?? '🔥'}
                title={h.name}
                sub={exists ? t('уже есть') : [freqLabel(h), h.time].filter(Boolean).join(' · ')}
              />
            );
          })}
        </>
      )}
      {sys.tasks.length > 0 && (
        <>
          <div className="sy-sec">{t('Задачи')}</div>
          {sys.tasks.map((title, i) => (
            <Row key={i} on={!offT.has(i)} onClick={() => setOffT((s) => flip(s, i))} icon="☑️" title={title} sub={withGoal ? t('без даты, в цели') : t('без даты')} />
          ))}
        </>
      )}
      {sys.map && (
        <>
          <div className="sy-sec">{t('Карта')}</div>
          <Row on={withMap} onClick={() => setWithMap((v) => !v)} icon="🗺️" title={sys.map.title} sub={t('появится в списке карт')} />
        </>
      )}
    </Sheet>
  );
}

function Row({ on, disabled, onClick, icon, title, sub }: { on: boolean; disabled?: boolean; onClick: () => void; icon: string; title: string; sub?: string }) {
  return (
    <button type="button" role="checkbox" aria-checked={on} aria-disabled={disabled} disabled={disabled} className={`sy-row${on ? ' on' : ''}`} onClick={onClick}>
      <span className="sy-check" aria-hidden="true">
        {on && <Check size={14} weight="bold" />}
      </span>
      <span className="sy-row-ic" aria-hidden="true">
        {icon}
      </span>
      <span className="sy-row-x">
        <b>{title}</b>
        {sub && <small>{sub}</small>}
      </span>
    </button>
  );
}
