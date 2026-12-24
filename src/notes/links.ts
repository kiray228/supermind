/**
 * Автоматические связи между заметками («второй мозг»).
 *
 * Из текста выделяются важные слова и словосочетания: служебные слова отбрасываются,
 * формы слова сводятся к основе (стемминг Snowball для русского, лёгкий — для английского),
 * важность считается по TF-IDF — часто в этой заметке и редко в остальных.
 * Заметки связываются по близости этих наборов (косинус) и по упоминанию названия другой заметки;
 * у каждой связи есть причина — общие термины.
 *
 * Модуль чистый (без импортов) — тесты гоняют его прямо в Node: `npm test`.
 */

// ---------- Стемминг: русский (Snowball) ----------

const RU_VOWELS = 'аеиоуыэюя';
const isRuVowel = (c: string) => RU_VOWELS.includes(c);

const byLength = (list: string[]) => [...list].sort((a, b) => b.length - a.length);

const RU_GERUND_1 = ['в', 'вши', 'вшись'];
const RU_GERUND_2 = ['ив', 'ивши', 'ившись', 'ыв', 'ывши', 'ывшись'];
const RU_ADJECTIVE = byLength(['ее', 'ие', 'ые', 'ое', 'ими', 'ыми', 'ей', 'ий', 'ый', 'ой', 'ем', 'им', 'ым', 'ом', 'его', 'ого', 'ему', 'ому', 'их', 'ых', 'ую', 'юю', 'ая', 'яя', 'ою', 'ею']);
const RU_PARTICIPLE_1 = ['ем', 'нн', 'вш', 'ющ', 'щ'];
const RU_PARTICIPLE_2 = ['ивш', 'ывш', 'ующ'];
const RU_REFLEXIVE = ['ся', 'сь'];
const RU_VERB_1 = ['ла', 'на', 'ете', 'йте', 'ли', 'й', 'л', 'ем', 'н', 'ло', 'но', 'ет', 'ют', 'ны', 'ть', 'ешь', 'нно'];
const RU_VERB_2 = ['ила', 'ыла', 'ена', 'ейте', 'уйте', 'ите', 'или', 'ыли', 'ей', 'уй', 'ил', 'ыл', 'им', 'ым', 'ен', 'ило', 'ыло', 'ено', 'ят', 'ует', 'уют', 'ит', 'ыт', 'ены', 'ить', 'ыть', 'ишь', 'ую', 'ю'];
const RU_NOUN = byLength(['а', 'ев', 'ов', 'ие', 'ье', 'е', 'иями', 'ями', 'ами', 'еи', 'ии', 'и', 'ией', 'ей', 'ой', 'ий', 'й', 'иям', 'ям', 'ием', 'ем', 'ам', 'ом', 'о', 'у', 'ах', 'иях', 'ях', 'ы', 'ь', 'ию', 'ью', 'ю', 'ия', 'ья', 'я']);
const RU_GERUND = byLength([...RU_GERUND_1, ...RU_GERUND_2]);
const RU_PARTICIPLE = byLength([...RU_PARTICIPLE_1, ...RU_PARTICIPLE_2]);
const RU_VERB = byLength([...RU_VERB_1, ...RU_VERB_2]);
/** окончания «первой группы» — только после «а»/«я» (ни одно из них не входит во вторые группы) */
const G1 = new Set([...RU_GERUND_1, ...RU_PARTICIPLE_1, ...RU_VERB_1]);

/** Самое длинное окончание из списка, целиком лежащее не левее from */
function longestSuffix(w: string, list: string[], from: number): string | null {
  for (const s of list) if (w.length - s.length >= from && w.endsWith(s)) return s;
  return null;
}

/**
 * Окончание из «двухгрупповых» списков: для первой группы перед ним должна стоять «а» или «я»
 * (она остаётся в основе). Как в Snowball: берётся самое длинное совпадение, и если условие не выполнено — ничего.
 */
function groupSuffix(w: string, list: string[], rv: number, group1: Set<string>): string | null {
  const s = longestSuffix(w, list, rv);
  if (!s) return null;
  if (!group1.has(s)) return s;
  const at = w.length - s.length - 1;
  return at >= rv && (w[at] === 'а' || w[at] === 'я') ? s : null;
}

export function stemRu(word: string): string {
  let w = word.toLowerCase().replace(/ё/g, 'е');
  // RV — после первой гласной; R1 — после первой согласной, идущей за гласной; R2 — то же внутри R1
  let rv = w.length;
  for (let i = 0; i < w.length; i++)
    if (isRuVowel(w[i])) {
      rv = i + 1;
      break;
    }
  let r1 = w.length;
  for (let i = 1; i < w.length; i++)
    if (!isRuVowel(w[i]) && isRuVowel(w[i - 1])) {
      r1 = i + 1;
      break;
    }
  let r2 = w.length;
  for (let i = r1 + 1; i < w.length; i++)
    if (!isRuVowel(w[i]) && isRuVowel(w[i - 1])) {
      r2 = i + 1;
      break;
    }
  if (rv >= w.length) return w;
  const cut = (s: string) => (w = w.slice(0, w.length - s.length));

  // шаг 1: деепричастие, иначе — возвратность, затем прилагательное (с причастием) / глагол / существительное
  const ger = groupSuffix(w, RU_GERUND, rv, G1);
  if (ger) cut(ger);
  else {
    const refl = longestSuffix(w, RU_REFLEXIVE, rv);
    if (refl) cut(refl);
    const adj = longestSuffix(w, RU_ADJECTIVE, rv);
    if (adj) {
      cut(adj);
      const part = groupSuffix(w, RU_PARTICIPLE, rv, G1);
      if (part) cut(part);
    } else {
      const verb = groupSuffix(w, RU_VERB, rv, G1);
      if (verb) cut(verb);
      else {
        const noun = longestSuffix(w, RU_NOUN, rv);
        if (noun) cut(noun);
      }
    }
  }
  // шаг 2: «и»
  if (w.length > rv && w.endsWith('и')) cut('и');
  // шаг 3: словообразовательное «ост(ь)» в R2
  const der = longestSuffix(w, ['ость', 'ост'], Math.max(rv, r2));
  if (der) cut(der);
  // шаг 4: превосходная степень, «нн» → «н», мягкий знак
  const sup = longestSuffix(w, ['ейше', 'ейш'], rv);
  if (sup) {
    cut(sup);
    if (w.length - 2 >= rv && w.endsWith('нн')) cut('н');
  } else if (w.length - 2 >= rv && w.endsWith('нн')) cut('н');
  else if (w.length - 1 >= rv && w.endsWith('ь')) cut('ь');
  return w;
}

// ---------- Стемминг: английский (лёгкий) ----------

const EN_VOWEL = /[aeiouy]/;

export function stemEn(word: string): string {
  let w = word.toLowerCase();
  if (w.length <= 3) return w;
  if (w.endsWith('ies') && w.length > 4) w = w.slice(0, -3) + 'y';
  else if (w.endsWith('sses')) w = w.slice(0, -2);
  else if (w.endsWith('s') && !/(ss|us|is|ys)$/.test(w) && w.length > 3) w = w.slice(0, -1);
  let stripped = false;
  for (const suf of ['ingly', 'edly', 'ing', 'ed']) {
    if (w.endsWith(suf) && w.length - suf.length >= 3 && EN_VOWEL.test(w.slice(0, -suf.length))) {
      w = w.slice(0, -suf.length);
      stripped = true;
      break;
    }
  }
  if (stripped) {
    // running → run, stopped → stop; hoping → hope (без восстановления «e» — достаточно для сравнения)
    if (/([bdfgkmnprt])\1$/.test(w)) w = w.slice(0, -1);
  } else if (w.endsWith('ly') && w.length > 5) w = w.slice(0, -2);
  if (w.endsWith('e') && w.length > 4) w = w.slice(0, -1);
  if (w.endsWith('y') && w.length > 3 && !EN_VOWEL.test(w[w.length - 2])) w = w.slice(0, -1) + 'i';
  return w;
}

// ---------- Служебные слова ----------

/**
 * Проверяются по самой словоформе (не по основе): у «весь» и «вес» основа одна,
 * а выбросить нужно только первое.
 */
