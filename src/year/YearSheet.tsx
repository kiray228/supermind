/**
 * Лист «План на год»: до трёх целей → по экрану на каждую (срок, первый шаг, привычка) → слово года → картинка.
 * Пока план не готов, черновик пишется сам. Готовый план открывается с картинки; «Изменить» — один экран со всем,
 * что можно поправить, без прохода по шагам заново.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, PencilSimple, Plus, X } from '@phosphor-icons/react';
import { CaretRight } from '../ui/dirIcons';
import { Sheet } from '../ui/sheet/Sheet';
import { Field, RowValue } from '../ui/kit/Field';
import { Button } from '../ui/kit/Button';
import { Chip, ChipRow } from '../ui/kit/Chip';
import { DateField } from '../ui/kit/date/DateField';
import { hapticSelect } from '../ui/haptics';
import { celebrate } from '../ui/celebrate';
import { toast } from '../store/appStore';
import { FormLabel } from '../habits/sheetParts';
import { habitFromPreset, HABIT_LIBRARY } from '../habits/library';
import { goalHabits, linkableHabits } from '../goals/habitLink';
import { compareGoals, nextStep, type GoalsData } from '../goals/model';
import { useGoalPlanner, useGoals } from '../goals/store';
import { HabitPicker } from '../goals/ui/GoalHabits';
import { useTaskLookup } from '../goals/ui/parts';
import type { Habit } from '../types';
import { fromYmd, todayYmd } from '../utils/mapTasks';
import { uid } from '../utils/tree';
import { fmtDate } from '../i18n/dates';
import { t } from '../i18n/index';
import { hintsFor, presetOf, YEAR_IDEAS, YEAR_SPHERES, YEAR_WORDS, type YearIdea } from './ideas';
import { itemFromGoal, MAX_GOALS, planForEdit, planRows, quarterEnds, sameText, stepShows, WORD_MAX, type YearHabit, type YearItem, type YearPlan } from './plan';
import { patchPlan, planNow } from './state';
import { finishPlan } from './store';
import { YearPicture } from './YearPicture';
import '../ritual/ritual.css';
import '../views/goals.css';
import './year.css';

type View = { k: 'pick' } | { k: 'goal'; i: number } | { k: 'word' } | { k: 'pic' };

/** Черновик запоминает экран числом: 0 — выбор, 1…n — цели, дальше — слово года */
const viewAt = (at: number, n: number): View => (at <= 0 || !n ? { k: 'pick' } : at <= n ? { k: 'goal', i: at - 1 } : { k: 'word' });
const atOf = (v: View, n: number) => (v.k === 'goal' ? v.i + 1 : v.k === 'word' ? n + 1 : 0);

