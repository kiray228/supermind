import './polyfills';
import { isEn, isEs, isKk, isRtl, lang, more, registerDict, t } from './i18n/index';
import { takeReload } from './ui/reloadOnce';

// Сначала словарь (если интерфейс не русский), потом приложение: строки разделов переводятся при загрузке модулей
document.documentElement.lang = lang;
if (isRtl) document.documentElement.dir = 'rtl';
if (more) document.title = more.title;
if (isEn) document.title = 'SuperMind — mind maps, tasks and planner';
if (isKk) document.title = 'SuperMind — ой карталары, тапсырмалар және жоспарлағыш';
if (isEs) document.title = 'SuperMind — mapas mentales, tareas y planificador';
const load = isEn ? import('./i18n/en/index') : isKk ? import('./i18n/kk/index') : isEs ? import('./i18n/es/index') : null;
// остальные языки — один файл на язык; сначала английский: чего в файле ещё нет, показывается по-английски
const MORE_DICTS = import.meta.glob<{ default: Record<string, string> }>('./i18n/lang/*.json');
const loadMore = async () => {
  const own = MORE_DICTS[`./i18n/lang/${lang}.json`];
  const [en, d] = await Promise.all([import('./i18n/en/index'), own?.().catch(() => undefined)]);
  registerDict(en.default);
  if (d) registerDict(d.default);
};
const dict = more ? loadMore().catch(() => undefined) : load ? load.then((m) => registerDict(m.default)).catch(() => undefined) : Promise.resolve();
// песочница набора (только DEV, в сборку не попадает): /?qa&kitdemo
const kitdemo = import.meta.env.DEV && location.search.includes('kitdemo');
void dict
  .then(async () => {
    if (kitdemo) (await import('./ui/kit/demo/mount')).mountKitDemo();
    else await import('./boot');
  })
  .catch((e) => {
    // файл приложения не загрузился: страница старая, а на сайте уже новая версия, или пропала связь
    console.error(e);
    if (takeReload()) return location.reload();
    const box = document.querySelector('.boot');
    if (!box) return;
    const text = document.createElement('p');
    text.style.cssText = 'margin: 0; padding: 0 24px; max-width: 320px; text-align: center; font-weight: 400; line-height: 1.5';
    text.textContent = t('Приложение не загрузилось. Проверьте интернет и попробуйте ещё раз.');
    const again = document.createElement('button');
    again.style.cssText = 'min-height: 48px; padding: 0 24px; border: 0; border-radius: 14px; background: #007aff; color: #fff; font: inherit';
    again.textContent = t('Попробовать ещё раз');
    again.onclick = () => location.reload();
    box.append(text, again);
  });
