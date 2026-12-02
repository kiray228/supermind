/**
 * Полка «Напомнить»: ряд вариантов (можно несколько) и закреплённое «Не напоминать», своё напоминание,
 * «Как будильник». Для задачи на весь день — «В 9:00 в этот день · Накануне в 20:00 · Своё…» (никогда «00:00»).
 * Черновик меняется только через when.ts (toggleReminder, setReminders, setAlarm).
 * «Своё…» открывается поверх ближайшего родителя с position (на странице «Время» — всей страницы).
 */
import { useRef, useState } from 'react';
import { CaretLeft } from '@phosphor-icons/react';
import { t } from '../../../i18n/index';
import { isAndroidApp, isNative } from '../../../platform';
import { isIOS } from '../../../io/download';
import { confirmDialog } from '../../../ui/dialogs';
import { hapticWarn } from '../../../ui/haptics';
import { useBack } from '../../../ui/overlay/back';
import { Button } from '../../../ui/kit/Button';
import { Chip, ChipRow } from '../../../ui/kit/Chip';
import { Segmented } from '../../../ui/kit/Segmented';
import { Switch } from '../../../ui/kit/Switch';
import { Keypad } from '../../../ui/kit/time/Keypad';
import { numberKey, timeKey, timeStart, timeText, type TimeState } from '../../../ui/kit/time/keypadCore';
import { hm } from '../../../ui/kit/time/tape';
import { useShake, useSlideIn } from '../../../ui/kit/time/useMotion';
import { allDayOffset } from '../../model';
import { exactAlarmState, openExactAlarmSettings } from '../../sync';
import { setAlarm, setReminders, toggleReminder, type WhenCtx, type WhenDraft } from '../../when';
import { remPresets, remShort } from './timeWords';
import '../../../ui/kit/time/time.css';

/** Android 14+: точные будильники выключены по умолчанию — без них будильник может опоздать на несколько минут */
async function askExactAlarms() {
  if (!isAndroidApp() || (await exactAlarmState()) !== 'denied') return;
  if (await confirmDialog(t('Разрешить точные будильники?'), t('Иначе Android может прозвенеть на несколько минут позже. Включите «Будильники и напоминания» для SuperMind.'), { okText: t('Открыть настройки') })) await openExactAlarmSettings();
}

const alarmHint = () =>
  isAndroidApp()
    ? t('Звонит громко и по кругу, пока не выключите, — даже на заблокированном экране')
    : isNative()
      ? t('На iPhone придёт уведомление со звуком — звонить по кругу, как будильник, умеет только приложение для Android')
      : isIOS()
        ? t('Звонит, пока SuperMind открыт. Закрытое приложение на iPhone звонить не может — придёт обычное уведомление')
        : t('Звонит громко и по кругу, пока SuperMind открыт (можно свёрнутым)');

export function ReminderShelf({ draft, ctx, onChange }: { draft: WhenDraft; ctx: WhenCtx; onChange(d: WhenDraft): void }) {
  const [own, setOwn] = useState(false);
  const timed = !!draft.time;
  const presets = remPresets(timed);
  const list = draft.reminders;
  const extra = list.filter((v) => !presets.some((p) => p.v === v));

  if (!draft.date) return <div className="kt-rem"><p className="kt-rep-none">{t('Сначала выберите день')}</p></div>;

  return (
    <div className="kt-rem">
      <div className="kt-rem-row">
        <ChipRow
          label={t('Напомнить')}
          pinned={
            <Chip selected={!list.length} onClick={() => onChange(setReminders(draft, []))}>
              {t('Не напоминать')}
            </Chip>
          }
        >
          {extra.map((v) => (
            <Chip key={v} kind="value" onClick={() => setOwn(true)} onClear={() => onChange(toggleReminder(draft, v))}>
              {remShort(v, timed)}
            </Chip>
          ))}
          {presets.map((p) => (
            <Chip key={p.v} selected={list.includes(p.v)} onClick={() => onChange(toggleReminder(draft, p.v))}>
              {p.label}
            </Chip>
          ))}
          <Chip onClick={() => setOwn(true)}>{t('Своё…')}</Chip>
        </ChipRow>
      </div>
      <p className="kt-rem-sum">
        {list.length ? (
          <>
            {t('Напомню')}: <b>{list.map((v) => remShort(v, timed).toLowerCase()).join(', ')}</b>
          </>
        ) : (
          t('Нет напоминаний')
        )}
      </p>
      <label className="kt-rem-alarm">
        <span>
          {t('Как будильник')}
          <small>{alarmHint()}</small>
        </span>
        <Switch
          checked={!!draft.alarm}
          label={t('Как будильник')}
          onChange={(on) => {
            onChange(setAlarm(draft, on, ctx));
            if (on) void askExactAlarms();
          }}
        />
      </label>
      {own && <OwnReminder timed={timed} onBack={() => setOwn(false)} onAdd={(v) => (onChange(setReminders(draft, [...list, v])), setOwn(false))} />}
    </div>
  );
}

