/**
 * Поддержка: сообщить о проблеме, предложить идею или задать вопрос. Обращение уходит на сервер (POST /feedback),
 * владелец получает письмо и push и отвечает из «Входящих» (SupportInbox). На вопрос ИИ отвечает сразу по справке.
 * В «Мои обращения» — переписка: ответы поддержки и ИИ, а пользователь может дописать («не помогло», уточнение).
 */
import { useEffect, useRef, useState } from 'react';
import { create } from 'zustand';
import { Bug, HandPointing, Lightbulb, Question, Image as ImageIcon, X, PaperPlaneTilt, CheckCircle, Sparkle } from '@phosphor-icons/react';
import { api, useCloud } from '../store/cloud';
import { APP_VERSION } from '../store/safety';
import { toast } from '../store/appStore';
import { pickFile } from '../io/download';
import { deviceInfo, diagnostics } from './errorReport';
import { lang, t } from '../i18n/index';
import { openAssistant } from '../assistant/draft';
import { HowToHost } from '../onboarding/HowTo';
import { openHowTo } from '../onboarding/howTips';
import { CaretRight } from './dirIcons';
import { IconTile } from './icons';
import { Sheet } from './sheet/Sheet';
import { Segmented } from './kit/Segmented';
import { Switch } from './kit/Switch';
import { fmtDateTime } from '../i18n/dates';
import './support.css';

export type Kind = 'problem' | 'idea' | 'question';
export interface Msg {
  author: 'user' | 'support' | 'ai';
  text: string;
  at: number;
}
interface Item {
  id: string;
  kind: Kind;
  text: string;
  status: string;
  at: number;
  messages: Msg[];
}

/** Статусы обращения — как их видит пользователь (и владелец во «Входящих») */
export const STATUS_LABEL: Record<string, string> = {
  new: t('Получено'),
  seen: t('Прочитано'),
  planned: t('В планах'),
  answered: t('Есть ответ'),
  done: t('Решено'),
  rejected: t('Не планируется'),
};

export const KIND_ICON = { problem: Bug, idea: Lightbulb, question: Question } as const;

const useSupport = create<{ open: Kind | null; text: string }>(() => ({ open: null, text: '' }));
/** Открыть окно поддержки; text — заготовка обращения (например, жалоба на ответ ИИ) */
export const openSupport = (kind: Kind = 'problem', text = '') => useSupport.setState({ open: kind, text });
const close = () => useSupport.setState({ open: null, text: '' });
/** Просьба к ИИ, а не вопрос о приложении — в «Ассистент», с тем же текстом в поле ввода */
const toAssistant = (text: string) => {
  close();
  openAssistant(text);
};

const toHowTo = () => {
  close();
  openHowTo();
};

