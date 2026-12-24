/**
 * «Поделиться картой»: ссылка «только смотреть» или «можно править» (как в Canva).
 * У каждой роли одна действующая ссылка; её можно скопировать, отправить или отключить.
 */
import { useEffect, useState } from 'react';
import { Copy, Eye, FilePdf, Image as ImageIcon, LinkSimple, PencilSimple, ShareNetwork, Trash } from '@phosphor-icons/react';
import { useCloud, syncNow } from '../store/cloud';
import { flushSave } from '../store/docStore';
import { toast } from '../store/appStore';
import { leaveEditor } from '../actions';
import { isNative } from '../platform';
import { Sheet } from '../ui/sheet/Sheet';
import { t, tn } from '../i18n/index';
import { createShare, listShares, revokeShare, shareUrl, type ShareLink, type ShareRole } from './api';
import './share.css';

/** onFile — отправить картинкой или PDF: только там, где карта открыта и её можно снять с экрана */
export default function ShareDialog({ docId, title, locked, onClose, onFile }: { docId: string; title: string; locked?: boolean; onClose: () => void; onFile?: (kind: 'png' | 'pdf') => void }) {
  const account = useCloud((s) => s.account);
  const [role, setRole] = useState<ShareRole>('view');
  const [links, setLinks] = useState<ShareLink[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const reload = () =>
    listShares(docId)
      .then(setLinks)
      .catch((e) => {
        setLinks([]);
        setError(e instanceof Error ? e.message : String(e));
      });
  useEffect(() => {
    if (account && !locked) void reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docId]);

  const current = links?.find((l) => l.role === role);

  const make = async () => {
    setBusy(true);
    setError('');
    try {
      // карта должна быть в облаке: сначала сохранить и отправить последние правки
      await flushSave();
      await syncNow().catch(() => {});
      const r = await createShare(docId, role);
      await reload();
      await send(r.token);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const copy = async (token: string) => {
    try {
      await navigator.clipboard.writeText(shareUrl(token));
      toast(t('Ссылка скопирована'));
    } catch {
      toast(t('Не удалось скопировать'));
    }
  };

  /** Отправить: на телефоне — системное меню «Поделиться», на компьютере — копировать */
  const send = async (token: string) => {
    const url = shareUrl(token);
    const text = t('Карта «{title}» в SuperMind', { title: title || t('Без названия') });
    if (isNative()) {
      try {
        const { Share } = await import('@capacitor/share');
        await Share.share({ title: text, text, url });
        return;
      } catch {
        /* отменили или нет меню — копируем */
      }
    } else if (typeof navigator.share === 'function' && window.matchMedia('(pointer: coarse)').matches) {
      try {
        await navigator.share({ title: text, url });
        return;
      } catch (e) {
        if (e instanceof DOMException && e.name === 'AbortError') return;
      }
    }
    await copy(token);
  };

  const revoke = async (l: ShareLink) => {
    try {
      await revokeShare(l.token);
      toast(t('Ссылка отключена — по ней карту больше не открыть'));
      await reload();
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
    }
  };

  const ROLES: { id: ShareRole; icon: typeof Eye; title: string; text: string }[] = [
    { id: 'view', icon: Eye, title: t('Только просмотр'), text: t('Видят карту и её обновления, но ничего не меняют') },
    { id: 'edit', icon: PencilSimple, title: t('Может редактировать'), text: t('Меняют карту вместе с вами — правки видны всем') },
  ];

  const ready = !!account && !locked;
  return (
    <Sheet
      title={t('Поделиться картой')}
      onClose={onClose}
      width={460}
      className="share-dlg"
      primary={
        ready
          ? {
              label: (
                <>
                  <ShareNetwork size={18} weight="bold" aria-hidden="true" /> {busy ? t('Создаю ссылку…') : current ? t('Отправить ссылку') : t('Создать ссылку')}
                </>
              ),
              onClick: () => (current ? void send(current.token) : void make()),
              disabled: links === null,
              busy,
            }
          : !account
            ? {
                label: t('Войти в аккаунт'),
                onClick: () => {
                  onClose();
                  void leaveEditor('settings');
                },
              }
            : undefined
      }
    >
      {!account ? (
        <p className="share-note">{t('Ссылка на карту работает через аккаунт: он бесплатный, а карта у всех обновляется сама.')}</p>
      ) : locked ? (
        <p className="share-note">{t('Карту с паролем нельзя открыть по ссылке — сначала снимите пароль.')}</p>
      ) : (
        <>
          <p className="share-note">{t('Кто откроет ссылку, увидит эту карту у себя в «Картах» с вашим именем. Карта остаётся вашей.')}</p>
          <div className="share-roles" role="radiogroup" aria-label={t('Что можно по ссылке')}>
            {ROLES.map((r) => (
              <button key={r.id} type="button" role="radio" aria-checked={role === r.id} className={`share-role${role === r.id ? ' on' : ''}`} onClick={() => setRole(r.id)}>
                <r.icon size={22} weight={role === r.id ? 'fill' : 'regular'} aria-hidden="true" />
                <span className="share-role-text">
                  <b>{r.title}</b>
                  <span>{r.text}</span>
                </span>
              </button>
            ))}
          </div>

          {current ? (
            <div className="share-link">
              <LinkSimple size={18} className="faint" aria-hidden="true" />
              <input readOnly value={shareUrl(current.token)} onFocus={(e) => e.target.select()} aria-label={t('Ссылка')} />
              <button type="button" className="icon-btn" onClick={() => void copy(current.token)} aria-label={t('Копировать ссылку')} title={t('Копировать')}>
                <Copy size={18} />
              </button>
            </div>
          ) : null}
          {error && <div className="share-error">{error}</div>}

          {links && links.length > 0 && (
            <div className="share-active">
              <div className="share-h">{t('Действующие ссылки')}</div>
              {links.map((l) => (
                <div key={l.token} className="share-item">
                  {l.role === 'edit' ? <PencilSimple size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
                  <span className="grow">
                    <b>{l.role === 'edit' ? t('Может редактировать') : t('Только просмотр')}</b>
                    <span className="share-sub">{l.people ? t('Открыли: {n}', { n: l.people }) + ' ' + tn(l.people, 'человек', 'человека', 'человек') : t('Ещё никто не открывал')}</span>
                  </span>
                  <button type="button" className="btn share-off" onClick={() => void revoke(l)}>
                    <Trash size={15} aria-hidden="true" /> {t('Отключить')}
                  </button>
                </div>
              ))}
            </div>
          )}
        </>
      )}
      {onFile && (
        <div className="share-active">
          <div className="share-h">{t('Или отправить файлом')}</div>
          <div className="share-files">
            {(['png', 'pdf'] as const).map((kind) => (
              <button
                key={kind}
                type="button"
                className="btn"
                onClick={() => {
                  onClose();
                  onFile(kind);
                }}
              >
                {kind === 'png' ? <ImageIcon size={18} aria-hidden="true" /> : <FilePdf size={18} aria-hidden="true" />} {kind === 'png' ? t('Картинка') : 'PDF'}
              </button>
            ))}
          </div>
        </div>
      )}
    </Sheet>
  );
}
