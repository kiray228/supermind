/** Карточка «на планете новое»: как анимация уровня (progress/LevelUp) — сама исчезает, касание открывает планету */
import { useEffect, useState, useSyncExternalStore } from 'react';
import { t } from '../../i18n/index';
import { useApp } from '../../store/appStore';
import { celebrate } from '../../ui/celebrate';
import { haptic } from '../../editor/touch';
import { hideStageUp, STAGEUP_MS, stageUpNow, subscribeStageUp, type StageUpInfo } from './stageUpState';
import '../../progress/level.css';
import './planet.css';

export function StageUpHost() {
  const info = useSyncExternalStore(subscribeStageUp, stageUpNow);
  return (
    <div className="lu-host" role="status" aria-live="polite">
      {info && <StageUp key={info.src} info={info} />}
    </div>
  );
}

function StageUp({ info }: { info: StageUpInfo }) {
  const go = useApp((s) => s.go);
  const [out, setOut] = useState(false);
  useEffect(() => {
    haptic(30);
    celebrate({ big: true });
    const a = setTimeout(() => setOut(true), STAGEUP_MS - 400);
    const b = setTimeout(hideStageUp, STAGEUP_MS);
    return () => {
      clearTimeout(a);
      clearTimeout(b);
    };
  }, []);
  return (
    <button
      type="button"
      className={`lu-card ps-card${out ? ' is-out' : ''}`}
      onClick={() => {
        hideStageUp();
        go('progress');
      }}
    >
      <span className="ps-pic">
        <img src={info.src} alt="" />
      </span>
      <span className="ps-text">
        <small>{t('Ваша планета {name}', { name: info.name })}</small>
        <b>{info.got}</b>
        {info.level && <span>{t('И новый уровень: {n}', { n: info.level })}</span>}
      </span>
    </button>
  );
}
