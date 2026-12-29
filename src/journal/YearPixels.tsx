/**
 * «Год в пикселях»: лист с сеткой года (месяцы — столбцы, дни — строки), цвет клетки — настроение дня.
 * Открывается из «Как прошёл день» (openYearPixels в openers.tsx).
 */
import { useEffect, useMemo, useState } from 'react';
import { FilePdf, ShareNetwork } from '@phosphor-icons/react';
import { CaretLeft, CaretRight } from '../ui/dirIcons';
import { t } from '../i18n/index';
import { Sheet } from '../ui/sheet/Sheet';
import { Button } from '../ui/kit/Button';
import { hapticSelection } from '../ui/haptics';
import { toast } from '../store/appStore';
import { fmtDate } from '../i18n/dates';
import { dailyTitle } from '../notes/dailyCore';
import { todayYmd } from '../utils/mapTasks';
import type { PlannerData } from '../types';
import { loadPlannerData } from './data';
import { saveDiary } from './DiarySheet';
import { moodName } from './moods';
import { factorsOf } from './factors';
import { factorNames, MoodLinksBlock } from './MoodFactors';
import { MOOD_COLORS, MOOD_ORDER, cellCaption, moodYears, yearPixels, type PixelCell } from './pixels';
import { monthName, shareYearPixels, summaryLine } from './pixelsImage';
import './journal.css';

const MONTHS_SHORT = [t('янв'), t('фев'), t('мар'), t('апр'), t('мая@@short'), t('июн'), t('июл'), t('авг'), t('сен'), t('окт'), t('ноя'), t('дек')];

/** Ежедневник для сетки; перечитывается при изменениях (отметили настроение, пришла синхронизация) */
function usePlannerData(): PlannerData | null {
  const [data, setData] = useState<PlannerData | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () => void loadPlannerData().then((p) => alive && setData(p)).catch(() => alive && setData((d) => d ?? { days: {}, habits: [] }));
    load();
    window.addEventListener('sm-planner-changed', load);
    return () => {
      alive = false;
      window.removeEventListener('sm-planner-changed', load);
    };
  }, []);
  return data;
}

export function YearPixelsSheet({ year: startYear, onClose }: { year?: number; onClose: () => void }) {
  const today = todayYmd();
  const nowYear = Number(today.slice(0, 4));
  const [year, setYear] = useState(startYear ?? nowYear);
  const [sel, setSel] = useState<PixelCell | null>(null);
  const [busy, setBusy] = useState(false);
  const planner = usePlannerData();
  const days = planner?.days ?? null;
  const data = useMemo(() => yearPixels(days ?? {}, year, today), [days, year, today]);
  const minYear = useMemo(() => Math.min(nowYear, year, ...moodYears(days ?? {})), [days, nowYear, year]);

  const go = (n: number) => {
    hapticSelection();
    setYear((y) => y + n);
    setSel(null);
  };
  const share = async () => {
    setBusy(true);
    try {
      await shareYearPixels(data);
    } catch {
      toast(t('Не удалось создать изображение'));
    } finally {
      setBusy(false);
    }
  };
  const cap = sel && days ? cellCaption(sel, days) : null;
  const name = sel ? moodName(sel.mood) : '';
  const factors = sel && days ? factorNames(factorsOf(days[sel.ymd])) : '';

  return (
    <Sheet
      title={t('Год в пикселях')}
      size="full"
      width={480}
      className="jr-sheet jr-px-sheet"
      onClose={onClose}
      foot={
        <div className="jr-px-foot">
          <div className="jr-px-cap" aria-live="polite">
            {sel ? (
              <>
                <b>{dailyTitle(sel.ymd)}</b>
                <span>
                  {sel.mood ? `${sel.mood} ${name}` : t('Без отметки')}
                  {factors ? ` · ${factors}` : ''}
                  {cap?.text ? ` · ${cap.text}` : ''}
                </span>
              </>
            ) : (
              <span className="jr-px-hint">{t('Нажмите на клетку, чтобы увидеть день')}</span>
            )}
          </div>
          <Button kind="primary" wide busy={busy} icon={<ShareNetwork size={20} weight="bold" />} onClick={() => void share()}>
            {t('Поделиться')}
          </Button>
        </div>
      }
    >
      <div className="jr-px-year">
        <button type="button" className="jr-nav-btn" aria-label={t('Предыдущий год')} disabled={year <= minYear} onClick={() => go(-1)}>
          <CaretLeft size={20} weight="bold" />
        </button>
        <b>{year}</b>
        <button type="button" className="jr-nav-btn" aria-label={t('Следующий год')} disabled={year >= nowYear} onClick={() => go(1)}>
          <CaretRight size={20} weight="bold" />
        </button>
      </div>
      <div className="jr-px-sum">{summaryLine(data)}</div>

      <div className="jr-px-grid" aria-label={t('Мой год в пикселях · {year}', { year })}>
        <span />
        {MONTHS_SHORT.map((m, i) => (
          <span key={i} className="jr-px-mon" title={monthName(i)}>
            {m}
          </span>
        ))}
        {Array.from({ length: 31 }, (_, d) => (
          <div key={d} className="jr-px-row">
            <span className="jr-px-day">{d === 0 || (d + 1) % 5 === 0 ? d + 1 : ''}</span>
            {data.cells.map((col, m) => {
              const c = col[d];
              if (!c) return <span key={m} />;
              return (
                <button
                  key={m}
                  type="button"
                  className={`jr-px-cell${c.color ? ' on' : ''}${c.future ? ' future' : ''}${sel?.ymd === c.ymd ? ' sel' : ''}`}
                  style={c.color ? { background: c.color } : undefined}
                  aria-label={`${fmtDate(new Date(year, m, d + 1), { day: 'numeric', month: 'long' })}${c.mood ? ` ${c.mood}` : ''}`}
                  onClick={() => {
                    hapticSelection();
                    setSel(c);
                  }}
                />
              );
            })}
          </div>
        ))}
      </div>

      <div className="jr-px-legend">
        {MOOD_ORDER.map((m) => (
          <span key={m} className="jr-px-key" title={moodName(m)}>
            <i style={{ background: MOOD_COLORS[m] }} />
            {m}
            <small>{data.counts.find((c) => c.mood === m)?.n ?? 0}</small>
          </span>
        ))}
      </div>
      <button type="button" className="jr-pixels-btn" onClick={() => void saveDiary(`${year}`)}>
        <FilePdf size={20} weight="duotone" />
        {t('Дневник за {year} год в PDF', { year })}
      </button>
      {planner && <MoodLinksBlock days={planner.days} habits={planner.habits} today={today} />}
    </Sheet>
  );
}
