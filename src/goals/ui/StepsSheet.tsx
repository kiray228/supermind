/**
 * «Разбить на шаги»: ИИ предлагает 3–7 маленьких шагов, человек правит, убирает лишнее, дописывает свои и принимает.
 * Без сети, без входа и без ИИ окно остаётся рабочим: шаги пишут сами.
 */
import { useEffect, useRef, useState } from 'react';
import { ArrowsClockwise, CircleNotch, X } from '@phosphor-icons/react';
import { AIError } from '../../ai/claude';
import { uid } from '../../utils/tree';
import { nw, t } from '../../i18n/index';
import { Button } from '../../ui/kit/Button';
import { aiSteps } from '../ai';
import type { Goal, LifeArea } from '../model';
import { Sheet } from './parts';
import { AddInput } from './AddInput';

/** Что нужно ИИ о цели: у новой цели остального ещё нет */
export type StepsFor = Pick<Goal, 'title'> & Partial<Goal>;

interface Row {
  id: string;
  text: string;
  /** предложил ИИ и человек не правил: «Другие варианты» заменит */
  ai?: boolean;
}

export function StepsSheet({ goal, area, initial, onAccept, onClose }: { goal: StepsFor; area?: LifeArea; initial?: string[]; onAccept: (steps: string[]) => void; onClose: () => void }) {
  const [rows, setRows] = useState<Row[]>(() => (initial ?? []).filter((x) => x.trim()).map((text) => ({ id: uid(), text })));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const ac = useRef<AbortController | null>(null);

  const run = async () => {
    ac.current?.abort();
    const c = new AbortController();
    ac.current = c;
    setBusy(true);
    setErr('');
    try {
      const own = rows.filter((r) => !r.ai && r.text.trim());
      const list = await aiSteps(goal, area, own.map((r) => r.text), c.signal);
      if (c.signal.aborted) return;
      // своё и поправленное остаётся, предложенное раньше — заменяется
      setRows((cur) => [...cur.filter((r) => !r.ai && r.text.trim()), ...list.map((text) => ({ id: uid(), text, ai: true }))]);
    } catch (e) {
      if (!c.signal.aborted) setErr(e instanceof AIError || e instanceof Error ? e.message : t('Ошибка ИИ'));
    } finally {
      if (ac.current === c) setBusy(false);
    }
  };
  const start = useRef(run);
  // готовый список открыли поправить — сами ничего не дописываем
  const [auto] = useState(() => rows.length < 2);
  useEffect(() => {
    if (!auto) return;
    // откладываем на такт: при двойном подключении в разработке запрос уйдёт один
    const id = setTimeout(() => void start.current(), 0);
    return () => {
      clearTimeout(id);
      ac.current?.abort();
    };
  }, [auto]);

  const list = rows.map((r) => r.text.trim()).filter(Boolean);
  const accept = () => {
    if (!list.length) return;
    onAccept(list);
    onClose();
  };

  return (
    <Sheet
      title={t('Разбить на шаги')}
      className="gl-split"
      width={520}
      onClose={onClose}
      dirty={rows.some((r) => !r.ai && r.text.trim())}
      onSave={accept}
      primary={{ label: list.length ? t('Взять {steps}', { steps: nw(list.length, 'шаг', 'шага', 'шагов') }) : t('Взять шаги'), onClick: accept, disabled: !list.length }}
    >
      <p className="gl-split-lead">{t('Каждый шаг — на один подход. Поправьте под себя, лишнее уберите.')}</p>
      {rows.length > 0 && (
        <ol className="gl-split-list">
          {rows.map((r, i) => (
            <li key={r.id}>
              <span className="gl-split-n" aria-hidden="true">
                {i + 1}
              </span>
              <textarea
                rows={1}
                value={r.text}
                maxLength={200}
                aria-label={t('Шаг {n}', { n: i + 1 })}
                onChange={(e) => {
                  const text = e.target.value.replace(/\n/g, ' ');
                  setRows((cur) => cur.map((x) => (x.id === r.id ? { id: x.id, text } : x)));
                }}
              />
              <button type="button" className="icon-btn gl-mini-btn" onClick={() => setRows((cur) => cur.filter((x) => x.id !== r.id))} aria-label={t('Убрать шаг')}>
                <X size={16} />
              </button>
            </li>
          ))}
        </ol>
      )}
      {busy && (
        <div className="gl-split-busy" role="status">
          <CircleNotch size={17} className="gl-spin" /> {t('Подбираю маленькие шаги…')}
        </div>
      )}
      {err && !busy && (
        <div className="gl-split-err" role="alert">
          {err} {t('Шаги можно записать и самому.')}
        </div>
      )}
      {/* свой шаг можно писать, не дожидаясь ИИ: сеть бывает медленной */}
      <AddInput placeholder={t('Свой шаг')} onAdd={(text) => setRows((cur) => [...cur, { id: uid(), text }])} />
      {!busy && (
        <Button kind="quiet" size="m" icon={<ArrowsClockwise size={16} weight="bold" />} onClick={() => void run()}>
          {err ? t('Попробовать снова') : rows.some((r) => r.ai) ? t('Другие варианты') : t('Предложить шаги')}
        </Button>
      )}
    </Sheet>
  );
}
