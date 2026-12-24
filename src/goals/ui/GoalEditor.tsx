import { useState } from 'react';
import { CaretDown, PencilSimple, Sparkle } from '@phosphor-icons/react';
import { toast } from '../../store/appStore';
import { addDaysYmd } from '../../utils/mapTasks';
import { addMonthsClamped } from '../../tasks/model';
import { todayYmd } from '../../utils/mapTasks';
import { uid } from '../../utils/tree';
import { fmtInputNum, parseMoneyInput } from '../../finance/model';
import { saveAccount, useFinance } from '../../finance/store';
import { accountBalance, defaultSavingsName, NEW_SAVINGS_ACCOUNT, savingsBase, type SavingsDraft } from '../savings';
import {
  GOAL_EMOJIS,
  GOAL_PRIORITIES,
  MODES,
  PERIODS,
  periodRange,
  sortedAreas,
  type Goal,
  type GoalPeriod,
  type GoalPriority,
  type GoalSavings,
  type GoalsData,
  type GoalTarget,
  type ProgressMode,
} from '../model';
import { addGoal, setGoalsPrefs, updateGoal } from '../store';
import { Sheet } from './parts';
import { SavingsFields } from './Savings';
import { StepsSheet } from './StepsSheet';
import { goTodaySteps } from './goto';
import { LOCALE, t } from '../../i18n/index';
import { Button } from '../../ui/kit/Button';
import { Chip, ChipRow } from '../../ui/kit/Chip';
import { GOAL_TEMPLATES, presetFromTemplate, type GoalTemplate } from '../templates';
import { Field } from '../../ui/kit/Field';
import { Segmented } from '../../ui/kit/Segmented';
import { Tiles } from '../../ui/kit/Tiles';
import { DateField } from '../../ui/kit/date/DateField';
import { FormLabel } from '../../habits/sheetParts';

/** «Без сферы» среди плиток */
const NO_AREA = '-';

/** Последний символ строки (эмодзи из нескольких кодов не разрываются) */
function lastGrapheme(s: string): string {
  const parts = [...new Intl.Segmenter(LOCALE, { granularity: 'grapheme' }).segment(s.trim())];
  return parts.length ? parts[parts.length - 1].segment : '';
}

/** Срок шаблона считаем от сегодня: «за год» — это год, а не остаток календарного года */
function periodEnd(p: GoalPeriod | undefined, today: string): string {
  if (p === 'week') return addDaysYmd(today, 7);
  if (p === 'month') return addMonthsClamped(today, 1);
  if (p === 'quarter') return addMonthsClamped(today, 3);
  return p === 'year' ? addMonthsClamped(today, 12) : '';
}

/**
 * Новая цель — два вопроса и первый маленький шаг, остальное под «Подробнее» с разумными умолчаниями.
 * Существующая цель открывается со всеми полями сразу.
 */
