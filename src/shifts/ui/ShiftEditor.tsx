/** Окно графика смен: схема с живым предпросмотром, первая смена, часы, имя и цвет, напоминания, ставка */
import { useMemo, useState } from 'react';
import { Backspace, Briefcase } from '@phosphor-icons/react';
import { curSymbol } from '../../finance/model';
import { DeleteAsk, FormLabel, SwitchLine } from '../../habits/sheetParts';
import { useMainCurrency } from '../../habits/quitText';
import { nw, t } from '../../i18n/index';
import { durationLabel, LIST_COLORS, mondayOf } from '../../tasks/model';
import { askAlarmPermissions, askNotifyIfNeeded } from '../../tasks/sync';
import { useTasks } from '../../tasks/store';
import { hapticSelection } from '../../ui/haptics';
import { askChoice } from '../../ui/dialogs';
import { Chip } from '../../ui/kit/Chip';
import { DateField } from '../../ui/kit/date/DateField';
import { Field } from '../../ui/kit/Field';
import { Segmented } from '../../ui/kit/Segmented';
import { Stepper } from '../../ui/kit/Stepper';
import { TimeField } from '../../ui/kit/time/TimeField';
import { Sheet } from '../../ui/sheet/Sheet';
import { addDaysYmd, todayYmd } from '../../utils/mapTasks';
import { uid } from '../../utils/tree';
import type { PresetId, ShiftCode, ShiftPlan, WorkCode } from '../model';
import { block, blockOf, bookOf, changeScheme, codesIn, defaultStart, EVE_TIME, hoursFor, MAX_CYCLE, PRESETS, presetOf, sameScheme, spanOf } from '../model';
import { putPlan, removePlan } from '../store';
import { kindLetter, kindName, presetName, rangeText, watchName } from '../text';
import { planColor, ShiftGrid, ShiftMark } from './parts';

/** Готовая схема, вахта со своими числами или свой цикл */
type Mode = PresetId | 'watch' | 'own';
const isWatch = (m: Mode) => m === 'w15' || m === 'w30' || m === 'watch';
/** Чем можно набрать свой цикл */
const PALETTE: ShiftCode[] = ['d', 'e', 'n', 'f', 'o'];

function modeOf(cycle: ShiftCode[]): Mode {
  const p = presetOf(cycle);
  if (p) return p;
  const b = blockOf(cycle);
  return b && b.work >= 7 && b.rest >= 7 ? 'watch' : 'own';
}

/** Новый график: первый — свой, поэтому занимает время и напоминает; второй чаще чужой (муж, жена) — только показывается */
function blank(others: ShiftPlan[]): ShiftPlan {
  const first = !others.length;
  const cycle = block('d', 2, 2);
  const now = Date.now();
  return {
    id: uid(),
    name: first ? t('Работа') : '',
    color: LIST_COLORS.find((c) => !others.some((o) => o.color === c)) ?? LIST_COLORS[0],
    cycle,
    start: defaultStart(cycle),
    hours: {},
    remind: first ? [60] : [],
    ...(first ? {} : { busy: false }),
    createdAt: now,
    updatedAt: now,
  };
}

