/**
 * Страницы настроек и указатель для поиска: чистые данные, проверяются тестами.
 * title — ровно тот текст, который стоит на странице: по нему найденная строка находится на экране и подсвечивается.
 */
import { t } from '../i18n/index';

export type SettingsPage = 'account' | 'day' | 'look' | 'calendar' | 'privacy' | 'data' | 'about';

export interface PageInfo {
  id: SettingsPage;
  title: string;
  hint: string;
}

export const SETTINGS_PAGES: PageInfo[] = [
  { id: 'account', title: t('Аккаунт и синхронизация'), hint: t('Вход, облако, другие устройства') },
  { id: 'day', title: t('Напоминания и день'), hint: t('Уведомления, брифинг, ритуал дня') },
  { id: 'look', title: t('Оформление и язык'), hint: t('Тема, цвет, фон, нижняя панель') },
  { id: 'calendar', title: t('Календарь телефона'), hint: t('Задачи в календаре, файл .ics') },
  { id: 'privacy', title: t('Защита и приватность'), hint: t('Код-пароль, что видит ассистент') },
  { id: 'data', title: t('Данные и копии'), hint: t('Автокопии, файл, удаление') },
  { id: 'about', title: t('О приложении и поддержка'), hint: t('Вопрос, идея, ошибка, версия') },
];

export interface SettingRef {
  page: SettingsPage;
  title: string;
  /** другие слова, которыми это ищут */
  words: string;
  /** есть не везде: в приложении для телефона, только на Android, только в браузере, только со входом в аккаунт */
  need?: 'app' | 'android' | 'web' | 'account';
}