export function GoalEditor({ data, goal, preset, template, onClose }: { data: GoalsData; goal?: Goal; preset?: Partial<Goal>; template?: string; onClose: () => void }) {
  const today = todayYmd();
  const areaIds = data.areas.map((a) => a.id);
  /** Заготовка из шаблона; срок — от сегодня */
  const fromTemplate = (tpl: GoalTemplate): Partial<Goal> => ({ ...presetFromTemplate(tpl, areaIds), period: 'custom', start: today, deadline: periodEnd(tpl.period, today) });
  const [tpl0] = useState(() => {
    const tpl = goal ? undefined : GOAL_TEMPLATES.find((x) => x.id === template);
    return tpl ? fromTemplate(tpl) : undefined;
  });
  const init = goal ?? { period: 'custom' as const, start: today, ...preset, ...tpl0 };
  const firstRange = periodRange(init.period ?? 'year', today) ?? { start: today, end: '' };
  const [title, setTitle] = useState(init.title ?? '');
  const [emoji, setEmoji] = useState(init.emoji ?? '🎯');
  const [why, setWhy] = useState(init.why ?? '');
  const [reward, setReward] = useState(init.reward ?? '');
  const [areaId, setAreaId] = useState<string | undefined>(init.areaId);
  const [period, setPeriod] = useState<GoalPeriod>(init.period ?? 'year');
  const [shift, setShift] = useState(0);
  const [start, setStart] = useState(init.start ?? firstRange.start);
  const [deadline, setDeadline] = useState(init.deadline ?? (goal ? '' : firstRange.end));
  const [priority, setPriority] = useState<GoalPriority>(init.priority ?? 0);
  const [mode, setMode] = useState<ProgressMode>(init.mode ?? 'stages');
  // этапы из шаблона (их правят потом, в карточке цели)
  const [tplStages, setTplStages] = useState<Goal['stages'] | null>(tpl0?.stages ?? null);
  const [tplId, setTplId] = useState<string | null>(tpl0 && template ? template : null);
  // первый маленький шаг; после «Разбить на шаги» их несколько
  const [steps, setSteps] = useState<string[]>([]);
  const [split, setSplit] = useState(false);
  const [more, setMore] = useState(!!goal);
  const t0: GoalTarget = init.target ?? { start: 0, target: 12, current: 0, unit: '', step: 1 };
  // числа редактируем строками: иначе нельзя ввести «-» или «1,»
  const [tf, setTf] = useState({ start: String(t0.start), target: String(t0.target), current: String(t0.current), step: String(t0.step), unit: t0.unit });
  const tfSet = (k: keyof typeof tf) => (v: string) => setTf({ ...tf, [k]: k === 'unit' ? v.slice(0, 20) : v });
  // копилка: счёт в Финансах и сумма
  const fin = useFinance((s) => s.data);
  const sv0 = init.savings;
  const [sv, setSv] = useState<SavingsDraft>({
    accountId: sv0?.accountId ?? NEW_SAVINGS_ACCOUNT,
    amount: fmtInputNum(sv0?.amount || undefined),
    newName: '',
    newCurrency: '',
    countExisting: !sv0?.base,
  });

  // что-то поменяли — закрытие фоном или смахиванием сначала спросит
  const snap = JSON.stringify([title, emoji, why, reward, areaId, period, start, deadline, priority, mode, tf, sv, steps]);
  const [first] = useState(snap);
  const dirty = snap !== first && (!!goal || !!title.trim() || steps.some((x) => x.trim()));

  const pickMode = (m: ProgressMode) => {
    setMode(m);
    if (m !== 'savings' || goal) return;
    // новая копилка: подходящий значок и сфера «Финансы»
    if (emoji === '🎯') setEmoji('🐷');
    if (!areaId && data.areas.some((a) => a.id === 'area-finance')) setAreaId('area-finance');
  };

  /** Собрать копилку (новый счёт создаётся здесь же). null — ошибка уже показана */
  const buildSavings = (): GoalSavings | null => {
    if (!fin) {
      toast(t('Финансы ещё загружаются'));
      return null;
    }
    const amount = parseMoneyInput(sv.amount);
    if (!(amount > 0)) {
      toast(t('Укажите, сколько нужно накопить'));
      return null;
    }
    if (sv.accountId === NEW_SAVINGS_ACCOUNT) {
      const currency = sv.newCurrency || fin.prefs.mainCurrency;
      const id = uid();
      saveAccount({ id, name: sv.newName.trim() || defaultSavingsName(title), emoji: '🐷', color: '#ec4899', currency, initial: 0 });
      return { accountId: id, amount, currency };
    }
    const acc = fin.accounts.find((a) => a.id === sv.accountId);
    if (!acc) {
      toast(t('Выберите счёт-копилку'));
      return null;
    }
    const base = savingsBase(sv, sv0, accountBalance(fin, acc.id));
    return { accountId: acc.id, amount, currency: acc.currency, ...(base ? { base } : {}) };
  };

  const pickPeriod = (p: GoalPeriod, n = shift) => {
    setPeriod(p);
    setShift(n);
    const r = periodRange(p, today, n);
    if (r) {
      setStart(r.start);
      setDeadline(r.end);
    } else if (!goal) setStart(today);
  };

  /** Заполнить форму шаблоном (название, «зачем», сфера, срок, способ счёта, этапы) */
  const applyTemplate = (tpl: GoalTemplate) => {
    const p = fromTemplate(tpl);
    setTplId(tpl.id);
    setTitle(p.title ?? '');
    setEmoji(p.emoji ?? '🎯');
    setWhy(p.why ?? '');
    setAreaId(p.areaId);
    setPeriod('custom');
    setShift(0);
    setStart(today);
    setDeadline(p.deadline ?? '');
    setMode(p.mode ?? 'stages');
    if (p.target) setTf({ start: String(p.target.start), target: String(p.target.target), current: String(p.target.start), step: String(p.target.step), unit: p.target.unit });
    setTplStages(p.stages ?? null);
  };

  /** Второе касание по шаблону убирает его */
  const dropTemplate = () => {
    setTplId(null);
    setTplStages(null);
    setTitle('');
    setWhy('');
    setEmoji('🎯');
    setAreaId(preset?.areaId);
    setDeadline('');
    setMode('stages');
  };

  const num = (v: string, def = 0) => {
    // «10 000» и «4,5»: пробелы — разделители разрядов, запятая — дробь
    const t = v.replace(/\s/g, '').replace(',', '.').replace(/^[−–]/, '-');
    const n = Number(t);
    return t && Number.isFinite(n) ? n : def;
  };

  /** Этапы новой цели: из шаблона или шаги, записанные здесь. Один-два шага — ещё не план (см. Goal.unplanned) */
  const firstPlan = (): Partial<Goal> => {
    if (tplStages) return { stages: tplStages };
    const list = steps.map((x) => x.trim()).filter(Boolean);
    return {
      stages: list.length ? [{ id: uid(), title: t('Шаги'), steps: list.map((x) => ({ id: uid(), title: x, done: false })), taskIds: [] }] : [],
      ...(list.length < 3 ? { unplanned: true } : {}),
    };
  };

  const save = () => {
    if (!title.trim()) return toast(t('Введите название цели'));
    if (deadline && start && deadline < start) return toast(t('Срок не может быть раньше начала'));
    const target: GoalTarget = { start: num(tf.start), target: num(tf.target), current: num(tf.current), unit: tf.unit.trim(), step: num(tf.step, 1) };
    if (mode === 'target' && target.target === target.start) return toast(t('Целевое значение должно отличаться от начального'));
    let savings: GoalSavings | null = null;
    if (mode === 'savings' && !(savings = buildSavings())) return;
    const patch: Partial<Goal> = {
      title: title.trim(),
      emoji: emoji || '🎯',
      why: why.trim(),
      reward: reward.trim() || undefined,
      areaId,
      period,
      start: start || today,
      deadline: deadline || undefined,
      priority,
      mode,
      // число «по привычке» остаётся привязанным (привязку меняют в карточке цели)
      ...(mode === 'target' ? { target: { ...target, step: target.step > 0 ? target.step : 1, ...(goal?.target?.habitId ? { habitId: goal.target.habitId } : {}) } } : {}),
      ...(savings ? { savings } : {}),
    };
    if (goal) {
      updateGoal(goal.id, patch);
      onClose();
    } else {
      const g = addGoal({ ...preset, ...(mode === 'stages' ? firstPlan() : {}), ...patch, ...(mode === 'target' ? { target: { ...target, current: target.start } } : {}) });
      onClose();
      if (!g) return;
      // новая цель не должна потеряться за открытой вкладкой «Готово»
      if (data.prefs.view === 'done') setGoalsPrefs({ view: 'active' });
      toast(mode === 'stages' && g.stages.length ? t('Цель создана. Первый шаг ждёт на «Сегодня»') : t('Цель создана и видна на «Сегодня»'), { label: t('Показать'), run: goTodaySteps });
    }
  };

  const areas = sortedAreas(data);
  const area = areas.find((a) => a.id === areaId);
  const quickDates: [string, string][] = [
    [t('Через месяц'), addMonthsClamped(today, 1)],
    [t('Через 3 месяца'), addMonthsClamped(today, 3)],
    [t('Через полгода'), addMonthsClamped(today, 6)],
    [t('Через год'), addMonthsClamped(today, 12)],
  ];
  /** Срок, выбранный руками, — уже не «этот год» и не «этот месяц» */
  const pickDeadline = (v: string) => {
    setDeadline(v);
    if (!goal) setPeriod('custom');
  };

  const modeFields = (
    <>
      {mode === 'target' && (
        <div className="hgf-cells gl-target-fields">
          {more && <Field label={t('Начальное')} inputMode="decimal" value={tf.start} onChange={tfSet('start')} />}
          <Field label={t('Цель@@target')} inputMode="decimal" value={tf.target} onChange={tfSet('target')} />
          <Field label={t('Единица')} value={tf.unit} placeholder={t('книг, км, ₽…')} onChange={tfSet('unit')} />
          {more && <Field label={t('Шаг кнопок ±')} inputMode="decimal" value={tf.step} onChange={tfSet('step')} />}
          {goal && <Field label={t('Сейчас@@value')} inputMode="decimal" value={tf.current} onChange={tfSet('current')} />}
        </div>
      )}
      {mode === 'stages' && tplStages && tplStages.length > 0 && (
        <div className="hgf-hint gl-tpl-stages">{t('Этапы из шаблона: {list}. Шаги и сроки можно поменять в карточке цели.', { list: tplStages.map((s) => s.title).join(' → ') })}</div>
      )}
      {mode === 'savings' && <SavingsFields draft={sv} onChange={setSv} prev={sv0} deadline={deadline} title={title} />}
    </>
  );

  return (
    <Sheet
      onClose={onClose}
      className="gl-editor"
      width={580}
      size="tall"
      title={goal ? t('Изменить цель') : preset?.areaId && area ? t('Новая цель: {area}', { area: area.name }) : t('Новая цель')}
      dirty={dirty}
      onSave={save}
      primary={{ label: goal ? t('Сохранить') : t('Создать цель'), onClick: save, disabled: !title.trim() }}
    >
      {goal ? (
        <div className="gl-title-row">
          <span className="gl-emoji-big" aria-hidden>
            {emoji || '🎯'}
          </span>
          <Field value={title} placeholder={t('Например, Пробежать полумарафон')} aria-label={t('Название цели')} onChange={setTitle} maxLength={200} />
        </div>
      ) : (
        <div className="gl-quick">
          <Field label={t('Чего хочу?')} value={title} placeholder={t('Например, пробежать 10 км')} onChange={setTitle} autoFocus maxLength={200} enterKeyHint="next" />
          <div className="gl-quick-date">
            <DateField label={t('К какому дню?')} value={deadline || undefined} min={today} optional placeholder={t('Без срока')} onChange={(v) => pickDeadline(v ?? '')} />
            <ChipRow label={t('К какому дню?')}>
              {quickDates.map(([label, v]) => (
                <Chip key={v} selected={deadline === v} onClick={() => pickDeadline(deadline === v ? '' : v)}>
                  {label}
                </Chip>
              ))}
            </ChipRow>
          </div>
          {mode === 'stages' && !tplStages && (
            <div className="gl-quick-step">
              {steps.length > 1 ? (
                <>
                  <FormLabel>{t('Маленькие шаги')}</FormLabel>
                  <ol className="gl-quick-steps">
                    {steps.map((x, i) => (
                      <li key={i}>{x}</li>
                    ))}
                  </ol>
                </>
              ) : (
                <Field
                  label={t('Первый маленький шаг')}
                  value={steps[0] ?? ''}
                  placeholder={t('Что можно сделать за 15 минут?')}
                  maxLength={200}
                  enterKeyHint="done"
                  onChange={(v) => setSteps(v ? [v] : [])}
                  onKeyDown={(e) => {
                    if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
                    e.preventDefault();
                    save();
                  }}
                />
              )}
              <Button kind="quiet" size="m" icon={steps.length > 1 ? <PencilSimple size={16} weight="bold" /> : <Sparkle size={16} weight="fill" />} disabled={!title.trim()} onClick={() => setSplit(true)}>
                {steps.length > 1 ? t('Изменить шаги') : t('Разбить на шаги')}
              </Button>
            </div>
          )}
          {!more && modeFields}
          {!preset?.title && (
            <div className="gl-quick-tpl">
              <FormLabel>{t('Или возьмите готовую')}</FormLabel>
              <ChipRow label={t('Шаблоны целей')}>
                {GOAL_TEMPLATES.map((tpl) => (
                  <Chip key={tpl.id} selected={tplId === tpl.id} icon={<span aria-hidden>{tpl.emoji}</span>} onClick={() => (tplId === tpl.id ? dropTemplate() : applyTemplate(tpl))}>
                    {tpl.title}
                  </Chip>
                ))}
              </ChipRow>
            </div>
          )}
          <button type="button" className={'gl-more-btn' + (more ? ' open' : '')} aria-expanded={more} onClick={() => setMore(!more)}>
            <span className="grow">{t('Подробнее')}</span>
            <small className="ellipsis">{[emoji, area?.name].filter(Boolean).join(' · ')}</small>
            <CaretDown size={14} weight="bold" />
          </button>
        </div>
      )}
      {more && (
        <>
          <div className="gl-emojis" role="group" aria-label={t('Значок')}>
            {GOAL_EMOJIS.map((e) => (
              <button key={e} type="button" aria-pressed={emoji === e} className={'gl-emoji' + (emoji === e ? ' active' : '')} onClick={() => setEmoji(e)}>
                {e}
              </button>
            ))}
            <input className="gl-emoji gl-emoji-input" value={GOAL_EMOJIS.includes(emoji) ? '' : emoji} placeholder="✎" aria-label={t('Свой значок')} onChange={(e) => setEmoji(lastGrapheme(e.target.value))} />
          </div>

          <Field label={t('Зачем мне это')} multiline value={why} placeholder={t('Что изменится, когда я достигну цели? Почему это важно?')} onChange={setWhy} />
          <Field label={t('Чем себя награжу')} value={reward} placeholder={t('Например: новые кроссовки, поездка, вечер в любимом месте')} onChange={(v) => setReward(v.slice(0, 120))} />

          <FormLabel>{t('Сфера жизни')}</FormLabel>
          <div className="gl-area-tiles">
            <Tiles
              label={t('Сфера жизни')}
              value={areaId ?? NO_AREA}
              onChange={(id) => setAreaId(id === NO_AREA ? undefined : id)}
              items={[{ id: NO_AREA, label: t('Без сферы') }, ...areas.map((a) => ({ id: a.id, label: a.name, color: a.color, icon: <span aria-hidden>{a.emoji}</span> }))]}
            />
          </div>

          <FormLabel>{t('Период')}</FormLabel>
          <div className="hgf-chips" role="group" aria-label={t('Период')}>
            {PERIODS.map((p) => (
              <Chip key={p.v} selected={period === p.v} onClick={() => pickPeriod(p.v, 0)}>
                {p.label}
              </Chip>
            ))}
          </div>
          {period !== 'custom' && (
            <div className="gl-shift">
              <Segmented
                label={t('Период')}
                value={String(shift)}
                onChange={(v) => pickPeriod(period, Number(v))}
                options={[
                  { value: '0', label: period === 'year' ? t('Этот год') : period === 'quarter' ? t('Этот квартал') : period === 'month' ? t('Этот месяц') : t('Эта неделя') },
                  { value: '1', label: period === 'week' ? t('Следующая') : t('Следующий') },
                ]}
              />
            </div>
          )}
          <div className="gl-dates">
            <DateField label={t('Начало')} value={start || undefined} onChange={(v) => setStart(v ?? '')} />
            {goal && <DateField label={t('Срок@@goal')} value={deadline || undefined} min={start || undefined} optional placeholder={t('Без срока')} onChange={(v) => setDeadline(v ?? '')} />}
          </div>

          <FormLabel>{t('Важность')}</FormLabel>
          <Segmented
            label={t('Важность')}
            value={String(priority)}
            onChange={(v) => setPriority(Number(v) as GoalPriority)}
            options={GOAL_PRIORITIES.map((p) => ({
              value: String(p.v),
              label: (
                <>
                  {p.v > 0 && <span className={'gl-prio p' + p.v} aria-hidden />}
                  {p.label}
                </>
              ),
            }))}
          />

          <FormLabel>{t('Как считать прогресс')}</FormLabel>
          <div className="gl-modes" role="radiogroup" aria-label={t('Как считать прогресс')}>
            {MODES.map((m) => (
              <button key={m.v} type="button" role="radio" aria-checked={mode === m.v} className={'gl-mode' + (m.v === 'savings' ? ' is-wide' : '') + (mode === m.v ? ' active' : '')} onClick={() => pickMode(m.v)}>
                <b>{m.label}</b>
                <span className="gl-mode-hint">{m.hint}</span>
              </button>
            ))}
          </div>
          {modeFields}
        </>
      )}
      {split && (
        <StepsSheet
          goal={{ title: title.trim(), why: why.trim(), deadline: deadline || undefined, mode }}
          area={area}
          initial={steps}
          onAccept={setSteps}
          onClose={() => setSplit(false)}
        />
      )}
    </Sheet>
  );
}
