/** Настройки → «О приложении и поддержка»: вопросы и идеи, версия, обновления, установка */
import { useEffect, useState } from 'react';
import { AndroidLogo, AppleLogo, ArrowClockwise, Bug, Desktop, Flag, HandPointing, Info as InfoIcon, Lightbulb, Question, Sparkle, Tray, WindowsLogo } from '@phosphor-icons/react';
import { canInstallPwa, installPwa, isDesktopApp, isNative, onInstallChange, WINDOWS_SETUP_URL } from '../platform';
import { t } from '../i18n/index';
import { openHowTo } from '../onboarding/howTips';
import { openWhatsNew } from '../onboarding/state';
import { toast } from '../store/appStore';
import { APP_VERSION } from '../store/safety';
import { applyUpdate, checkForUpdate, updatesSupported, updateSource, useAppUpdate } from '../ui/appUpdate';
import { IconTile } from '../ui/icons';
import { ListRow, ListSection } from '../ui/list';
import { reportAI } from '../ui/ReportAI';
import { openSupport } from '../ui/Support';
import { openInbox, useSupportAdmin } from '../ui/SupportInbox';

export function AboutPage() {
  const support = useSupportAdmin();
  const [canUpdate, setCanUpdate] = useState(false);
  const [fromStore, setFromStore] = useState(false);
  const checking = useAppUpdate((s) => s.checking);
  const found = useAppUpdate((s) => s.update);
  useEffect(() => {
    void updatesSupported().then(setCanUpdate);
    void updateSource().then((m) => setFromStore(m === 'store'));
  }, []);
  const checkUpdates = async () => {
    const u = await checkForUpdate(true);
    if (u) toast(u.version ? t('Доступна версия {version}', { version: u.version }) : t('Доступно обновление'), { label: u.kind === 'apk' ? t('Скачать') : t('Обновить'), run: () => void applyUpdate() });
    else toast(t('У вас последняя версия — {version}', { version: APP_VERSION }));
  };

  return (
    <>
      <ListSection
        header={t('Поддержка')}
        footer={t('Нашли ошибку, есть идея или вопрос? Напишите — ответим в приложении и на почту аккаунта.')}
      >
        <ListRow icon={<IconTile icon={HandPointing} tone="green" size="list" />} title={t('Как пользоваться')} subtitle={t('Что нажать, чтобы записать дело, трату, привычку')} chevron onClick={openHowTo} />
        <ListRow icon={<IconTile icon={Bug} tone="red" size="list" />} title={t('Сообщить о проблеме')} chevron onClick={() => openSupport('problem')} />
        <ListRow icon={<IconTile icon={Lightbulb} tone="yellow" size="list" />} title={t('Предложить идею')} chevron onClick={() => openSupport('idea')} />
        <ListRow icon={<IconTile icon={Question} tone="blue" size="list" />} title={t('Задать вопрос')} subtitle={t('Как пользоваться приложением')} chevron onClick={() => openSupport('question')} />
        <ListRow
          icon={<IconTile icon={Flag} tone="orange" size="list" />}
          title={t('Пожаловаться на ответ ИИ')}
          subtitle={t('Оскорбительный, опасный или неверный ответ — пришлите, разберёмся')}
          chevron
          onClick={() => reportAI('', '')}
        />
        {support.admin && (
          <ListRow
            icon={<IconTile icon={Tray} tone="violet" size="list" />}
            title={t('Входящие поддержки')}
            subtitle={support.openCount ? t('Новых: {n}', { n: support.openCount }) : t('Обращения пользователей')}
            chevron
            onClick={openInbox}
          />
        )}
      </ListSection>

      <ListSection
        header={t('О приложении')}
        footer={t('SuperMind — бесплатные интеллект-карты, задачи с напоминаниями, календарь, привычки, ИИ-ассистент, заметки, цели, финансы, прогресс, фокус, и доска задач. Все функции открыты, без подписок.')}
      >
        <ListRow icon={<IconTile icon={InfoIcon} tone="gray" size="list" />} title={t('Версия')} value={APP_VERSION} />
        {canUpdate && (
          <ListRow
            icon={<IconTile icon={ArrowClockwise} tone="blue" size="list" />}
            title={found ? (found.kind === 'apk' ? t('Скачать версию {version}', { version: found.version }) : t('Обновить до новой версии')) : t('Проверить обновления')}
            subtitle={
              found
                ? found.kind === 'apk'
                  ? t('Ставится поверх — карты и задачи останутся')
                  : found.kind === 'store'
                    ? t('Откроется магазин приложений — всё останется на месте')
                    : t('Несохранённое сохранится само')
                : isDesktopApp()
                  ? t('Программа для Windows обновляется сама при запуске')
                  : fromStore
                    ? t('Обновления приходят из магазина приложений')
                    : isNative()
                    ? t('Новые версии приходят с GitHub')
                    : t('Сайт обновляется сам; открытое окно — по кнопке')
            }
            value={checking ? t('Проверяю…') : undefined}
            disabled={checking}
            chevron
            onClick={() => void (found ? applyUpdate() : checkUpdates())}
          />
        )}
        <ListRow icon={<IconTile icon={Sparkle} tone="accent" size="list" />} title={t('Что нового')} chevron onClick={openWhatsNew} />
      </ListSection>

      {!isNative() && !isDesktopApp() && <DesktopInstall />}

      {!isNative() && (
      <ListSection header={t('Установка на телефон')}>
        <ListRow
          icon={<IconTile icon={AppleLogo} tone="gray" size="list" />}
          title="iPhone"
          subtitle={t('Откройте сайт в Safari → «Поделиться» → «На экран „Домой“». Приложение будет работать как обычное, в том числе офлайн.')}
        />
        <ListRow
          icon={<IconTile icon={AndroidLogo} tone="green" size="list" />}
          title="Android"
          subtitle={t('Установите APK-файл SuperMind или в Chrome откройте меню ⋮ → «Установить приложение».')}
        />
      </ListSection>
      )}
    </>
  );
}

/** Приложение на компьютер: установщик для Windows или установка сайта из Chrome/Edge */
function DesktopInstall() {
  const [canInstall, setCanInstall] = useState(canInstallPwa);
  useEffect(() => onInstallChange(() => setCanInstall(canInstallPwa())), []);
  // на Windows — только программа SuperMind: установка из браузера дала бы второй ярлык
  const windows = /Windows NT/.test(navigator.userAgent);
  return (
    <ListSection header={t('Установка на компьютер')} footer={t('SuperMind откроется в своём окне, с ярлыком на рабочем столе. Данные и вход в аккаунт — как в браузере, синхронизация через облако.')}>
      {windows ? (
        <ListRow
          icon={<IconTile icon={WindowsLogo} tone="blue" size="list" />}
          title={t('Скачать для Windows')}
          subtitle={t('Установщик SuperMind-Setup.exe. Если Windows предупредит о неизвестном издателе — «Подробнее» → «Выполнить в любом случае».')}
          chevron
          onClick={() => (location.href = WINDOWS_SETUP_URL)}
        />
      ) : (
        <ListRow
          icon={<IconTile icon={Desktop} tone="gray" size="list" />}
          title={t('Установить приложение')}
          subtitle={canInstall ? t('Без скачивания файлов — в один клик') : t('Chrome или Edge: значок установки в адресной строке → «Установить». Mac: Safari → Файл → «Добавить в Dock».')}
          tone={canInstall ? 'accent' : undefined}
          chevron={canInstall}
          onClick={canInstall ? () => void installPwa().then((ok) => ok && toast(t('SuperMind установлен'))) : undefined}
        />
      )}
    </ListSection>
  );
}
