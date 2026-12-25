/** «Что повлияло»: метки под настроением дня, строка-вывод в «Как прошёл день» и список связей в «Годе в пикселях» */
import { useMemo } from 'react';
import type { Habit, PlannerData, PlannerDay } from '../types';
import { ChartBar, Plus } from '@phosphor-icons/react';
import { CaretRight } from '../ui/dirIcons';
import { Chip } from '../ui/kit/Chip';
import { askText } from '../ui/dialogs';
import { nw, t } from '../i18n/index';
import { FACTORS, factorOf, factorsOf, moodLinks, ownFactor, ownFactors, OWN_MAX, percent, type MoodLink } from './factors';
import './journal.css';

type Days = PlannerData['days'];

/** Метки дня: касание включает, ничего больше не спрашивает. onChange(метка, включить) */
export function FactorChips({ day, days, ymd, onChange }: { day: PlannerDay; days: Days; ymd: string; onChange: (id: string, on: boolean) => void }) {
  const on = factorsOf(day);
  const own = useMemo(() => ownFactors(days, ymd), [days, ymd]);
  const add = async () => {
    const raw = await askText(t('Своя метка'), { placeholder: t('Например: дорога'), okText: t('Добавить') });
    const id = raw && ownFactor(raw.slice(0, OWN_MAX));
    if (id) onChange(id, true);
  };
  return (
    <div className="mf" role="group" aria-label={t('Что повлияло?')}>
      <div className="mf-title">{t('Что повлияло?')}</div>
      <div className="mf-chips">
        {FACTORS.map((f) => (
          <Chip key={f.id} selected={on.includes(f.id)} icon={<span aria-hidden="true">{f.icon}</span>} onClick={() => onChange(f.id, !on.includes(f.id))}>
            {f.name}
          </Chip>
        ))}
        {own.map((id) => (
          <Chip key={id} selected={on.includes(id)} onClick={() => onChange(id, !on.includes(id))}>
            {id}
          </Chip>
        ))}
        <Chip icon={<Plus size={14} weight="bold" aria-hidden="true" />} onClick={() => void add()}>
          {t('Своя@@factor')}
        </Chip>
      </div>
    </div>
  );
}

const nameOf = (l: MoodLink) => `${l.icon ? `${l.icon} ` : ''}${l.name}`;

/** Одна строка в карточке дня: самая заметная связь (нажатие — все) или сколько осталось отметить */
export function MoodLinkLine({ days, habits, today, onOpen }: { days: Days; habits: Habit[]; today: string; onOpen: () => void }) {
  const { links, need } = useMemo(() => moodLinks(days, habits, today), [days, habits, today]);
  const top = links[0];
  if (!top) return need ? <p className="mf-need">{needText(need)}</p> : null;
  return (
    <button type="button" className="mf-line" onClick={onOpen}>
      <ChartBar size={18} weight="bold" aria-hidden="true" />
      <span>{t('{what}: хорошее настроение в {a}% дней, в остальные — в {b}%', { what: nameOf(top), a: percent(top.withGood), b: percent(top.noGood) })}</span>
      <CaretRight size={14} weight="bold" className="mf-go" aria-hidden="true" />
    </button>
  );
}

const needText = (n: number) => t('Ещё {days} с метками — и покажем, что влияет на настроение', { days: nw(n, 'день', 'дня', 'дней') });

/** Сколько связей видно в списке */
const SHOWN = 6;

/** «Что влияет на настроение»: доля хороших дней с меткой и без неё */
export function MoodLinksBlock({ days, habits, today }: { days: Days; habits: Habit[]; today: string }) {
  const { links, need } = useMemo(() => moodLinks(days, habits, today), [days, habits, today]);
  return (
    <section className="ml">
      <h3>{t('Что влияет на настроение')}</h3>
      {links.length === 0 ? (
        <p>{need ? needText(need) : need === 0 ? t('Пока явной связи не видно. Продолжайте отмечать настроение и что на него повлияло.') : t('Отмечайте под настроением, что на него повлияло: сон, спорт, работу. Через несколько дней здесь появится ответ.')}</p>
      ) : (
        <>
          <p>{t('Доля хороших дней: 🙂 и лучше')}</p>
          {links.slice(0, SHOWN).map((l) => (
            <div key={l.kind + l.id} className="ml-row">
              <div className="ml-head">
                <b>{nameOf(l)}</b>
                <span>{l.diff > 0 ? t('настроение лучше') : t('настроение хуже')}</span>
              </div>
              <Bar label={t('в такие дни')} v={l.withGood} />
              <Bar label={t('в остальные')} v={l.noGood} rest />
            </div>
          ))}
          <p className="ml-foot">{t('По вашим отметкам за последний год. Совпадение — ещё не причина.')}</p>
        </>
      )}
    </section>
  );
}

function Bar({ label, v, rest }: { label: string; v: number; rest?: boolean }) {
  return (
    <div className={`ml-bar${rest ? ' rest' : ''}`}>
      <span>{label}</span>
      <i>
        <u style={{ width: `${Math.max(2, percent(v))}%` }} />
      </i>
      <span className="ml-v">{percent(v)}%</span>
    </div>
  );
}

/** «Спорт, Сон» — метки дня одной строкой */
export const factorNames = (ids: string[] | undefined): string =>
  (ids ?? [])
    .map((x) => factorOf(x)?.name)
    .filter(Boolean)
    .join(', ');
