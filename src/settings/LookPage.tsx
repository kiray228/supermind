/** Настройки → «Оформление и язык» */
import { lazy, Suspense, useEffect, useState, type CSSProperties } from 'react';
import { CircleHalf, Confetti, DotsThree, Drop, Image as ImageIcon, Moon, Planet, SlidersHorizontal, SunHorizon, Translate, Vibrate, Wind } from '@phosphor-icons/react';
import { useApp } from '../store/appStore';
import { langPref, setLangPref, t, type LangPref } from '../i18n/index';
import { MORE, MORE_CODES } from '../i18n/more';
import { ACCENTS, DEFAULT_ACCENT } from '../ui/appearance';
import { AppIconPicker } from '../ui/AppIconPicker';
import { planetOnToday, setPlanetOnToday } from '../planet/pref';
import { celebrate, celebrationsOn, setCelebrations } from '../ui/celebrate';
import { haptic, hapticsOn, hapticsSupported, setHaptics } from '../ui/haptics';
import { IconTile } from '../ui/icons';
import { Segmented } from '../ui/kit/Segmented';
import { ListCell, ListRow, ListSection, SelectRow, SwitchRow } from '../ui/list';
import { setMotionPref, useMotion, type MotionPref, type MotionState } from '../ui/motionMode';
import { TabsEditor } from '../ui/TabsEditor';

const QuickNavEditor = lazy(() => import('../nav/QuickNavEditor'));

/** Подпись к «Движению»: обещаем только то, что это устройство умеет узнать (iPhone не сообщает ни память, ни заряд) */
function motionHint(m: MotionState): string {
  if (m.pref === 'lite') return t('Неподвижный фон, без размытия и лишних анимаций. Только на этом устройстве');
  if (m.pref === 'full') return t('Все эффекты. «Уменьшение движения» в настройках системы всё равно действует');
  if (m.lowMemory) return t('Сейчас лёгкий: телефон недавно закрывал приложение, обычно так бывает из-за нехватки памяти');
  if (m.knowsBattery && m.knowsDevice) return t('Лёгкий — на слабом устройстве, при заряде до 20% и по настройке системы');
  if (m.knowsBattery) return t('Лёгкий — при заряде до 20% и по настройке системы');
  if (m.knowsDevice) return t('Лёгкий — на слабом устройстве и по настройке системы');
  return t('Лёгкий — если в системе включено «Уменьшение движения»');
}