export function YearSheet({ year, onClose }: { year: number; onClose: () => void }) {
  const data = useGoals((s) => s.data)!;
  const look = useTaskLookup();
  const today = todayYmd();
  const [start] = useState<YearPlan>(() => {
    const p = planNow(year) ?? { items: [], word: '' };
    // черновик со своей целью, которую с тех пор удалили: из плана она тоже уходит
    return p.doneAt ? p : { ...p, items: p.items.filter((x) => !x.goalId || data.goals.some((g) => g.id === x.goalId)) };
  });
  const [ready, setReady] = useState(!!start.doneAt);
  const [items, setItems] = useState<YearItem[]>(start.items);
  const [word, setWord] = useState(start.word);
  const [own, setOwn] = useState('');
  const [view, setView] = useState<View>(() => (start.doneAt ? { k: 'pic' } : viewAt(start.at ?? 0, start.items.length)));
  const [busy, setBusy] = useState(false);
  const [fresh, setFresh] = useState(false);
  /** с чем сравнивать правку готового плана */
  const [base, setBase] = useState('');

  const snap = JSON.stringify([items, word]);
  const dirty = ready && view.k !== 'pic' && (snap !== base || !!own.trim());

  // ---------- Черновик ----------
  const live = useRef({ items, word, own, view, ready });
  useEffect(() => {
    live.current = { items, word, own, view, ready };
  });
  const [save] = useState(() => (last: boolean) => {
    const c = live.current;
    const was = planNow(year);
    // план уже готов: запоздавшая запись черновика стёрла бы связь с целями
    if (c.ready || was?.doneAt) return;
    // окно закрыли с недописанной своей целью — сохраняем и её
    const list = last && c.own.trim() && c.items.length < MAX_GOALS ? [...c.items, ownItem(c.own, year)] : c.items;
    if (!list.length && !c.word.trim() && !was?.items.length) return;
    patchPlan(year, { items: list, word: c.word, at: atOf(c.view, list.length) || undefined });
  });
  useEffect(() => {
    if (ready) return;
    const id = setTimeout(() => save(false), 500);
    return () => clearTimeout(id);
  }, [snap, view, ready, save]);
  useEffect(() => {
    const hide = () => document.visibilityState === 'hidden' && save(true);
    document.addEventListener('visibilitychange', hide);
    return () => {
      document.removeEventListener('visibilitychange', hide);
      save(true);
    };
  }, [save]);

  // ---------- Действия ----------
  const patch = (id: string, p: Partial<YearItem>) =>
    setItems((list) => list.map((x) => (x.id === id ? (Object.fromEntries(Object.entries({ ...x, ...p }).filter(([, v]) => v !== undefined)) as unknown as YearItem) : x)));
  const full = items.length >= MAX_GOALS;
  const tooMany = () => toast(t('Три цели — в самый раз. Уберите одну, чтобы добавить другую'));
  const add = (item: YearItem): boolean => {
    if (full) {
      tooMany();
      return false;
    }
    hapticSelect();
    setItems([...items, item]);
    // в готовом плане новую цель сразу настраивают: первый шаг важнее названия
    if (ready) setView({ k: 'goal', i: items.length });
    return true;
  };
  const addOwn = () => {
    if (own.trim() && add(ownItem(own, year))) setOwn('');
  };
  const remove = (id: string) => {
    hapticSelect();
    setItems(items.filter((x) => x.id !== id));
  };

  const startEdit = () => {
    const p = planForEdit(planNow(year) ?? start, data.goals, look);
    setItems(p.items);
    setWord(p.word);
    setBase(JSON.stringify([p.items, p.word]));
    setOwn('');
    setFresh(false);
    setView({ k: 'pick' });
  };

  const finish = async () => {
    if (busy) return;
    const list = own.trim() && !full ? [...items, ownItem(own, year)] : items;
    if (!list.length && !ready) return setView({ k: 'pick' });
    setBusy(true);
    try {
      await finishPlan(year, { ...(planNow(year) ?? {}), items: list, word });
      setOwn('');
      if (!ready) {
        setFresh(true);
        celebrate({ big: true });
      }
      setReady(true);
      setView({ k: 'pic' });
    } catch {
      toast(t('Не удалось сохранить план. Попробуйте ещё раз'));
    } finally {
      setBusy(false);
    }
  };

  const back = (): boolean => {
    if (view.k === 'pic') return false;
    if (ready) {
      if (view.k !== 'pick') setView({ k: 'pick' });
      else if (dirty) return false;
      else setView({ k: 'pic' });
      return true;
    }
    if (view.k === 'pick') return false;
    if (view.k === 'word') setView(items.length ? { k: 'goal', i: items.length - 1 } : { k: 'pick' });
    else setView(view.i ? { k: 'goal', i: view.i - 1 } : { k: 'pick' });
    return true;
  };

  const next = () => {
    hapticSelect();
    if (ready) return view.k === 'pick' ? void finish() : setView({ k: 'pick' });
    if (view.k === 'pick') {
      if (own.trim() && !full) {
        setItems([...items, ownItem(own, year)]);
        setOwn('');
      }
      return setView({ k: 'goal', i: 0 });
    }
    if (view.k === 'goal') return setView(view.i + 1 < items.length ? { k: 'goal', i: view.i + 1 } : { k: 'word' });
    void finish();
  };

  const close = () => {
    if (!ready && (items.length || own.trim() || word.trim())) toast(t('Черновик сохранён'));
    onClose();
  };

  // ---------- Вид ----------
  const title = t('План на {y}', { y: year });
  if (view.k === 'pic')
    return <YearPicture year={year} title={title} plan={planNow(year) ?? start} rows={planRows(planNow(year) ?? start, data.goals, look)} fresh={fresh} onEdit={startEdit} onClose={onClose} />;

  const item = view.k === 'goal' ? items[view.i] : undefined;
  const total = items.length + 2;
  const at = atOf(view, items.length);
  const label = ready ? (view.k === 'pick' ? t('Сохранить') : t('Готово')) : view.k === 'word' ? t('Готово') : t('Дальше');
  const blocked = view.k === 'pick' ? !items.length && !own.trim() && !ready : view.k === 'goal' ? !item?.title.trim() : false;
  return (
    <Sheet
      title={title}
      size="tall"
      width={540}
      className="rt-sheet yp-sheet"
      onClose={close}
      back={back}
      locked={busy}
      dirty={dirty}
      onSave={() => void finish()}
      secondary={view.k !== 'pick' && !ready ? { label: t('Назад'), onClick: () => void back() } : undefined}
      primary={{ label, onClick: next, disabled: blocked, busy }}
    >
      {!ready && (
        <div className="rt-steps" aria-label={t('Шаг {n} из {total}', { n: at + 1, total })} role="img">
          {Array.from({ length: total }, (_, k) => (
            <i key={k} className={k < at ? 'done' : k === at ? 'cur' : ''} />
          ))}
        </div>
      )}
      {/* свой ключ у каждого экрана: прокрутка и поле начинаются заново */}
      <div key={view.k === 'goal' ? (item?.id ?? '') : view.k} className="yp-step">
        {view.k === 'pick' && (
          <PickStep
            year={year}
            data={data}
            items={items}
            own={own}
            onOwn={setOwn}
            onAddOwn={addOwn}
            onAdd={add}
            onRemove={remove}
            onOpen={ready ? (i) => setView({ k: 'goal', i }) : undefined}
            word={ready ? word : undefined}
            onWord={() => setView({ k: 'word' })}
          />
        )}
        {view.k === 'goal' && item && <GoalStep year={year} today={today} item={item} data={data} n={view.i + 1} of={items.length} onChange={(p) => patch(item.id, p)} onEnter={next} />}
        {view.k === 'word' && <WordStep word={word} onChange={setWord} onEnter={next} />}
      </div>
    </Sheet>
  );
}

