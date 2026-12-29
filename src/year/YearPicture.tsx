/** Готовый план: картинка крупно, четыре стиля, сторис или лента, что показать — и «Поделиться» */
import { useEffect, useMemo, useRef, useState } from 'react';
import { DownloadSimple, ShareNetwork } from '@phosphor-icons/react';
import { Sheet } from '../ui/sheet/Sheet';
import { Chip } from '../ui/kit/Chip';
import { Segmented } from '../ui/kit/Segmented';
import { hapticSelection } from '../ui/haptics';
import { toast } from '../store/appStore';
import { FormLabel } from '../habits/sheetParts';
import { nw, t } from '../i18n/index';
import { ART_SIZE, ART_STYLES, drawYear, type ArtFormat, type ArtStyle, type YearArt } from './art/draw';
import { canShareFile, formatOf, sendYearPicture, styleOf, yearArt } from './picture';
import { planScore, type PlanRow, type YearLook, type YearPlan } from './plan';
import { saveLook } from './state';

const STYLE_NAME: Record<ArtStyle, string> = { night: t('Созвездие@@style'), dawn: t('Рассвет@@style'), poster: t('Плакат'), ticket: t('Билет') };

/** Холст с картинкой: рисуется в размер экрана, большой рисуем сразу, миниатюры — по очереди, чтобы лист не дёргался */
function Art({ art, style, format, width, delay }: { art: YearArt; style: ArtStyle; format: ArtFormat; width: number; delay?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const draw = () => {
      if (ref.current) drawYear(ref.current, art, style, format, Math.min(1, (width * Math.min(3, window.devicePixelRatio || 1)) / ART_SIZE[format].w));
    };
    if (!delay) return draw();
    const id = setTimeout(draw, delay);
    return () => clearTimeout(id);
  }, [art, style, format, width, delay]);
  return <canvas ref={ref} aria-hidden="true" />;
}

export function YearPicture({ year, title, plan, rows, fresh, onEdit, onClose }: { year: number; title: string; plan: YearPlan; rows: PlanRow[]; fresh: boolean; onEdit: () => void; onClose: () => void }) {
  const [look, setLook] = useState<YearLook>(plan.look ?? {});
  const [busy, setBusy] = useState(false);
  const style = styleOf(look);
  const format = formatOf(look);
  // рисуем заново, только когда изменилось то, что видно
  const next = yearArt(year, rows, plan.word, look);
  const key = JSON.stringify(next);
  const art = useMemo<YearArt>(() => JSON.parse(key) as YearArt, [key]);
  const share = useMemo(canShareFile, []);
  const change = (p: YearLook) => {
    const v = { ...look, ...p };
    setLook(v);
    saveLook(year, v);
  };
  const hide = new Set(look.hide ?? []);
  const flip = (id: string) => change({ hide: hide.has(id) ? [...hide].filter((x) => x !== id) : [...hide, id] });
  const { n, pct } = planScore(rows);

  const send = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await sendYearPicture(art, style, format);
    } catch {
      toast(t('Картинка не сохранилась. Освободите немного памяти и попробуйте ещё раз'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet
      title={title}
      size="tall"
      width={820}
      className="yp-sheet yp-pic"
      onClose={onClose}
      secondary={{ label: t('Изменить'), onClick: onEdit }}
      primary={{
        label: (
          <span className="yp-send">
            {share ? <ShareNetwork size={20} weight="bold" aria-hidden="true" /> : <DownloadSimple size={20} weight="bold" aria-hidden="true" />}
            {share ? t('Поделиться') : t('Скачать')}
          </span>
        ),
        onClick: () => void send(),
        busy,
      }}
    >
      <div className="yp-pic-grid">
        <div className={`yp-art is-${format}${fresh ? ' is-fresh' : ''}`} role="img" aria-label={[title, ...art.goals.map((g) => g.title), art.word].filter(Boolean).join('. ')}>
          <Art art={art} style={style} format={format} width={360} />
        </div>
        <div className="yp-pic-side">
          <div className="yp-pic-x">
            {fresh ? (
              <>
                <h2 className="rt-title">{t('План готов')}</h2>
                <p>{t('Цели ждут в «Целях», первые шаги — на «Сегодня»')}</p>
              </>
            ) : (
              <p>{n ? `${nw(n, 'цель', 'цели', 'целей')} · ${pct}%` : t('Целей в плане не осталось. Добавьте новые')}</p>
            )}
          </div>
          <div className="yp-styles" role="radiogroup" aria-label={t('Стиль картинки')}>
            {ART_STYLES.map((s, i) => (
              <button
                key={s}
                type="button"
                role="radio"
                aria-checked={s === style}
                className={`yp-style is-${format}${s === style ? ' is-on' : ''}`}
                onClick={() => {
                  hapticSelection();
                  change({ style: s });
                }}
              >
                <span className="yp-style-art">
                  <Art art={art} style={s} format={format} width={72} delay={60 + i * 90} />
                </span>
                <span className="yp-style-n">{STYLE_NAME[s]}</span>
              </button>
            ))}
          </div>
          <Segmented
            label={t('Размер картинки')}
            value={format}
            onChange={(v) => change({ format: v })}
            options={[
              { value: 'story', label: t('Сторис') },
              { value: 'post', label: t('Лента') },
            ]}
          />
          {(rows.length > 0 || plan.word.trim()) && (
            <div className="yp-show">
              <FormLabel>{t('Показать на картинке')}</FormLabel>
              <div className="yp-chips" role="group" aria-label={t('Показать на картинке')}>
                {rows.map(({ item, goal }) => (
                  <Chip key={item.id} selected={!hide.has(item.id)} icon={<span aria-hidden="true">{goal.emoji}</span>} onClick={() => flip(item.id)}>
                    {goal.title || t('Без названия')}
                  </Chip>
                ))}
                {plan.word.trim() && (
                  <Chip selected={!look.noWord} onClick={() => change({ noWord: !look.noWord })}>
                    {t('Слово года')}
                  </Chip>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </Sheet>
  );
}
