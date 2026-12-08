# Скриншоты для магазинов и сайта

Снимает веб-версию в Edge без окна (Chrome DevTools Protocol, без зависимостей), с выдуманными демо-данными
(проект «Открытие кофейни», задачи, привычки, финансы, заметки — `seed.ts`) и часами 09:41.
Результат 1.59 — `store/screenshots-1.59/` (что куда загружать — `store/marketing-kit.md`).

1. Dev-сервер в режиме самопроверки (без входа): конфигурация `shots-159` в `.claude/launch.json`
   — `npm run dev -- --port 5217 --strictPort` с `VITE_SELFTEST=1`. Адрес можно сменить через `SHOTS_URL`.
2. Снимки (по профилю Edge на язык и устройство; параллельно — с разными `SHOTS_PORT`):
   ```
   node scripts/store-shots/shots.mjs <raw> ru,en,kk iphone,ipad,android
   ```
   Можно перечислить сцены четвёртым аргументом: `map,today,tasks,matrix,habits,focus,finance,notes,calendar`.
3. Рамки и подписи (подписи — `captions.mjs`, по `store/aso-1.59.md`), плюс PNG 600 px для сайта:
   ```
   node scripts/store-shots/frame.mjs <raw> store/screenshots-1.59 <site-png> ru,en,kk
   python scripts/store-shots/to-jpeg.py store/screenshots-1.59
   python scripts/store-shots/site-webp.py <site-png> C:/dev/sites/supermind-site/img
   ```
   `to-jpeg.py` переводит снимки магазинов в JPEG (качество 92, 4:4:4): на вид как PNG, но втрое легче.

Размеры: iPhone 6,9" 1320×2868 (440×956 pt @3x), iPad 13" 2064×2752 (1032×1376 pt @2x),
Android 1080×2160 (440×880 dp @2,45; Google Play — до 8 снимков, поэтому без календаря).
Отступы под строку состояния и полоску «домой» эмулируются (`Emulation.setSafeAreaInsetsOverride`),
сами строку состояния, Dynamic Island и рамку устройства рисует `frame.mjs`.
