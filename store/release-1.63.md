# 1.63 — 20 языков: «Что нового» и страницы магазинов

С этой версией приложение говорит на 20 языках. Страницы магазинов на 16 новых языках публикуются только вместе с ней: в 1.62 этих языков ещё нет.
Если в 1.63 войдут и другие доработки, допишите их в списки ниже и в `news` файлов `store/listings/<язык>.json`.

## Порядок выпуска

1. `package.json` → `"version": "1.63.0"`, `android/app/build.gradle` → `versionCode` +1, `versionName "1.63"`.
2. **App Store.** Доступ — `~/.supermind/appstore.json`.
   - `node scripts/appstore.mjs check 1.63.0` — все тексты и скриншоты на месте;
   - `node scripts/appstore.mjs prepare 1.63.0` — черновик версии и тексты на 20 страницах;
   - `node scripts/appstore.mjs shots 1.63.0` — скриншоты iPhone и iPad;
   - сборка: GitHub Actions → «Build iOS app» с галочкой upload;
   - `node scripts/appstore.mjs submit 1.63.0 <номер сборки>` — отправка на проверку.
   - Основной язык страницы — русский: в странах без своей страницы (Швеция, Греция, Венгрия…) покупатель видит русский текст. В App Store Connect → «Информация о приложении» → «Основной язык» его стоит сменить на English (U.S.). Для Казахстана и России ничего не изменится: русская страница остаётся.
3. **Google Play.** Play Console → «Страницы приложения» → «Управление переводами» → добавить 16 языков. Тексты: `node scripts/store-listings.mjs play <язык>`; скриншоты: `store/screenshots-1.60/<язык>/android`.
4. **Сайт.** В `build.mjs` репозитория supermind-site: `APPS_HAVE_LANGS = true` — исчезнет пометка, что приложения на этом языке скоро появятся.

**Страны ЕС (27).** Приложения там в App Store нет, пока не указан статус продавца по Закону о цифровых услугах (DSA): App Store Connect → «Бизнес» → «Соответствие требованиям». Это заявление от имени ТОО, подаёт его владелец аккаунта. Без него немецкая, французская, итальянская, польская и нидерландская страницы в ЕС не видны.

## App Store — ru (≤4000)
```
• Приложение теперь на 20 языках. К русскому, казахскому, английскому и испанскому добавились китайский, японский, корейский, немецкий, французский, португальский, итальянский, турецкий, арабский, хинди, индонезийский, вьетнамский, тайский, польский, украинский и нидерландский. Настройки → «Оформление» → «Язык»
• Быстрый ввод понимает дату, время и повтор на языке приложения
• Суммы и числа пишутся по правилам вашего языка, добавлены новые валюты: иена, вона, реал, рупия, донг, злотый и другие
• Виджеты, напоминания и команды Siri тоже на вашем языке
```

## App Store — en-US
```
• The app now speaks 20 languages. English, Russian, Kazakh and Spanish are joined by Chinese, Japanese, Korean, German, French, Portuguese, Italian, Turkish, Arabic, Hindi, Indonesian, Vietnamese, Thai, Polish, Ukrainian and Dutch. Settings → Appearance → Language
• Quick add understands dates, times and repeats in the app’s language
• Amounts and numbers follow the rules of your language, plus new currencies: yen, won, real, rupee, dong, zloty and more
• Widgets, reminders and Siri commands are in your language too
```

## App Store — es-MX и es-ES
```
• La app ahora habla 20 idiomas. Al español, inglés, ruso y kazajo se suman chino, japonés, coreano, alemán, francés, portugués, italiano, turco, árabe, hindi, indonesio, vietnamita, tailandés, polaco, ucraniano y neerlandés. Configuración → Apariencia → Idioma
• La entrada rápida entiende fechas, horas y repeticiones en el idioma de la app
• Los importes y números siguen las reglas de tu idioma, con monedas nuevas: yen, won, real, rupia, dong, esloti y más
• Los widgets, los recordatorios y los comandos de Siri también están en tu idioma
```

## Google Play — ru-RU, en-US, kk, es (≤500)
```
<ru-RU>
• Приложение теперь на 20 языках: добавились китайский, японский, корейский, немецкий, французский, португальский и ещё десять. Настройки → «Оформление» → «Язык»
• Быстрый ввод понимает дату, время и повтор на языке приложения
• Суммы пишутся по правилам вашего языка, новые валюты: иена, вона, реал, рупия, донг, злотый
• Виджеты и напоминания — тоже на вашем языке
</ru-RU>
<en-US>
• The app now speaks 20 languages: Chinese, Japanese, Korean, German, French, Portuguese and ten more joined in. Settings → Appearance → Language
• Quick add understands dates, times and repeats in the app’s language
• Amounts follow the rules of your language, new currencies: yen, won, real, rupee, dong, zloty
• Widgets and reminders are in your language too
</en-US>
<kk>
• Қолданба енді 20 тілде: қытай, жапон, корей, неміс, француз, португал және тағы он тіл қосылды. Баптаулар → «Безендіру» → «Тіл»
• Жылдам енгізу күнді, уақытты және қайталануды қолданба тілінде түсінеді
• Сомалар тіліңіздің ережесімен жазылады, жаңа валюталар: иена, вона, реал, рупия, донг, злотый
• Виджеттер мен еске салулар да сіздің тіліңізде
</kk>
<es-419>
• La app ahora habla 20 idiomas: se suman chino, japonés, coreano, alemán, francés, portugués y diez más. Configuración → Apariencia → Idioma
• La entrada rápida entiende fechas, horas y repeticiones en el idioma de la app
• Los importes siguen las reglas de tu idioma, monedas nuevas: yen, won, real, rupia, dong, esloti
• Los widgets y recordatorios también están en tu idioma
</es-419>
```
Для `<es-ES>` и `<es-US>` — тот же испанский текст. «Что нового» на 16 новых языках: `news` в `store/listings/<язык>.json`.

## Google Play — строка о языках в прежних описаниях

| Язык | Было | Стало |
|---|---|---|
| ru-RU | Интерфейс на русском, английском и казахском. | Интерфейс на 20 языках: русский, казахский, английский и другие. |
| en-US | Interface in English, Russian and Kazakh. | Interface in 20 languages. |
| es-419, es-ES, es-US | Interfaz en español, inglés, ruso y kazajo. | Interfaz en español y 19 idiomas más. |
| kk | — | Интерфейс 20 тілде. (перед «Дауыстық командалар…») |
