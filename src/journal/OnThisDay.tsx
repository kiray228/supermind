/**
 * «В этот день»: карточка для экрана «Сегодня» (OnThisDayCard), лист со всеми годами и стрелками по дням (OnThisDaySheet),
 * строка-ссылка «Год назад: …» (YearAgoLink). Данные — data.ts, подсчёт — onThisDay.ts.
 */
import { useState } from 'react';
import { ClockCounterClockwise, X } from '@phosphor-icons/react';
import { CaretLeft, CaretRight } from '../ui/dirIcons';
import { t, tn } from '../i18n/index';
import { Sheet } from '../ui/sheet/Sheet';
import { hapticSelection } from '../ui/haptics';
import { dailyTitle, weekdayOf } from '../notes/dailyCore';
import { fmtDate } from '../i18n/dates';
import { addDaysYmd, fromYmd, todayYmd } from '../utils/mapTasks';
import { agoLabel, agoPreview, useOnThisDay, yearsAgoLabel } from './ago';
import { agoForToday, snippet, soleNote, type YearAgo } from './yearsAgo';
import { moodName } from './moods';
import { factorNames } from './MoodFactors';
import { openOnThisDay } from './openers';
import './journal.css';

// ---------- Карточка «Сегодня» ----------

const HIDE_KEY = 'sm-otd-hidden';

const hiddenToday = () => {
  try {
    return localStorage.getItem(HIDE_KEY) === todayYmd();
  } catch {
    return false;
  }
};

const openNoteById = (id: string) => void import('../notes/taskLink').then((m) => m.openNoteOf({ id }));

/**
 * Компактная карточка «В этот день» для экрана «Сегодня». Без пропсов: данные грузит сама, пусто или скрыто — ничего не рисует.
 * Крестик прячет карточку до завтра (на этом устройстве).
 */
export function OnThisDayCard() {
  const [hidden, setHidden] = useState(hiddenToday);
  const today = todayYmd();
  const list = useOnThisDay(today);
  const first = list && agoForToday(list);
  if (hidden || !first) return null;
  const { mood, text } = agoPreview(first);
  const more = first.near ? 0 : list.filter((e) => !e.near).length - 1;
  const note = soleNote(first);
  return (
    <section className="jr-otd" aria-label={t('В этот день@@years')}>
      <button type="button" className="jr-otd-main" onClick={() => (note ? openNoteById(note.id) : void openOnThisDay(today))}>
        <span className="jr-otd-ic">
          <ClockCounterClockwise size={22} weight="duotone" />
        </span>
        <span className="jr-otd-body">
          <span className="jr-otd-head">
            <b>{agoLabel(first)}</b>
            {more > 0 && <span className="jr-otd-more">{t('ещё {n} {years}', { n: more, years: tn(more, 'год', 'года', 'лет') })}</span>}
          </span>
          <span className="jr-otd-text">
            {mood && <span className="jr-otd-mood">{mood}</span>}
            {text}
          </span>
        </span>
      </button>
      <button
        type="button"
        className="jr-otd-x"
        aria-label={t('Скрыть до завтра')}
        onClick={() => {
          hapticSelection();
          try {
            localStorage.setItem(HIDE_KEY, today);
          } catch {
            /* не сохранилось — скроется до перезапуска */
          }
          setHidden(true);
        }}
      >
        <X size={16} weight="bold" />
      </button>
    </section>
  );
}

// ---------- Строка-ссылка в «Как прошёл день» ----------

/** «Год назад: 🙂 …» — тихая строка под настроением; открывает лист. Нет записей — ничего */
export function YearAgoLink({ date }: { date: string }) {
  const list = useOnThisDay(date);
  const first = list?.find((e) => !e.near);
  if (!first) return null;
  const { mood, text } = agoPreview(first);
  return (
    <button type="button" className="jr-ago" onClick={() => void openOnThisDay(date)}>
      <ClockCounterClockwise size={16} weight="bold" />
      <span className="jr-ago-text">{t('{when}: {what}', { when: yearsAgoLabel(first.years), what: `${mood} ${text}`.trim() })}</span>
    </button>
  );
}

