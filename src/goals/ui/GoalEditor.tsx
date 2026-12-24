import { useState } from 'react';
import { toast } from '../../store/appStore';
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
import { addGoal, openGoal, updateGoal } from '../store';
import { Sheet } from './parts';
import { SavingsFields } from './Savings';
import { LOCALE, t } from '../../i18n/index';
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

/** Создание и редактирование цели */
export function GoalEditor({ data, goal, preset, onClose }: { data: GoalsData; goal?: Goal; preset?: Partial<Goal>; onClose: () => void }) {
  const init = goal ?? preset ?? {};
  const today = todayYmd();
  const firstRange = periodRange(init.period ?? 'year', today)!;
  const [title, setTitle] = useState(init.title ?? '');
  const [emoji, setEmoji] = useState(init.emoji ?? '🎯');
  const [why, setWhy] = useState(init.why ?? '');
  const [reward, setReward] = useState(init.reward ?? '');
  const [areaId, setAreaId] = useState<string | undefined>(init.areaId);
  const [period, setPeriod] = useState<GoalPeriod>(init.period ?? 'year');
  const [shift, setShift] = useState(0);
  const [start, setStart] = useState(init.start ?? firstRange.start);
  const [deadline, setDeadline] = useState(init.deadline ?? (init.period === 'custom' ? '' : firstRange.end));
  const [priority, setPriority] = useState<GoalPriority>(init.priority ?? 0);
  const [mode, setMode] = useState<ProgressMode>(init.mode ?? 'stages');
  // этапы из шаблона (их правят потом, в карточке цели)
  const [tplStages, setTplStages] = useState<Goal['stages'] | null>(null);
  const [tplId, setTplId] = useState<string | null>(null);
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
  const snap = JSON.stringify([title, emoji, why, reward, areaId, period, start, deadline, priority, mode, tf, sv]);
  const [first] = useState(snap);
  const dirty = snap !== first && (!!goal || !!title.trim());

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

  /** Заполнить форму шаблоном (название, «зачем», сфера, период, способ счёта, этапы) */
  const applyTemplate = (tpl: GoalTemplate) => {
    const p = presetFromTemplate(tpl, data.areas.map((a) => a.id));
    setTplId(tpl.id);
    setTitle(p.title ?? '');
    setEmoji(p.emoji ?? '🎯');
    setWhy(p.why ?? '');
    setAreaId(p.areaId);
    pickPeriod(p.period ?? 'year', 0);
    setMode(p.mode ?? 'stages');
    if (p.target) setTf({ start: String(p.target.start), target: String(p.target.target), current: String(p.target.start), step: String(p.target.step), unit: p.target.unit });
    setTplStages(p.stages ?? null);
  };

  const num = (v: string, def = 0) => {
    // «10 000» и «4,5»: пробелы — разделители разрядов, запятая — дробь
    const t = v.replace(/\s/g, '').replace(',', '.').replace(/^[−–]/, '-');
    const n = Number(t);
    return t && Number.isFinite(n) ? n : def;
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
      const g = addGoal({ ...preset, ...(tplStages && mode === 'stages' ? { stages: tplStages } : {}), ...patch, ...(mode === 'target' ? { target: { ...target, current: target.start } } : {}) });
      onClose();
      if (g) openGoal(g.id);
    }
  };

  const areas = sortedAreas(data);

  return (
    <Sheet
      onClose={onClose}
      className="gl-editor"
      width={580}
      size="tall"
      title={goal ? t('Изменить цель') : t('Новая цель')}
      dirty={dirty}
      onSave={save}
      primary={{ label: goal ? t('Сохранить') : t('Создать цель'), onClick: save, disabled: !title.trim() }}
    >
      {!goal && !preset?.title && (
        <ChipRow label={t('Шаблоны целей')}>
          {GOAL_TEMPLATES.map((tpl) => (
            <Chip key={tpl.id} selected={tplId === tpl.id} icon={<span aria-hidden>{tpl.emoji}</span>} onClick={() => applyTemplate(tpl)}>
              {tpl.title}
            </Chip>
          ))}
        </ChipRow>
      )}
      <div className="gl-title-row">
        <span className="gl-emoji-big" aria-hidden>
          {emoji || '🎯'}
        </span>
        <Field value={title} placeholder={t('Например, Пробежать полумарафон')} aria-label={t('Название цели')} onChange={setTitle} autoFocus={!goal} maxLength={200} />
      </div>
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
        <DateField label={t('Срок@@goal')} value={deadline || undefined} min={start || undefined} optional placeholder={t('Без срока')} onChange={(v) => setDeadline(v ?? '')} />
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
      {mode === 'target' && (
        <div className="hgf-cells gl-target-fields">
          <Field label={t('Начальное')} inputMode="decimal" value={tf.start} onChange={tfSet('start')} />
          <Field label={t('Цель@@target')} inputMode="decimal" value={tf.target} onChange={tfSet('target')} />
          <Field label={t('Единица')} value={tf.unit} placeholder={t('книг, км, ₽…')} onChange={tfSet('unit')} />
          <Field label={t('Шаг кнопок ±')} inputMode="decimal" value={tf.step} onChange={tfSet('step')} />
          {goal && <Field label={t('Сейчас@@value')} inputMode="decimal" value={tf.current} onChange={tfSet('current')} />}
        </div>
      )}
      {mode === 'stages' && tplStages && tplStages.length > 0 && (
        <div className="hgf-hint gl-tpl-stages">{t('Этапы из шаблона: {list}. Шаги и сроки можно поменять в карточке цели.', { list: tplStages.map((s) => s.title).join(' → ') })}</div>
      )}
      {mode === 'savings' && <SavingsFields draft={sv} onChange={setSv} prev={sv0} deadline={deadline} title={title} />}
    </Sheet>
  );
}
