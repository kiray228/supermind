/** Окно «Создать карту с ИИ» — отдельным модулем: SDK Claude и список структур не нужны при запуске */
import { t } from '../i18n/index';
import { useState } from 'react';
import { Sparkles, Square } from 'lucide-react';
import type { StructureType } from '../types';
import { createAndOpen } from '../actions';
import { docFromMarkdown } from '../templates';
import { PROMPTS, streamText, AIError } from '../ai/claude';
import { STRUCTURES } from '../editor/Inspector';
import { StructureIcon } from '../editor/StructureIcon';
import { ReportAI } from '../ui/ReportAI';
import { Sheet } from '../ui/sheet/Sheet';
import { Segmented } from '../ui/kit/Segmented';
import { Choice } from '../ui/kit/Choice';

type Depth = 'brief' | 'normal' | 'deep';

export default function AICreate({ onClose, folder }: { onClose(): void; /** папка, открытая в списке карт */ folder?: string }) {
  const [idea, setIdea] = useState('');
  const [depth, setDepth] = useState<Depth>('normal');
  const [structure, setStructure] = useState<StructureType>('map');
  const [out, setOut] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [ac, setAc] = useState<AbortController | null>(null);

  const run = async () => {
    const c = new AbortController();
    setAc(c);
    setBusy(true);
    setErr('');
    setOut('');
    try {
      const p = idea.trim().length > 400 ? PROMPTS.textToMap(idea) : PROMPTS.generate(idea, depth);
      const text = await streamText({ system: p.system, messages: [{ role: 'user', content: p.user }], onText: setOut, signal: c.signal });
      const doc = docFromMarkdown(text.replace(/^```[a-z]*\n?/im, '').replace(/```\s*$/m, ''), undefined, structure);
      doc.sheets[0].themeId = ['classic', 'fire', 'ocean', 'candy', 'forest'][Math.floor(Math.random() * 5)];
      onClose();
      await createAndOpen(doc, folder);
    } catch (e) {
      setErr(e instanceof AIError ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  // закрыли во время ответа — ответ больше не нужен
  const close = () => {
    ac?.abort();
    onClose();
  };

  return (
    <Sheet
      title={t('Создать карту с ИИ')}
      onClose={close}
      width={560}
      className="hai"
      dirty={!!idea.trim()}
      lead={
        <span className="ai-badge-lg" aria-hidden="true">
          <Sparkles size={18} />
        </span>
      }
      primary={
        busy
          ? {
              label: (
                <>
                  <Square size={14} aria-hidden="true" /> {t('Остановить')}
                </>
              ),
              onClick: () => ac?.abort(),
            }
          : {
              label: (
                <>
                  <Sparkles size={16} aria-hidden="true" /> {t('Сгенерировать')}
                </>
              ),
              onClick: () => void run(),
              disabled: !idea.trim(),
            }
      }
    >
      <p className="hai-hint">{t('Опишите идею одной фразой или вставьте целый текст — статью, конспект, заметки.')}</p>
      <textarea
        className="textarea hai-idea"
        rows={4}
        autoFocus
        aria-label={t('Идея карты')}
        placeholder={t('Например: «Как подготовиться к марафону за 6 месяцев»')}
        value={idea}
        onChange={(e) => setIdea(e.target.value)}
        disabled={busy}
      />
      <div className="hai-opts">
        <Segmented<Depth>
          label={t('Подробность')}
          value={depth}
          onChange={setDepth}
          options={[
            { value: 'brief', label: t('Кратко') },
            { value: 'normal', label: t('Стандарт') },
            { value: 'deep', label: t('Подробно') },
          ]}
        />
        <Choice<StructureType>
          label={t('Структура')}
          value={structure}
          onChange={setStructure}
          options={STRUCTURES.map((s) => ({ value: s.id, label: s.name, icon: <StructureIcon id={s.id} size={32} /> }))}
        />
      </div>
      {(busy || out) && <pre className="ai-preview copyable">{out || t('Думаю…')}</pre>}
      {!busy && out && <ReportAI text={out} where="Создать карту с ИИ" />}
      {err && <div className="ai-err copyable">{err}</div>}
    </Sheet>
  );
}