export const SETTINGS_INDEX: SettingRef[] = [
  { page: 'account', title: t('Синхронизация'), words: 'облако sync отправить обновить' },
  { page: 'account', title: t('Сменить пароль'), words: 'пароль аккаунт', need: 'account' },
  { page: 'account', title: t('Выйти'), words: 'выход аккаунт logout', need: 'account' },
  { page: 'account', title: t('Удалить аккаунт'), words: 'стереть профиль', need: 'account' },
  { page: 'account', title: t('Одинаковые настройки'), words: 'устройства общие компьютер телефон' },

  { page: 'day', title: t('Напоминания'), words: 'уведомления звук' },
  { page: 'day', title: t('Звук выполнения'), words: 'сигнал отметить задачу тишина' },
  { page: 'day', title: t('Уведомления'), words: 'разрешить push пуш' },
  { page: 'day', title: t('Проверить будильник'), words: 'звонок звук' },
  { page: 'day', title: t('Push-уведомления'), words: 'пуш браузер', need: 'web' },
  { page: 'day', title: t('Задачи со временем'), words: 'напомнить заранее по умолчанию' },
  { page: 'day', title: t('Задачи на весь день'), words: 'напомнить по умолчанию' },
  { page: 'day', title: t('Настойчивое'), words: 'повторять напоминание' },
  { page: 'day', title: t('Утренний брифинг'), words: 'план на день утро' },
  { page: 'day', title: t('Серия под угрозой'), words: 'вечер стрик' },
  { page: 'day', title: t('Записать траты'), words: 'финансы расходы вечер напоминание' },
  { page: 'day', title: t('Утром и вечером'), words: 'ритуал дня спланировать закрыть день' },
  { page: 'day', title: t('Конец дня'), words: 'перегрузка ритуал' },

  { page: 'look', title: t('Язык'), words: 'language english перевод' },
  { page: 'look', title: t('Нижняя панель'), words: 'вкладки меню разделы' },
  { page: 'look', title: t('Кнопки на «Сегодня»'), words: 'разделы плитки быстрый переход значки' },
  { page: 'look', title: t('Тема@@look'), words: 'тёмная светлая ночь dark' },
  { page: 'look', title: t('Стекло'), words: 'liquid glass прозрачность' },
  { page: 'look', title: t('Фон'), words: 'аврора обои' },
  { page: 'look', title: t('Движение'), words: 'анимация лёгкий режим батарея тормозит' },
  { page: 'look', title: t('Анимации успехов'), words: 'конфетти' },
  { page: 'look', title: t('Вибрация при нажатиях'), words: 'отклик' },
  { page: 'look', title: t('Иконка приложения'), words: 'значок', need: 'app' },
  { page: 'look', title: t('Цвет акцента'), words: 'цвета кнопок' },

  { page: 'calendar', title: t('Синхронизировать задачи с календарём'), words: 'google apple события', need: 'app' },
  { page: 'calendar', title: t('События телефона'), words: 'google apple показать', need: 'app' },
  { page: 'calendar', title: t('Все задачи в календарь (.ics)'), words: 'выгрузить экспорт outlook' },

  { page: 'privacy', title: t('Код-пароль'), words: 'pin пин защита замок отпечаток face id' },
  { page: 'privacy', title: t('Прятать в недавних'), words: 'скриншот экран', need: 'android' },
  { page: 'privacy', title: t('Искусственный интеллект'), words: 'ии ai что видит ассистент данные финансы настроение' },
  { page: 'privacy', title: t('Отправлять отчёты об ошибках'), words: 'сбой журнал' },
  { page: 'privacy', title: t('Политика конфиденциальности'), words: 'privacy данные' },

  { page: 'data', title: t('Автокопии на устройстве'), words: 'резервная копия backup бэкап вернуть восстановить' },
  { page: 'data', title: t('Копии в облаке'), words: 'резервная копия backup бэкап восстановить', need: 'account' },
  { page: 'data', title: t('Скачать копию'), words: 'экспорт файл backup' },
  { page: 'data', title: t('Восстановить из файла'), words: 'импорт копия' },
  { page: 'data', title: t('Дневник в PDF'), words: 'экспорт скачать записи распечатать журнал' },
  { page: 'data', title: t('Привычки таблицей (CSV)'), words: 'экспорт скачать excel статистика' },
  { page: 'data', title: t('Удалить всё'), words: 'стереть очистить данные' },

  { page: 'about', title: t('Как пользоваться'), words: 'помощь справка подсказки обучение с чего начать' },
  { page: 'about', title: t('Сообщить о проблеме'), words: 'ошибка баг не работает поддержка' },
  { page: 'about', title: t('Предложить идею'), words: 'поддержка пожелание' },
  { page: 'about', title: t('Задать вопрос'), words: 'помощь как справка поддержка' },
  { page: 'about', title: t('Пожаловаться на ответ ИИ'), words: 'ассистент' },
  { page: 'about', title: t('Что нового'), words: 'обновления изменения' },
  { page: 'about', title: t('Проверить обновления'), words: 'версия новая' },
  { page: 'about', title: t('Версия'), words: 'номер' },
];

const norm = (s: string) => s.toLowerCase().replace(/ё/g, 'е').trim();

/** Поиск по настройкам: все слова запроса — в названии, синонимах или названии страницы; совпавшие в названии — выше */
export function findSettings(query: string): SettingRef[] {
  const words = norm(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const page = new Map(SETTINGS_PAGES.map((p) => [p.id, p]));
  const hits: { ref: SettingRef; score: number }[] = [];
  const pages: SettingRef[] = SETTINGS_PAGES.map((p) => ({ page: p.id, title: p.title, words: p.hint }));
  for (const ref of [...pages, ...SETTINGS_INDEX]) {
    const title = norm(ref.title);
    const rest = norm(`${ref.words} ${page.get(ref.page)?.title ?? ''}`);
    let score = 0;
    for (const w of words) {
      const s = title.startsWith(w) ? 4 : title.includes(w) ? 3 : rest.includes(w) ? 1 : 0;
      if (!s) {
        score = 0;
        break;
      }
      score += s;
    }
    if (score) hits.push({ ref, score });
  }
  return hits.sort((a, b) => b.score - a.score).map((h) => h.ref);
}
