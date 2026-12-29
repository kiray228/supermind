/**
 * «Общий доступ» к списку задач и участники семейного бюджета: пригласить по ссылке, посмотреть, кто внутри,
 * отключить ссылку, убрать человека, выйти или закрыть для всех.
 */
import { useState } from 'react';
import { Copy, HandPointing, LinkBreak, LockSimple, PaperPlaneTilt, SignOut, UsersThree } from '@phosphor-icons/react';
import { useCloud } from '../../store/cloud';
import { toast, useApp } from '../../store/appStore';
import { useTasks } from '../../tasks/store';
import { Sheet } from '../../ui/sheet/Sheet';
import { ListRow, ListSection } from '../../ui/list';
import { confirmDialog } from '../../ui/dialogs';
import { copyLink, sendLink } from '../../share/send';
import { inviteUrl } from '../../share/link';
import { quoted, t } from '../../i18n/index';
import { budgetName } from '../budget';
import { inviteToken, personName, removePerson, revokeInvite, shareList, useTogether, useWatch } from '../sync';
import { errText } from '../errors';
import { Avatar, here } from './people';
import { leaveBudget, leaveList } from './leave';
import './together.css';

export function ShareSheet({ listId, spaceId, onClose }: { listId?: string; spaceId?: string; onClose: () => void }) {
  const account = useCloud((s) => s.account);
  const list = useTasks((s) => (listId ? s.data?.lists.find((l) => l.id === listId) : undefined));
  const id = spaceId ?? list?.share?.id;
  const space = useTogether((s) => (id ? s.spaces[id] : undefined));
  useWatch(id);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [link, setLink] = useState('');
  const budget = !listId;
  const name = budget ? (space ? budgetName(space) : '') : (list?.name ?? '');
  const people = here(space);
  // чужой доступ, о котором ещё не ответил сервер, — не «мой»: приглашать может только тот, кто открыл
  const owner = !id || !!space?.owner;

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  };

  const invite = () =>
    act(async () => {
      const url = link || inviteUrl(await inviteToken(id ?? (await shareList(listId!))));
      setLink(url);
      await sendLink(url, budget ? t('Приглашаю в семейный бюджет {name} в SuperMind', { name: quoted(name) }) : t('Приглашаю в общий список {name} в SuperMind', { name: quoted(name) }));
    });

  const off = () =>
    act(async () => {
      await revokeInvite(id!);
      setLink('');
      toast(t('Ссылка отключена — по ней больше никто не присоединится'));
    });

  const remove = async (person: string) => {
    const who = personName(space, person);
    if (!(await confirmDialog(t('Убрать участника {name}?', { name: who }), budget ? t('Расходы этого человека останутся в общей истории. Прежняя ссылка-приглашение перестанет работать.') : t('У этого человека останется личная копия списка. Прежняя ссылка-приглашение перестанет работать.'), { okText: t('Убрать'), danger: true }))) return;
    void act(() => removePerson(id!, person));
    setLink('');
  };

  const leave = async () => {
    if (!space) return;
    if (await (budget ? leaveBudget(space) : leaveList(space, name))) onClose();
  };

  return (
    <Sheet
      title={budget ? t('Участники') : t('Общий доступ')}
      onClose={onClose}
      width={460}
      className="tg-dlg"
      primary={
        !account
          ? { label: t('Войти в аккаунт'), onClick: () => (onClose(), useApp.getState().go('settings')) }
          : owner
            ? {
                label: (
                  <>
                    <PaperPlaneTilt size={18} weight="bold" aria-hidden="true" /> {people.length > 1 ? t('Пригласить ещё') : t('Пригласить')}
                  </>
                ),
                onClick: () => void invite(),
                busy,
              }
            : undefined
      }
    >
      {!account ? (
        <p className="tg-note">{t('Общие списки работают через аккаунт: он бесплатный, а изменения видны всем участникам.')}</p>
      ) : !id ? (
        <>
          <p className="tg-note">{t('Список {name} станет общим — для семьи, друзей или коллег.', { name: quoted(name) })}</p>
          <ul className="tg-points">
            <li>
              <UsersThree size={22} aria-hidden="true" />
              <span>{t('У всех одни и те же задачи: каждый может добавить, изменить и отметить')}</span>
            </li>
            <li>
              <HandPointing size={22} aria-hidden="true" />
              <span>{t('Можно указать, кто делает: на «Сегодня» задача появится только у этого человека')}</span>
            </li>
            <li>
              <LockSimple size={22} aria-hidden="true" />
              <span>{t('Остальные ваши списки и разделы никто не видит')}</span>
            </li>
          </ul>
        </>
      ) : (
        <>
          {link && (
            <div className="tg-link">
              <input readOnly value={link} onFocus={(e) => e.target.select()} aria-label={t('Ссылка')} />
              <button type="button" className="icon-btn" onClick={() => void copyLink(link)} aria-label={t('Копировать ссылку')} title={t('Копировать')}>
                <Copy size={18} />
              </button>
            </div>
          )}
          <ListSection
            header={people.length > 1 ? t('Участники') : undefined}
            footer={people.length > 1 ? undefined : t('Пока здесь только вы. Отправьте ссылку: человек войдёт в SuperMind и присоединится.')}
          >
            {people.map((p) => (
              <ListRow
                key={p.id}
                icon={<Avatar id={p.id} name={p.name} size={32} of={space} />}
                title={personName(space, p.id)}
                subtitle={p.owner ? t('Владелец') : undefined}
                trailing={
                  space?.owner && !p.owner ? (
                    <button type="button" className="tg-act" onClick={() => void remove(p.id)} disabled={busy} aria-label={t('Убрать участника {name}', { name: p.name })}>
                      {t('Убрать')}
                    </button>
                  ) : undefined
                }
              />
            ))}
          </ListSection>
          <ListSection>
            {owner && <ListRow icon={<LinkBreak size={22} />} title={t('Отключить ссылку-приглашение')} subtitle={t('Кто уже внутри — останется')} onClick={() => void off()} disabled={busy} />}
            <ListRow
              icon={<SignOut size={22} />}
              title={owner ? (budget ? t('Закрыть семейный бюджет') : t('Закрыть общий доступ')) : budget ? t('Выйти из семейного бюджета') : t('Выйти из списка')}
              tone="danger"
              onClick={() => void leave()}
              disabled={busy || !space}
            />
          </ListSection>
        </>
      )}
      {error && (
        <div className="tg-err" role="alert">
          {error}
        </div>
      )}
    </Sheet>
  );
}