type Unit = 'min' | 'h' | 'd';
const UNIT_MIN: Record<Unit, number> = { min: 1, h: 60, d: 1440 };
/** На весь день: за сколько дней — чипами (длинные слова на казахском и английском не влезают в сегменты) */
const DAYS_BEFORE: { n: number; label: () => string }[] = [
  { n: 0, label: () => t('В этот день') },
  { n: 1, label: () => t('Накануне') },
  { n: 2, label: () => t('За 2 дня') },
  { n: 7, label: () => t('За неделю') },
];

/** Своё напоминание: «за N мин/ч/дн.» (со временем) или «за N дней в ЧЧ:ММ» (на весь день) — цифровым блоком */
function OwnReminder({ timed, onBack, onAdd }: { timed: boolean; onBack(): void; onAdd(v: number): void }) {
  const ref = useSlideIn<HTMLDivElement>();
  // Escape и «назад» — к полке, а не закрыть окно
  useBack(ref, true, onBack);
  const head = useRef<HTMLSpanElement>(null);
  const [n, setN] = useState('');
  const [unit, setUnit] = useState<Unit>('min');
  const [days, setDays] = useState(1);
  const [time, setTime] = useState<TimeState>(() => timeStart());
  const [bad, setBad] = useState(0);
  useShake(() => head.current, bad);

  const offset = timed ? (n ? -Number(n) * UNIT_MIN[unit] : undefined) : time.minutes !== undefined ? allDayOffset(days, hm(time.minutes)) : undefined;
  const key = (k: string) => {
    if (timed) return setN((s) => numberKey(s, k, unit === 'min' ? 999 : unit === 'h' ? 99 : 30));
    const s = timeKey(time, k);
    if (s.bad) {
      hapticWarn();
      setBad(bad + 1);
      return;
    }
    setTime(s);
  };
  // на весь день — крупно только время, какой день — показывает выбранный чип
  const title = timed ? (n ? remShort(offset!, true) : t('За сколько напомнить')) : timeText(time.digits);

  return (
    <div ref={ref} className="kt-tp-cover" role="group" aria-label={t('Своё напоминание')}>
      <div className="kt-tp-cover-head">
        <button type="button" className="kt-tp-back" aria-label={t('Назад')} onClick={onBack}>
          <CaretLeft size={22} weight="bold" />
        </button>
        <span ref={head} className={`kt-tp-cover-title${timed ? ' is-small' : ''}`}>
          {title}
        </span>
        <Button kind="primary" size="m" disabled={offset === undefined || (timed && offset === 0)} onClick={() => offset !== undefined && onAdd(offset)}>
          {t('Добавить')}
        </Button>
      </div>
      <div className="kt-tp-cover-seg">
        {timed ? (
          <Segmented
            label={t('Единица')}
            value={unit}
            onChange={setUnit}
            options={[
              { value: 'min', label: t('мин') },
              { value: 'h', label: t('ч') },
              { value: 'd', label: t('дн.') },
            ]}
          />
        ) : (
          <div className="kt-rem-row">
            <ChipRow label={t('Когда')}>
              {DAYS_BEFORE.map((d) => (
                <Chip key={d.n} selected={days === d.n} onClick={() => setDays(d.n)}>
                  {d.label()}
                </Chip>
              ))}
            </ChipRow>
          </div>
        )}
      </div>
      <Keypad layout={timed ? 'number' : 'time'} onKey={key} />
    </div>
  );
}
