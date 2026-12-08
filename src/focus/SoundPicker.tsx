/**
 * Выбор фонового звука: плитки с иконками, громкость и сигнал в конце этапа.
 * Нажали на плитку до старта — звук играет несколько секунд, чтобы было слышно, какой он.
 * Используется на странице «Фокус» и в полноэкранном режиме (compact — без сигнала).
 */
import { useEffect, useReducer, type ComponentType } from 'react';
import { Bell, Bird, Clock, CloudLightning, CloudRain, Coffee, Drop, Fire, Headphones, SpeakerSlash, Waveform, Waves, WaveSine, Wind, type IconProps } from '@phosphor-icons/react';
import { previewing, setEndSound, setNoise, setVolume, stopPreview, useFocus } from '../tasks/focusTimer';
import type { EndSound, SoundKind } from './soundGen';
import { Slider } from '../ui/kit/Slider';
import { prepareSound } from './audio';
import { t } from '../i18n/index';
import './sound.css';

const SOUNDS: { v: SoundKind; label: string; icon: ComponentType<IconProps> }[] = [
  { v: 'rain', label: t('Дождь'), icon: CloudRain },
  { v: 'storm', label: t('Гроза'), icon: CloudLightning },
  { v: 'ocean', label: t('Прибой'), icon: Waves },
  { v: 'wind', label: t('Ветер'), icon: Wind },
  { v: 'stream', label: t('Ручей'), icon: Drop },
  { v: 'fire', label: t('Костёр'), icon: Fire },
  { v: 'forest', label: t('Лес и птицы'), icon: Bird },
  { v: 'cafe', label: t('Кафе'), icon: Coffee },
  { v: 'clock', label: t('Часы'), icon: Clock },
  { v: 'alpha', label: t('Альфа-ритм'), icon: Headphones },
  { v: 'white', label: t('Белый шум'), icon: Waveform },
  { v: 'pink', label: t('Розовый шум'), icon: WaveSine },
  { v: 'brown', label: t('Коричневый шум'), icon: WaveSine },
];

const ENDS: { v: EndSound; label: string }[] = [
  { v: 'chime', label: t('Колокольчик') },
  { v: 'bell', label: t('Колокол') },
  { v: 'gong', label: t('Гонг') },
  { v: 'soft', label: t('Мягкий') },
  { v: 'none', label: t('Без звука') },
];

/** Перерисовка, пока идёт прослушивание (оно кончается само) */
function usePreviewTick(): string | null {
  const [, bump] = useReducer((x: number) => x + 1, 0);
  const now = previewing();
  useEffect(() => {
    if (!now) return;
    const id = setInterval(bump, 500);
    return () => clearInterval(id);
  }, [now]);
  return now;
}

export function SoundPicker({ compact = false }: { compact?: boolean }) {
  const noise = useFocus((s) => s.noise);
  const volume = useFocus((s) => s.volume);
  const running = useFocus((s) => s.running);
  const endSound = useFocus((s) => s.endSound ?? 'chime');
  const hearing = usePreviewTick();
  const last = useFocus((s) => s.lastNoise);
  // выбранный (или последний) звук считаем заранее — по нажатию «Старт» или плитки он звучит сразу
  useEffect(() => {
    const k = noise !== 'none' ? noise : last;
    if (k && k !== 'none') prepareSound(k);
  }, [noise, last]);

  const pick = (v: SoundKind) => {
    // ещё раз по играющей плитке до старта — замолчать
    if (!running && hearing === v) return stopPreview();
    setNoise(v);
  };

  return (
    <div className={'snd' + (compact ? ' is-compact' : '')}>
      <div className="snd-grid" role="radiogroup" aria-label={t('Фоновый звук')}>
        <button type="button" role="radio" aria-checked={noise === 'none'} className={'snd-tile' + (noise === 'none' ? ' active' : '')} onClick={() => setNoise('none')}>
          <SpeakerSlash size={22} weight="duotone" />
          <span>{t('Тишина')}</span>
        </button>
        {SOUNDS.map(({ v, label, icon: Icon }) => (
          <button
            key={v}
            type="button"
            role="radio"
            aria-checked={noise === v}
            className={'snd-tile' + (noise === v ? ' active' : '') + ((running && noise === v) || hearing === v ? ' is-playing' : '')}
            onClick={() => pick(v)}
          >
            <Icon size={22} weight="duotone" />
            <span>{label}</span>
            <i className="snd-eq" aria-hidden="true">
              <b />
              <b />
              <b />
            </i>
          </button>
        ))}
      </div>
      {noise !== 'none' && (
        <div className="snd-volume">
          <span className="snd-label">{t('Громкость')}</span>
          <div className="grow">
            <Slider label={t('Громкость')} value={Math.round(volume * 100)} min={0} max={100} step={5} ticks={21} format={(v) => `${v}%`} onChange={(v) => setVolume(v / 100)} />
          </div>
        </div>
      )}
      <div className="snd-hint tiny faint">
        {noise === 'alpha'
          ? t('Альфа-ритм слышен в наушниках: в каждом ухе свой тон.')
          : running
            ? t('Звук играет, пока идёт таймер')
            : t('Нажмите, чтобы послушать. Во время фокуса звук играет сам.')}
      </div>
      {!compact && (
        <div className="snd-end">
          <div className="row snd-end-head">
            <Bell size={16} weight="fill" className="snd-ic" />
            <span className="small bold">{t('Сигнал в конце')}</span>
          </div>
          <div className="snd-chips">
            {ENDS.map((e) => (
              <button key={e.v} type="button" className={'chip' + (endSound === e.v ? ' active' : '')} onClick={() => setEndSound(e.v)}>
                {e.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