const STOP_RU = `
а без более бы был была были было быть в вам вас ваш ваша ваше ваши весь во вот впрочем все всё всего всей всем всеми всех всю вся
вы где да даже для до его ее её ей ему если есть еще ещё же за здесь и из или им ими их к как какая какие каким какой какое каких
когда кого ком кому которая которого которое которой котором которую которые который которых которым которыми кто куда ли либо
лишь между меня мне мной много мною мое моё мои мой мол моя мы на над надо наш наша наше наши не него нее неё нет ни ним ними них
но ну о об однако он она они оно от очень по под после потом потому почему при про раз с сам сама сами само самого самой самом
самый свое своё свои свой своя себе себя со так такая также такие таким такой такое там твой твоя твое твоё твои те тебе тебя
тем теми то тобой тогда того тоже той только том тот ту тут ты у уж уже хотя чего чей чем через что чтобы чье чья эта эти этим
этими этих это этого этой этом этому этот эту я ага ой ах эх вон ведь вроде будто словно разве неужели пусть пускай нибудь
будет будем будете будешь буду будут был была были было быть есть является являются стал стала стали стало стать становится
может могу можешь можем можете могут мог могла могли могло можно нельзя нужно нужен нужна нужны надо должен должна должно должны
хочу хочешь хочет хотим хотите хотят хотел хотела хотели хотелось хочется
сегодня вчера завтра сейчас теперь потом затем тогда всегда никогда иногда часто редко снова опять уже скоро давно недавно пока
здесь туда сюда оттуда отсюда везде нигде где-то кое-где
очень совсем почти вообще просто именно лишь только даже ещё также тоже точно конечно наверное кажется видимо например кстати вместо
наконец сначала сразу вдруг вместе отдельно иначе поэтому поскольку причем причём зато либо т.е т.к др пр
один одна одно одни одного одной одному одним два две три четыре пять шесть семь восемь девять десять первый второй третий
много мало немного несколько больше меньше более менее самое самая самые лучше хуже
весь вся всё все всех всем всеми всего всей всю каждый каждая каждое каждые любой любая любое другой другая другое другие других
этот эта это эти тот та то те такой такая такое такие сам сама само сами
что-то кто-то как-то где-нибудь что-нибудь кто-нибудь какой-то какая-то какие-то чем-то
делать сделать делаю делает делаем делают сделал сделала сделали сделаю сделаем
говорить сказать говорит сказал сказала говорят
вещь вещи штука штуки дело дела раз разы
да нет ок окей ладно хорошо плохо нормально
перед около возле вокруг среди кроме вместо ради против вдоль мимо внутри вне сквозь насчет насчёт благодаря согласно
решил решила решили решить думаю думал думала думаем кажется знаю знать понял поняла понять помню
важно важный важная важное важные легко сложно интересно понятно главное
час часа часов минута минуты минут секунда секунды секунд день дня дней дни неделя недели неделю недель
месяц месяца месяцев месяцы год года лет году раза
двух двум двумя трех трёх трем трём тремя четырех четырёх пяти шести семи восьми девяти десяти сто тысяча тысячи тысяч
важнее лучшего проще сложнее легче быстрее дольше раньше позже
заметка заметки заметок заметку заметке заметкой заметках
`;

const STOP_EN = `
a about above after again against all am an and any are aren't as at be because been before being below between both but by
can can't cannot could couldn't did didn't do does doesn't doing don't down during each few for from further had hadn't has hasn't
have haven't having he he'd he'll he's her here here's hers herself him himself his how how's i i'd i'll i'm i've if in into is
isn't it it's its itself let's me more most mustn't my myself no nor not of off on once only or other ought our ours ourselves out
over own same shan't she she'd she'll she's should shouldn't so some such than that that's the their theirs them themselves then
there there's these they they'd they'll they're they've this those through to too under until up very was wasn't we we'd we'll
we're we've were weren't what what's when when's where where's which while who who's whom why why's with won't would wouldn't
you you'd you'll you're you've your yours yourself yourselves also just like get got really thing things stuff today tomorrow
yesterday need want make made will one two three new use used using via etc
`;

const STOP = new Set([...STOP_RU.split(/\s+/), ...STOP_EN.split(/\s+/)].filter(Boolean).map((w) => w.replace(/ё/g, 'е')));

export const isStopWord = (w: string) => STOP.has(w.toLowerCase().replace(/ё/g, 'е'));

// ---------- Разбор текста ----------

export interface Token {
  /** ключ термина (основа) */
  key: string;
  /** как слово написано (строчными; аббревиатуры и имена собственные — как есть) */
  form: string;
}

/** null — разрыв: знак препинания, число или служебное слово (словосочетание через него не строится) */
type Tok = Token | null;

