import { useEffect, useState } from 'react';
import { addDaysYmd, fromYmd } from '../utils/mapTasks';
import { useTasks } from './store';
import { onPhoneEventsChanged, phoneEvents, type PhoneEvent } from './sync';

/** События календаря телефона за дни from…to; обновляются при возврате в приложение и изменениях в календаре */
export function usePhoneEvents(from: string, to: string): PhoneEvent[] {
  const show = useTasks((s) => s.data?.prefs.showPhoneEvents);
  const [events, setEvents] = useState<PhoneEvent[]>([]);
  useEffect(() => {
    let alive = true;
    const load = () =>
      void phoneEvents(fromYmd(from).getTime(), fromYmd(addDaysYmd(to, 1)).getTime())
        .then((e) => alive && setEvents(e))
        .catch(() => undefined);
    load();
    const off = onPhoneEventsChanged(load);
    return () => {
      alive = false;
      off();
    };
  }, [from, to, show]);
  return events;
}
