/**
 * Слова быстрого ввода для языков из i18n/more.ts: сегодня, завтра, послезавтра, каждый день, каждую неделю, дни недели, время и длительность.
 * Действуют только при интерфейсе на этом языке: короткие слова разных языков похожи («mar», «mai», «sat»).
 * Строки — куски регулярных выражений без учёта регистра.
 */
import type { MoreCode } from '../i18n/more';

export interface Words {
  today: string;
  tomorrow: string;
  after: string;
  daily: string;
  weekly: string;
  /** дни недели с воскресенья (как Date.getDay) */
  wd: readonly string[];
  /** «каждый <день недели>»: {wd} — день */
  every: string;
  /** дата днём недели: «am Montag» */
  on: string;
  /**
   * Время; группы по именам: h — час, m — минуты, half — «половина», pm — вторая половина дня, am — первая.
   * Голый час («um 9») действует, только если дальше ничего нет или в тексте уже есть день
   */
  time: readonly string[];
  /** длительность: {n} — число */
  hours: string;
  minutes: string;
  /** письмо без пробелов: границы слов не проверяются */
  solid?: boolean;
}

const HM = '(?<h>\\d{1,2})[:.](?<m>\\d{2})';

export const WORDS: Record<MoreCode, Words> = {
  de: {
    today: 'heute', tomorrow: '(?<!(?:am|guten|jeden|heute|diesen)\\s)morgen', after: '[üu]bermorgen',
    daily: 'jeden\\s+tag|t[äa]glich', weekly: 'jede\\s+woche|w[öo]chentlich',
    wd: ['sonntag', 'montag', 'dienstag', 'mittwoch', 'donnerstag', 'freitag', 'samstag|sonnabend'],
    every: 'jeden\\s+{wd}', on: '(?:(?:am|bis|n[äa]chsten)\\s+)?{wd}',
    time: ['(?:(?:um|ab|gegen)\\s+)?(?<h>\\d{1,2})(?:[:.](?<m>\\d{2}))?\\s*uhr(?:\\s*(?<m2>\\d{2})(?!\\d))?', `(?:(?:um|ab|gegen)\\s+)?${HM.replace('[:.]', ':')}`, 'um\\s+(?<h>\\d{1,2})'],
    hours: '(?:f[üu]r\\s+)?{n}\\s*(?:stunden?|std\\.?)', minutes: '(?:f[üu]r\\s+)?{n}\\s*(?:minuten?|min\\.?)',
  },
  fr: {
    today: "aujourd['’]hui", tomorrow: 'demain', after: 'apr[èe]s[- ]demain',
    daily: 'chaque\\s+jour|tous\\s+les\\s+jours', weekly: 'chaque\\s+semaine|toutes\\s+les\\s+semaines',
    wd: ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'],
    every: '(?:chaque|tous\\s+les)\\s+{wd}s?', on: '(?:(?:le|avant|pour)\\s+)?{wd}(?:\\s+prochain)?',
    time: ['(?:(?:[àa]|vers|d[èe]s)\\s+)?(?<h>\\d{1,2})\\s*(?:h|heures?)\\s*(?<m>\\d{2})?', `(?:(?:[àa]|vers|d[èe]s)\\s+)?${HM.replace('[:.]', ':')}`],
    hours: '(?:pendant|pour|durant)\\s+{n}\\s*(?:heures?|h)', minutes: '(?:pendant|pour|durant)\\s+{n}\\s*(?:minutes?|min)',
  },
  pt: {
    today: 'hoje', tomorrow: 'amanh[ãa]', after: 'depois\\s+de\\s+amanh[ãa]',
    daily: 'todo\\s+dia|todos\\s+os\\s+dias|diariamente', weekly: 'toda\\s+semana|todas\\s+as\\s+semanas|semanalmente',
    wd: ['domingo', 'segunda(?:-feira)?', 'ter[çc]a(?:-feira)?', 'quarta(?:-feira)?', 'quinta(?:-feira)?', 'sexta(?:-feira)?', 's[áa]bado'],
    every: '(?:toda|todo|todas\\s+as|todos\\s+os)\\s+{wd}s?', on: '(?:(?:na|no|at[ée]|pr[óo]xim[ao])\\s+{wd}|(?=\\S+-feira|s[áa]b|dom){wd})',
    time: ['(?:(?:[àa]s?|[àa]s\\s+ate)\\s+)?(?<h>\\d{1,2})\\s*(?:h|horas?)\\s*(?<m>\\d{2})?', `(?:[àa]s?\\s+)?${HM.replace('[:.]', ':')}`, '[àa]s\\s+(?<h>\\d{1,2})'],
    hours: '(?:por|durante)\\s+{n}\\s*(?:horas?|h)', minutes: '(?:por|durante)\\s+{n}\\s*(?:minutos?|min)',
  },
  it: {
    today: 'oggi', tomorrow: 'domani', after: 'dopodomani',
    daily: 'ogni\\s+giorno|tutti\\s+i\\s+giorni', weekly: 'ogni\\s+settimana|tutte\\s+le\\s+settimane',
    wd: ['domenica', 'luned[ìi]', 'marted[ìi]', 'mercoled[ìi]', 'gioved[ìi]', 'venerd[ìi]', 'sabato'],
    every: '(?:ogni|tutti\\s+i)\\s+{wd}', on: '(?:(?:per|entro|prossimo)\\s+)?{wd}(?:\\s+prossimo)?',
    time: [`(?:(?:alle|per\\s+le|dalle)\\s+)?${HM.replace('[:.]', ':')}`, `(?:alle|dalle)\\s+${HM}`, '(?:alle|dalle)\\s+(?<h>\\d{1,2})'],
    hours: '(?:per|di)\\s+{n}\\s*(?:ore|ora|h)', minutes: '(?:per|di)\\s+{n}\\s*(?:minuti|minuto|min)',
  },
  tr: {
    today: 'bug[üu]n', tomorrow: 'yar[ıi]n', after: '[öo]b[üu]r\\s+g[üu]n',
    daily: 'her\\s+g[üu]n', weekly: 'her\\s+hafta',
    wd: ['pazar(?!tesi)', 'pazartesi', 'sal[ıi]', '[çc]ar[şs]amba', 'per[şs]embe', 'cuma(?!rtesi)', 'cumartesi'],
    every: 'her\\s+{wd}', on: '(?:gelecek\\s+)?{wd}(?:\\s+g[üu]n[üu])?',
    time: [`(?:saat\\s+)?${HM.replace('[:.]', ':')}(?:['’]?[dt][ea])?`, `saat\\s+${HM}(?:['’]?[dt][ea])?`, "saat\\s+(?<h>\\d{1,2})(?:['’]?[dt][ea])?"],
    hours: '{n}\\s*saat(?:li[ğg]ine)?', minutes: '{n}\\s*(?:dakika(?:l[ıi][ğg][ıi]na)?|dk)',
  },
  pl: {
    today: 'dzisiaj|dzi[śs]', tomorrow: '(?:na\\s+)?jutro', after: 'pojutrze',
    daily: 'codziennie|ka[żz]dego\\s+dnia', weekly: 'co\\s+tydzie[ńn]',
    wd: ['niedziel[aęe]', 'poniedzia[łl]ek', 'wtorek', '[śs]rod[aęe]', 'czwartek', 'pi[ąa]tek', 'sobot[aęe]'],
    every: '(?:w\\s+)?(?:ka[żz]d[yąae]|co)\\s+{wd}', on: '(?:w|we|na)\\s+{wd}',
    time: [`(?:(?:o|od|na)\\s+(?:godz(?:inie|\\.)?\\s+)?)?${HM.replace('[:.]', ':')}`, '(?:o|od)\\s+(?:godz(?:inie|\\.)?\\s+)?(?<h>\\d{1,2})'],
    hours: '(?:przez|na)\\s+{n}\\s*(?:godzin[ęya]?|godz\\.?|h)', minutes: '(?:przez|na)\\s+{n}\\s*(?:minut[ęya]?|min\\.?)',
  },
  uk: {
    today: 'сьогодні', tomorrow: '(?:на\\s+)?завтра', after: 'післязавтра|позавтра',
    daily: 'щодня|щоденно|кожного\\s+дня|кожен\\s+день', weekly: 'щотижня|кожного\\s+тижня',
    wd: ['неділ[яюі]', 'понеділ(?:ок|ка)', 'вівтор(?:ок|ка)', 'серед[ауи]', 'четвер(?:га)?', "п['’ʼ]ятниц[яюі]", 'субот[ауи]'],
    every: '(?:кожен|кожного|кожну|кожної|кожне|що)\\s*{wd}', on: '(?:у|в|на|до)\\s+{wd}',
    time: [`(?:(?:о|об|на)\\s+)?${HM.replace('[:.]', ':')}`, '(?:о|об)\\s+(?<h>\\d{1,2})(?:\\s*(?:годині|год\\.?))?'],
    hours: '(?:на|протягом)\\s+{n}\\s*(?:годин[уи]?|год\\.?)', minutes: '(?:на|протягом)\\s+{n}\\s*(?:хвилин[уи]?|хв\\.?)',
  },
  nl: {
    today: 'vandaag', tomorrow: '(?<!(?:goede|de|elke|vroeg\\s+in\\s+de)\\s)morgen', after: 'overmorgen',
    daily: '(?:elke|iedere)\\s+dag|dagelijks', weekly: '(?:elke|iedere)\\s+week|wekelijks',
    wd: ['zondag', 'maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag'],
    every: '(?:elke|iedere)\\s+{wd}', on: '(?:(?:op|voor|volgende|aanstaande)\\s+)?{wd}',
    time: ['(?:(?:om|vanaf)\\s+)?(?<h>\\d{1,2})(?:[:.](?<m>\\d{2}))?\\s*uur', `(?:(?:om|vanaf)\\s+)?${HM.replace('[:.]', ':')}`, 'om\\s+(?<h>\\d{1,2})'],
    hours: '(?:voor|gedurende)\\s+{n}\\s*(?:uur|uren)', minutes: '(?:voor|gedurende)\\s+{n}\\s*(?:minuten|minuut|min)',
  },
  id: {
    today: 'hari\\s+ini', tomorrow: 'besok', after: 'lusa',
    daily: '(?:se)?tiap\\s+hari(?!\\s+(?:senin|selasa|rabu|kamis|jum[a\']?at|sabtu|minggu))', weekly: '(?:se)?tiap\\s+minggu',
    wd: ['hari\\s+minggu', 'senin', 'selasa', 'rabu', 'kamis', "jum['a]?at", 'sabtu'],
    every: '(?:se)?tiap\\s+(?:hari\\s+(?!minggu))?{wd}', on: '(?:(?:pada\\s+)?hari\\s+(?!minggu))?{wd}(?:\\s+depan)?',
    time: [`(?:(?:jam|pukul)\\s+)?${HM.replace('[:.]', ':')}`, `(?:jam|pukul)\\s+${HM}`, '(?:jam|pukul)\\s+(?<h>\\d{1,2})'],
    hours: '(?:selama\\s+){n}\\s*jam', minutes: '(?:selama\\s+){n}\\s*(?:menit|mnt)',
  },
  vi: {
    today: 'hôm\\s+nay', tomorrow: 'ngày\\s+mai', after: 'ngày\\s+(?:kia|mốt)',
    daily: '(?:hàng|hằng|mỗi)\\s+ngày', weekly: '(?:hàng|hằng|mỗi)\\s+tuần',
    wd: ['chủ\\s+nhật', 'thứ\\s+(?:hai|2)', 'thứ\\s+(?:ba|3)', 'thứ\\s+(?:tư|4)', 'thứ\\s+(?:năm|5)', 'thứ\\s+(?:sáu|6)', 'thứ\\s+(?:bảy|bẩy|7)'],
    every: '(?:hàng|hằng|mỗi)\\s+{wd}(?:\\s+hàng\\s+tuần)?', on: '(?:vào\\s+)?{wd}(?:\\s+tới)?',
    time: ['(?:(?:vào\\s+)?lúc\\s+)?(?<h>\\d{1,2})\\s*(?:h|giờ)\\s*(?<m>\\d{2})?', `(?:(?:vào\\s+)?lúc\\s+)?${HM.replace('[:.]', ':')}`],
    hours: '(?:trong|khoảng)\\s+{n}\\s*(?:giờ|tiếng)', minutes: '(?:trong|khoảng)\\s+{n}\\s*phút',
  },
  hi: {
    today: 'आज', tomorrow: 'कल', after: 'परसों',
    daily: 'हर\\s+दिन|रोज़|रोज़|रोज|प्रतिदिन', weekly: 'हर\\s+(?:हफ़्ते|हफ़्ते|हफ्ते|सप्ताह)',
    wd: ['रविवार|इतवार', 'सोमवार', 'मंगलवार', 'बुधवार', 'गुरुवार|गुरूवार|बृहस्पतिवार', 'शुक्रवार', 'शनिवार'],
    every: 'हर\\s+{wd}(?:\\s+को)?', on: '(?:अगले\\s+)?{wd}(?:\\s+(?:को|तक))?',
    time: ['(?<h>\\d{1,2})(?::(?<m>\\d{2}))?\\s*बजे', HM.replace('[:.]', ':')],
    hours: '{n}\\s*(?:घंटे|घंटा|घण्टे)(?:\\s+(?:के\\s+लिए|तक))?', minutes: '{n}\\s*(?:मिनट)(?:\\s+(?:के\\s+लिए|तक))?',
  },
  ar: {
    today: 'اليوم', tomorrow: 'غد[اًا]*|غدًا|بكرة', after: 'بعد\\s+غد[اًا]*',
    daily: 'كل\\s+يوم(?!\\s+(?:ال|أ))|يومي[ًا]*', weekly: 'كل\\s+أسبوع|أسبوعي[ًا]*',
    wd: ['الأحد|الاحد', 'الاثنين|الإثنين', 'الثلاثاء', 'الأربعاء|الاربعاء', 'الخميس', 'الجمعة', 'السبت'],
    every: 'كل\\s+(?:يوم\\s+)?{wd}|كل\\s+(?:يوم\\s+)?(?:أحد|اثنين|ثلاثاء|أربعاء|خميس|جمعة|سبت)', on: '(?:يوم\\s+)?{wd}(?:\\s+القادم)?',
    time: ['(?:في\\s+)?(?:الساعة|عند)\\s+(?<h>\\d{1,2})(?::(?<m>\\d{2}))?(?:\\s*(?:(?<pm>مساءً|مساء|م)|(?<am>صباحًا|صباحا|ص)))?', HM.replace('[:.]', ':')],
    hours: 'لمدة\\s+{n}\\s*(?:ساعات|ساعة)', minutes: 'لمدة\\s+{n}\\s*(?:دقائق|دقيقة)',
  },
  zh: {
    today: '今天|今日', tomorrow: '明天|明日', after: '后天|後天',
    daily: '每天|每日', weekly: '(?:每周|每週|每星期|每个星期)(?![一二三四五六日天])',
    wd: ['日|天', '一', '二', '三', '四', '五', '六'],
    every: '(?:每个?周|每個?週|每个?星期|每個?星期)(?:{wd})', on: '(?:下个?|本|这|這)?(?:周|週|星期|礼拜|禮拜)(?:{wd})',
    time: ['(?:在)?(?:(?<am>上午|早上|早晨|凌晨)|(?<pm>下午|晚上|傍晚))?\\s*(?<h>\\d{1,2})\\s*[点點时時](?:(?<half>半)|(?<m>\\d{1,2})分?|整)?', `(?:在)?(?:(?<am>上午|早上|早晨|凌晨)|(?<pm>下午|晚上|傍晚))?\\s*${HM.replace('[:.]', '[:：]')}`],
    hours: '{n}\\s*(?:个|個)?(?:小时|小時|钟头)', minutes: '{n}\\s*分[钟鐘]', solid: true,
  },
  ja: {
    today: '今日|きょう', tomorrow: '明日|あした|あす', after: '明後日|あさって',
    daily: '毎日', weekly: '毎週(?![月火水木金土日])',
    wd: ['日', '月', '火', '水', '木', '金', '土'],
    every: '毎週(?:{wd})(?:曜日?)?', on: '(?:来週の?|次の)?(?:{wd})曜日?(?:に|までに)?',
    time: ['(?:(?<am>午前|朝)|(?<pm>午後|夜|夕方))?の?\\s*(?<h>\\d{1,2})時(?:(?<half>半)|(?<m>\\d{1,2})分)?(?:に|から)?', `(?:(?<am>午前|朝)|(?<pm>午後|夜|夕方))?\\s*${HM.replace('[:.]', '[:：]')}(?:に|から)?`],
    hours: '{n}\\s*時間', minutes: '{n}\\s*分間?', solid: true,
  },
  ko: {
    today: '오늘', tomorrow: '내일', after: '모레',
    daily: '매일', weekly: '매주(?!\\s*[월화수목금토일]요일)',
    wd: ['일', '월', '화', '수', '목', '금', '토'],
    every: '매주\\s*(?:{wd})요일(?:에|마다)?|(?:{wd})요일마다', on: '(?:다음\\s*주\\s*)?(?:{wd})요일(?:에|까지)?',
    time: ['(?:(?<am>오전|아침|새벽)|(?<pm>오후|저녁|밤))?\\s*(?<h>\\d{1,2})\\s*시(?:\\s*(?<half>반)|\\s*(?<m>\\d{1,2})\\s*분)?(?:에|부터)?(?!간)', `(?:(?<am>오전|아침|새벽)|(?<pm>오후|저녁|밤))?\\s*${HM.replace('[:.]', ':')}(?:에|부터)?`],
    hours: '{n}\\s*시간(?:\\s*동안)?', minutes: '{n}\\s*분(?:\\s*동안|간)', solid: true,
  },
  th: {
    today: 'วันนี้', tomorrow: 'พรุ่งนี้', after: 'มะรืน(?:นี้)?',
    daily: 'ทุกวัน(?!จันทร์|อังคาร|พุธ|พฤหัส|ศุกร์|เสาร์|อาทิตย์)|ทุกๆ\\s*วัน', weekly: 'ทุกสัปดาห์|ทุกอาทิตย์',
    wd: ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัส(?:บดี)?', 'ศุกร์', 'เสาร์'],
    every: 'ทุกวัน{wd}', on: 'วัน{wd}(?:หน้า|นี้)?',
    time: [`(?:ตอน|เวลา)?\\s*${HM}(?:\\s*น\\.)?`, '(?:ตอน|เวลา)\\s*(?<h>\\d{1,2})\\s*(?:นาฬิกา|น\\.)'],
    hours: '(?:เป็นเวลา\\s*)?{n}\\s*ชั่วโมง', minutes: '(?:เป็นเวลา\\s*)?{n}\\s*นาที', solid: true,
  },
};