export function ShiftEditor({ plan, onClose, onSaved }: { plan?: ShiftPlan; onClose: () => void; onSaved?: (id: string) => void }) {
  const others = useTasks((s) => s.data?.shifts);
  const days = useTasks((s) => s.data?.shiftDays);
  const [first] = useState<ShiftPlan>(() => plan ?? blank(others ?? []));
  const [d, setD] = useState<ShiftPlan>(first);
  const [mode, setMode] = useState<Mode>(() => modeOf(first.cycle));
  /** часы трогали руками — готовая схема их больше не подставляет */
  const [ownHours, setOwnHours] = useState(!!plan);
  const [ownStart, setOwnStart] = useState(!!plan);
  const [rateText, setRateText] = useState(() => (first.rate ? String(first.rate.v) : ''));
  const [ask, setAsk] = useState(false);
  const cur = useMainCurrency(!!d.rate || !!rateText) ?? d.rate?.cur ?? null;
  const today = todayYmd();
  const up = (patch: Partial<ShiftPlan>) => setD((x) => ({ ...x, ...patch }));

  const setCycle = (cycle: ShiftCode[], m: Mode) => {
    setMode(m);
    up({
      cycle,
      ...(ownStart ? {} : { start: defaultStart(cycle, today) }),
      // пятидневка — обычный рабочий день, сменные — двенадцать часов
      ...(ownHours ? {} : { hours: m === '5x2' ? { d: { from: '09:00', to: '18:00' } } : {} }),
    });
  };
  const pick = (id: PresetId) => {
    const p = PRESETS.find((x) => x.id === id)!;
    // «2/2» в ночь → «3/3»: ночь остаётся
    const code = p.one ? blockOf(d.cycle)?.code : undefined;
    const b = blockOf(p.cycle);
    setCycle(code && b && code !== 'f' ? block(code, b.work, b.rest) : p.cycle, id);
  };
  const bl = blockOf(d.cycle);
  const one = mode !== 'own' && mode !== 'dn' && mode !== 'f2' && mode !== 'f3' && bl;
  const setHours = (code: WorkCode, patch: { from?: string; to?: string }) => {
    setOwnHours(true);
    const h = { ...hoursFor(d, code), ...patch };
    // «2/2» с 20:00 до 08:00 — это ночные, а не дневные: буква и счёт ночных должны быть верными
    const night = spanOf(h).start >= 17 * 60 && spanOf(h).start + spanOf(h).dur > 1440 + 3 * 60;
    if (one && code === 'd' && night) return up({ cycle: block('n', one.work, one.rest), hours: { ...d.hours, d: undefined, n: h } });
    up({ hours: { ...d.hours, [code]: h } });
  };
  const toggleRemind = (m: number) => {
    const list = d.remind ?? [];
    up({ remind: list.includes(m) ? list.filter((x) => x !== m) : [...list, m].sort((a, b) => a - b) });
  };
  const setRate = (v: string) => {
    const clean = v.replace(',', '.').replace(/[^0-9.]/g, '');
    setRateText(clean);
  };

  const canSave = codesIn(d.cycle).length > 0;
  const dirty = d !== first || rateText !== (first.rate ? String(first.rate.v) : '');
  /** как запишется: без пустых полей */
  const clean = (): ShiftPlan => {
    const out: ShiftPlan = { ...d, name: d.name.trim() || t('Работа') };
    const hours = Object.fromEntries(Object.entries(d.hours).filter(([, h]) => h?.from && h.to));
    out.hours = hours;
    const v = parseFloat(rateText);
    if (v > 0) out.rate = { v, per: d.rate?.per ?? 'h', cur: cur ?? d.rate?.cur ?? 'USD' };
    else delete out.rate;
    if (!out.until) delete out.until;
    if (!out.eve) delete out.eve;
    if (!out.alarm || !out.remind?.length) delete out.alarm;
    return out;
  };
  const save = async () => {
    if (!canSave) return;
    let next = clean();
    // схему сменили посреди работы: прошлые смены и итоги месяцев не должны переписаться молча
    if (plan && !sameScheme(next, plan) && plan.start < today) {
      const a = await askChoice(t('С какого дня действует новая схема?'), t('Если с сегодняшнего, прошлые смены и итоги останутся как были.'), [
        { id: 'now', label: t('С сегодняшнего дня'), primary: true },
        { id: 'all', label: t('Пересчитать весь график') },
      ]);
      if (!a) return;
      const { cycle, start, hours } = next;
      if (a === 'now') next = changeScheme({ ...next, cycle: plan.cycle, start: plan.start, hours: plan.hours, past: plan.past }, { cycle, start, hours }, today, uid);
      else delete next.past;
    }
    putPlan(next);
    if (next.alarm) void askAlarmPermissions();
    else if (next.remind?.length || next.eve) void askNotifyIfNeeded();
    onClose();
    onSaved?.(next.id);
  };

  // предпросмотр: четыре недели, начиная с текущей (или с недели первой смены, если она позже)
  const from = mondayOf(d.start > today ? d.start : today);
  const book = useMemo(() => bookOf({ ...d, cycle: d.cycle.length ? d.cycle : ['o'] }, plan ? (days ?? []) : []), [d, days, plan]);
  const work = one || null;

  return (
    <>
      <Sheet
        title={plan ? t('Настроить график') : t('Новый график смен')}
        size="tall"
        width={520}
        className="shf-sheet"
        onClose={onClose}
        dirty={dirty}
        onSave={canSave ? () => void save() : undefined}
        secondary={plan && { label: t('Удалить'), danger: true, onClick: () => setAsk(true) }}
        primary={{ label: plan ? t('Сохранить') : t('Готово'), onClick: () => void save(), disabled: !canSave }}
      >
        <div style={planColor(d.color)}>
          <FormLabel>{t('Схема')}</FormLabel>
          <div className="hgf-chips" role="group" aria-label={t('Схема')}>
            {PRESETS.map((p) => (
              <Chip key={p.id} selected={mode === p.id} onClick={() => pick(p.id)}>
                {presetName(p.id)}
              </Chip>
            ))}
            {mode === 'watch' && bl && (
              <Chip selected onClick={() => {}}>
                {watchName(bl.work, bl.rest)}
              </Chip>
            )}
            <Chip selected={mode === 'own'} onClick={() => mode !== 'own' && setCycle([], 'own')}>
              {t('Своя')}
            </Chip>
          </div>

          {mode === 'own' && <Builder cycle={d.cycle} onChange={(c) => setCycle(c, 'own')} />}
          {isWatch(mode) && bl && (
            <div className="shf-watch">
              <span>{t('На вахте')}</span>
              <Stepper label={t('На вахте')} value={bl.work} min={1} max={60} format={(n) => nw(n, 'день', 'дня', 'дней')} onChange={(n) => setCycle(block(bl.code, n, bl.rest), modeOfWatch(n, bl.rest))} />
              <span>{t('Дома')}</span>
              <Stepper label={t('Дома')} value={bl.rest} min={1} max={60} format={(n) => nw(n, 'день', 'дня', 'дней')} onChange={(n) => setCycle(block(bl.code, bl.work, n), modeOfWatch(bl.work, n))} />
            </div>
          )}
          {work && (
            <div className="shf-gap">
              <Segmented
                label={t('Какие смены')}
                value={work.code === 'n' ? 'n' : work.code === 'f' ? 'f' : 'd'}
                onChange={(c: 'd' | 'n' | 'f') => up({ cycle: block(c, work.work, work.rest) })}
                options={(['d', 'n', 'f'] as const).map((c) => ({ value: c, label: kindName(c) }))}
              />
            </div>
          )}

          <div className="shf-prev-head">
            <span>{t('Ближайшие 4 недели')}</span>
            <small>{rangeText(from, addDaysYmd(from, 27))}</small>
          </div>
          <ShiftGrid book={book} from={from} weeks={4} label={t('Ближайшие 4 недели')} />
          <Legend codes={codesIn(d.cycle)} />

          <div className="shf-fields">
            <DateField
              label={mode === 'own' ? t('Первый день цикла') : t('Первая смена')}
              value={d.start}
              onChange={(v) => {
                if (!v) return;
                setOwnStart(true);
                up({ start: v });
              }}
            />
            {plan && <DateField label={t('Последний день графика')} value={d.until} min={d.start} optional placeholder={t('Без конца')} onChange={(v) => up({ until: v })} />}
          </div>

          {codesIn(d.cycle).map((c) => {
            const h = hoursFor(d, c);
            return (
              <div key={c}>
                <FormLabel>
                  {codesIn(d.cycle).length > 1 ? kindName(c) : t('Часы смены')} · {durationLabel(spanOf(h).dur)}
                </FormLabel>
                <div className="hgf-cells shf-hours">
                  <TimeField label={t('Начало')} value={h.from} onChange={(v) => v && setHours(c, { from: v })} />
                  <TimeField label={t('Конец')} value={h.to} onChange={(v) => v && setHours(c, { to: v })} />
                </div>
              </div>
            );
          })}

          <FormLabel>{t('Название')}</FormLabel>
          <Field value={d.name} placeholder={t('Например, «Работа» или «Смены мужа»')} aria-label={t('Название')} maxLength={40} enterKeyHint="done" onChange={(v) => up({ name: v })} />
          <div className="hb-colors" role="radiogroup" aria-label={t('Цвет')}>
            {LIST_COLORS.map((c) => (
              <button key={c} type="button" role="radio" aria-checked={c === d.color} className={`hb-color${c === d.color ? ' on' : ''}`} onClick={() => up({ color: c })} aria-label={c}>
                <i style={{ background: c }} />
              </button>
            ))}
          </div>

          <FormLabel>{t('Напомнить о смене')}</FormLabel>
          <div className="hgf-chips" role="group" aria-label={t('Напомнить о смене')}>
            <Chip selected={!!d.remind?.includes(60)} onClick={() => toggleRemind(60)}>
              {t('За час')}
            </Chip>
            <Chip selected={!!d.remind?.includes(120)} onClick={() => toggleRemind(120)}>
              {t('За 2 часа')}
            </Chip>
            <Chip selected={!!d.eve} onClick={() => up({ eve: d.eve ? undefined : EVE_TIME })}>
              {t('Вечером накануне')}
            </Chip>
          </div>
          {d.eve && (
            <div className="shf-gap">
              <TimeField label={t('Накануне в')} value={d.eve} onChange={(v) => v && up({ eve: v })} />
            </div>
          )}
          {!!d.remind?.length && <SwitchLine label={t('Как будильник')} sub={t('Звонит, пока не выключите. Вечером накануне — обычное уведомление')} checked={!!d.alarm} onChange={(on) => up({ alarm: on })} />}

          <FormLabel>{t('В планах дня')}</FormLabel>
          <SwitchLine label={t('Смена занимает моё время')} sub={t('«Разложить по времени» не поставит дела на часы смены')} checked={d.busy !== false} onChange={(on) => up({ busy: on ? undefined : false })} />

          <FormLabel>{cur ? t('Ставка, {cur}', { cur: curSymbol(cur) }) : t('Ставка')}</FormLabel>
          <div className="shf-rate">
            <Field value={rateText} inputMode="decimal" placeholder={t('Необязательно')} aria-label={t('Ставка')} maxLength={12} onChange={setRate} />
            <Segmented
              label={t('Ставка')}
              value={d.rate?.per ?? 'h'}
              onChange={(per: 'h' | 's') => up({ rate: { v: parseFloat(rateText) || 0, per, cur: d.rate?.cur ?? cur ?? 'USD' } })}
              options={[
                { value: 'h', label: t('за час') },
                { value: 's', label: t('за смену') },
              ]}
            />
          </div>
          <div className="hgf-hint">{t('Посчитаем примерный заработок за месяц. В «Финансы» ничего не записывается.')}</div>
        </div>
      </Sheet>
      {ask && plan && (
        <DeleteAsk
          title={t('Удалить график смен?')}
          root={{ icon: <Briefcase size={22} weight="fill" color={plan.color} />, title: plan.name, sub: t('График смен') }}
          lose={[t('Подмены, отпуска и итоги этого графика')]}
          keep={[t('Задачи и события останутся')]}
          onYes={() => {
            onClose();
            removePlan(plan.id);
          }}
          onClose={() => setAsk(false)}
        />
      )}
    </>
  );
}