/** Снимок экрана → JPEG до ~1200px (base64 без префикса) */
async function shrink(file: File): Promise<{ data: string; preview: string }> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = rej;
      i.src = url;
    });
    const k = Math.min(1, 1200 / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * k);
    c.height = Math.round(img.height * k);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    const preview = c.toDataURL('image/jpeg', 0.8);
    return { data: preview.split(',')[1], preview };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export const when = (ms: number) => fmtDateTime(new Date(ms), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** Сколько сообщений в обращении пользователь уже видел — чтобы отметить новый ответ */
const SEEN_KEY = 'sm-support-seen';
function seenCount(id: string): number {
  try {
    return (JSON.parse(localStorage.getItem(SEEN_KEY) ?? '{}') as Record<string, number>)[id] ?? 0;
  } catch {
    return 0;
  }
}
function markSeen(id: string, n: number) {
  try {
    const all = JSON.parse(localStorage.getItem(SEEN_KEY) ?? '{}') as Record<string, number>;
    all[id] = n;
    localStorage.setItem(SEEN_KEY, JSON.stringify(all));
  } catch {
    /* без хранилища — отметка не запомнится */
  }
}

const AUTHOR: Record<Msg['author'], string> = { user: t('Вы'), support: t('Поддержка'), ai: t('Автоответ ИИ') };

/** Сообщения переписки «пузырями»; you — чьи сообщения справа (у пользователя — свои, у владельца — поддержки) */
export function Thread({ messages, mine, names = AUTHOR }: { messages: Msg[]; mine: Msg['author'][]; names?: Record<Msg['author'], string> }) {
  if (!messages.length) return null;
  return (
    <div className="sp-thread">
      {messages.map((m, i) => (
        <div key={i} className={`sp-msg copyable ${m.author} ${mine.includes(m.author) ? 'mine' : ''}`}>
          <span>
            {m.author === 'ai' && <Sparkle size={12} weight="fill" />} {names[m.author]} · {when(m.at)}
          </span>
          {m.text}
        </div>
      ))}
    </div>
  );
}

export function SupportHost() {
  const open = useSupport((s) => s.open);
  const text = useSupport((s) => s.text);
  return (
    <>
      <HowToHost onAsk={() => openSupport('question')} />
      {open && <SupportSheet initial={open} initialText={text} />}
    </>
  );
}

const PLACEHOLDER: Record<Kind, string> = {
  problem: t('Что случилось? Что вы делали перед этим и что ожидали увидеть?'),
  idea: t('Что добавить или улучшить? Как бы вам было удобнее?'),
  question: t('Что хотите узнать о приложении? Например: как поставить напоминание на каждый день'),
};

function SupportSheet({ initial, initialText }: { initial: Kind; initialText: string }) {
  const email = useCloud((s) => s.account?.user.email);
  const [kind, setKind] = useState<Kind>(initial);
  const [text, setText] = useState(initialText);
  const textRef = useRef<HTMLTextAreaElement>(null);
  // заготовка уже в поле — курсор в конец, чтобы сразу дописать, что не так
  useEffect(() => {
    const el = textRef.current;
    if (el && initialText) {
      el.setSelectionRange(el.value.length, el.value.length);
      el.scrollTop = el.scrollHeight;
    }
  }, [initialText]);
  const [image, setImage] = useState<{ data: string; preview: string } | null>(null);
  const [withInfo, setWithInfo] = useState(true);
  const [busy, setBusy] = useState(false);
  // assistant: сервер понял, что это просьба к ИИ, и ответил, где Ассистент; question — что спросили (для кнопки)
  const [sent, setSent] = useState<{ id: string; answer?: string; assistant?: boolean; question: string } | null>(null);
  const [items, setItems] = useState<Item[] | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    api<{ items: Item[] }>('/feedback')
      .then((r) => setItems(r.items))
      .catch(() => setItems([]));
  }, [sent, reload]);

  const attach = async () => {
    const f = await pickFile('image/*');
    if (!f) return;
    try {
      setImage(await shrink(f));
    } catch {
      toast(t('Не удалось открыть изображение'));
    }
  };

  const send = async () => {
    if (text.trim().length < 3) return toast(kind === 'idea' ? t('Опишите идею') : kind === 'question' ? t('Напишите вопрос') : t('Опишите проблему'));
    setBusy(true);
    try {
      const diag = withInfo ? await diagnostics().catch(() => undefined) : undefined;
      // lang — язык интерфейса: ответ ИИ назовёт разделы так, как их видно в приложении
      const r = await api<{ id: string; answer?: string; assistant?: boolean }>('/feedback', {
        method: 'POST',
        body: JSON.stringify({ kind, text: text.trim(), meta: withInfo ? deviceInfo() : `SuperMind ${APP_VERSION}`, image: image?.data, diag, lang }),
      });
      setSent({ ...r, question: text.trim() });
      setOpenId(r.id);
      setText('');
      setImage(null);
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const title = kind === 'question' ? t('Вопрос') : t('Поддержка');
  return (
    <Sheet
      title={title}
      onClose={close}
      width={520}
      size="tall"
      className="sp-sheet"
      locked={busy}
      dirty={!sent && (text.trim().length > 0 || !!image)}
      secondary={sent ? { label: t('Написать ещё'), onClick: () => setSent(null) } : undefined}
      primary={
        sent
          ? { label: t('Готово'), onClick: close }
          : {
              label: (
                <>
                  <PaperPlaneTilt size={18} weight="fill" aria-hidden="true" /> {busy ? t('Отправляю…') : t('Отправить')}
                </>
              ),
              onClick: () => void send(),
              disabled: text.trim().length < 3,
              busy,
            }
      }
    >

        {sent ? (
          <div className="sp-done">
            {sent.answer ? (
              <>
                <Sparkle size={48} weight="fill" />
                <h3>{t('Ответ на вопрос №{id}', { id: sent.id })}</h3>
                <div className="sp-answer copyable">{sent.answer}</div>
                {sent.assistant ? (
                  <>
                    <button className="btn btn-primary sp-to-ai" onClick={() => toAssistant(sent.question)}>
                      <Sparkle size={18} weight="fill" aria-hidden="true" /> {t('Спросить Ассистента')}
                    </button>
                    <p>{t('Если это всё же вопрос о приложении — напишите об этом ниже в обращении, ответит человек.')}</p>
                  </>
                ) : (
                  <p>{t('Это автоответ ИИ по справке. Если не помогло — напишите об этом ниже в обращении, ответит человек.')}</p>
                )}
              </>
            ) : (
              <>
                <CheckCircle size={64} weight="fill" />
                <h3>{t('Спасибо! Обращение №{id}', { id: sent.id })}</h3>
                <p>{email ? t('Мы прочитаем его и ответим на {email} — ответ появится и здесь, в «Мои обращения».', { email }) : t('Мы прочитаем его и ответим на вашу почту — ответ появится и здесь, в «Мои обращения».')}</p>
              </>
            )}
          </div>
        ) : (
          <>
            <Segmented<Kind>
              label={t('Тема обращения')}
              value={kind}
              onChange={setKind}
              options={(['problem', 'idea', 'question'] as const).map((k) => {
                const Icon = KIND_ICON[k];
                return {
                  value: k,
                  label: (
                    <span className="sp-seg-opt">
                      <Icon size={16} weight={kind === k ? 'fill' : 'regular'} aria-hidden="true" /> {k === 'problem' ? t('Проблема') : k === 'idea' ? t('Идея') : t('Вопрос')}
                    </span>
                  ),
                };
              })}
            />

            {kind === 'question' && (
              <button type="button" className="hw-entry" onClick={toHowTo}>
                <IconTile icon={HandPointing} tone="green" size="sm" />
                <span>
                  <b>{t('Как пользоваться')}</b>
                  <small>{t('Что нажать, чтобы записать дело, трату, привычку')}</small>
                </span>
                <CaretRight size={15} weight="bold" />
              </button>
            )}
            {kind === 'question' && (
              <div className="sp-ai-hint">
                <p>
                  <Sparkle size={18} weight="fill" aria-hidden="true" />
                  {t('Хотите, чтобы ИИ спланировал день, разбил цель на шаги или посчитал траты? Это умеет Ассистент, а здесь отвечают на вопросы о работе приложения.')}
                </p>
                <button type="button" className="btn btn-tinted btn-sm" onClick={() => toAssistant(text)}>
                  {text.trim() ? t('Спросить Ассистента') : t('Открыть Ассистент')}
                </button>
              </div>
            )}

            <textarea ref={textRef} className="sp-text" autoFocus rows={6} aria-label={title} maxLength={5000} value={text} onChange={(e) => setText(e.target.value)} placeholder={PLACEHOLDER[kind]} />

            {image ? (
              <div className="sp-shot">
                <img src={image.preview} alt={t('Снимок экрана')} />
                <button className="sp-shot-x" onClick={() => setImage(null)} aria-label={t('Убрать снимок')}>
                  <X size={16} weight="bold" />
                </button>
              </div>
            ) : (
              <button className="sp-attach" onClick={() => void attach()}>
                <ImageIcon size={20} weight="duotone" /> {t('Прикрепить снимок экрана')}
              </button>
            )}

            <label className="sp-check">
              <span>
                {t('Добавить сведения для диагностики')}
                <small>
                  {t('{device} · последние ошибки приложения и состояние синхронизации. Ваши заметки, задачи и другие данные не отправляются.', { device: deviceInfo() })}
                </small>
              </span>
              <Switch checked={withInfo} onChange={setWithInfo} />
            </label>
            <p className="sp-note">{kind === 'question' ? t('На частые вопросы ИИ ответит сразу, на остальные — человек.') : email ? t('Ответ придёт на {email} и появится здесь.', { email }) : t('Ответ придёт на почту аккаунта и появится здесь.')}</p>
          </>
        )}

        {!!items?.length && (
          <div className="sp-history">
            <h4>{t('Мои обращения')}</h4>
            {items.slice(0, 10).map((it) => (
              <HistoryItem key={it.id} it={it} open={openId === it.id} onToggle={() => setOpenId(openId === it.id ? null : it.id)} onSent={() => setReload((n) => n + 1)} />
            ))}
          </div>
        )}
    </Sheet>
  );
}

function HistoryItem({ it, open, onToggle, onSent }: { it: Item; open: boolean; onToggle: () => void; onSent: () => void }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const Icon = KIND_ICON[it.kind] ?? Bug;
  const last = it.messages.at(-1);
  const answered = !!last && last.author !== 'user';
  const fresh = answered && it.messages.length > seenCount(it.id);
  useEffect(() => {
    if (open) markSeen(it.id, it.messages.length);
  }, [open, it.id, it.messages.length]);

  const send = async () => {
    setBusy(true);
    try {
      await api(`/feedback/${it.id}/messages`, { method: 'POST', body: JSON.stringify({ text: text.trim() }) });
      setText('');
      onSent();
      toast(t('Отправлено — ответим здесь и на почту'));
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="sp-item">
      <span className={`sp-kind ${it.kind}`}>
        <Icon size={16} weight="fill" />
      </span>
      <div className="sp-item-body">
        <button className="sp-item-head" onClick={onToggle} aria-expanded={open}>
          <div className={`sp-item-text ${open ? 'full' : ''}`}>{it.text}</div>
          <div className="sp-item-meta">
            №{it.id} · {when(it.at)} · {STATUS_LABEL[it.status] ?? t('Получено')}
            {it.messages.length ? ' · ' + t('сообщений: {n}', { n: it.messages.length }) : ''}
            {fresh && !open && <b className="sp-dot"> · {t('новый ответ')}</b>}
          </div>
        </button>
        {open && (
          <>
            <Thread messages={it.messages} mine={['user']} />
            {it.status !== 'rejected' && (
              <div className="sp-compose">
                <textarea rows={2} maxLength={5000} value={text} onChange={(e) => setText(e.target.value)} placeholder={answered ? t('Не помогло? Напишите, что не так') : t('Дополнить обращение')} />
                <button className="btn btn-primary" onClick={() => void send()} disabled={busy || text.trim().length < 2} aria-label={t('Отправить')}>
                  <PaperPlaneTilt size={16} weight="fill" />
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
