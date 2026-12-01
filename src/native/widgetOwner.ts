/** Чьи данные сейчас на устройстве — для виджетов и их действий (логика — в widgetInbox.ts) */
import { get, META_KEY } from '../store/kv';
import { widgetOwner, type Owner } from './widgetInbox';

/** Сохранённый вход (store/cloud.ts): пишется раньше, чем меняется состояние приложения */
const ACCOUNT_KEY = 'sync:account';

const onlyLocal = async () => (await import('../ui/AuthGate')).localOnly();

export async function readOwner(isLocal: () => Promise<boolean> = onlyLocal): Promise<Owner> {
  const [account, meta, local] = await Promise.all([
    get<{ user?: { id?: string } }>(ACCOUNT_KEY),
    get<{ userId?: string; lastSync?: number; cursor?: number }>(META_KEY),
    isLocal(),
  ]);
  return widgetOwner(account, meta, local);
}
