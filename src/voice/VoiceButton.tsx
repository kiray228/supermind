/** Кнопки голосовой команды: пункт в боковой панели (компьютер) и круглая кнопка в центре панели вкладок (телефон) */
import { useEffect, useRef, useState } from 'react';
import { openVoice } from './state';
import { Orb } from './Orb';
import { IconTile, type SectionId } from '../ui/icons';
import { createThing, type CreateKind } from '../ui/createActions';
import { haptic } from '../editor/touch';
import { Menu, MenuItem } from '../ui/menu/Menu';
import { t } from '../i18n/index';
import './button.css';

export function VoiceNavButton() {
  return (
    <button className="nav-item vc-nav" onClick={openVoice} title={t('Голосовая команда')} aria-label={t('Голосом')}>
      <span className="nav-ico">
        <Orb size={22} />
      </span>
      <span>{t('Голосом')}</span>
    </button>
  );
}

const CREATE: { kind: CreateKind; label: string; section: SectionId }[] = [
  { kind: 'task', label: t('Задача'), section: 'tasks' },
  { kind: 'note', label: t('Заметка'), section: 'notes' },
  { kind: 'map', label: t('Карта'), section: 'home' },
  { kind: 'habit', label: t('Привычка'), section: 'habits' },
  { kind: 'goal', label: t('Цель'), section: 'goals' },
  { kind: 'expense', label: t('Трата'), section: 'finance' },
  { kind: 'photoText', label: t('Текст с фото'), section: 'notes' },
];

/** Сколько держать микрофон, чтобы открылось меню «создать» */
const HOLD_MS = 420;

/**
 * Телефон: нажал — говоришь; держишь — меню «создать» растёт из сферы. Не отпуская, провёл к плитке и отпустил — создано.
 * Отпустил на месте — меню остаётся, плитку можно нажать.
 */
export function VoiceFab() {
  const [menu, setMenu] = useState(false);
  const orb = useRef<HTMLButtonElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const held = useRef(false);
  useEffect(() => () => clearTimeout(timer.current), []);

  const down = () => {
    held.current = false;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      held.current = true;
      haptic(12);
      // затемнение под меню не гасит саму сферу: в нём круглое окно на её месте (button.css)
      const r = orb.current?.getBoundingClientRect();
      if (r) {
        const root = document.documentElement.style;
        root.setProperty('--vc-x', `${r.left + r.width / 2}px`);
        root.setProperty('--vc-y', `${r.top + r.height / 2}px`);
      }
      setMenu(true);
    }, HOLD_MS);
  };
  const cancel = () => clearTimeout(timer.current);
  const click = () => {
    cancel();
    // удержание уже открыло меню — отпускание не запускает голос
    if (held.current) {
      held.current = false;
      return;
    }
    openVoice();
  };

  return (
    <>
      <button
        ref={orb}
        className="vc-fab has-orb"
        onClick={click}
        onPointerDown={down}
        onPointerUp={cancel}
        onPointerLeave={cancel}
        onPointerCancel={cancel}
        onContextMenu={(e) => e.preventDefault()}
        aria-label={t('Голосовая команда. Удерживайте, чтобы создать задачу, заметку или трату')}
        aria-haspopup="menu"
      >
        <Orb size={62} />
      </button>
      {menu && (
        <Menu anchor={orb} side="up" align="center" label={t('Создать')} dim className="vc-create" sheet="never" onClose={() => setMenu(false)}>
          {CREATE.map((c) => (
            <MenuItem key={c.kind} icon={<IconTile section={c.section} size="sm" />} onClick={() => void createThing(c.kind)}>
              {c.label}
            </MenuItem>
          ))}
          <MenuItem icon={<Orb size={32} />} onClick={openVoice}>
            {t('Голосом')}
          </MenuItem>
        </Menu>
      )}
    </>
  );
}