export interface MoreRules {
  today: RegExp;
  tomorrow: RegExp;
  after: RegExp;
  daily: RegExp;
  weekly: RegExp;
  every: RegExp;
  on: RegExp;
  time: RegExp[];
  hours: RegExp;
  minutes: RegExp;
  /** номер дня недели в найденном тексте */
  wdIn: (text: string) => number;
}

const cache = new Map<MoreCode, MoreRules>();
export function moreRules(code: MoreCode): MoreRules {
  let r = cache.get(code);
  if (r) return r;
  const w = WORDS[code];
  const re = (src: string) => new RegExp(w.solid ? `(?:${src})` : `(?<=^|[\\s,.;:()،])(?:${src})(?=$|[\\s,.;:!?()،؟])`, 'i');
  const any = `(?:${w.wd.join('|')})`;
  const num = '(?<n>\\d+(?:[.,]\\d+)?)';
  // арабское «كل خميس»: день без артикля
  const bare = code === 'ar' ? w.wd.map((d) => `${d}|${d.replace(/ال/g, '')}`) : w.wd;
  // «金曜日», «금요일»: 日 и 일 внутри слова «день недели» — не воскресенье
  const days = bare.map((d) => new RegExp(w.solid && code !== 'th' ? `(?<![曜요])(?:${d})(?=$|曜|요일|に|まで|\\s)` : `(?:${d})`, 'i'));
  r = {
    today: re(w.today), tomorrow: re(w.tomorrow), after: re(w.after), daily: re(w.daily), weekly: re(w.weekly),
    every: re(w.every.replace(/\{wd\}/g, any)), on: re(w.on.replace(/\{wd\}/g, any)),
    time: w.time.map(re), hours: re(w.hours.replace('{n}', num)), minutes: re(w.minutes.replace('{n}', num)),
    wdIn: (text) => days.findIndex((d) => d.test(text)),
  };
  cache.set(code, r);
  return r;
}