const modeOfWatch = (work: number, rest: number): Mode => (work === rest && work === 15 ? 'w15' : work === rest && work === 30 ? 'w30' : 'watch');

/** Что значат буквы предпросмотра */
function Legend({ codes }: { codes: WorkCode[] }) {
  return (
    <div className="shf-legend">
      {codes.map((c) => (
        <span key={c}>
          <ShiftMark kind={c} /> {kindName(c)}
        </span>
      ))}
    </div>
  );
}

/** Свой цикл: касание добавляет день в конец, стрелка убирает последний */
function Builder({ cycle, onChange }: { cycle: ShiftCode[]; onChange: (c: ShiftCode[]) => void }) {
  const add = (c: ShiftCode) => {
    if (cycle.length >= MAX_CYCLE) return;
    hapticSelection();
    onChange([...cycle, c]);
  };
  return (
    <div className="shf-build">
      <div className="shf-build-row">
        <div className="shf-cycle" aria-label={t('Цикл: {n}', { n: nw(cycle.length, 'день', 'дня', 'дней') })} role="img">
          {cycle.map((c, i) => (
            <i key={i} className="shf-mark" data-k={c}>
              {c === 'o' ? '·' : kindLetter(c)}
            </i>
          ))}
          {!cycle.length && <span className="shf-cycle-empty">{t('Соберите цикл: какие дни идут подряд')}</span>}
        </div>
        <button type="button" className="shf-back" onClick={() => onChange(cycle.slice(0, -1))} disabled={!cycle.length} aria-label={t('Убрать последний день')}>
          <Backspace size={22} />
        </button>
      </div>
      <div className="hgf-chips" role="group" aria-label={t('Добавить день')}>
        {PALETTE.map((c) => (
          <Chip key={c} icon={c === 'o' ? undefined : <ShiftMark kind={c} />} onClick={() => add(c)}>
            {kindName(c)}
          </Chip>
        ))}
      </div>
      <div className="hgf-hint">{cycle.length ? t('Цикл: {n}, потом всё сначала', { n: nw(cycle.length, 'день', 'дня', 'дней') }) : t('Коснитесь дней по порядку: например, две дневные, две ночные, четыре выходных')}</div>
    </div>
  );
}