export function LookPage() {
  const settings = useApp((s) => s.settings);
  const setSettings = useApp((s) => s.setSettings);
  const [editTabs, setEditTabs] = useState(false);
  const [editQuick, setEditQuick] = useState(false);
  const [cheers, setCheers] = useState(celebrationsOn);
  const [buzz, setBuzz] = useState(hapticsOn);
  const [planet, setPlanet] = useState(planetOnToday);
  const motion = useMotion();
  // настройки изменили на другом устройстве
  useEffect(() => {
    const on = () => {
      setCheers(celebrationsOn());
      setPlanet(planetOnToday());
    };
    window.addEventListener('sm-prefs-changed', on);
    return () => window.removeEventListener('sm-prefs-changed', on);
  }, []);
  const accent = settings.accent ?? DEFAULT_ACCENT;

  return (
    <>
      <ListSection header={t('Оформление')}>
        <SelectRow
          icon={<IconTile icon={Translate} tone="indigo" size="list" />}
          title={t('Язык')}
          subtitle="Language"
          value={langPref()}
          options={[
            { value: 'auto', label: t('Как в системе') },
            { value: 'ru', label: 'Русский' },
            { value: 'en', label: 'English' },
            { value: 'kk', label: 'Қазақша' },
            { value: 'es', label: 'Español' },
            ...MORE_CODES.map((c) => ({ value: c, label: MORE[c].label })),
          ]}
          onChange={(v) => setLangPref(v as LangPref)}
        />
        <ListRow icon={<IconTile icon={SlidersHorizontal} tone="accent" size="list" />} title={t('Нижняя панель')} subtitle={t('Какие разделы стоят внизу на телефоне')} chevron onClick={() => setEditTabs(true)} />
        <ListRow icon={<IconTile icon={DotsThree} tone="blue" size="list" />} title={t('Кнопки на «Сегодня»')} subtitle={t('Быстрый переход в разделы на телефоне')} chevron onClick={() => setEditQuick(true)} />
        <ListCell>
          <Segmented<'system' | 'light' | 'dark'>
            label={t('Тема@@look')}
            value={settings.theme}
            onChange={(v) => setSettings({ theme: v })}
            options={[
              { value: 'system', label: <span className="set-theme-opt"><CircleHalf size={15} weight="fill" aria-hidden="true" /> {t('Авто')}</span>, title: t('Авто') },
              { value: 'light', label: <span className="set-theme-opt"><SunHorizon size={15} weight="fill" aria-hidden="true" /> {t('Светлая')}</span>, title: t('Светлая') },
              { value: 'dark', label: <span className="set-theme-opt"><Moon size={15} weight="fill" aria-hidden="true" /> {t('Тёмная')}</span>, title: t('Тёмная') },
            ]}
          />
        </ListCell>
        <SelectRow
          icon={<IconTile icon={Drop} tone="cyan" size="list" />}
          title={t('Стекло')}
          value={settings.glass ?? 'liquid'}
          options={[
            { value: 'liquid', label: 'Liquid Glass' },
            { value: 'soft', label: t('Спокойное') },
          ]}
          onChange={(v) => setSettings({ glass: v as 'liquid' | 'soft' })}
        />
        <SelectRow
          icon={<IconTile icon={ImageIcon} tone="orange" size="list" />}
          title={t('Фон')}
          value={settings.backdrop ?? 'aurora'}
          options={[
            { value: 'aurora', label: t('Аврора') },
            { value: 'gradient', label: t('Мягкий') },
            { value: 'plain', label: t('Однотонный') },
          ]}
          onChange={(v) => setSettings({ backdrop: v as 'aurora' | 'gradient' | 'plain' })}
        />
        <SelectRow
          icon={<IconTile icon={Wind} tone="cyan" size="list" />}
          title={t('Движение')}
          subtitle={motionHint(motion)}
          value={motion.pref}
          options={[
            { value: 'auto', label: t('Авто') },
            { value: 'full', label: t('Полный') },
            { value: 'lite', label: t('Лёгкий') },
          ]}
          onChange={(v) => setMotionPref(v as MotionPref)}
        />
        <SwitchRow
          icon={<IconTile icon={Confetti} tone="rose" size="list" />}
          title={t('Анимации успехов')}
          subtitle={t('Конфетти за новый уровень, серию и выполненные привычки')}
          checked={cheers}
          onChange={(v) => {
            setCelebrations(v);
            setCheers(v);
            if (v) celebrate();
          }}
        />
        <SwitchRow
          icon={<IconTile icon={Planet} tone="indigo" size="list" />}
          title={t('Планета на «Сегодня»')}
          subtitle={t('Растёт от ваших дел. Крупно — в «Прогрессе»')}
          checked={planet}
          onChange={(v) => {
            setPlanetOnToday(v);
            setPlanet(v);
          }}
        />
        {hapticsSupported() && (
          <SwitchRow
            icon={<IconTile icon={Vibrate} tone="rose" size="list" />}
            title={t('Вибрация при нажатиях')}
            subtitle={t('Лёгкий отклик при отметках, долгом нажатии, перетаскивании и неверном PIN')}
            checked={buzz}
            onChange={(v) => {
              setHaptics(v);
              setBuzz(v);
              if (v) haptic('select', true);
            }}
          />
        )}
        <AppIconPicker />
      </ListSection>

      <ListSection header={t('Цвет акцента')} footer={t('Цвет кнопок, выбранных вкладок и отметок во всём приложении.')}>
        <ListCell>
          <div className="ap-accents">
            {ACCENTS.map((a) => (
              <button
                key={a.id}
                className={`ap-accent${accent === a.id ? ' active' : ''}`}
                style={{ '--a1': a.color, '--a2': a.color2 } as CSSProperties}
                onClick={() => setSettings({ accent: a.id })}
                aria-label={a.name}
                aria-pressed={accent === a.id}
              >
                <i />
                <span>{a.name}</span>
              </button>
            ))}
          </div>
        </ListCell>
      </ListSection>
      {editTabs && <TabsEditor onClose={() => setEditTabs(false)} />}
      {editQuick && (
        <Suspense fallback={null}>
          <QuickNavEditor onClose={() => setEditQuick(false)} />
        </Suspense>
      )}
    </>
  );
}