// ---------- Лист ----------

function YearBlock({ e, onOpen }: { e: YearAgo; onOpen: (id: string) => void }) {
  const name = moodName(e.mood);
  return (
    <section className="jr-year">
      <header className="jr-year-head">
        <b>{agoLabel(e)}</b>
        <span>{dailyTitle(e.ymd)}</span>
      </header>
      {e.mood && (
        <div className="jr-year-mood">
          <span aria-hidden="true">{e.mood}</span>
          {name && <span>{[name, factorNames(e.factors)].filter(Boolean).join(' · ')}</span>}
        </div>
      )}
      {e.journal && <p className="jr-year-text">{e.journal}</p>}
      {e.note && (
        <div className="jr-year-row">
          <span className="jr-year-k">{t('Заметка дня')}</span>
          <span>{snippet(e.note, 240)}</span>
        </div>
      )}
      {e.written?.map((n) => (
        <button key={n.id} type="button" className="jr-year-row jr-year-note" onClick={() => onOpen(n.id)}>
          <span className="jr-year-k">{t('Заметка')}</span>
          <span>{n.title || n.text}</span>
        </button>
      ))}
      {e.taskCount > 0 && (
        <div className="jr-year-row">
          <span className="jr-year-k">{t('Сделано {n} {tasks}', { n: e.taskCount, tasks: tn(e.taskCount, 'задача', 'задачи', 'задач') })}</span>
          {e.tasks.length > 0 && <span>{e.tasks.map((x) => snippet(x, 50)).join(' · ')}</span>}
        </div>
      )}
      {e.habitCount > 0 && (
        <div className="jr-year-row">
          <span className="jr-year-k">{t('Привычек отмечено: {n}', { n: e.habitCount })}</span>
        </div>
      )}
      {e.habitNotes?.map((x, i) => (
        <div key={i} className="jr-year-row">
          <span className="jr-year-k">
            {x.icon ? `${x.icon} ` : ''}
            {x.name}
          </span>
          <span>{x.text}</span>
        </div>
      ))}
    </section>
  );
}

/** Лист «В этот день»: все годы за выбранный день; стрелки — предыдущий и следующий день */
export function OnThisDaySheet({ ymd, onClose }: { ymd: string; onClose: () => void }) {
  const [day, setDay] = useState(ymd);
  const list = useOnThisDay(day);
  const today = todayYmd();
  const go = (n: number) => {
    hapticSelection();
    setDay((d) => addDaysYmd(d, n));
  };
  return (
    <Sheet title={t('В этот день@@years')} size="tall" width={460} className="jr-sheet" onClose={onClose}>
      <div className="jr-nav">
        <button type="button" className="jr-nav-btn" aria-label={t('Предыдущий день')} onClick={() => go(-1)}>
          <CaretLeft size={20} weight="bold" />
        </button>
        <div className="jr-nav-day">
          <b>{fmtDate(fromYmd(day), { day: 'numeric', month: 'long' })}</b>
          <span>{weekdayOf(day)}</span>
        </div>
        <button type="button" className="jr-nav-btn" aria-label={t('Следующий день')} disabled={day >= today} onClick={() => go(1)}>
          <CaretRight size={20} weight="bold" />
        </button>
      </div>
      {list === null ? (
        <div className="jr-empty">…</div>
      ) : list.length === 0 ? (
        <div className="jr-empty">{t('В этот день в прошлые годы записей нет')}</div>
      ) : (
        list.map((e) => (
          <YearBlock
            key={e.ymd}
            e={e}
            onOpen={(id) => {
              onClose();
              openNoteById(id);
            }}
          />
        ))
      )}
    </Sheet>
  );
}
