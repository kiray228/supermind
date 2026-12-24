/** Проговорить ответ вслух: Android — системный синтез речи (плагин), браузер и iPhone — speechSynthesis */
import { isNative } from '../platform';
import { shareLocal } from '../store/sharedPrefs';
import { isEn, isEs, isKk, LANG_TAG, more } from '../i18n/index';

const KEY = 'sm-voice-speak';

/** Озвучивать ответы (по умолчанию да); выключается кнопкой в окне голосовой команды */
export function speakEnabled(): boolean {
  try {
    return localStorage.getItem(KEY) !== '0';
  } catch {
    return true;
  }
}
export function setSpeakEnabled(on: boolean) {
  try {
    localStorage.setItem(KEY, on ? '1' : '0');
  } catch {
    /* без сохранения */
  }
  void shareLocal(KEY);
}

/** «1 200 MX$» → «1 200 pesos»: символы валют Латинской Америки (finance/model.ts) — словами, только после числа */
export const esMoneyWords = (s: string) =>
  s
    .replace(/(\d)\s?(?:MX|AR|COL|CLP|RD)\$|(\d)\s?\$U(?![A-Za-z])/g, '$1$2 pesos')
    .replace(/(\d)\s?S\/(?![A-Za-z])/g, '$1 soles')
    .replace(/(\d)\s?₲/g, '$1 guaraníes')
    .replace(/(\d)\s?₡/g, '$1 colones')
    .replace(/(\d)\s?Bs(?![A-Za-z])/g, '$1 bolivianos')
    .replace(/(\d)\s?Q(?![A-Za-z])/g, '$1 quetzales');

/** «12 500 ₸» → «12 500 тенге»: так синтезатор читает правильно (по-английски и по-испански $ и € он читает сам) */
const forSpeech = (s: string) =>
  (more
    ? s
    : isEn
    ? s.replace(/₸/g, ' tenge').replace(/₽/g, ' rubles')
    : isEs
      ? esMoneyWords(s).replace(/₸/g, ' tenge').replace(/₽/g, ' rublos')
      : isKk
      ? s.replace(/₸/g, ' теңге').replace(/₽/g, ' рубль').replace(/\$/g, ' доллар').replace(/€/g, ' еуро')
      : s.replace(/₸/g, ' тенге').replace(/₽/g, ' рублей').replace(/\$/g, ' долларов').replace(/€/g, ' евро')
  )
    .replace(/[«»"]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

export async function speak(text: string): Promise<void> {
  const t = forSpeech(text);
  if (!t) return;
  if (isNative()) {
    try {
      const { TextToSpeech } = await import('@capacitor-community/text-to-speech');
      await TextToSpeech.stop().catch(() => {});
      await TextToSpeech.speak({ text: t, lang: LANG_TAG, rate: 1.0 });
    } catch {
      /* нет голосового движка — ответ всё равно виден на экране */
    }
    return;
  }
  const synth = typeof window !== 'undefined' ? window.speechSynthesis : undefined;
  if (!synth) return;
  synth.cancel();
  const u = new SpeechSynthesisUtterance(t);
  // голос — на языке интерфейса (ответы на нём же)
  u.lang = LANG_TAG;
  const voice = synth.getVoices().find((v) => v.lang?.toLowerCase().startsWith(LANG_TAG.slice(0, 2)));
  if (voice) u.voice = voice;
  // промис — до конца фразы: сфера «говорит», пока звучит ответ (страховка — браузер иногда не присылает конец)
  await new Promise<void>((done) => {
    const end = setTimeout(done, 1500 + t.length * 90);
    u.onend = u.onerror = () => (clearTimeout(end), done());
    synth.speak(u);
  });
}

export async function stopSpeaking() {
  if (isNative()) {
    try {
      const { TextToSpeech } = await import('@capacitor-community/text-to-speech');
      await TextToSpeech.stop();
    } catch {
      /* ничего */
    }
    return;
  }
  window.speechSynthesis?.cancel();
}
