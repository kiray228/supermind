/** Настройки → «Календарь телефона» */
import { useEffect, useState } from 'react';
import { Briefcase, CalendarBlank, CalendarPlus, Repeat } from '@phosphor-icons/react';
import { isIOSApp, isNative } from '../platform';
import { t } from '../i18n/index';
import { ensureTasks, setPrefs, useTasks } from '../tasks/store';
import {
  calendarAccess,
  disableCalendarSync,
  enableCalendarSync,
  enablePhoneEvents,
  exportShiftsIcs,
  exportTasksIcs,
  listPhoneCalendars,
  onPhoneEventsChanged,
  phoneCalendarId,
  setPhoneCalendarId,
  syncCalendar,
  type CalendarAccess,
  type PhoneCalendar,
} from '../tasks/sync';
import { shiftBooks } from '../shifts/model';
import { IconTile } from '../ui/icons';
import { ListRow, ListSection, SelectRow, SwitchRow } from '../ui/list';

export function CalendarPage() {
  const data = useTasks((s) => s.data);
  const [cals, setCals] = useState<PhoneCalendar[]>([]);
  // календарь — свой у каждого телефона (номер календаря на другом устройстве означает другое)
  const [calId, setCalId] = useState(() => (data ? (phoneCalendarId(data) ?? '') : ''));
  const native = isNative();
  // настройки общие для всех устройств, а доступ к календарю у каждого свой — показываем то, что работает здесь
  const [cal, setCal] = useState<CalendarAccess>({ granted: false, writing: false, showing: false });

  useEffect(() => {
    void ensureTasks();
  }, []);
  const refreshCal = () => void calendarAccess().then(setCal).catch(() => undefined);
  useEffect(refreshCal, [data?.prefs.calendarSync, data?.prefs.showPhoneEvents]);
  // вернулись из «Настроек» телефона
  useEffect(() => onPhoneEventsChanged(refreshCal), []);
  useEffect(() => {
    if (cal.writing) void listPhoneCalendars().then((c) => setCals(c.filter((x) => x.writable)));
  }, [cal.writing]);

  if (!data) return null;
  const books = shiftBooks(data);

  return (
    <ListSection
      header={t('Календарь телефона')}
      footer={
        native
          ? isIOSApp() &&
            t('SuperMind меняет только те события, которые создал сам. Если выключить запись, они исчезнут из календаря — на всех ваших устройствах.')
          : t('Автоматическая запись в календарь работает в приложениях для iPhone, iPad и Android. Здесь можно выгрузить задачи файлом .ics — его принимают Календарь iPhone, Google Календарь и Outlook.')
      }
    >
      {native && (
        <>
          <SwitchRow
            icon={<IconTile icon={CalendarBlank} tone="red" size="list" />}
            title={t('Синхронизировать задачи с календарём')}
            subtitle={isIOSApp() ? t('Задачи появятся в «Календаре», а правки оттуда вернутся в задачи') : t('Задачи появятся в Google Календаре, а правки оттуда вернутся в задачи')}
            checked={cal.writing}
            onChange={(v) => void (v ? enableCalendarSync() : disableCalendarSync()).finally(refreshCal)}
          />
          {cal.writing && cals.length > 0 && (
            <SelectRow
              title={t('Календарь')}
              value={calId}
              options={[
                { value: '', label: t('Основной календарь') },
                ...cals.map((c) => ({ value: c.id, label: `${c.name}${c.account && c.account !== c.name ? ` (${c.account})` : ''}` })),
              ]}
              onChange={(v) => {
                setPhoneCalendarId(v || undefined);
                setCalId(v);
                void syncCalendar();
              }}
            />
          )}
          <SwitchRow
            icon={<IconTile icon={Repeat} tone="blue" size="list" />}
            title={t('События телефона')}
            subtitle={isIOSApp() ? t('Показывать события приложения «Календарь» рядом с задачами') : t('Показывать в разделе «Календарь»')}
            checked={cal.showing}
            onChange={(v) => {
              if (v) void enablePhoneEvents().finally(refreshCal);
              else setPrefs({ showPhoneEvents: false });
            }}
          />
        </>
      )}
      <ListRow
        icon={<IconTile icon={CalendarPlus} tone="red" size="list" />}
        title={t('Все задачи в календарь (.ics)')}
        tone="accent"
        onClick={() => void exportTasksIcs(data.tasks.filter((t) => !t.done))}
      />
      {books.length > 0 && (
        <ListRow icon={<IconTile icon={Briefcase} tone="blue" size="list" />} title={t('Смены в календарь (.ics)')} subtitle={t('На год вперёд, с подменами и отпусками')} tone="accent" onClick={() => void exportShiftsIcs(books)} />
      )}
    </ListSection>
  );
}
