// Страницы магазинов на 16 языках (тексты — store/listings/<язык>.json): описание одно, а места {{HEALTH}}, {{TIMER}} и {{MADE_FOR}}
// в Google Play и App Store разные — магазины не разрешают упоминать друг друга.
//
//   node scripts/store-listings.mjs                    — проверка: длина полей, упоминания чужого магазина
//   node scripts/store-listings.mjs play de            — текст для Google Play (JSON: title, short, full, news)
//   node scripts/store-listings.mjs ios de             — текст для App Store (JSON: name, subtitle, keywords, promo, description, news)
// Из других скриптов: import { listing, LOCALES } from './store-listings.mjs'.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** язык приложения → коды App Store Connect и Google Play */
export const LOCALES = {
  zh: ['zh-Hans', 'zh-CN'], ja: ['ja', 'ja-JP'], ko: ['ko', 'ko-KR'], de: ['de-DE', 'de-DE'], fr: ['fr-FR', 'fr-FR'], pt: ['pt-BR', 'pt-BR'],
  it: ['it', 'it-IT'], tr: ['tr', 'tr-TR'], ar: ['ar-SA', 'ar'], hi: ['hi', 'hi-IN'], id: ['id', 'id'], vi: ['vi', 'vi'], th: ['th', 'th'],
  pl: ['pl', 'pl-PL'], uk: ['uk', 'uk'], nl: ['nl-NL', 'nl-NL'],
};
const load = (l) => JSON.parse(readFileSync(new URL(`../store/listings/${l}.json`, import.meta.url), 'utf8'));
const fill = (s, slots) => s.replace(/\{\{(\w+)\}\}/g, (_, k) => { if (!slots[k]) throw new Error('нет места ' + k); return slots[k]; });

export function listing(store, lang) {
  const j = load(lang);
  return store === 'play'
    ? { locale: LOCALES[lang][1], title: j.title, short: j.short, full: fill(j.desc, j.android), news: j.news }
    : { locale: LOCALES[lang][0], name: j.title, subtitle: j.subtitle, keywords: j.keywords, promo: j.promo, description: fill(j.desc, j.ios), news: j.news };
}

const LIMITS = { play: { title: 30, short: 80, full: 4000, news: 500 }, ios: { name: 30, subtitle: 30, keywords: 100, promo: 170, description: 4000, news: 4000 } };
const ALIEN = { play: /iphone|ipad|\bios\b|siri|app store|apple/i, ios: /android|google play|health connect/i };

export function problems(store, lang) {
  const o = listing(store, lang);
  const out = [];
  for (const [k, max] of Object.entries(LIMITS[store])) {
    const n = [...o[k]].length;
    if (!n || n > max) out.push(`${store} ${lang} ${k}: ${n}/${max}`);
    const m = ALIEN[store].exec(o[k]);
    if (m) out.push(`${store} ${lang} ${k}: «${m[0]}»`);
  }
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [store, lang] = process.argv.slice(2);
  if (lang) console.log(JSON.stringify(listing(store, lang), null, 1));
  else {
    const bad = Object.keys(LOCALES).flatMap((l) => ['play', 'ios'].flatMap((s) => problems(s, l)));
    console.log(bad.length ? bad.join('\n') : `в порядке: ${Object.keys(LOCALES).length} языков × 2 магазина`);
    process.exitCode = bad.length ? 1 : 0;
  }
}
