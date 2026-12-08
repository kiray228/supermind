# SuperMind — mind maps, tasks, habits & finance in one free app

**SuperMind** is a free all-in-one productivity app: mind maps, a task planner with calendar and reminders, habit tracker, notes, goals, a Pomodoro focus timer, personal finance and a free AI assistant. No ads, no subscriptions, works offline and syncs across devices. Interface in English, Russian and Kazakh.

🌐 **Website:** [supermind.kz](https://supermind.kz) · **Web app:** [supermind.kz/app](https://supermind.kz/app/)
📱 [App Store (iPhone, iPad)](https://apps.apple.com/app/id6832500680) · [Google Play (Android)](https://play.google.com/store/apps/details?id=app.twomind.mindmap) · 🖥 [Windows installer](https://github.com/kiray228/supermind/releases/download/windows/SuperMind-Setup.exe)
🏢 Developer: [JARVIS SOFT LLP](https://jarvissoft.kz), Shymkent, Kazakhstan

> Not to be confused with "SuperMind: Mind Mapping" (寻简思维导图) by Shanghai Yushu Technology — that is a different app.

## Features

- **Mind maps** — 8 layouts (mind map, logic chart, org chart, tree, timeline, fishbone, brackets), relationships, boundaries, summaries, markers, images, outline and Gantt views, presentation mode, password-protected maps, version history, share by link. Imports `.xmind` (incl. XMind 8), FreeMind/Freeplane `.mm`, Markdown, OPML; exports PNG, PDF, SVG, Xmind, Word, Excel, PowerPoint. [More →](https://supermind.kz/en/mind-map/)
- **Tasks & calendar** — smart input («позвонить маме завтра в 18:30 каждый понедельник», "call mom tomorrow at 18:30"), repeats, reminders with alarm mode, lists, tags, subtasks, Eisenhower matrix, kanban board, month/week/day calendar, `.ics` export. [More →](https://supermind.kz/en/tasks/)
- **Habit tracker** — flexible schedules, daily counters, streaks with skip and pause, mood journal, steps and sleep from Apple Health / Health Connect. [More →](https://supermind.kz/en/habits/)
- **Notes** — folders, templates, `[[wiki links]]`, daily note, save articles, text from photo, Obsidian import/export. [More →](https://supermind.kz/en/notes/)
- **Focus** — Pomodoro and stopwatch, background sounds, statistics, Live Activity on iPhone. [More →](https://supermind.kz/en/focus/)
- **Personal finance** — accounts, budgets, debts, subscriptions, multi-currency, analytics, CSV import. [More →](https://supermind.kz/en/finance/)
- **AI assistant** — a mind map from one sentence, break a task into steps, plan your day, spending review. Free built-in AI or your own Claude key. [More →](https://supermind.kz/en/ai/)
- Widgets, Siri & Shortcuts, share sheet, passcode / Face ID, hourly cloud backups.

---

## SuperMind на русском

**SuperMind** — бесплатное приложение «всё в одном»: интеллект-карты, задачи с календарём и напоминаниями, трекер привычек, заметки, цели, помодоро-таймер, учёт личных финансов и бесплатный ИИ-помощник. Без рекламы и подписок, работает офлайн, синхронизируется между iPhone, Android, Windows и браузером. Интерфейс на русском, английском и казахском.

- Сайт: [supermind.kz](https://supermind.kz) · веб-версия: [supermind.kz/app](https://supermind.kz/app/)
- [App Store](https://apps.apple.com/app/id6832500680) · [Google Play](https://play.google.com/store/apps/details?id=app.twomind.mindmap) · [Windows](https://github.com/kiray228/supermind/releases/download/windows/SuperMind-Setup.exe)
- Разработчик: [ТОО «JARVIS SOFT»](https://jarvissoft.kz), Шымкент, Казахстан · поддержка: jarvis.soft.kz@gmail.com
- Бесплатная альтернатива Xmind: открывает и сохраняет `.xmind` — [сравнение](https://supermind.kz/alternatives/xmind/)

## SuperMind қазақша

**SuperMind** — тегін қолданба: ой карталары, тапсырмалар мен күнтізбе, әдет трекері, жазбалар, мақсаттар, помодоро таймері, жеке қаржы және ЖИ көмекшісі. Жарнамасыз, интернетсіз жұмыс істейді. Интерфейс қазақ, орыс және ағылшын тілдерінде — [supermind.kz/kk](https://supermind.kz/kk/).

## Разработка

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # сборка веб-версии в dist/
```

Приложение для Windows (`desktop/`, Tauri: окно с веб-версией на встроенном в Windows движке WebView2, установщик ~2 МБ — обновляется вместе с сайтом, офлайн после первого запуска). Установщик собирается в GitHub Actions и прикрепляется к каждому релизу; вручную (нужны Rust и Visual Studio Build Tools):

```bash
cd desktop
npm install
npm run dist       # desktop/src-tauri/target/release/bundle/nsis/SuperMind_<версия>_x64-setup.exe
```

Сборка APK (нужны JDK 21 и Android SDK):

```bash
npm run build
npx cap sync android
cd android && gradlew.bat assembleRelease
```

APK появится в `android/app/build/outputs/apk/release/`. Ключ подписи — `android/2mind-release.jks`, пароли — `android/keystore.properties` (не публикуйте их и сохраните копию: без ключа нельзя выпустить обновление поверх установленного приложения).

Стек: React 19, TypeScript, Vite, Zustand, IndexedDB, Capacitor 8, Anthropic SDK.
