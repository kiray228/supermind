/**
 * Приглашение в общий список или семейный бюджет: ссылка → кто и куда приглашает → «Присоединиться».
 * Без входа код ждёт в sessionStorage; экран входа показывает, кто приглашает (AuthGate).
 */
import { api, useCloud } from '../store/cloud';
import { toast, useApp } from '../store/appStore';
import { quoted, t } from '../i18n/index';
import { confirmDialog } from '../ui/dialogs';
import { parseInviteToken, PENDING_INVITE_EVENT } from '../share/link';
import { errText } from './errors';

const PENDING = 'sm-open-invite';

export interface Invite {
  kind: 'list' | 'budget';
  name: string;
  emoji: string;
  color: string;
  /** имя того, кто приглашает */
  owner: string;
  people: number;
}
/** Что за приглашение. Работает и без входа */
export const previewInvite = (token: string) => api<Invite>(`/invites/${token}`);

/** Приглашение, которое ждёт входа: в адресе или уже запомнено */
export function pendingInvite(): string | null {
  const m = parseInviteToken(location.hash);
  if (m) return m;
  try {
    return sessionStorage.getItem(PENDING);
  } catch {
    return null;
  }
}

function remember(token: string) {
  try {
    sessionStorage.setItem(PENDING, token);
  } catch {
    /* без хранилища — откроют ссылку ещё раз */
  }
  window.dispatchEvent(new Event(PENDING_INVITE_EVENT));
}

let asking = '';
/** Открыть приглашение: показать, куда зовут, и присоединиться по согласию */
export async function openInvite(token: string): Promise<void> {
  if (!useCloud.getState().account) {
    remember(token);
    toast(t('Войдите в аккаунт — приглашение откроется сразу после входа'));
    return;
  }
  // ссылку нажали дважды — вопрос один
  if (asking === token) return;
  asking = token;
  try {
    const v = await previewInvite(token);
    const name = quoted(v.name || (v.kind === 'list' ? t('Без названия') : t('Семейный бюджет')));
    const ok = await confirmDialog(
      v.kind === 'list' ? t('Присоединиться к списку {name}?', { name }) : t('Присоединиться к семейному бюджету {name}?', { name }),
      t('Приглашает: {name}.', { name: v.owner }) +
        ' ' +
        (v.kind === 'list'
          ? t('Список появится у вас в «Задачах», правки увидят все участники. Остальные ваши списки останутся только вашими.')
          : t('Общими станут только расходы, которые вы сами отметите. Счета, доходы и остальные операции никто не увидит.')),
      { okText: t('Присоединиться') },
    );
    if (!ok) return;
    const { join } = await import('./sync');
    const r = await join(token);
    if (r.kind === 'budget') {
      const { openFamily } = await import('./open');
      openFamily(r.id);
    } else if (r.listId) {
      const { openTasksAt } = await import('../views/tasksNav');
      openTasksAt({ k: 'list', id: r.listId });
      useApp.getState().go('tasks');
    } else toast(t('Готово. Список появится, как только восстановится связь'));
  } catch (e) {
    toast(errText(e));
  } finally {
    asking = '';
  }
}

let started = false;
/** Приглашение в адресе (#join=…) и отложенное до входа */
export function initInvites() {
  if (started) return;
  started = true;
  const take = () => {
    const token = parseInviteToken(location.hash);
    if (!token) return;
    history.replaceState(history.state, '', location.pathname + location.search);
    remember(token);
  };
  const tryPending = () => {
    if (!useCloud.getState().account) return;
    let token: string | null = null;
    try {
      token = sessionStorage.getItem(PENDING);
      sessionStorage.removeItem(PENDING);
    } catch {
      /* нет хранилища */
    }
    if (token) void openInvite(token);
  };
  take();
  tryPending();
  window.addEventListener('hashchange', () => {
    take();
    tryPending();
  });
  useCloud.subscribe((s, p) => {
    if (s.account && !p.account) tryPending();
  });
}