const WORD_RE = /[\p{L}][\p{L}\p{M}\p{N}]*(?:['’][\p{L}\p{M}]+)?|[\p{N}]+|[^\s\p{L}\p{N}]/gu;
const isAcronym = (s: string) => s.length >= 2 && s.length <= 6 && /^[\p{Lu}\p{N}]+$/u.test(s) && (s.match(/\p{Lu}/gu)?.length ?? 0) >= 2;

/** Убрать адреса, почту, разметку — они не про смысл */
function cleanText(s: string): string {
  return s
    .replace(/\bhttps?:\/\/\S+/gi, ' . ')
    .replace(/\bwww\.\S+/gi, ' . ')
    .replace(/\S+@\S+\.\S+/g, ' . ')
    .replace(/\[\[([^\]]+)\]\]/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*_~=`#>]+/g, ' ');
}

const keyCache = new Map<string, string | null>();

/** Ключ термина для слова (или null, если слово неважное) */
export function termKey(raw: string): string | null {
  let k = keyCache.get(raw);
  if (k === undefined) {
    k = computeKey(raw);
    if (keyCache.size > 50000) keyCache.clear();
    keyCache.set(raw, k);
  }
  return k;
}

function computeKey(raw: string): string | null {
  const lower = raw.toLowerCase().replace(/ё/g, 'е').replace(/’/g, "'");
  if (STOP.has(lower)) return null;
  if (isAcronym(raw)) return lower;
  if (lower.length < 3 || !/\p{L}/u.test(lower)) return null;
  if (/[а-я]/.test(lower)) {
    const s = stemRu(lower);
    return s.length >= 2 ? s : null;
  }
  if (/^[a-z]/.test(lower)) {
    const s = stemEn(lower.replace(/'s$/, ''));
    return s.length >= 2 ? s : null;
  }
  return lower;
}

/**
 * Как показать слово: имя собственное посреди предложения («Стамбул», «React») и слова
 * со смешанным регистром («useEffect», «iPhone») — как написаны, остальное — строчными
 */
function displayOf(raw: string, sentenceStart: boolean): string {
  if (isAcronym(raw) || /^.\p{Ll}*\p{Lu}/u.test(raw)) return raw;
  if (!sentenceStart && /^\p{Lu}/u.test(raw)) return raw;
  return raw.toLowerCase();
}

export function tokenize(text: string): Tok[] {
  const out: Tok[] = [];
  let start = true;
  for (const m of cleanText(text).matchAll(WORD_RE)) {
    const raw = m[0];
    // дефис между словами («бизнес-план») не разрывает словосочетание
    if (raw === '-' || raw === "'") continue;
    if (!/^\p{L}/u.test(raw)) {
      out.push(null);
      if (/[.!?…:;]/.test(raw)) start = true;
      continue;
    }
    const key = termKey(raw);
    out.push(key ? { key, form: displayOf(raw, start) } : null);
    start = false;
  }
  return out;
}

// ---------- Признаки заметки ----------

export interface NoteDoc {
  title: string;
  /** заголовки внутри заметки — весят больше обычного текста */
  headings?: string[];
  text: string;
}

export interface NoteFeatures {
  /** термин → взвешенная частота (слова заголовка — ×3, подзаголовков — ×2) */
  terms: Record<string, number>;
  /** термин → как он чаще всего написан в заметке */
  forms: Record<string, string>;
  /** термин из названия (1–2 значимых слова) — для поиска упоминаний в других заметках */
  titleKey?: string;
  /** явные ссылки [[Название]] — как написаны */
  wiki?: string[];
}

const TITLE_W = 3;
const HEADING_W = 2;
/** в кэше на заметку храним не больше стольких терминов */
const MAX_TERMS = 400;
export const BIGRAM_SEP = ' ';

export function extractFeatures(doc: NoteDoc): NoteFeatures {
  const tf = new Map<string, number>();
  const formCount = new Map<string, Map<string, number>>();
  const add = (key: string, form: string, w: number) => {
    tf.set(key, (tf.get(key) ?? 0) + w);
    let fc = formCount.get(key);
    if (!fc) formCount.set(key, (fc = new Map()));
    fc.set(form, (fc.get(form) ?? 0) + w);
  };
  const feed = (text: string, w: number) => {
    // строки — отдельные «предложения»: словосочетание не перескакивает через перенос
    for (const line of text.split(/\n+/)) {
      const toks = tokenize(line);
      for (let i = 0; i < toks.length; i++) {
        const t = toks[i];
        if (!t) continue;
        add(t.key, t.form, w);
        const prev = toks[i - 1];
        if (prev && prev.key !== t.key) add(prev.key + BIGRAM_SEP + t.key, prev.form + ' ' + t.form, w);
      }
    }
  };
  feed(doc.title, TITLE_W);
  for (const h of doc.headings ?? []) feed(h, HEADING_W);
  feed(doc.text, 1);

  let entries = [...tf.entries()];
  if (entries.length > MAX_TERMS) entries = entries.sort((a, b) => b[1] - a[1]).slice(0, MAX_TERMS);
  const terms: Record<string, number> = {};
  const forms: Record<string, string> = {};
  for (const [k, v] of entries) {
    terms[k] = v;
    // самая частая форма; если слово хоть раз написано с заглавной посреди предложения — это имя, показываем так
    let best = '';
    let bc = -1;
    let proper = false;
    for (const [f, c] of formCount.get(k)!) {
      const up = f !== f.toLowerCase();
      if ((up && !proper) || (up === proper && c > bc)) [best, bc, proper] = [f, c, up];
    }
    forms[k] = best;
  }
  const titleToks = tokenize(doc.title).filter((t): t is Token => !!t);
  let titleKey: string | undefined;
  if (titleToks.length === 1) titleKey = titleToks[0].key;
  else if (titleToks.length === 2 && titleToks[0].key !== titleToks[1].key) titleKey = titleToks[0].key + BIGRAM_SEP + titleToks[1].key;
  const out: NoteFeatures = { terms, forms };
  if (titleKey && terms[titleKey]) out.titleKey = titleKey;
  const wiki = extractWiki([...(doc.headings ?? []), doc.text].join('\n'));
  if (wiki.length) out.wiki = wiki;
  return out;
}

// ---------- Явные ссылки [[…]] ----------

const WIKI_RE = /\[\[([^[\]\n]{1,200}?)\]\]/g;

/** Название для сравнения: без регистра, «ё» = «е», пробелы схлопнуты */
export const normTitle = (s: string) => s.toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();

/** Раздел в ссылке: «Заметка#Раздел» (решётка вплотную к словам: «C# заметки» — это название) */
const SECTION_RE = /^(.*?\S)#(?=\S)(.+)$/;

/** Разобрать [[ссылку]], [[ссылку|подпись]] или [[ссылку#раздел]] → { title, label, section? } */
export function parseWiki(inner: string): { title: string; label: string; section?: string } {
  const bar = inner.indexOf('|');
  let title = (bar >= 0 ? inner.slice(0, bar) : inner).trim();
  const m = SECTION_RE.exec(title);
  let section = '';
  if (m) {
    // «#^id» — ссылка на блок: ведёт на саму заметку
    if (m[2].startsWith('^')) title = m[1].trim();
    else if ((section = m[2].replace(/^#+/, '').trim())) title = m[1].trim();
  }
  const label = (bar >= 0 ? inner.slice(bar + 1) : '').trim() || (section ? `${title} › ${section}` : title);
  return section ? { title, label, section } : { title, label };
}

/** Явные ссылки текста — названия без повторов, в порядке появления */
export function extractWiki(text: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const m of text.matchAll(WIKI_RE)) {
    const { title } = parseWiki(m[1]);
    const k = normTitle(title);
    if (!k || k.length > 120 || seen.has(k)) continue;
    seen.add(k);
    out.push(title);
    if (out.length >= 100) break;
  }
  return out;
}

// ---------- Упоминания названий в тексте ----------

/** Слово текста с позицией: word — значимое, stop — служебное, break — знак препинания или число */
export interface SpanTok {
  key: string | null;
  start: number;
  end: number;
  kind: 'word' | 'stop' | 'break';
}

const URL_RE = /\bhttps?:\/\/\S+|\bwww\.\S+|\S+@\S+\.\S+/gi;

/** Разбор текста с позициями (без очистки разметки — позиции совпадают с исходным текстом) */
export function tokenizeSpans(text: string): SpanTok[] {
  const urls = [...text.matchAll(URL_RE)].map((m) => [m.index!, m.index! + m[0].length] as const);
  const out: SpanTok[] = [];
  for (const m of text.matchAll(WORD_RE)) {
    const raw = m[0];
    const start = m.index!;
    const end = start + raw.length;
    if (urls.some(([a, b]) => start >= a && start < b)) {
      if (out[out.length - 1]?.kind !== 'break') out.push({ key: null, start, end, kind: 'break' });
      continue;
    }
    if (raw === '-' || raw === "'" || raw === '’') continue;
    if (!/^\p{L}/u.test(raw)) {
      out.push({ key: null, start, end, kind: 'break' });
      continue;
    }
    const key = termKey(raw);
    out.push(key ? { key, start, end, kind: 'word' } : { key: null, start, end, kind: 'stop' });
  }
  return out;
}

export interface MentionTarget {
  id: string;
  title: string;
}

export interface MentionIndex {
  /** первый значимый термин названия → названия (длинные первыми); words — слова названия как написаны */
  first: Map<string, { id: string; keys: string[]; words: string[]; punct: boolean[] }[]>;
  canon: (k: string) => string;
}

/**
 * Короткая основа (до 3 букв) неоднозначна: «еду» (ехать) и «еда» дают одну основу «ед».
 * Для неё упоминание засчитывается, только если совпадает само слово.
 */
const SHORT_STEM = 3;
const wordNorm = (s: string) => s.toLowerCase().replace(/ё/g, 'е');

export interface Mention {
  start: number;
  end: number;
  id: string;
}

/** не длиннее — длинные названия целиком в тексте почти не встречаются */
const MENTION_MAX_WORDS = 6;
/** служебных слов подряд внутри названия («план тренировок к полумарафону») */
const MENTION_MAX_STOPS = 2;

/**
 * Индекс названий для поиска упоминаний. Название из одного слова считается упоминанием,
 * только если слово редкое (isRare) и не короче 4 букв: «Купить» или «Идеи» не подсвечиваются повсюду.
 * Порядок целей важен: при одинаковых названиях побеждает первая.
 */
export function buildMentionIndex(targets: MentionTarget[], opts: { canon?: (k: string) => string; isRare?: (key: string) => boolean } = {}): MentionIndex {
  const canon = opts.canon ?? ((k: string) => k);
  const first = new Map<string, { id: string; keys: string[]; words: string[]; punct: boolean[] }[]>();
  const seen = new Set<string>();
  for (const t of targets) {
    // слова названия и где между ними стоит знак («Стамбул: маршрут») — там знак допустим и в тексте
    const keys: string[] = [];
    const words: string[] = [];
    const punct: boolean[] = [];
    let gap = false;
    for (const x of tokenizeSpans(t.title)) {
      if (x.kind === 'break') gap = keys.length > 0;
      if (x.kind !== 'word') continue;
      keys.push(canon(x.key!));
      words.push(wordNorm(t.title.slice(x.start, x.end)));
      punct.push(gap);
      gap = false;
    }
    if (!keys.length || keys.length > MENTION_MAX_WORDS) continue;
    if (keys.length === 1 && (keys[0].length < 4 || !(opts.isRare?.(keys[0]) ?? true))) continue;
    const sig = keys.join(' ');
    if (seen.has(sig)) continue;
    seen.add(sig);
    push(first, keys[0], { id: t.id, keys, words, punct });
  }
  for (const list of first.values()) list.sort((a, b) => b.keys.length - a.keys.length);
  return { first, canon };
}

/** Упоминания названий в тексте: самые длинные, без пересечений; except — своё название не подсвечивать */
export function findMentions(text: string, mx: MentionIndex, except?: string): Mention[] {
  if (!mx.first.size || !text) return [];
  const toks = tokenizeSpans(text);
  const out: Mention[] = [];
  let i = 0;
  while (i < toks.length) {
    const t = toks[i];
    const cands = t.kind === 'word' ? mx.first.get(mx.canon(t.key!)) : undefined;
    let next = i + 1;
    if (cands)
      for (const c of cands) {
        if (c.id === except) continue;
        let j = i;
        let k = 0;
        let stops = 0;
        let last = i;
        while (k < c.keys.length && j < toks.length) {
          const u = toks[j];
          if (u.kind === 'stop' && k > 0 && ++stops <= MENTION_MAX_STOPS) {
            j++;
            continue;
          }
          if (u.kind === 'break' && k > 0 && c.punct[k] && ++stops <= MENTION_MAX_STOPS) {
            j++;
            continue;
          }
          if (u.kind !== 'word' || mx.canon(u.key!) !== c.keys[k]) break;
          if (c.keys[k].length <= SHORT_STEM && wordNorm(text.slice(u.start, u.end)) !== c.words[k]) break;
          last = j;
          k++;
          j++;
        }
        if (k === c.keys.length) {
          out.push({ start: t.start, end: toks[last].end, id: c.id });
          next = last + 1;
          break;
        }
      }
    i = next;
  }
  return out;
}

// ---------- Темы (кластеры) и окрестность ----------

/**
 * Кластеры графа — распространение меток: каждый узел берёт метку, которая сильнее всего
 * у его соседей. Детерминированно (порядок — по id). Номера кластеров — по убыванию размера, с нуля;
 * одиночки без связей — каждый в своём кластере.
 */
export function clusterGraph(ids: string[], edges: { a: string; b: string; score: number }[], maxIter = 30): Map<string, number> {
  const order = [...new Set(ids)].sort();
  const idx = new Map(order.map((id, i) => [id, i]));
  const adj: [number, number][][] = order.map(() => []);
  for (const e of edges) {
    const a = idx.get(e.a);
    const b = idx.get(e.b);
    if (a === undefined || b === undefined || a === b) continue;
    adj[a].push([b, e.score]);
    adj[b].push([a, e.score]);
  }
  const label = order.map((_, i) => i);
  for (let it = 0; it < maxIter; it++) {
    let changed = false;
    for (let i = 0; i < order.length; i++) {
      if (!adj[i].length) continue;
      const w = new Map<number, number>();
      for (const [j, s] of adj[i]) w.set(label[j], (w.get(label[j]) ?? 0) + s);
      let best = label[i];
      let bw = w.get(best) ?? 0;
      for (const [l, v] of w) if (v > bw + 1e-12 || (Math.abs(v - bw) <= 1e-12 && l < best)) [best, bw] = [l, v];
      if (best !== label[i]) {
        label[i] = best;
        changed = true;
      }
    }
    if (!changed) break;
  }
  // перенумеровать: большие кластеры — первыми
  const size = new Map<number, number>();
  for (const l of label) size.set(l, (size.get(l) ?? 0) + 1);
  const ranked = [...size.entries()].sort((x, y) => y[1] - x[1] || x[0] - y[0]).map((x) => x[0]);
  const num = new Map(ranked.map((l, i) => [l, i]));
  return new Map(order.map((id, i) => [id, num.get(label[i])!]));
}

/** Название темы кластера — самое частое важное слово его заметок */
export function clusterTopics(ix: LinkIndex, clusters: Map<string, number>, perNote = 4): Map<number, string> {
  const votes = new Map<number, Map<string, number>>();
  /** как слово написано (первое встреченное, имя собственное — с заглавной) */
  const shown = new Map<string, string>();
  for (const [id, c] of clusters) {
    if (!ix.docs.has(id)) continue;
    const kw = keywordsOf(ix, id, perNote);
    kw.forEach((k, i) => {
      let m = votes.get(c);
      if (!m) votes.set(c, (m = new Map()));
      // первые слова заметки весомее
      const key = k.toLowerCase();
      m.set(key, (m.get(key) ?? 0) + (perNote - i));
      const prev = shown.get(key);
      if (!prev || (prev === key && k !== key)) shown.set(key, k);
    });
  }
  const out = new Map<number, string>();
  for (const [c, m] of votes) {
    let best = '';
    let bv = -1;
    for (const [k, v] of m) if (v > bv || (v === bv && k < best)) [best, bv] = [k, v];
    if (best) out.set(c, shown.get(best) ?? best);
  }
  return out;
}

/** Окрестность узла: он сам и все, до кого не больше depth шагов по связям */
export function neighborhood(edges: { a: string; b: string }[], id: string, depth: number): Set<string> {
  const adj = new Map<string, string[]>();
  for (const e of edges) {
    push(adj, e.a, e.b);
    push(adj, e.b, e.a);
  }
  const seen = new Set([id]);
  let frontier = [id];
  for (let d = 0; d < depth && frontier.length; d++) {
    const next: string[] = [];
    for (const x of frontier)
      for (const y of adj.get(x) ?? [])
        if (!seen.has(y)) {
          seen.add(y);
          next.push(y);
        }
    frontier = next;
  }
  return seen;
}

// ---------- Индекс ----------

export interface LinkDoc {
  id: string;
  f: NoteFeatures;
}

/** Словарь терминов индекса (только растёт) */
export interface TermDict {
  key: string[];
  idOf: Map<string, number>;
  /** 1 — словосочетание */
  big: Uint8Array | number[];
  /** длина ключа (для правила «одно общее слово — только длинное») */
  len: number[];
}

function termId(t: TermDict, k: string): number {
  let id = t.idOf.get(k);
  if (id === undefined) {
    id = t.key.length;
    t.key.push(k);
    t.idOf.set(k, id);
    (t.big as number[]).push(k.includes(BIGRAM_SEP) ? 1 : 0);
    t.len.push(k.length);
  }
  return id;
}

/**
 * Веса терминов записи как «только для чтения» Map: поверх отсортированных номеров терминов и весов.
 * Отдельная Map на запись с сотнями строковых ключей на большой базе — сотни мегабайт.
 */
export class Weights {
  private readonly t: TermDict;
  private readonly tid: Int32Array;
  private readonly tw: Float32Array;
  constructor(t: TermDict, tid: Int32Array, tw: Float32Array) {
    this.t = t;
    this.tid = tid;
    this.tw = tw;
  }
  get size(): number {
    return this.tid.length;
  }
  private at(k: string): number {
    const id = this.t.idOf.get(k);
    if (id === undefined) return -1;
    let lo = 0;
    let hi = this.tid.length - 1;
    while (lo <= hi) {
      const m = (lo + hi) >> 1;
      const v = this.tid[m];
      if (v === id) return m;
      if (v < id) lo = m + 1;
      else hi = m - 1;
    }
    return -1;
  }
  get(k: string): number | undefined {
    const i = this.at(k);
    return i < 0 ? undefined : this.tw[i];
  }
  has(k: string): boolean {
    return this.at(k) >= 0;
  }
  *keys(): IterableIterator<string> {
    for (let i = 0; i < this.tid.length; i++) yield this.t.key[this.tid[i]];
  }
  *entries(): IterableIterator<[string, number]> {
    for (let i = 0; i < this.tid.length; i++) yield [this.t.key[this.tid[i]], this.tw[i]];
  }
  [Symbol.iterator](): IterableIterator<[string, number]> {
    return this.entries();
  }
}

/** Записи со словом: номера записей (в ix.ids) и веса — по убыванию веса */
export interface Posting {
  d: Int32Array;
  w: Float32Array;
}

interface DocVec {
  id: string;
  /** номер записи в ix.ids */
  i: number;
  /** сколько разных слов (без словосочетаний) */
  words: number;
  f: NoteFeatures;
  /** термин → вес TF-IDF (нормирован: длина вектора = 1); поверх tid/tw — без своей памяти */
  w: Weights;
  /** тот же вектор для быстрых сравнений: номера терминов по возрастанию и их веса */
  tid: Int32Array;
  tw: Float32Array;
  /** частота термина (формы слиты) — по тем же местам, что tid */
  tc: Uint16Array;
  /** ключ в индексе → исходный ключ заметки, если они разные (как показать слово: «пробежка», а не ключ группы синонимов) */
  rawOf: Map<string, string>;
  titleKey?: string;
  /** самые весомые термины с непустым списком заметок — для поиска кандидатов (считаются при первом запросе) */
  top?: string[];
}

export interface LinkIndex {
  n: number;
  docs: Map<string, DocVec>;
  df: Map<string, number>;
  /** номер записи → id (у удалённых при обновлении — пустая строка) */
  ids: string[];
  /** словарь терминов: номер ↔ ключ, словосочетание ли, длина ключа */
  terms: TermDict;
  /** обновлён по сравнению с base точечно: изменённые записи (для пересчёта графа по частям) */
  base?: LinkIndex;
  changed?: Set<string>;
  /** сколько точечных обновлений после полной сборки */
  patches: number;
  /** исходные признаки записей — для точечного обновления */
  items: Map<string, NoteFeatures>;
  opts: IndexOpts;
  /** термин → записи, где он есть (компактно, по убыванию веса) */
  post: Map<string, Posting>;
  /** ключ названия → заметки с таким названием (только названия, упоминание которых что-то значит) */
  titles: Map<string, string[]>;
  /** ключ названия → заметки, где он встречается в тексте */
  holders: Map<string, string[]>;
  /** решения по парам (pairKey): true — связь верна (показывается, даже если слов общих мало), false — случайна (скрыта) */
  pairs: Map<string, boolean>;
  /** подтверждённые пары — по заметкам, чтобы добавить их в кандидаты */
  forced: Map<string, string[]>;
  /** ключ термина заметки → ключ в индексе (беглая гласная и синонимы) */
  canon: (k: string) => string;
  /** то же без синонимов — для буквального сравнения (упоминания названий) */
  canonLex: (k: string) => string;
}

export interface IndexOpts {
  /** решения по парам заметок (ИИ или человек) */
  pairs?: Map<string, boolean>;
  /** группы синонимов (ключи терминов): слова одной группы считаются одним словом */
  synonyms?: string[][];
}

/** Ключ пары заметок — один на пару, в каком бы порядке их ни назвали */
export const pairKey = (a: string, b: string) => (a < b ? a + '|' + b : b + '|' + a);

const BIGRAM_BOOST = 1.4;

/**
 * Беглая гласная: «привычек» и «привычк(а)» — одно слово, но Snowball даёт разные основы.
 * Если основа без «е/о» перед последней согласной тоже встречается в заметках — сливаем.
 */
function fleetingAliases(vocab: Set<string>): Map<string, string> {
  const alias = new Map<string, string>();
  for (const k of vocab) {
    if (k.length < 5 || k.includes(BIGRAM_SEP)) continue;
    const m = k.match(/^(.*[^аеиоуыэюя])[ео]([^аеиоуыэюяйь])$/);
    if (m && vocab.has(m[1] + m[2])) alias.set(k, m[1] + m[2]);
  }
  return alias;
}

/**
 * Группы синонимов → «слово → главное слово группы». Группы с общим словом сливаются (union-find);
 * главное — по алфавиту первое, чтобы не зависеть от порядка групп.
 */
export function synonymMap(groups: string[][], norm: (k: string) => string = (k) => k): Map<string, string> {
  const parent = new Map<string, string>();
  const find = (x: string): string => {
    let r = x;
    while (parent.get(r) !== r) r = parent.get(r)!;
    // сжатие пути
    let c = x;
    while (parent.get(c) !== r) {
      const n = parent.get(c)!;
      parent.set(c, r);
      c = n;
    }
    return r;
  };
  for (const g of groups) {
    const keys = [...new Set(g.map(norm).filter((k) => k && !k.includes(BIGRAM_SEP)))];
    if (keys.length < 2) continue;
    for (const k of keys) if (!parent.has(k)) parent.set(k, k);
    for (let i = 1; i < keys.length; i++) {
      const a = find(keys[0]);
      const b = find(keys[i]);
      if (a !== b) parent.set(a < b ? b : a, a < b ? a : b);
    }
  }
  const out = new Map<string, string>();
  for (const k of parent.keys()) {
    const r = find(k);
    if (r !== k) out.set(k, r);
  }
  return out;
}

/** Канонизация ключей индекса: беглая гласная и синонимы (canon) и только беглая гласная (canonLex) */
function canonizers(items: LinkDoc[], opts: IndexOpts) {
  const vocab = new Set<string>();
  for (const it of items) for (const k in it.f.terms) if (!k.includes(BIGRAM_SEP)) vocab.add(k);
  const alias = fleetingAliases(vocab);
  const lexOne = (p: string) => alias.get(p) ?? p;
  // синонимы: слово группы → её первое слово (группы с общим словом сливаются)
  const syn = synonymMap(opts.synonyms ?? [], lexOne);
  const one = (p: string) => {
    const l = lexOne(p);
    return syn.get(l) ?? l;
  };
  const make = (f: (p: string) => string, active: boolean) => {
    const m = new Map<string, string>();
    return (k: string) => {
      if (!active) return k;
      let c = m.get(k);
      if (c === undefined) {
        c = k.includes(BIGRAM_SEP) ? k.split(BIGRAM_SEP).map(f).join(BIGRAM_SEP) : f(k);
        m.set(k, c);
      }
      return c;
    };
  };
  return { canon: make(one, alias.size > 0 || syn.size > 0), canonLex: make(lexOne, alias.size > 0) };
}

interface RawDoc {
  id: string;
  f: NoteFeatures;
  tf: Map<string, number>;
  rawOf: Map<string, string>;
  titleKey?: string;
}

/** Термины записи в ключах индекса (формы слиты) */
function rawDoc(it: LinkDoc, canon: (k: string) => string): RawDoc | null {
  const tf = new Map<string, number>();
  const rawOf = new Map<string, string>();
  const terms = it.f.terms;
  for (const k in terms) {
    const c = canon(k);
    // как показывать слово — только если ключ в индексе другой (иначе ключ и есть исходный)
    if (k !== c) {
      const prev = rawOf.get(c) ?? (terms[c] !== undefined ? c : undefined);
      if (prev === undefined || terms[k] > terms[prev]) rawOf.set(c, k);
    }
    tf.set(c, (tf.get(c) ?? 0) + terms[k]);
  }
  for (const [c, k] of rawOf) if (terms[c] !== undefined && terms[c] >= terms[k]) rawOf.delete(c);
  if (!tf.size) return null;
  return { id: it.id, f: it.f, tf, rawOf, titleKey: it.f.titleKey ? canon(it.f.titleKey) : undefined };
}

/** Слово попадает в списки «слово → записи»: не из одной записи и не почти из всех */
const postable = (n: number, dk: number) => dk > 1 && (n < 20 || dk <= n * 0.5);

/** Вектор записи: TF-IDF, нормированный, и он же — в числовых массивах */
function docVec(r: RawDoc, i: number, n: number, df: Map<string, number>, terms: TermDict): DocVec {
  const w = new Map<string, number>();
  let norm = 0;
  for (const [k, c] of r.tf) {
    // термин из одной заметки весит как из двух — опечатки и редкие слова не «размывают» вектор
    const idf = Math.log(1 + n / Math.max(df.get(k) ?? 1, 2));
    const v = (1 + Math.log(c)) * idf * (k.includes(BIGRAM_SEP) ? BIGRAM_BOOST : 1);
    w.set(k, v);
    norm += v * v;
  }
  norm = Math.sqrt(norm) || 1;
  const pairs: [number, number][] = [];
  let words = 0;
  for (const [k, v] of w) {
    const nv = v / norm;
    w.set(k, nv);
    pairs.push([termId(terms, k), nv]);
    if (!k.includes(BIGRAM_SEP)) words++;
  }
  pairs.sort((x, y) => x[0] - y[0]);
  const tid = new Int32Array(pairs.length);
  const tw = new Float32Array(pairs.length);
  const tc = new Uint16Array(pairs.length);
  for (let j = 0; j < pairs.length; j++) {
    tid[j] = pairs[j][0];
    tw[j] = pairs[j][1];
    tc[j] = Math.min(65535, r.tf.get(terms.key[pairs[j][0]])!);
  }
  return { id: r.id, i, words, f: r.f, w: new Weights(terms, tid, tw), tid, tw, tc, rawOf: r.rawOf, titleKey: r.titleKey };
}

/** Частота термина в записи (0 — нет) */
function tfOf(ix: LinkIndex, d: DocVec, k: string): number {
  const t = ix.terms.idOf.get(k);
  if (t === undefined) return 0;
  let lo = 0;
  let hi = d.tid.length - 1;
  while (lo <= hi) {
    const m = (lo + hi) >> 1;
    if (d.tid[m] === t) return d.tc[m];
    if (d.tid[m] < t) lo = m + 1;
    else hi = m - 1;
  }
  return 0;
}

/** Названия, упоминание которых что-то значит, и записи, где они встречаются */
function titleMaps(docs: Map<string, DocVec>, n: number, df: Map<string, number>) {
  const titles = new Map<string, string[]>();
  for (const d of docs.values()) if (d.titleKey && mentionableKey(n, df, d.titleKey)) push(titles, d.titleKey, d.id);
  const holders = new Map<string, string[]>();
  for (const d of docs.values()) for (const k of d.w.keys()) if (titles.has(k)) push(holders, k, d.id);
  return { titles, holders };
}

/** Решения по парам — только для записей, которые есть в индексе */
function pairMaps(docs: Map<string, DocVec>, opts: IndexOpts) {
  const pairs = new Map<string, boolean>();
  const forced = new Map<string, string[]>();
  for (const [k, ok] of opts.pairs ?? []) {
    const [a, b] = k.split('|');
    if (!docs.has(a) || !docs.has(b) || a === b) continue;
    pairs.set(pairKey(a, b), ok);
    if (ok) {
      push(forced, a, b);
      push(forced, b, a);
    }
  }
  return { pairs, forced };
}

/** Полная сборка индекса по шагам: yield — можно отдать управление экрану */
function* buildSteps(items: LinkDoc[], opts: IndexOpts): Generator<void, LinkIndex> {
  const { canon, canonLex } = canonizers(items, opts);
  yield;
  const df = new Map<string, number>();
  const raw: RawDoc[] = [];
  const seenIds = new Set<string>();
  const src = new Map<string, NoteFeatures>();
  for (let j = 0; j < items.length; j++) {
    const it = items[j];
    if (seenIds.has(it.id)) continue;
    seenIds.add(it.id);
    src.set(it.id, it.f);
    const r = rawDoc(it, canon);
    if (r) {
      for (const k of r.tf.keys()) df.set(k, (df.get(k) ?? 0) + 1);
      raw.push(r);
    }
    if (j % 200 === 199) yield;
  }
  const n = raw.length;
  const terms: TermDict = { key: [], idOf: new Map(), big: [], len: [] };
  const docs = new Map<string, DocVec>();
  const ids = raw.map((r) => r.id);
  const postTmp = new Map<string, { d: number[]; w: number[] }>();
  for (let ri = 0; ri < raw.length; ri++) {
    const d = docVec(raw[ri], ri, n, df, terms);
    docs.set(d.id, d);
    for (const [k, nv] of d.w) {
      if (!postable(n, df.get(k)!)) continue;
      let p = postTmp.get(k);
      if (!p) postTmp.set(k, (p = { d: [], w: [] }));
      p.d.push(ri);
      p.w.push(nv);
    }
    if (ri % 150 === 149) yield;
  }
  const post = new Map<string, Posting>();
  let j = 0;
  for (const [k, p] of postTmp) {
    post.set(k, posting(p.d, p.w));
    if (++j % 2000 === 0) yield;
  }
  const { titles, holders } = titleMaps(docs, n, df);
  const { pairs, forced } = pairMaps(docs, opts);
  return { n, docs, df, ids, terms, post, titles, holders, pairs, forced, canon, canonLex, patches: 0, items: src, opts };
}

export function buildIndex(items: LinkDoc[], opts: IndexOpts = {}): LinkIndex {
  const g = buildSteps(items, opts);
  let r = g.next();
  while (!r.done) r = g.next();
  return r.value;
}

/** Полная сборка, не замораживая экран: порциями по ~budget мс */
export async function buildIndexAsync(items: LinkDoc[], opts: IndexOpts = {}, budget = 12): Promise<LinkIndex> {
  const g = buildSteps(items, opts);
  let t = performance.now();
  let r = g.next();
  while (!r.done) {
    if (performance.now() - t > budget) {
      await new Promise((res) => setTimeout(res, 0));
      t = performance.now();
    }
    r = g.next();
  }
  return r.value;
}

/**
 * Точечное обновление после правки нескольких записей: их векторы и списки «слово → записи» — заново,
 * остальные записи — как были (веса слов у них чуть устаревают; полная сборка — когда правок наберётся много).
 * null — правок слишком много или изменились решения по парам/синонимы: нужна полная сборка.
 */
export function patchIndex(prev: LinkIndex, items: LinkDoc[], opts: IndexOpts = {}): LinkIndex | null {
  if (sameOpts(prev.opts, opts) === false) return null;
  const next = new Map(items.map((it) => [it.id, it.f]));
  const changed: LinkDoc[] = [];
  const removed: string[] = [];
  for (const it of items) if (prev.items.get(it.id) !== it.f) changed.push(it);
  for (const id of prev.items.keys()) if (!next.has(id)) removed.push(id);
  const touched = changed.length + removed.length;
  if (!touched) return prev;
  const limit = Math.max(10, Math.ceil(prev.n * 0.02));
  if (touched > limit || prev.patches + touched > Math.max(60, prev.n * 0.1) || prev.n < 50) return null;

  const df = new Map(prev.df);
  const docs = new Map(prev.docs);
  const ids = prev.ids.slice();
  const affected = new Set<string>();
  const drop = (id: string) => {
    const d = docs.get(id);
    if (!d) return;
    for (const t of d.tid) {
      const k = prev.terms.key[t];
      df.set(k, (df.get(k) ?? 1) - 1);
      if (df.get(k)! <= 0) df.delete(k);
      affected.add(k);
    }
    docs.delete(id);
    ids[d.i] = '';
  };
  for (const id of removed) drop(id);
  const raws: RawDoc[] = [];
  for (const it of changed) {
    const old = docs.get(it.id);
    drop(it.id);
    const r = rawDoc(it, prev.canon);
    if (!r) continue;
    for (const k of r.tf.keys()) {
      df.set(k, (df.get(k) ?? 0) + 1);
      affected.add(k);
    }
    raws.push(r);
    // место в ids: прежнее или новое в конце
    if (old) ids[old.i] = it.id;
  }
  const n = docs.size + raws.length;
  for (const r of raws) {
    let i = ids.indexOf(r.id);
    if (i < 0) i = ids.push(r.id) - 1;
    docs.set(r.id, docVec(r, i, n, df, prev.terms));
  }
  // списки «слово → записи» для затронутых слов: без прежних версий изменённых записей + новые — на своё место
  // (список уже упорядочен по весу — вставка, а не сортировка заново)
  const post = new Map(prev.post);
  const gone = new Set([...removed, ...changed.map((c) => c.id)]);
  const goneI = new Set<number>();
  for (const id of gone) {
    const d = prev.docs.get(id);
    if (d) goneI.add(d.i);
  }
  for (const k of affected) {
    if (!postable(n, df.get(k) ?? 0)) {
      post.delete(k);
      continue;
    }
    const add: [number, number][] = [];
    for (const r of raws) {
      const v = docs.get(r.id)!;
      const nv = v.w.get(k);
      if (nv !== undefined) add.push([v.i, nv]);
    }
    add.sort((x, y) => y[1] - x[1] || x[0] - y[0]);
    const old = prev.post.get(k);
    const len = (old?.d.length ?? 0) + add.length;
    const d = new Int32Array(len);
    const w = new Float32Array(len);
    let o = 0;
    let a = 0;
    let m = 0;
    const oldLen = old?.d.length ?? 0;
    while (o < oldLen || a < add.length) {
      if (o < oldLen && goneI.has(old!.d[o])) {
        o++;
        continue;
      }
      if (a < add.length && (o >= oldLen || add[a][1] > old!.w[o])) {
        d[m] = add[a][0];
        w[m++] = add[a++][1];
      } else {
        d[m] = old!.d[o];
        w[m++] = old!.w[o++];
      }
    }
    if (m) post.set(k, { d: d.subarray(0, m), w: w.subarray(0, m) });
    else post.delete(k);
  }
  const titles = new Map<string, string[]>();
  for (const d of docs.values()) if (d.titleKey && mentionableKey(n, df, d.titleKey)) push(titles, d.titleKey, d.id);
  const fresh = new Set(raws.map((r) => r.id));
  const holders = new Map<string, string[]>();
  for (const k of titles.keys()) {
    const old = prev.titles.has(k) ? prev.holders.get(k) : undefined;
    if (old !== undefined || prev.titles.has(k)) {
      // прежнее название: прежние записи без изменённых + изменённые, где оно есть
      const list = (old ?? []).filter((id) => !gone.has(id));
      for (const id of fresh) if (docs.get(id)!.w.has(k)) list.push(id);
      if (list.length) holders.set(k, list);
    } else {
      // новое название — где оно встречается (по списку «слово → записи», а если слова в нём нет — по всем)
      const p = post.get(k);
      const list = p ? Array.from(p.d, (i) => ids[i]).filter((id) => id && docs.has(id)) : [...docs.values()].filter((d) => d.w.has(k)).map((d) => d.id);
      if (list.length) holders.set(k, list);
    }
  }
  const { pairs, forced } = pairMaps(docs, opts);
  return {
    n,
    docs,
    df,
    ids,
    terms: prev.terms,
    post,
    titles,
    holders,
    pairs,
    forced,
    canon: prev.canon,
    canonLex: prev.canonLex,
    base: prev,
    changed: new Set([...gone, ...raws.map((r) => r.id)]),
    patches: prev.patches + touched,
    items: next,
    opts,
  };
}

/** Решения по парам и синонимы те же (иначе — полная сборка) */
function sameOpts(a: IndexOpts, b: IndexOpts): boolean {
  const pa = a.pairs ?? new Map();
  const pb = b.pairs ?? new Map();
  if (pa.size !== pb.size) return false;
  for (const [k, v] of pa) if (pb.get(k) !== v) return false;
  return JSON.stringify(a.synonyms ?? []) === JSON.stringify(b.synonyms ?? []);
}

/** Список записей со словом — в типизированных массивах, по убыванию веса */
function posting(d: number[], w: number[]): Posting {
  const order = d.map((_, i) => i).sort((x, y) => w[y] - w[x] || d[x] - d[y]);
  const out: Posting = { d: new Int32Array(order.length), w: new Float32Array(order.length) };
  for (let i = 0; i < order.length; i++) {
    out.d[i] = d[order[i]];
    out.w[i] = w[order[i]];
  }
  return out;
}

/** Рабочие массивы на размер индекса (одни на индекс — без выделения памяти при каждом запросе) */
const scratchMem = new WeakMap<LinkIndex, { acc: Float64Array; touched: Int32Array; mark: Uint8Array }>();
function scratchOf(ix: LinkIndex) {
  let s = scratchMem.get(ix);
  if (!s) scratchMem.set(ix, (s = { acc: new Float64Array(ix.ids.length), touched: new Int32Array(ix.ids.length), mark: new Uint8Array(ix.ids.length) }));
  return s;
}

function push<K, V>(m: Map<K, V[]>, k: K, v: V) {
  const list = m.get(k);
  if (list) list.push(v);
  else m.set(k, [v]);
}

// ---------- Связи ----------

export interface Related {
  id: string;
  /** 0…1 */
  score: number;
  /** общие важные слова (как написаны в исходной заметке) */
  terms: string[];
  /** одна заметка упоминает название другой */
  mention?: boolean;
  /** связь подтверждена (ИИ или человеком) */
  confirmed?: boolean;
}

export interface RelatedOpts {
  limit?: number;
  /** порог силы связи */
  min?: number;
  /** без решений по парам — как связал бы один алгоритм (для повторной проверки ИИ) */
  raw?: boolean;
  /** и пары с одним общим словом — кандидаты, которые ИИ может счесть связанными */
  loose?: boolean;
}

export const MIN_SCORE = 0.08;
const MENTION_BONUS = 0.15;
const STRONG_ALONE = 0.25;

/** Термин из названия достаточно редкий, чтобы считать его упоминание связью */
function mentionableKey(n: number, df: Map<string, number>, key: string): boolean {
  if (key.includes(BIGRAM_SEP)) return true;
  // название из одного короткого слова («Купить», «Идеи») — слишком общее, его «упоминание» ничего не значит
  if (key.length < 4) return false;
  return (df.get(key) ?? 0) <= Math.max(3, Math.ceil(n * 0.15));
}

function displayForm(d: DocVec, key: string): string {
  const raw = d.rawOf.get(key);
  if (raw && d.f.forms[raw]) return d.f.forms[raw];
  if (d.f.forms[key]) return d.f.forms[key];
  // слитая беглая форма — ищем исходный ключ
  for (const k in d.f.forms) if (k !== key && k.length === key.length + 1 && k.replace(/[ео](?=[^аеиоуыэюяйь]$)/, '') === key) return d.f.forms[k];
  return key;
}

/**
 * Отобрать до max терминов по порядку важности: слово, входящее в выбранное словосочетание,
 * отдельно не показывается («длинная пробежка», а не «пробежка» + «длинная пробежка»).
 */
function pickTerms(keys: Iterable<string>, max: number, ok?: (k: string) => boolean): string[] {
  const out: string[] = [];
  const inPhrase = (w: string) => out.some((o) => o.includes(BIGRAM_SEP) && o.split(BIGRAM_SEP).includes(w));
  for (const k of keys) {
    if (out.length >= max) break;
    if (ok && !ok(k)) continue;
    if (k.includes(BIGRAM_SEP)) {
      const parts = k.split(BIGRAM_SEP);
      if (parts.every(inPhrase)) continue;
      for (let i = out.length - 1; i >= 0; i--) if (parts.includes(out[i])) out.splice(i, 1);
      out.push(k);
    } else if (!inPhrase(k)) out.push(k);
  }
  return out;
}

/** Общие термины пары — по вкладу в близость */
function sharedTerms(a: DocVec, b: DocVec, max = 4): string[] {
  const shared: [string, number][] = [];
  for (const [k, w] of a.w) {
    const wb = b.w.get(k);
    if (wb) shared.push([k, w * wb]);
  }
  shared.sort((x, y) => y[1] - x[1]);
  return pickTerms(
    shared.map((x) => x[0]),
    max,
  ).map((k) => displayForm(a, k));
}

/** по скольким самым весомым словам заметки ищутся кандидаты и сколько из них оцениваются точно */
const QUERY_TERMS = 48;
const CANDIDATES = 60;
/**
 * сколько записей с самым большим весом слова просматривать для кандидатов: у частого слова
 * их тысячи, а вклад «слабых» в близость мал (точная оценка — потом, по кандидатам)
 */
const POST_CAP = 300;

/** Кандидаты в связанные: приближённая близость по самым весомым словам, лучшие limit */
function candidatesOf(ix: LinkIndex, a: DocVec, limit: number): string[] {
  const { acc, touched } = scratchOf(ix);
  let nt = 0;
  for (const k of topTerms(ix, a)) {
    const w = a.w.get(k)!;
    const p = ix.post.get(k);
    if (!p) continue;
    const lim = Math.min(p.d.length, POST_CAP);
    for (let j = 0; j < lim; j++) {
      const di = p.d[j];
      if (di === a.i) continue;
      if (acc[di] === 0) touched[nt++] = di;
      acc[di] += w * p.w[j];
    }
  }
  // лучшие limit — куча на limit элементов, без сортировки всех
  const heap: number[] = [];
  const less = (x: number, y: number) => acc[x] < acc[y] || (acc[x] === acc[y] && x > y);
  const down = (i: number) => {
    for (;;) {
      const l = 2 * i + 1;
      const r = l + 1;
      let m = i;
      if (l < heap.length && less(heap[l], heap[m])) m = l;
      if (r < heap.length && less(heap[r], heap[m])) m = r;
      if (m === i) return;
      [heap[i], heap[m]] = [heap[m], heap[i]];
      i = m;
    }
  };
  for (let j = 0; j < nt; j++) {
    const di = touched[j];
    if (heap.length < limit) {
      heap.push(di);
      for (let i = heap.length - 1; i > 0; ) {
        const pa = (i - 1) >> 1;
        if (!less(heap[i], heap[pa])) break;
        [heap[i], heap[pa]] = [heap[pa], heap[i]];
        i = pa;
      }
    } else if (less(heap[0], di)) {
      heap[0] = di;
      down(0);
    }
  }
  heap.sort((x, y) => acc[y] - acc[x] || x - y);
  for (let j = 0; j < nt; j++) acc[touched[j]] = 0;
  return heap.map((i) => ix.ids[i]).filter(Boolean);
}

function topTerms(ix: LinkIndex, a: DocVec): string[] {
  a.top ??= [...a.w.entries()]
    .filter(([k]) => ix.post.has(k))
    .sort((x, y) => y[1] - x[1])
    .slice(0, QUERY_TERMS)
    .map((x) => x[0]);
  return a.top;
}

/** Заметки, связанные упоминанием: эта упоминает их название или они — её (одинаковые названия — не упоминание) */
function mentionsOf(ix: LinkIndex, a: DocVec): Set<string> {
  const out = new Set<string>();
  for (const k of a.w.keys()) {
    const t = ix.titles.get(k);
    if (t && k !== a.titleKey) for (const id of t) out.add(id);
  }
  if (a.titleKey && ix.titles.has(a.titleKey))
    for (const id of ix.holders.get(a.titleKey) ?? []) if (ix.docs.get(id)!.titleKey !== a.titleKey) out.add(id);
  out.delete(a.id);
  return out;
}

/** Точная близость пары: скалярное произведение, число общих слов, есть ли общее словосочетание, самое длинное общее слово */
function pairStats(ix: LinkIndex, a: DocVec, b: DocVec): { dot: number; words: number; phrase: boolean; longest: number } {
  const { big, len } = ix.terms;
  const at = a.tid;
  const bt = b.tid;
  let i = 0;
  let j = 0;
  let dot = 0;
  let words = 0;
  let phrase = false;
  let longest = 0;
  while (i < at.length && j < bt.length) {
    const x = at[i];
    const y = bt[j];
    if (x < y) i++;
    else if (x > y) j++;
    else {
      dot += a.tw[i] * b.tw[j];
      if (big[x]) phrase = true;
      else {
        words++;
        if (len[x] > longest) longest = len[x];
      }
      i++;
      j++;
    }
  }
  return { dot, words, phrase, longest };
}

/** одно общее слово связывает, только если оно весомое и не короткое: «купить» (куп) — не тема, «Стамбул» — тема */
const ALONE_MIN_STEM = 4;

interface Scored {
  id: string;
  score: number;
  mention: boolean;
  confirmed: boolean;
}

/** Связи заметки без причин (их считать дороже) — самые сильные первыми */
function scored(ix: LinkIndex, a: DocVec, min: number, raw = false, loose = false): Scored[] {
  // кандидаты — по самым весомым словам (приближённо), затем точная оценка
  const cands = new Set(candidatesOf(ix, a, CANDIDATES));
  const mentions = mentionsOf(ix, a);
  for (const id of mentions) cands.add(id);
  if (!raw) for (const id of ix.forced.get(a.id) ?? []) cands.add(id);

  const out: Scored[] = [];
  for (const bid of cands) {
    const verdict = raw ? undefined : ix.pairs.get(pairKey(a.id, bid));
    if (verdict === false) continue;
    const st = pairStats(ix, a, ix.docs.get(bid)!);
    const mention = mentions.has(bid);
    const score = Math.min(1, st.dot + (mention ? MENTION_BONUS : 0));
    // подтверждённая связь остаётся, даже если общих слов мало
    if (verdict === true) {
      out.push({ id: bid, score: Math.max(score, MIN_SCORE), mention, confirmed: true });
      continue;
    }
    if (score < min) continue;
    // одно общее слово — ещё не связь, если оно не очень весомое
    if (loose || st.words >= 2 || st.phrase || mention || (score >= STRONG_ALONE && st.longest >= ALONE_MIN_STEM)) out.push({ id: bid, score, mention, confirmed: false });
  }
  return out.sort((x, y) => y.score - x.score || (x.id < y.id ? -1 : 1));
}

/** Связанные заметки для id — самые близкие первыми */
export function relatedTo(ix: LinkIndex, id: string, opts: RelatedOpts = {}): Related[] {
  const a = ix.docs.get(id);
  if (!a) return [];
  let list = scored(ix, a, opts.min ?? MIN_SCORE, opts.raw, opts.loose);
  if (opts.limit) list = list.slice(0, opts.limit);
  return list.map(({ id: bid, score, mention, confirmed }) => {
    const b = ix.docs.get(bid)!;
    const terms = sharedTerms(a, b);
    if (mention && !terms.length) terms.push(displayForm(b, b.titleKey ?? '') || displayForm(a, a.titleKey ?? ''));
    const r: Related = { id: bid, score, terms };
    if (mention) r.mention = true;
    if (confirmed) r.confirmed = true;
    return r;
  });
}

/** Ключевые слова заметки — самые весомые термины */
export function keywordsOf(ix: LinkIndex, id: string, max = 6): string[] {
  const d = ix.docs.get(id);
  if (!d) return [];
  const list = [...d.w.entries()].sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1)).map((x) => x[0]);
  // словосочетание — только если встречается больше одного раза или в нескольких заметках
  return pickTerms(list, max, (k) => !k.includes(BIGRAM_SEP) || tfOf(ix, d, k) >= 2 || (ix.df.get(k) ?? 0) >= 2).map((k) => displayForm(d, k));
}

/**
 * Ключевые слова по признакам заметки (с ключами) — веса по частотам всего индекса.
 * Нужны, чтобы показать ИИ выбор самого алгоритма, без прежних правок.
 */
export function keywordTerms(ix: LinkIndex, f: NoteFeatures, max = 10): { key: string; raw: string[]; form: string }[] {
  // слить формы, как в индексе; raw — исходные ключи заметки (их убирает правка слов)
  const agg = new Map<string, { tf: number; raw: string[]; form: string; best: number }>();
  for (const k in f.terms) {
    const c = ix.canon(k);
    const a = agg.get(c) ?? { tf: 0, raw: [], form: '', best: -1 };
    a.tf += f.terms[k];
    a.raw.push(k);
    if (f.terms[k] > a.best) [a.form, a.best] = [f.forms[k] ?? k, f.terms[k]];
    agg.set(c, a);
  }
  const w: [string, number][] = [];
  for (const [k, a] of agg) {
    const idf = Math.log(1 + Math.max(1, ix.n) / Math.max(ix.df.get(k) ?? 1, 2));
    w.push([k, (1 + Math.log(a.tf)) * idf * (k.includes(BIGRAM_SEP) ? BIGRAM_BOOST : 1)]);
  }
  w.sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1));
  return pickTerms(
    w.map((x) => x[0]),
    max,
    (k) => !k.includes(BIGRAM_SEP) || agg.get(k)!.tf >= 2 || (ix.df.get(k) ?? 0) >= 2,
  ).map((key) => ({ key, raw: agg.get(key)!.raw, form: agg.get(key)!.form }));
}

/** вес добавленной темы — как у подзаголовка (слова из названия остаются главнее) */
const ADDED_W = 2;

/**
 * Применить правку важных слов: убрать неважные (и словосочетания с ними), добавить пропущенные темы.
 * Возвращает новый объект — кэш признаков не меняется.
 */
export function applyTermReview(f: NoteFeatures, drop: string[], add: string[]): NoteFeatures {
  if (!drop.length && !add.length) return f;
  const gone = new Set(drop);
  const terms: Record<string, number> = {};
  const forms: Record<string, string> = {};
  for (const k in f.terms) {
    if (gone.has(k) || (k.includes(BIGRAM_SEP) && k.split(BIGRAM_SEP).some((p) => gone.has(p)))) continue;
    terms[k] = f.terms[k];
    forms[k] = f.forms[k];
  }
  for (const phrase of add) {
    const toks = tokenize(phrase).filter((t): t is Token => !!t);
    toks.forEach((t, i) => {
      terms[t.key] = (terms[t.key] ?? 0) + ADDED_W;
      forms[t.key] ??= t.form;
      const next = toks[i + 1];
      if (next && next.key !== t.key) {
        const bk = t.key + BIGRAM_SEP + next.key;
        terms[bk] = (terms[bk] ?? 0) + ADDED_W;
        forms[bk] ??= t.form + ' ' + next.form;
      }
    });
  }
  const out: NoteFeatures = { terms, forms };
  if (f.titleKey && terms[f.titleKey]) out.titleKey = f.titleKey;
  if (f.wiki) out.wiki = f.wiki;
  return out;
}

export interface LinkEdge {
  a: string;
  b: string;
  score: number;
  mention?: boolean;
  confirmed?: boolean;
}

/**
 * Связи заметки id для графа: не больше perNote самых сильных (без причин — быстрее).
 * Ребро a–b одно на пару: a < b.
 */
export function edgesOf(ix: LinkIndex, id: string, perNote = 6, min = MIN_SCORE): LinkEdge[] {
  const a = ix.docs.get(id);
  if (!a) return [];
  return scored(ix, a, min)
    .slice(0, perNote)
    .map((r) => {
      const [x, y] = id < r.id ? [id, r.id] : [r.id, id];
      const e: LinkEdge = { a: x, b: y, score: r.score };
      if (r.mention) e.mention = true;
      if (r.confirmed) e.confirmed = true;
      return e;
    });
}

/** Все связи (рёбра графа): у каждой заметки не больше perNote самых сильных, без повторов */
export function allLinks(ix: LinkIndex, perNote = 6, min = MIN_SCORE): LinkEdge[] {
  const seen = new Map<string, LinkEdge>();
  for (const id of ix.docs.keys())
    for (const e of edgesOf(ix, id, perNote, min)) {
      const key = e.a + '|' + e.b;
      if (!seen.has(key)) seen.set(key, e);
    }
  return [...seen.values()];
}

// ---------- Поиск по записям («Спросить у мозга») ----------

export interface SearchHit {
  id: string;
  /** 0…1 */
  score: number;
  /** найденные слова вопроса (как написаны в записи) */
  terms: string[];
}

/** Полный обратный индекс (со словами из одной записи — они самые точные при поиске) */

/** вес дополнительных слов (синонимы, подсказанные ИИ) против слов самого вопроса */
const EXTRA_W = 0.6;

/** Ключи вопроса с весами (для поиска и выбора абзацев) */
export function queryTerms(ix: LinkIndex, query: string, extra: string[] = []): Map<string, number> {
  const q = new Map<string, number>();
  const add = (text: string, w: number) => {
    const f = extractFeatures({ title: '', text });
    for (const k in f.terms) {
      const c = ix.canon(k);
      q.set(c, Math.max(q.get(c) ?? 0, w * (1 + Math.log(f.terms[k]))));
    }
  };
  add(query, 1);
  for (const e of extra) add(e, EXTRA_W);
  return q;
}

/**
 * Записи, лучше всего отвечающие на вопрос: TF-IDF вопроса × векторы записей,
 * с поправкой на долю найденных слов вопроса (запись про все слова вопроса — выше).
 */
export function searchIndex(ix: LinkIndex, query: string, opts: { limit?: number; extra?: string[] } = {}): SearchHit[] {
  const q = queryTerms(ix, query, opts.extra);
  if (!q.size) return [];
  const n = Math.max(1, ix.n);
  const qw = new Map<string, number>();
  let norm = 0;
  for (const [k, w] of q) {
    const df = ix.df.get(k);
    if (!df) continue;
    const v = w * Math.log(1 + n / df) * (k.includes(BIGRAM_SEP) ? BIGRAM_BOOST : 1);
    qw.set(k, v);
    norm += v * v;
  }
  if (!qw.size) return [];
  norm = Math.sqrt(norm);
  const dot = new Map<string, number>();
  const hit = new Map<string, Set<string>>();
  // слов в вопросе мало — быстрее проверить их в каждой записи, чем держать второй полный список
  for (const d of ix.docs.values())
    for (const [k, v] of qw) {
      const w = d.w.get(k);
      if (w === undefined) continue;
      dot.set(d.id, (dot.get(d.id) ?? 0) + (v / norm) * w);
      let h = hit.get(d.id);
      if (!h) hit.set(d.id, (h = new Set()));
      h.add(k);
    }
  // доля слов вопроса, найденных в записи (словосочетания не считаем — их «доля» и так в словах)
  const words = [...qw.keys()].filter((k) => !k.includes(BIGRAM_SEP));
  const out: SearchHit[] = [];
  for (const [id, d] of dot) {
    const h = hit.get(id)!;
    const covered = words.length ? words.filter((k) => h.has(k)).length / words.length : 1;
    const doc = ix.docs.get(id)!;
    out.push({ id, score: Math.min(1, d * (0.5 + 0.5 * covered)), terms: pickTerms([...h], 4).map((k) => displayForm(doc, k)) });
  }
  out.sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1));
  return out.slice(0, opts.limit ?? 8);
}

/**
 * Самые подходящие к вопросу абзацы длинного текста (в исходном порядке, пропуски — «…»).
 * Короткий текст — целиком.
 */
export function bestPassages(text: string, keys: Iterable<string>, maxChars: number, canon: (k: string) => string = (k) => k): string {
  const t = text.trim();
  if (t.length <= maxChars) return t;
  const want = new Set(keys);
  const paras = t
    .split(/\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const scored = paras.map((p, i) => {
    let s = 0;
    for (const tok of tokenize(p)) if (tok && want.has(canon(tok.key))) s++;
    return { i, p, s };
  });
  // первый абзац — контекст (о чём запись), дальше — по числу слов вопроса
  const order = [scored[0], ...scored.slice(1).sort((a, b) => b.s - a.s || a.i - b.i)];
  const picked = new Set<number>();
  let len = 0;
  for (const x of order) {
    if (x.i !== 0 && x.s === 0 && picked.size > 0) break;
    const room = maxChars - len;
    if (room <= 40) break;
    picked.add(x.i);
    len += Math.min(x.p.length, room) + 2;
  }
  const out: string[] = [];
  let prev = -1;
  let used = 0;
  for (const x of scored) {
    if (!picked.has(x.i)) continue;
    if (prev >= 0 && x.i !== prev + 1) out.push('…');
    const room = maxChars - used;
    const s = x.p.length > room ? x.p.slice(0, Math.max(0, room - 1)) + '…' : x.p;
    out.push(s);
    used += s.length + 2;
    prev = x.i;
  }
  return out.join('\n');
}

// ---------- Дубли ----------

/** Порог «похоже на дубль»: почти тот же набор важных слов */
export const DUP_SCORE = 0.6;
/**
 * Дубль — только у заметок с содержанием и сопоставимого объёма: пустая заметка (одно название)
 * иначе «совпадает» с любой, где это название упомянуто.
 */
const DUP_MIN_WORDS = 6;
const DUP_MIN_RATIO = 0.4;
/** Скалярное произведение векторов пары */
function dotOf(a: DocVec, b: DocVec): number {
  const at = a.tid;
  const bt = b.tid;
  let i = 0;
  let j = 0;
  let dot = 0;
  while (i < at.length && j < bt.length) {
    if (at[i] < bt[j]) i++;
    else if (at[i] > bt[j]) j++;
    else dot += a.tw[i++] * b.tw[j++];
  }
  return dot;
}

/** Почти одинаковые записи (точная близость по словам, без упоминаний и решений по парам) */
export function duplicatesOf(ix: LinkIndex, id: string, min = DUP_SCORE): { id: string; score: number }[] {
  return dupScan(ix, id, min);
}

/** сколько ближайших записей проверять на дубль: у дубля почти все весомые слова общие — он всегда среди ближайших */
const DUP_CANDIDATES = 40;

function dupScan(ix: LinkIndex, id: string, min: number, skip?: (bid: string) => boolean): { id: string; score: number }[] {
  const a = ix.docs.get(id);
  if (!a) return [];
  const na = a.words;
  if (na < DUP_MIN_WORDS) return [];
  const out: { id: string; score: number }[] = [];
  for (const bid of candidatesOf(ix, a, DUP_CANDIDATES)) {
    if (skip?.(bid)) continue;
    const b = ix.docs.get(bid);
    if (!b) continue;
    const nb = b.words;
    if (nb < DUP_MIN_WORDS || Math.min(na, nb) / Math.max(na, nb) < DUP_MIN_RATIO) continue;
    const d = dotOf(a, b);
    if (d >= min) out.push({ id: bid, score: Math.min(1, d) });
  }
  return out.sort((x, y) => y.score - x.score || (x.id < y.id ? -1 : 1));
}

/** Все пары дублей среди ids (каждая пара — один раз) */
export function findDuplicates(ix: LinkIndex, ids: Iterable<string>, min = DUP_SCORE): { a: string; b: string; score: number }[] {
  const allow = new Set(ids);
  const seen = new Map<string, { a: string; b: string; score: number }>();
  for (const id of allow)
    for (const d of dupScan(ix, id, min, (bid) => !allow.has(bid))) {
      const [a, b] = id < d.id ? [id, d.id] : [d.id, id];
      if (!seen.has(a + '|' + b)) seen.set(a + '|' + b, { a, b, score: d.score });
    }
  return [...seen.values()].sort((x, y) => y.score - x.score || (x.a < y.a ? -1 : x.a > y.a ? 1 : x.b < y.b ? -1 : 1));
}

// ---------- Словарь (для поиска синонимов) ----------

/** Главные слова всех записей: сумма весов по записям, с самой частой формой написания */
export function vocabulary(ix: LinkIndex, max = 300): { key: string; form: string; weight: number }[] {
  const weight = new Map<string, number>();
  const best = new Map<string, { w: number; form: string }>();
  for (const d of ix.docs.values())
    for (const [k, w] of d.w) {
      if (k.includes(BIGRAM_SEP)) continue;
      weight.set(k, (weight.get(k) ?? 0) + w);
      const b = best.get(k);
      if (!b || w > b.w) best.set(k, { w, form: displayForm(d, k) });
    }
  return [...weight.entries()]
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .slice(0, max)
    .map(([key, w]) => ({ key, form: best.get(key)!.form, weight: w }));
}
