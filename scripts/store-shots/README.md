# Скриншоты для магазинов и сайта

Снимает веб-версию в Google Chrome без окна (Chrome DevTools Protocol, без зависимостей; Edge не используем, путь к браузеру — `SM_EDGE`), с выдуманными демо-данными
(проект «Открытие кофейни», задачи, привычки и привычки «бросить», план недели, финансы, заметки — `seed.ts`) и часами 09:41.
Языки: ru, en, kk и es (мексиканские песо). Результат 1.60 — `store/screenshots-1.60/` (что куда загружать — `store/marketing-kit.md`).

1. Dev-сервер в режиме самопроверки (без входа): своя запись в `.claude/launch.json` (файл не в git)
   — `npm run dev -- --port 5217 --strictPort` с `VITE_SELFTEST=1`. Адрес можно сменить через `SHOTS_URL`.
2. Снимки (по профилю Chrome на язык и устройство; параллельно — с разными `SHOTS_PORT`):
   ```
   node scripts/store-shots/shots.mjs <raw> ru,en,kk,es iphone,ipad,android
   ```
   Можно перечислить сцены четвёртым аргументом: `map,ritual,today,habits,tasks,focus,finance,notes,matrix,calendar`.
   Перед повторным запуском закройте оставшиеся процессы Chrome с профилем `sm-shots-*` (иначе EPERM при очистке профиля).
   Надёжнее всего — один язык и устройство на процесс, по очереди: при параллельных запусках и загруженном процессоре
   браузер падает или не успевает дорисовать экран (вместо него серые заглушки). Упавший браузер скрипт перезапускает
   до трёх раз; после съёмки просмотрите снимки и переснимите плохие сцены четвёртым аргументом.
3. Рамки и подписи (подписи — `captions.mjs`, по `store/aso-1.59.md` и «Что нового» 1.60), плюс PNG 600 px для сайта:
   ```
   node scripts/store-shots/frame.mjs <raw> store/screenshots-1.60 <site-png> ru,en,kk,es
   python scripts/store-shots/to-jpeg.py store/screenshots-1.60
   python scripts/store-shots/site-webp.py <site-png> C:/dev/sites/supermind-site/img
   ```
   `to-jpeg.py` переводит снимки магазинов в JPEG (качество 92, 4:4:4): на вид как PNG, но втрое легче.

Размеры: iPhone 6,9" 1320×2868 (440×956 pt @3x), iPad 13" 2064×2752 (1032×1376 pt @2x),
Android 1080×2160 (440×880 dp @2,45; Google Play — до 8 снимков, поэтому без матрицы и календаря).
Отступы под строку состояния и полоску «домой» эмулируются (`Emulation.setSafeAreaInsetsOverride`),
сами строку состояния, Dynamic Island и рамку устройства рисует `frame.mjs`.
