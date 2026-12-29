/** Настройки → «Напоминания и день»: уведомления, напоминания по умолчанию, брифинг, ритуал дня */
import { useEffect, useState } from 'react';
import { Alarm, BellRinging, Eye as EyeIcon, PaperPlaneTilt, SpeakerHigh, SunHorizon } from '@phosphor-icons/react';
import { isAndroidApp, isNative } from '../platform';
import { t } from '../i18n/index';
import { isIOS } from '../io/download';
import { ALLDAY_REMINDER_OPTIONS, TIMED_REMINDER_OPTIONS } from '../tasks/model';
import { ensureTasks, setPrefs, useTasks } from '../tasks/store';
import { playDoneSound } from '../tasks/doneSound';
import {
  alarmFullScreen,
  exactAlarmState,
  financeActive,
  notifyPermission,
  openAlarmFullScreenSettings,
  openExactAlarmSettings,
  openNotifySettings,
  requestNotifyPermission,
  SPEND_REMINDER_DEFAULT,
  STREAK_SAVER_DEFAULT,
  systemAlarms,
  testAlarm,
  testNotification,
  type NotifyPermission,
} from '../tasks/sync';
import { PushCard } from '../ui/AccountCard';
import { IconTile } from '../ui/icons';
import { ListRow, ListSection, SelectRow, SwitchRow } from '../ui/list';

const PERM_SHORT: Record<NotifyPermission, string> = {
  granted: t('Разрешены'),
  denied: t('Запрещены'),
  prompt: t('Не разрешены'),
  unsupported: t('Недоступны'),
};

