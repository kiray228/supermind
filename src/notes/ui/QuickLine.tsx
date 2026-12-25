/**
 * Строка быстрой записи над списком заметок (и листом — из «Создать»): написал, ввод — заметка сохранена,
 * поле снова пустое, редактор не открывается. Первая строка — название, Shift+Enter — новая строка, «- » — чек-лист.
 */
import { useLayoutEffect, useRef, type KeyboardEvent } from 'react';
import { ArrowUp, Image as ImageIcon, Maximize2, Mic } from 'lucide-react';
import { t } from '../../i18n/index';
import type { ID } from '../../types';
import { toast } from '../../store/appStore';
import { hapticSuccess } from '../../ui/haptics';
import { pickFile } from '../../io/download';
import { canListen } from '../../voice/listen';
import { useQuickVoice } from '../../tasks/ui/quick/useQuickVoice';
import { imageFileToDataUrl } from '../media';
import { newBlock, type NoteMeta } from '../model';
import { openNote } from '../store';
import { saveQuickDraft, setQuickDraft, useQuickDraft } from '../quickDraft';
import { autosize } from './BlockView';

export function QuickLine({ folderId, pinned, autoFocus, onSaved, onExpand }: { folderId?: ID; pinned?: boolean; autoFocus?: boolean; onSaved?: (m: NoteMeta) => void; onExpand?: (m: NoteMeta) => void }) {
  const text = useQuickDraft((s) => s.text);
  const ta = useRef<HTMLTextAreaElement>(null);
  /** Shift+Enter: следующий перевод строки — в текст, а не «сохранить» */
  const newline = useRef(false);
  /** текст до начала диктовки — распознанное дописывается к нему */
  const base = useRef('');
  const voice = useQuickVoice((s) => setQuickDraft(base.current + (base.current && !/\s$/.test(base.current) ? ' ' : '') + s));
  useLayoutEffect(() => autosize(ta.current), [text]);

  const where = { folderId, pinned };
  const save = () => {
    voice.stop();
    const m = saveQuickDraft(where);
    if (!m) return;
    hapticSuccess();
    // клавиатура не прячется: следующую мысль можно писать сразу
    ta.current?.focus();
    onSaved?.(m);
  };
  const expand = () => {
    voice.stop();
    const m = saveQuickDraft(where);
    if (!m) return;
    if (onExpand) onExpand(m);
    else void openNote(m.id);
  };
  const photo = () => {
    voice.stop();
    void pickFile('image/*').then(async (f) => {
      if (!f) return;
      try {
        const m = saveQuickDraft(where, [newBlock('image', { src: await imageFileToDataUrl(f) })]);
        if (m) onSaved?.(m);
      } catch (e) {
        toast(e instanceof Error ? e.message : t('Не удалось добавить изображение'));
      }
    });
  };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== 'Enter' || e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.shiftKey) {
      newline.current = true;
      return;
    }
    e.preventDefault();
    save();
  };
  const onChange = (value: string, inputType: string | undefined) => {
    // клавиатура Android во время подсказок не присылает Enter — только сам перевод строки
    if (inputType === 'insertLineBreak' && !newline.current) return save();
    newline.current = false;
    setQuickDraft(value);
  };
  const keep = (e: { preventDefault(): void }) => e.preventDefault();
  const has = !!text.trim();

  return (
    <div className={`nt-quick${has ? ' has-text' : ''}`}>
      <textarea
        ref={ta}
        className="nt-quick-ta"
        rows={1}
        value={text}
        autoFocus={autoFocus}
        placeholder={voice.on ? t('Говорите…') : t('Запишите мысль…')}
        aria-label={t('Быстрая запись')}
        enterKeyHint="done"
        autoCapitalize="sentences"
        onKeyDown={onKey}
        onChange={(e) => onChange(e.target.value, (e.nativeEvent as InputEvent).inputType)}
      />
      <div className="nt-quick-acts" onPointerDown={keep} onMouseDown={keep}>
        {canListen() && (!has || voice.on) && (
          <button
            type="button"
            className={`icon-btn${voice.on ? ' is-on' : ''}`}
            onClick={() => {
              if (voice.on) return voice.stop();
              base.current = text;
              voice.start(ta.current);
            }}
            aria-pressed={voice.on}
            aria-label={voice.on ? t('Стоп') : t('Диктовка')}
            title={t('Диктовка')}
          >
            <Mic />
          </button>
        )}
        <button type="button" className="icon-btn" onClick={photo} aria-label={t('Фото')} title={t('Фото')}>
          <ImageIcon />
        </button>
        {has && (
          <button type="button" className="icon-btn" onClick={expand} aria-label={t('Открыть в редакторе')} title={t('Открыть в редакторе')}>
            <Maximize2 />
          </button>
        )}
        {has && (
          <button type="button" className="nt-quick-go" onClick={save} aria-label={t('Сохранить заметку')} title={t('Сохранить заметку') + ' · Enter'}>
            <ArrowUp size={19} strokeWidth={2.6} />
          </button>
        )}
      </div>
    </div>
  );
}