const yearEnd = (y: number) => `${y}-12-31`;
const ideaItem = (x: YearIdea, year: number): YearItem => ({ id: uid(), title: x.title, emoji: x.emoji, idea: x.id, areaId: x.areaId, deadline: yearEnd(year), step: '' });
/** Своя цель; написали то же, что в подсказке, — берём её шаги и привычки */
function ownItem(title: string, year: number): YearItem {
  const idea = YEAR_IDEAS.find((x) => sameText(x.title, title));
  return idea ? ideaItem(idea, year) : { id: uid(), title: title.trim().slice(0, 200), emoji: '🎯', deadline: yearEnd(year), step: '' };
}

// ================= Выбор целей =================

const MINE = 'mine';

function PickStep(p: {
  year: number;
  data: GoalsData;
  items: YearItem[];
  own: string;
  onOwn: (v: string) => void;
  onAddOwn: () => void;
  onAdd: (x: YearItem) => boolean;
  onRemove: (id: string) => void;
  /** готовый план: касание по цели открывает её экран */
  onOpen?: (i: number) => void;
  word?: string;
  onWord: () => void;
}) {
  const { year, items, own } = p;
  // в готовом плане его цели уже стоят списком выше — второй раз не показываем
  const [skip] = useState(() => new Set(p.onOpen ? items.map((x) => x.goalId) : []));
  const mine = useMemo(() => p.data.goals.filter((g) => g.status === 'active' && !skip.has(g.id)).sort(compareGoals), [p.data.goals, skip]);
  const [tab, setTab] = useState(() => (mine.length ? MINE : YEAR_SPHERES[0].id));
  const sphere = YEAR_SPHERES.find((s) => s.id === tab);
  const rows = sphere
    ? sphere.ideas.map((x) => ({ key: x.id, emoji: x.emoji, title: x.title, on: items.find((i) => i.idea === x.id), make: () => ideaItem(x, year) }))
    : mine.map((g) => ({ key: g.id, emoji: g.emoji, title: g.title || t('Без названия'), on: items.find((i) => i.goalId === g.id), make: () => itemFromGoal(g, uid()) }));
  return (
    <>
      <h2 className="rt-title">{t('Что изменится в {y}?', { y: year })}</h2>
      <p className="rt-sub">{t('Выберите до трёх целей: на них хватит сил')}</p>
      {items.length > 0 && (
        <ul className="yp-list">
          {items.map((x, i) => (
            <li key={x.id} className="yp-item is-on">
              {p.onOpen ? (
                <button type="button" className="yp-item-main" onClick={() => p.onOpen!(i)}>
                  <span className="yp-emoji" aria-hidden="true">
                    {x.emoji}
                  </span>
                  <span className="yp-item-t">{x.title}</span>
                  <CaretRight size={14} weight="bold" className="yp-row-chev" aria-hidden="true" />
                </button>
              ) : (
                <span className="yp-item-main">
                  <span className="yp-emoji" aria-hidden="true">
                    {x.emoji}
                  </span>
                  <span className="yp-item-t">{x.title}</span>
                </span>
              )}
              <button type="button" className="icon-btn yp-item-x" aria-label={t('Убрать из плана: {title}', { title: x.title })} onClick={() => p.onRemove(x.id)}>
                <X size={16} weight="bold" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {p.word !== undefined && <RowValue label={t('Слово года')} value={p.word.trim() || undefined} placeholder={t('Выбрать')} onClick={p.onWord} />}
      {items.length < MAX_GOALS && (
        <div className="yp-own">
          <Field
            label={t('Своя цель')}
            value={own}
            placeholder={t('Например, открыть кофейню')}
            maxLength={200}
            enterKeyHint="done"
            onChange={p.onOwn}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
              e.preventDefault();
              p.onAddOwn();
            }}
          />
          {own.trim() && <Button kind="primary" label={t('Добавить цель')} icon={<Plus size={20} weight="bold" />} onClick={p.onAddOwn} />}
        </div>
      )}
      <div className="yp-ideas">
        <ChipRow label={t('Подсказки по сферам жизни')}>
          {mine.length > 0 && (
            <Chip selected={tab === MINE} icon={<span aria-hidden="true">🎯</span>} onClick={() => setTab(MINE)}>
              {t('Мои цели')}
            </Chip>
          )}
          {YEAR_SPHERES.map((s) => (
            <Chip key={s.id} selected={tab === s.id} icon={<span aria-hidden="true">{s.emoji}</span>} onClick={() => setTab(s.id)}>
              {s.label}
            </Chip>
          ))}
        </ChipRow>
        <ul className="yp-list">
          {rows.map((r) => (
            <li key={r.key} className={`yp-item${r.on ? ' is-off' : ''}`}>
              <button type="button" className="yp-item-main" aria-pressed={!!r.on} onClick={() => (r.on ? p.onRemove(r.on.id) : p.onAdd(r.make()))}>
                <span className="yp-emoji" aria-hidden="true">
                  {r.emoji}
                </span>
                <span className="yp-item-t">{r.title}</span>
                <span className="yp-item-add" aria-hidden="true">
                  {r.on ? <Check size={16} weight="bold" /> : <Plus size={16} weight="bold" />}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}

// ================= Одна цель =================

function GoalStep({ year, today, item, data, n, of, onChange, onEnter }: { year: number; today: string; item: YearItem; data: GoalsData; n: number; of: number; onChange: (p: Partial<YearItem>) => void; onEnter: () => void }) {
  const look = useTaskLookup();
  const planner = useGoalPlanner((s) => s.data);
  const [rename, setRename] = useState(!item.title.trim());
  const [picker, setPicker] = useState(false);
  const goal = item.goalId ? data.goals.find((g) => g.id === item.goalId) : undefined;
  const hints = hintsFor(item.idea, item.areaId);
  const steps = !goal || stepShows(goal, look);
  const coming = goal ? nextStep(goal, look) : null;
  const stepHints = [...new Set([...(steps && coming && !item.stepId ? [coming] : []), ...hints.steps])].slice(0, 4);
  const linked = goal ? goalHabits(goal, planner).filter((h) => h.id !== item.habit?.id) : [];
  const ownHabits = linkableHabits(planner);

  // подсказки и выбранное: своё значение, которого в подсказках нет, стоит первым
  const chosen = item.habit;
  const habitHints: YearHabit[] = hints.habits.map((name) => ({ name, icon: presetOf(name)?.icon })).filter((h) => !linked.some((x) => sameText(x.name, h.name)));
  if (chosen && !habitHints.some((h) => sameText(h.name, chosen.name))) habitHints.unshift(chosen);
  const habitNote = (() => {
    if (!chosen) return '';
    if (ownHabits.some((h) => h.id === chosen.id || sameText(h.name, chosen.name))) return t('Эта привычка у вас уже есть: свяжем её с целью');
    const p = presetOf(chosen.name);
    return p ? [p.why, p.time].filter(Boolean).join(' · ') : '';
  })();
  const all = useMemo<Habit[]>(() => {
    const have = new Set(ownHabits.map((h) => h.name.trim().toLocaleLowerCase()));
    return [...ownHabits, ...HABIT_LIBRARY.filter((x) => x.kind !== 'quit' && !have.has(x.name.trim().toLocaleLowerCase())).map(habitFromPreset)];
  }, [ownHabits]);

  const ends = quarterEnds(year, today);
  return (
    <>
      <div className="yp-goal-h">
        <span className="yp-goal-emoji" aria-hidden="true">
          {item.emoji}
        </span>
        <div className="yp-goal-x">
          {of > 1 && <small>{t('Цель {n} из {total}', { n, total: of })}</small>}
          {rename ? (
            <Field value={item.title} aria-label={t('Название цели')} autoFocus maxLength={200} enterKeyHint="done" onChange={(v) => onChange({ title: v })} onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && item.title.trim() && setRename(false)} />
          ) : (
            <h2 className="rt-title">{item.title}</h2>
          )}
        </div>
        {!rename && (
          <button type="button" className="icon-btn" aria-label={t('Изменить название')} title={t('Изменить название')} onClick={() => setRename(true)}>
            <PencilSimple size={18} weight="bold" />
          </button>
        )}
      </div>

      <div className="yp-block">
        <DateField label={t('Срок')} value={item.deadline || undefined} min={goal?.deadline && goal.deadline < today ? goal.deadline : today} optional={!!goal && !goal.deadline} placeholder={t('Без срока')} onChange={(v) => onChange({ deadline: v ?? '' })} />
        <ChipRow label={t('Срок')}>
          {[...ends].reverse().map((d) => (
            <Chip key={d} selected={item.deadline === d} onClick={() => onChange({ deadline: d })}>
              {d === yearEnd(year) ? t('Весь год') : t('до {date}', { date: fmtDate(fromYmd(d), { day: 'numeric', month: 'long' }) })}
            </Chip>
          ))}
        </ChipRow>
      </div>

      {steps ? (
        <div className="yp-block">
          <Field
            label={t('Первый шаг на этой неделе')}
            value={item.step}
            placeholder={t('Что можно сделать за 15 минут?')}
            maxLength={200}
            enterKeyHint="next"
            onChange={(v) => onChange({ step: v })}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || e.nativeEvent.isComposing || !item.title.trim()) return;
              e.preventDefault();
              onEnter();
            }}
          />
          <div className="yp-chips" role="group" aria-label={t('Готовые варианты')}>
            {stepHints.map((x) => (
              <Chip key={x} selected={sameText(item.step, x)} onClick={() => onChange({ step: sameText(item.step, x) ? '' : x })}>
                {x}
              </Chip>
            ))}
          </div>
        </div>
      ) : (
        coming && <p className="yp-note">{t('Ближайший шаг: {title}', { title: coming })}</p>
      )}

      <div className="yp-block">
        <FormLabel>{t('Привычка, которая поможет')}</FormLabel>
        {linked.length > 0 && <p className="yp-note">{t('Уже помогает: {list}', { list: linked.map((h) => `${h.icon ?? ''} ${h.name}`.trim()).join(', ') })}</p>}
        <div className="yp-chips" role="group" aria-label={t('Привычка, которая поможет')}>
          {habitHints.map((h) => {
            const on = !!chosen && sameText(chosen.name, h.name);
            return (
              <Chip key={h.name} selected={on} icon={<span aria-hidden="true">{h.icon ?? '🔥'}</span>} onClick={() => onChange({ habit: on ? undefined : h })}>
                {h.name}
              </Chip>
            );
          })}
          <Chip icon={<Plus size={15} weight="bold" />} onClick={() => setPicker(true)}>
            {t('Другая')}
          </Chip>
        </div>
        <p className="yp-note">{habitNote || t('Можно не выбирать')}</p>
      </div>
      {picker && (
        <HabitPicker
          title={t('Привычка для цели')}
          habits={all.filter((h) => !linked.some((x) => x.id === h.id))}
          onPick={(h) => onChange({ habit: { name: h.name, ...(h.icon ? { icon: h.icon } : {}), ...(ownHabits.some((x) => x.id === h.id) ? { id: h.id } : {}) } })}
          onClose={() => setPicker(false)}
        />
      )}
    </>
  );
}

// ================= Слово года =================

function WordStep({ word, onChange, onEnter }: { word: string; onChange: (v: string) => void; onEnter: () => void }) {
  return (
    <>
      <h2 className="rt-title">{t('Слово года')}</h2>
      <p className="rt-sub">{t('О чём помнить весь год. Одно слово или короткая фраза, можно пропустить')}</p>
      <Field
        value={word}
        aria-label={t('Слово года')}
        placeholder={t('Например, смелость')}
        maxLength={WORD_MAX}
        enterKeyHint="done"
        onChange={onChange}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
          e.preventDefault();
          onEnter();
        }}
      />
      <div className="yp-chips yp-words" role="group" aria-label={t('Готовые варианты')}>
        {YEAR_WORDS.map((w) => (
          <Chip key={w} selected={sameText(word, w)} onClick={() => onChange(sameText(word, w) ? '' : w)}>
            {w}
          </Chip>
        ))}
      </div>
    </>
  );
}