export function DayPage() {
  const data = useTasks((s) => s.data);
  const [perm, setPerm] = useState<NotifyPermission | null>(null);
  const [exact, setExact] = useState<'granted' | 'denied' | 'n/a'>('n/a');
  const [fullScreen, setFullScreen] = useState<'granted' | 'denied' | 'n/a'>('n/a');
  // «Записать траты?» по умолчанию — только у тех, кто ведёт траты (как в tasks/sync.spendReminderTime)
  const [finActive, setFinActive] = useState(false);
  useEffect(() => {
    void import('../finance/store')
      .then((m) => m.ensureFinance())
      .then((d) => setFinActive(financeActive(d.transactions)))
      .catch(() => undefined);
  }, []);
  const native = isNative();
  // будильники — свой плагин только в приложении для Android
  const android = isAndroidApp();
  const [systemAlarm, setSystemAlarm] = useState(android);

  useEffect(() => {
    void ensureTasks();
    void systemAlarms().then(setSystemAlarm);
    const look = () => {
      void notifyPermission().then(setPerm);
      void exactAlarmState().then(setExact);
      void alarmFullScreen().then(setFullScreen);
    };
    look();
    // вернулись из настроек телефона — показать, что там теперь
    const back = () => {
      if (document.visibilityState === 'visible') look();
    };
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
  }, []);

  if (!data) return null;
  const p = data.prefs;
  const one = (arr: number[]) => (arr.length ? String(arr[0]) : 'none');
  const fromSel = (v: string) => (v === 'none' ? [] : [Number(v)]);

  return (
    <>
      <ListSection
        header={t('Задачи и напоминания')}
        footer={
          !native &&
          (isIOS()
            ? t('iPhone: уведомления работают, когда SuperMind добавлен на экран «Домой» (iOS 16.4+) и запущен. Чтобы напоминание пришло даже при закрытом приложении, добавьте задачи в Календарь iPhone — он напомнит сам.')
            : t('В браузере напоминания приходят, пока вкладка или установленное приложение открыто. В APK для Android напоминания работают всегда.'))
        }
      >
        <SwitchRow
          icon={<IconTile icon={BellRinging} tone="red" size="list" />}
          title={t('Напоминания')}
          subtitle={t('О задачах и привычках')}
          checked={p.notify}
          onChange={(v) => setPrefs({ notify: v })}
        />
        <SwitchRow
          icon={<IconTile icon={SpeakerHigh} tone="green" size="list" />}
          title={t('Звук выполнения')}
          subtitle={t('Короткий сигнал, когда отмечаете задачу. В беззвучном режиме телефона молчит')}
          checked={p.doneSound !== false}
          onChange={(v) => {
            setPrefs({ doneSound: v });
            // включили — сразу дать услышать
            if (v) playDoneSound(true);
          }}
        />
        {perm && (
          <ListRow
            icon={<IconTile icon={EyeIcon} tone="gray" size="list" />}
            title={t('Уведомления')}
            subtitle={perm === 'denied' ? (native ? t('Запрещены') : t('Включите в настройках телефона или браузера')) : undefined}
            value={perm === 'prompt' || (native && perm === 'denied') ? undefined : PERM_SHORT[perm]}
            trailing={
              perm === 'prompt' ? (
                <button className="btn btn-sm btn-tinted" onClick={async () => setPerm(await requestNotifyPermission())}>
                  {t('Разрешить')}
                </button>
              ) : native && perm === 'denied' ? (
                <button className="btn btn-sm btn-tinted" onClick={() => void openNotifySettings()}>
                  {t('Открыть настройки')}
                </button>
              ) : undefined
            }
          />
        )}
        {native && perm === 'granted' && (
          <ListRow icon={<IconTile icon={PaperPlaneTilt} tone="blue" size="list" />} title={t('Отправить проверочное')} chevron onClick={() => void testNotification()} />
        )}
        {android && exact === 'denied' && (
          <ListRow
            icon={<IconTile icon={Alarm} tone="orange" size="list" />}
            title={t('Точные будильники выключены')}
            subtitle={t('Напоминания и будильники могут опаздывать почти на час')}
            trailing={
              <button className="btn btn-sm btn-tinted" onClick={() => void openExactAlarmSettings().then(() => exactAlarmState().then(setExact))}>
                {t('Включить')}
              </button>
            }
          />
        )}
        {android && fullScreen === 'denied' && (
          <ListRow
            icon={<IconTile icon={Alarm} tone="orange" size="list" />}
            title={t('Будильник не откроется на заблокированном экране')}
            subtitle={t('Разрешите «Полноэкранные уведомления» — звонить он будет и так')}
            trailing={
              <button className="btn btn-sm btn-tinted" onClick={() => void openAlarmFullScreenSettings().then(() => alarmFullScreen().then(setFullScreen))}>
                {t('Разрешить')}
              </button>
            }
          />
        )}
        <ListRow
          icon={<IconTile icon={Alarm} tone="orange" size="list" />}
          title={t('Проверить будильник')}
          subtitle={systemAlarm ? t('Напоминание-будильник: включается в окне даты задачи → «Как будильник»') : t('Звонит, пока SuperMind открыт. Включается в окне даты задачи → «Как будильник»')}
          chevron
          onClick={() => void testAlarm()}
        />
      </ListSection>

      <PushCard />

      <ListSection
        header={t('По умолчанию@@section')}
        footer={t('Настойчивое напоминание повторяется 3 раза, пока задача не выполнена. Утренний брифинг — план на день в уведомлении. «Серия под угрозой» — одно вечернее напоминание, если серия активных дней от 2 дней, а сегодня ещё ничего не отмечено.')}
      >
        <SelectRow
          title={t('Задачи со временем')}
          value={one(p.timedReminders)}
          options={[{ value: 'none', label: t('Без напоминания') }, ...TIMED_REMINDER_OPTIONS.map((o) => ({ value: String(o.v), label: o.label }))]}
          onChange={(v) => setPrefs({ timedReminders: fromSel(v) })}
        />
        <SelectRow
          title={t('Задачи на весь день')}
          value={one(p.allDayReminders)}
          options={[{ value: 'none', label: t('Без напоминания') }, ...ALLDAY_REMINDER_OPTIONS.map((o) => ({ value: String(o.v), label: o.label }))]}
          onChange={(v) => setPrefs({ allDayReminders: fromSel(v) })}
        />
        <SelectRow
          title={t('Настойчивое')}
          value={String(p.nag)}
          options={[{ value: '0', label: t('Выключено') }, ...[5, 10, 15, 30].map((n) => ({ value: String(n), label: t('Каждые {n} мин', { n }) }))]}
          onChange={(v) => setPrefs({ nag: Number(v) })}
        />
        <SelectRow
          title={t('Утренний брифинг')}
          value={p.briefing ?? '08:00'}
          options={[
            { value: '', label: t('Выключен') },
            ...['06:00', '06:30', '07:00', '07:30', '08:00', '08:30', '09:00', '09:30', '10:00'].map((hm) => ({ value: hm, label: t('В {time}', { time: hm }) })),
          ]}
          onChange={(v) => setPrefs({ briefing: v })}
        />
        <SelectRow
          title={t('Серия под угрозой')}
          value={p.streakSaver ?? (perm === 'granted' ? STREAK_SAVER_DEFAULT : '')}
          options={[
            { value: '', label: t('Выключено') },
            ...['19:00', '19:30', '20:00', '20:30', '21:00', '21:30', '22:00'].map((hm) => ({ value: hm, label: t('В {time}', { time: hm }) })),
          ]}
          onChange={(v) => setPrefs({ streakSaver: v })}
        />
        <SelectRow
          title={t('Записать траты')}
          subtitle={t('Вечером, если за день не записано ни одной траты')}
          value={p.spendReminder ?? (perm === 'granted' && finActive ? SPEND_REMINDER_DEFAULT : '')}
          options={[
            { value: '', label: t('Выключено') },
            ...['19:00', '20:00', '20:30', '21:00', '21:30', '22:00', '22:30', '23:00'].map((hm) => ({ value: hm, label: t('В {time}', { time: hm }) })),
          ]}
          onChange={(v) => setPrefs({ spendReminder: v })}
        />
      </ListSection>

      <ListSection
        header={t('Ритуал дня')}
        footer={t('Утром на «Сегодня» — разобрать хвосты, проверить, помещается ли день, и задать настрой. Вечером — итоги, несделанное на завтра, привычки и настроение. «Конец дня» нужен, чтобы предупредить о перегрузке: дел больше, чем времени.')}
      >
        <SwitchRow
          icon={<IconTile icon={SunHorizon} tone="orange" size="list" />}
          title={t('Утром и вечером')}
          subtitle={t('Карточка «Спланировать день» и «Закрыть день»')}
          checked={p.ritual !== false}
          onChange={(v) => setPrefs({ ritual: v })}
        />
        <SelectRow
          title={t('Конец дня')}
          value={p.dayEnd ?? '22:00'}
          options={['19:00', '20:00', '21:00', '22:00', '23:00', '24:00'].map((hm) => ({ value: hm, label: t('В {time}', { time: hm }) }))}
          onChange={(v) => setPrefs({ dayEnd: v })}
        />
      </ListSection>
    </>
  );
}
