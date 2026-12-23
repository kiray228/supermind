/**
 * Слова быстрого ввода для языков из i18n/more.ts: сегодня, завтра, послезавтра, каждый день, каждую неделю, дни недели, время и длительность.
 * Действуют только при интерфейсе на этом языке: короткие слова разных языков похожи («mar», «mai», «sat»).
 * Строки — куски регулярных выражений без учёта регистра.
 */
import { MORE, type MoreCode } from '../i18n/more';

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
  /** длительность: {n} — число или «один» (one) */
  hours: string;
  minutes: string;
  one?: string;
  /** полчаса; группы plus — «час с половиной» */
  half?: string;
  /** «с 14 до 16»: группы h, m — начало, eh, em — конец, pm — вторая половина дня (у обоих) */
  range?: string;
  /** «через 3 дня», «через 2 недели» */
  inDays: string;
  inWeeks: string;
  monthly: string;
  yearly: string;
  /** «каждое 5 число»: {d} — день */
  monthDay: string;
  /** по будням (понедельник — пятница) */
  workdays?: string;
  /** «и» между днями недели: «каждый вторник и четверг» */
  and?: string;
  /** слова перед датой: «am 25. Dezember», «le 25 décembre» */
  pre?: string;
  /** слово «следующая неделя» перед днём недели: «下周三» — среда следующей недели, а не ближайшая */
  nextWeek?: string;
  /** «7 Uhr abends», «alle 7 di sera»: слова после времени */
  am?: string;
  pm?: string;
  /** письмо без пробелов: границы слов не проверяются */
  solid?: boolean;
}

const HM = '(?<h>\\d{1,2})[:.](?<m>\\d{2})';
/** начало и конец интервала: «14», «14:30» */
const A = '(?<h>\\d{1,2})(?:[:.](?<m>\\d{2}))?';
const Z = '(?<eh>\\d{1,2})(?:[:.](?<em>\\d{2}))?';
/** он же с буквой часа: «14h30», «14 giờ» */
const withH = (h: string) => ['(?<h>\\d{1,2})\\s*(?:' + h + ')?\\s*(?<m>\\d{2})?', '(?<eh>\\d{1,2})\\s*(?:' + h + ')\\s*(?<em>\\d{2})?'];

export const WORDS: Record<MoreCode, Words> = {
  de: {
    today: 'heute', tomorrow: '(?<!(?:am|guten|jeden|heute|diesen)\\s)morgen', after: '[üu]bermorgen',
    daily: 'jeden\\s+tag|t[äa]glich', weekly: 'jede\\s+woche|w[öo]chentlich',
    wd: ['sonntag', 'montag', 'dienstag', 'mittwoch', 'donnerstag', 'freitag', 'samstag|sonnabend'],
    every: 'jeden\\s+{wd}|{wd}s', on: '(?:(?:am|bis|n[äa]chsten)\\s+)?{wd}',
    time: ['(?:(?:um|ab|gegen)\\s+)?(?<h>\\d{1,2})(?:[:.](?<m>\\d{2}))?\\s*uhr(?:\\s*(?<m2>\\d{2})(?!\\d))?', `(?:(?:um|ab|gegen)\\s+)?${HM.replace('[:.]', ':')}`, 'um\\s+(?<h>\\d{1,2})', '(?:um\\s+)?halb\\s+(?<hb>\\d{1,2})'],
    hours: '(?:f[üu]r\\s+)?{n}\\s*(?:stunden?|std\\.?)', minutes: '(?:f[üu]r\\s+)?{n}\\s*(?:minuten?|min\\.?)',
    one: 'eine?', half: '(?:f[üu]r\\s+)?eine\\s+halbe\\s+stunde', range: `von\\s+${A}(?:\\s*uhr)?\\s+bis\\s+${Z}(?:\\s*uhr)?|(?<h2>\\d{1,2})\\s*(?:uhr\\s+)?bis\\s+(?<eh2>\\d{1,2})\\s*uhr`,
    inDays: 'in\\s+{n}\\s+tag(?:en)?', inWeeks: 'in\\s+(?:einer|{n})\\s+wochen?', monthly: 'jeden\\s+monat|monatlich',
    yearly: 'jedes\\s+jahr|j[äa]hrlich', monthDay: '(?:am\\s+)?{d}\\.\\s+jede[ns]\\s+monats?', workdays: 'werktags|an\\s+werktagen|jeden\\s+werktag', and: 'und', pre: 'am|bis(?:\\s+zum)?|zum',
    am: 'morgens|vormittags|fr[üu]h', pm: 'abends|nachmittags',
  },
  fr: {
    today: "aujourd['’]hui", tomorrow: 'demain', after: 'apr[èe]s[- ]demain',
    daily: 'chaque\\s+jour|tous\\s+les\\s+jours', weekly: 'chaque\\s+semaine|toutes\\s+les\\s+semaines',
    wd: ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'],
    every: '(?:chaque|tous\\s+les)\\s+{wd}s?', on: '(?:(?:le|avant|pour)\\s+)?{wd}(?:\\s+prochain)?',
    time: ['(?:(?:[àa]|vers|d[èe]s)\\s+)?(?<h>\\d{1,2})\\s*(?:h|heures?)\\s*(?<m>\\d{2})?', `(?:(?:[àa]|vers|d[èe]s)\\s+)?${HM.replace('[:.]', ':')}`],
    hours: '(?:pendant|pour|durant)\\s+{n}\\s*(?:heures?|h)', minutes: '(?:pendant|pour|durant)\\s+{n}\\s*(?:minutes?|min)',
    one: 'une', half: '(?:pendant|pour|durant)\\s+une\\s+demi[- ]heure', range: `de\\s+${withH('h|heures?').join('\\s+[àa]\\s+')}|de\\s+(?<h2>\\d{1,2}):(?<m2>\\d{2})\\s+[àa]\\s+(?<eh2>\\d{1,2}):(?<em2>\\d{2})`,
    inDays: 'dans\\s+{n}\\s+jours?', inWeeks: 'dans\\s+{n}\\s+semaines?', monthly: 'chaque\\s+mois|tous\\s+les\\s+mois',
    yearly: 'chaque\\s+ann[ée]e|tous\\s+les\\s+ans', monthDay: '(?:tous\\s+les|le)\\s+{d}\\s+(?:du|de\\s+chaque)\\s+mois', workdays: 'du\\s+lundi\\s+au\\s+vendredi|en\\s+semaine', and: 'et', pre: 'le|avant\\s+le|pour\\s+le',
    am: 'du\\s+matin', pm: 'du\\s+soir|de\\s+l[\'’]apr[èe]s-midi',
  },
  pt: {
    today: 'hoje', tomorrow: 'amanh[ãa]', after: 'depois\\s+de\\s+amanh[ãa]',
    daily: 'todo\\s+dia|todos\\s+os\\s+dias|diariamente', weekly: 'toda\\s+semana|todas\\s+as\\s+semanas|semanalmente',
    wd: ['domingo', 'segunda(?:-feira)?', 'ter[çc]a(?:-feira)?', 'quarta(?:-feira)?', 'quinta(?:-feira)?', 'sexta(?:-feira)?', 's[áa]bado'],
    every: '(?:toda|todo|todas\\s+as|todos\\s+os)\\s+{wd}s?', on: '(?:(?:na|no|at[ée]|pr[óo]xim[ao])\\s+{wd}|(?=\\S+-feira|s[áa]b|dom){wd}|{wd}(?=\\s*$|\\s+[àa]s\\s+\\d|\\s+\\d{1,2}\\s*[h:]))',
    time: ['(?:(?:[àa]s?|[àa]s\\s+ate)\\s+)?(?<h>\\d{1,2})\\s*(?:h|horas?)\\s*(?<m>\\d{2})?', `(?:[àa]s?\\s+)?${HM.replace('[:.]', ':')}`, '[àa]s\\s+(?<h>\\d{1,2})'],
    hours: '(?:por|durante)\\s+{n}\\s*(?:horas?|h)', minutes: '(?:por|durante)\\s+{n}\\s*(?:minutos?|min)',
    one: 'uma', half: '(?:por|durante)\\s+meia\\s+hora', range: `d[ae]s?\\s+${A}\\s*h?\\s+(?:[àa]s?|at[ée](?:\\s+[àa]s)?)\\s+${Z}\\s*(?:h|horas)?`,
    inDays: '(?:em|daqui\\s+a)\\s+{n}\\s+dias?', inWeeks: '(?:em|daqui\\s+a)\\s+{n}\\s+semanas?', monthly: 'todo\\s+m[êe]s|todos\\s+os\\s+meses|mensalmente',
    yearly: 'todo\\s+ano|todos\\s+os\\s+anos|anualmente', monthDay: 'todo\\s+dia\\s+{d}(?!\\s*[:h])', workdays: 'de\\s+segunda\\s+a\\s+sexta|(?:em|nos)\\s+dias\\s+[úu]teis', and: 'e', pre: '(?:at[ée]\\s+)?(?:no\\s+)?(?:o\\s+)?dia|em',
    am: 'da\\s+manh[ãa]', pm: 'da\\s+(?:tarde|noite)',
  },
  it: {
    today: 'oggi', tomorrow: 'domani', after: 'dopodomani',
    daily: 'ogni\\s+giorno|tutti\\s+i\\s+giorni', weekly: 'ogni\\s+settimana|tutte\\s+le\\s+settimane',
    wd: ['domenica', 'luned[ìi]', 'marted[ìi]', 'mercoled[ìi]', 'gioved[ìi]', 'venerd[ìi]', 'sabato'],
    every: '(?:ogni|tutti\\s+i)\\s+{wd}', on: '(?:(?:per|entro|prossimo)\\s+)?{wd}(?:\\s+prossimo)?',
    time: [`(?:(?:alle|per\\s+le|dalle)\\s+)?${HM.replace('[:.]', ':')}`, `(?:alle|dalle)\\s+${HM}`, '(?:alle|dalle)\\s+(?<h>\\d{1,2})'],
    hours: '(?:per|di)\\s+{n}\\s*(?:ore|ora|h)', minutes: '(?:per|di)\\s+{n}\\s*(?:minuti|minuto|min)',
    one: "un['’]?", half: "(?:per\\s+)?mezz['’]\\s?ora", range: `dalle\\s+${A}\\s+alle\\s+${Z}`,
    inDays: '(?:tra|fra)\\s+{n}\\s+giorn[oi]', inWeeks: '(?:tra|fra)\\s+{n}\\s+settiman[ae]', monthly: 'ogni\\s+mese|tutti\\s+i\\s+mesi',
    yearly: 'ogni\\s+anno|tutti\\s+gli\\s+anni', monthDay: '(?:ogni|il)\\s+{d}\\s+(?:del|di\\s+ogni)\\s+mese', workdays: 'dal\\s+luned[ìi]\\s+al\\s+venerd[ìi]|nei\\s+giorni\\s+feriali', and: 'e', pre: 'il|entro\\s+il|per\\s+il',
    am: 'di\\s+mattina', pm: 'di\\s+sera|del\\s+pomeriggio',
  },
  tr: {
    today: 'bug[üu]n', tomorrow: 'yar[ıi]n', after: '[öo]b[üu]r\\s+g[üu]n',
    daily: 'her\\s+g[üu]n', weekly: 'her\\s+hafta',
    wd: ['pazar(?!tesi)', 'pazartesi', 'sal[ıi]', '[çc]ar[şs]amba', 'per[şs]embe', 'cuma(?!rtesi)', 'cumartesi'],
    every: 'her\\s+{wd}', on: '(?:(?:gelecek|haftaya)\\s+)?{wd}(?:\\s+g[üu]n[üu])?',
    time: [`(?:(?:(?<am>sabah)|(?<pm>[öo][ğg]leden\\s+sonra|ak[şs]am|gece))\\s+)?(?:saat\\s+)?${HM.replace('[:.]', ':')}(?:['’]?[dt][ea])?`, `saat\\s+${HM}(?:['’]?[dt][ea])?`, "(?:(?:(?<am>sabah)|(?<pm>[öo][ğg]leden\\s+sonra|ak[şs]am))\\s+saat|(?<am2>sabah)|(?<pm2>ak[şs]am)|saat)\\s+(?<h>\\d{1,2})(?:['’]?[dt][ea])?"],
    hours: '{n}\\s*saat(?:li[ğg]ine)?', minutes: '{n}\\s*(?:dakika(?:l[ıi][ğg][ıi]na)?|dk)',
    one: 'bir', nextWeek: 'haftaya\\s', half: 'yar[ıi]m\\s+saat',
    inDays: '{n}\\s+g[üu]n\\s+sonra', inWeeks: '{n}\\s+hafta\\s+sonra', monthly: 'her\\s+ay',
    yearly: 'her\\s+(?:y[ıi]l|sene)', monthDay: "her\\s+ay[ıi]n\\s+{d}['’]?\\p{L}*", workdays: 'hafta\\s+i[çc]i(?:\\s+her\\s+g[üu]n)?', and: 've',
  },
  pl: {
    today: 'dzisiaj|dzi[śs]', tomorrow: '(?:na\\s+)?jutro', after: 'pojutrze',
    daily: 'codziennie|ka[żz]dego\\s+dnia', weekly: 'co\\s+tydzie[ńn]',
    wd: ['niedziel[aęe]', 'poniedzia[łl](?:ek|ki)', 'wtor(?:ek|ki)', '[śs]rod[aęey]', 'czwart(?:ek|ki)', 'pi[ąa]t(?:ek|ki)', 'sobot[aęey]'],
    every: '(?:w\\s+)?(?:ka[żz]d[yąae]|co)\\s+{wd}|we?\\s+(?:niedziele|poniedzia[łl]ki|wtorki|[śs]rody|czwartki|pi[ąa]tki|soboty)', on: '(?:w|we|na)\\s+{wd}',
    time: [`(?:(?:o|od|na)\\s+(?:godz(?:inie|\\.)?\\s+)?)?${HM.replace('[:.]', ':')}`, '(?:o|od)\\s+(?:godz(?:inie|\\.)?\\s+)?(?<h>\\d{1,2})'],
    hours: '(?:przez|na)\\s+(?:{n}\\s*(?:godzin[ęya]?|godz\\.?|h)|godzin[ęe])', minutes: '(?:przez|na)\\s+{n}\\s*(?:minut[ęya]?|min\\.?)',
    half: '(?:przez|na)\\s+p[óo][łl]\\s+godziny', range: `od\\s+(?:godz\\.?\\s+)?${A}\\s+do\\s+${Z}`,
    inDays: 'za\\s+{n}\\s+(?:dni|dzie[ńn])', inWeeks: 'za\\s+(?:{n}\\s+tygodni[ea]?|tydzie[ńn])', monthly: 'co\\s+miesi[ąa]c|ka[żz]dego\\s+miesi[ąa]ca',
    yearly: 'co\\s+roku?|ka[żz]dego\\s+roku', monthDay: 'ka[żz]dego\\s+{d}\\.?(?:\\s+dnia(?:\\s+miesi[ąa]ca)?)?', workdays: 'w\\s+dni\\s+robocze|od\\s+poniedzia[łl]ku\\s+do\\s+pi[ąa]tku', and: 'i', pre: 'do|na',
    am: 'rano', pm: 'wieczorem|po\\s+po[łl]udniu',
  },
  uk: {
    today: 'сьогодні', tomorrow: '(?:на\\s+)?завтра', after: 'післязавтра|позавтра',
    daily: 'щодня|щоденно|кожного\\s+дня|кожен\\s+день', weekly: 'щотижня|кожного\\s+тижня',
    wd: ['неділ[яюі]', 'понеділ(?:ок|ка)', 'вівтор(?:ок|ка)', 'серед[ауи]', 'четвер(?:га)?', "п['’ʼ]ятниц[яюі]", 'субот[ауи]'],
    every: '(?:кожен|кожного|кожну|кожної|кожне|що)\\s*{wd}', on: '(?:у|в|на|до)\\s+{wd}',
    time: [`(?:(?:о|об|на)\\s+)?${HM.replace('[:.]', ':')}`, '(?:о|об)\\s+(?<h>\\d{1,2})(?:\\s*(?:годині|год\\.?))?'],
    hours: '(?:на|протягом)\\s+(?:{n}\\s*(?:годин[уи]?|год\\.?)|годину)', minutes: '(?:на|протягом)\\s+{n}\\s*(?:хвилин[уи]?|хв\\.?)',
    half: '(?:на|протягом)\\s+пів\\s*години', range: `[зі]\\s+${A}\\s+до\\s+${Z}`,
    inDays: 'через\\s+{n}\\s+(?:дні|днів|день)', inWeeks: 'через\\s+(?:{n}\\s+(?:тижні|тижнів)|(?:1\\s+)?тиждень)', monthly: 'щомісяця|кожного\\s+місяця',
    yearly: 'щороку|кожного\\s+року', monthDay: '(?:щомісяця|кожного)\\s+{d}(?:-?го)?\\s+числа', workdays: 'по\\s+буднях|[ув]\\s+будні', and: 'і|й|та', pre: 'до|на',
    am: 'ранку', pm: 'вечора|дня',
  },
  nl: {
    today: 'vandaag', tomorrow: '(?<!(?:goede|de|elke|vroeg\\s+in\\s+de)\\s)morgen', after: 'overmorgen',
    daily: '(?:elke|iedere)\\s+dag|dagelijks', weekly: '(?:elke|iedere)\\s+week|wekelijks',
    wd: ['zondag', 'maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag'],
    every: '(?:elke|iedere)\\s+{wd}', on: '(?:(?:op|voor|volgende|aanstaande)\\s+)?{wd}',
    time: ['(?:(?:om|vanaf)\\s+)?(?<h>\\d{1,2})(?:[:.](?<m>\\d{2}))?\\s*uur', `(?:(?:om|vanaf)\\s+)?${HM.replace('[:.]', ':')}`, 'om\\s+(?<h>\\d{1,2})', '(?:om\\s+)?half\\s+(?<hb>\\d{1,2})'],
    hours: '(?:voor|gedurende)\\s+{n}\\s*(?:uur|uren)', minutes: '(?:voor|gedurende)\\s+{n}\\s*(?:minuten|minuut|min)',
    one: '(?:een|één)', half: '(?:voor|gedurende)\\s+een\\s+half\\s*uur', range: `van\\s+${A}(?:\\s*uur)?\\s+tot\\s+${Z}(?:\\s*uur)?`,
    inDays: 'over\\s+{n}\\s+dag(?:en)?', inWeeks: 'over\\s+{n}\\s+we(?:ek|ken)', monthly: '(?:elke|iedere)\\s+maand|maandelijks',
    yearly: '(?:elk|ieder)\\s+jaar|jaarlijks', monthDay: '(?:elke|iedere)\\s+{d}(?:e|ste|de)\\s+van\\s+de\\s+maand', workdays: 'op\\s+werkdagen|elke\\s+werkdag|doordeweeks', and: 'en', pre: 'op|voor|tot',
    am: '\'?s\\s+(?:ochtends|morgens)', pm: '\'?s\\s+(?:avonds|middags)',
  },
  id: {
    today: 'hari\\s+ini', tomorrow: 'besok', after: 'lusa',
    daily: '(?:se)?tiap\\s+hari(?!\\s+(?:senin|selasa|rabu|kamis|jum[a\']?at|sabtu|minggu))', weekly: '(?:se)?tiap\\s+minggu',
    wd: ['hari\\s+minggu', 'senin', 'selasa', 'rabu', 'kamis', "jum['a]?at", 'sabtu'],
    every: '(?:se)?tiap\\s+(?:hari\\s+(?!minggu))?{wd}', on: '(?:(?:pada\\s+)?hari\\s+(?!minggu))?{wd}(?:\\s+depan)?',
    time: [`(?:jam|pukul)\\s+${A}(?:\\s+(?:(?<am>pagi)|(?<pm>siang|sore|malam)))?`, HM.replace('[:.]', ':')],
    hours: '(?:selama\\s+){n}\\s*jam', minutes: '(?:selama\\s+){n}\\s*(?:menit|mnt)',
    one: 'satu', half: '(?:selama\\s+)?setengah\\s+jam', range: `(?:dari\\s+)?(?:jam|pukul)\\s+${A}\\s*(?:sampai|hingga|s\\.?d\\.?|-|–)\\s*(?:(?:jam|pukul)\\s+)?${Z}`,
    inDays: '{n}\\s+hari\\s+lagi', inWeeks: '{n}\\s+minggu\\s+lagi', monthly: '(?:se)?tiap\\s+bulan',
    yearly: '(?:se)?tiap\\s+tahun', monthDay: '(?:se)?tiap\\s+tanggal\\s+{d}', workdays: '(?:(?:se)?tiap\\s+)?hari\\s+kerja', and: 'dan', pre: '(?:pada\\s+)?(?:tanggal|tgl\\.?)',
  },
  vi: {
    today: 'hôm\\s+nay', tomorrow: 'ngày\\s+mai|(?<=(?:sáng|trưa|chiều|tối)\\s+)mai', after: 'ngày\\s+(?:kia|mốt)',
    daily: '(?:(?<!(?:ngân|mua|bán|giao|nhận|đặt|khách|cửa|đơn|nhà)\\s+)hàng|hằng|mỗi)\\s+ngày(?!\\s+(?:mai|kia|mốt|\\d))', weekly: '(?:hàng|hằng|mỗi)\\s+tuần',
    wd: ['chủ\\s+nhật', 'thứ\\s+(?:hai|2)', 'thứ\\s+(?:ba|3)', 'thứ\\s+(?:tư|4)', 'thứ\\s+(?:năm|5)', 'thứ\\s+(?:sáu|6)', 'thứ\\s+(?:bảy|bẩy|7)'],
    every: '(?:hàng|hằng|mỗi)\\s+{wd}(?:\\s+hàng\\s+tuần)?', on: '(?:vào\\s+)?{wd}(?:\\s+tới)?',
    time: ['(?:(?:vào\\s+)?lúc\\s+)?(?<h>\\d{1,2})\\s*(?:h|giờ|:)\\s*(?<m>\\d{2})?(?:\\s*(?:(?<am>sáng)|(?<pm>trưa|chiều|tối)))?'],
    hours: '(?:trong|khoảng)\\s+{n}\\s*(?:giờ|tiếng)', minutes: '(?:trong|khoảng)\\s+{n}\\s*phút',
    one: 'một', half: '(?:trong|khoảng)\\s+nửa\\s+(?:giờ|tiếng)', range: `(?:từ\\s+)?${withH('h|giờ|:').join('\\s*(?:đến|tới)\\s+')}`,
    inDays: '{n}\\s+ngày\\s+nữa', inWeeks: '{n}\\s+tuần\\s+nữa', monthly: '(?:hàng|hằng|mỗi)\\s+tháng',
    yearly: '(?:hàng|hằng|mỗi)\\s+năm', monthDay: '(?:vào\\s+)?ngày\\s+{d}\\s+(?:hàng|hằng|mỗi)\\s+tháng', workdays: 'từ\\s+thứ\\s+(?:hai|2)\\s+đến\\s+thứ\\s+(?:sáu|6)|ngày\\s+trong\\s+tuần', and: 'và', pre: '(?:vào\\s+)?ngày',
  },
  hi: {
    today: 'आज', tomorrow: 'कल', after: 'परसों',
    daily: 'हर\\s+दिन|रोज़|रोज़|रोज|प्रतिदिन', weekly: 'हर\\s+(?:हफ़्ते|हफ़्ते|हफ्ते|सप्ताह)',
    wd: ['रविवार|इतवार', 'सोमवार', 'मंगलवार', 'बुधवार', 'गुरुवार|गुरूवार|बृहस्पतिवार', 'शुक्रवार', 'शनिवार'],
    every: 'हर\\s+{wd}(?:\\s+को)?', on: '(?:अगले\\s+)?{wd}(?:\\s+(?:को|तक))?',
    time: ['(?:(?:(?<am>सुबह)|(?<pm>दोपहर|शाम|रात))\\s+(?:को\\s+)?)?(?<h>\\d{1,2})(?::(?<m>\\d{2}))?\\s*बजे', HM.replace('[:.]', ':')],
    hours: '{n}\\s*(?:घंटे|घंटा|घण्टे)(?:\\s+(?:के\\s+लिए|तक))?', minutes: '{n}\\s*(?:मिनट)(?:\\s+(?:के\\s+लिए|तक))?',
    one: 'एक', half: 'आध[ाे]\\s+घंट[ाे](?:\\s+(?:के\\s+लिए|तक))?', range: `${A}\\s*(?:बजे\\s+)?से\\s+${Z}\\s*बजे(?:\\s+तक)?`,
    inDays: '{n}\\s+दिन\\s+(?:में|बाद)', inWeeks: '{n}\\s+(?:हफ़्ते|हफ़्ते|हफ्ते|सप्ताह)\\s+(?:में|बाद)', monthly: 'हर\\s+महीने',
    yearly: 'हर\\s+साल', monthDay: 'हर\\s+महीने\\s+(?:की\\s+)?{d}\\s+तारीख़?(?:\\s+को)?', workdays: 'सोमवार\\s+से\\s+शुक्रवार(?:\\s+तक)?', and: 'और',
  },
  ar: {
    today: 'اليوم', tomorrow: 'غد[اًا]*|غدًا|بكرة', after: 'بعد\\s+غد[اًا]*',
    daily: 'كل\\s+يوم(?!\\s+(?:ال)?(?:أحد|احد|اثنين|إثنين|ثلاثاء|أربعاء|اربعاء|خميس|جمعة|سبت))|يومي[ًا]*', weekly: 'كل\\s+أسبوع|أسبوعي[ًا]*',
    wd: ['الأحد|الاحد', 'الاثنين|الإثنين', 'الثلاثاء', 'الأربعاء|الاربعاء', 'الخميس', 'الجمعة', 'السبت'],
    every: 'كل\\s+(?:يوم\\s+)?{wd}|كل\\s+(?:يوم\\s+)?(?:أحد|اثنين|إثنين|ثلاثاء|أربعاء|خميس|جمعة|سبت)', on: '(?:يوم\\s+)?{wd}(?:\\s+القادم)?',
    time: ['(?:في\\s+)?(?:الساعة|عند)\\s+(?<h>\\d{1,2})(?::(?<m>\\d{2}))?(?:\\s*(?:(?<pm>مساءً|مساء|م)|(?<am>صباحًا|صباحا|ص)))?', HM.replace('[:.]', ':')],
    hours: 'لمدة\\s+(?:{n}\\s*)?(?:ساعات|ساعة)', minutes: 'لمدة\\s+{n}\\s*(?:دقائق|دقيقة)',
    half: 'لمدة\\s+نصف\\s+ساعة', range: `من\\s+(?:الساعة\\s+)?${A}\\s+(?:إلى|الى|حتى)\\s+(?:الساعة\\s+)?${Z}(?:\\s*(?:(?<pm>مساءً|مساء|م)|(?<am>صباحًا|صباحا|ص)))?`,
    inDays: '(?:بعد|خلال)\\s+{n}\\s+(?:أيام|ايام|يومًا|يوما|يوم)', inWeeks: 'بعد\\s+{n}\\s+(?:أسابيع|اسابيع|أسبوعًا|أسبوع)', monthly: 'كل\\s+شهر|شهري[ًا]*',
    yearly: 'كل\\s+(?:سنة|عام)|سنوي[ًا]*', monthDay: '(?:يوم\\s+)?{d}\\s+من\\s+كل\\s+شهر', and: 'و', pre: 'يوم|في|بتاريخ',
  },
  zh: {
    today: '今天|今日', tomorrow: '明天|明日', after: '后天|後天',
    daily: '每天|每日|每(?=早|晚)', weekly: '(?:每周|每週|每星期|每个星期)(?![一二三四五六日天])',
    wd: ['日|天', '一', '二', '三', '四', '五', '六'],
    every: '(?:每个?周|每個?週|每个?星期|每個?星期)(?:{wd})(?:[、和·,，]?(?:{wd}))*', on: '(?:下个?|本|这|這)?(?:周|週|星期|礼拜|禮拜)(?:{wd})',
    time: ['(?:在)?(?:(?<am>上午|早上|早晨|凌晨|早)|(?<pm>下午|晚上|傍晚|晚))?\\s*(?<h>\\d{1,2})\\s*[点點时時](?:(?<half>半)|(?<m>\\d{1,2})分?|整)?', `(?:在)?(?:(?<am>上午|早上|早晨|凌晨|早)|(?<pm>下午|晚上|傍晚|晚))?\\s*${HM.replace('[:.]', '[:：]')}`],
    hours: '(?:持续|持續)?{n}\\s*(?:个|個)?(?<plus>半)?(?:小时|小時|钟头)', minutes: '(?:持续|持續)?(?<![\\d点點时時]){n}\\s*分[钟鐘]', one: '[一1]', half: '(?:持续|持續)?半(?:个|個)?(?:小时|小時|钟头)', solid: true,
    range: '(?:从|從|在)?(?:(?<am>上午|早上|早晨|凌晨)|(?<pm>下午|晚上|傍晚))?\\s*(?<h>\\d{1,2})(?:[点點时時](?:(?<half>半)|(?<m>\\d{1,2})分?)?|[:：](?<m2>\\d{2}))\\s*(?:到|至|-|–|~|～)\\s*(?:下午|晚上|上午)?(?<eh>\\d{1,2})(?:[点點时時](?:(?<ehalf>半)|(?<em>\\d{1,2})分?)?|[:：](?<em2>\\d{2}))',
    nextWeek: '下(?:个|個)?(?:周|週|星期|礼拜|禮拜)',
    inDays: '{n}\\s*天(?:之|以)?[后後]', inWeeks: '{n}\\s*(?:个|個)?(?:周|週|星期)(?:之|以)?[后後]', monthly: '每(?:个|個)?月',
    yearly: '每年', monthDay: '每(?:个|個)?月{d}[号號日]', workdays: '(?:每(?:个|個)?)?工作日',
  },
  ja: {
    today: '今日|きょう', tomorrow: '明日|あした|あす', after: '明後日|あさって',
    daily: '毎日|毎(?=朝|晩|夜)', weekly: '毎週(?!(?:[月火水木金土日](?:[・、]?[月火水木金土日])*)(?:曜|(?![一-龯])))',
    wd: ['日', '月', '火', '水', '木', '金', '土'],
    every: '毎週の?(?:{wd})(?:[・、]?(?:{wd}))*(?:曜日?|(?![一-龯]))', on: '(?:来週の?|次の)?(?:{wd})曜日?(?:に|までに)?',
    time: ['(?:(?<am>午前|朝)|(?<pm>午後|夜|夕方|晩))?の?\\s*(?<h>\\d{1,2})時(?:(?<half>半)|(?<m>\\d{1,2})分)?(?:に|から)?', `(?:(?<am>午前|朝)|(?<pm>午後|夜|夕方|晩))?\\s*${HM.replace('[:.]', '[:：]')}(?:に|から)?`],
    hours: '{n}\\s*時間(?<plus>半)?', minutes: '(?<![\\d時]){n}\\s*分間?', solid: true,
    range: '(?:(?<am>午前|朝)|(?<pm>午後|夜|夕方|晩))?の?\\s*(?<h>\\d{1,2})(?:時(?:(?<half>半)|(?<m>\\d{1,2})分)?|[:：](?<m2>\\d{2}))\\s*(?:から|-|–|~|〜|～)\\s*(?:午前|午後)?(?<eh>\\d{1,2})(?:時(?!間)(?:(?<ehalf>半)|(?<em>\\d{1,2})分)?|[:：](?<em2>\\d{2}))(?:まで)?',
    nextWeek: '来週',
    inDays: '{n}\\s*日後(?:に|の)?', inWeeks: '{n}\\s*週間後(?:に|の)?', monthly: '毎月',
    yearly: '毎年', monthDay: '毎月{d}日(?:に)?', workdays: '平日(?:毎日|は毎日|に)?',
  },
  ko: {
    today: '오늘', tomorrow: '내일', after: '모레',
    daily: '매일', weekly: '매주(?!\\s*[월화수목금토일](?:[·,\\s]*[월화수목금토일])*(?:요일|(?=\\s|$)))',
    wd: ['일', '월', '화', '수', '목', '금', '토'],
    every: '매주\\s*(?:{wd})(?:(?:[·,]?\\s?(?:{wd}))*요일(?:에|마다)?|(?:[·,]?(?:{wd}))+(?:에|마다)?(?=\\s|$))|(?:{wd})요일마다', on: '(?:다음\\s*주\\s*)?(?:{wd})요일(?:에|까지)?',
    time: ['(?:(?<am>오전|아침|새벽)|(?<pm>오후|저녁|밤))?\\s*(?<h>\\d{1,2})\\s*시(?:\\s*(?<half>반)|\\s*(?<m>\\d{1,2})\\s*분)?(?:에|부터)?(?!간)', `(?:(?<am>오전|아침|새벽)|(?<pm>오후|저녁|밤))?\\s*${HM.replace('[:.]', ':')}(?:에|부터)?`],
    hours: '{n}\\s*시간(?<plus>\\s*반)?(?:\\s*동안)?', minutes: '{n}\\s*분(?:\\s*동안|간)', one: '한', half: '반\\s*시간(?:\\s*동안)?', solid: true,
    range: '(?:(?<am>오전|아침|새벽)|(?<pm>오후|저녁|밤))?\\s*(?<h>\\d{1,2})(?:\\s*시(?:\\s*(?<half>반)|\\s*(?<m>\\d{1,2})\\s*분)?|:(?<m2>\\d{2}))\\s*(?:부터|에서|-|–|~|～)\\s*(?:오전|오후|저녁|밤)?\\s*(?<eh>\\d{1,2})(?:\\s*시(?!간)(?:\\s*(?<ehalf>반)|\\s*(?<em>\\d{1,2})\\s*분)?|:(?<em2>\\d{2}))(?:까지)?',
    nextWeek: '다음\\s*주',
    inDays: '{n}\\s*일\\s*(?:후|뒤)(?:에)?', inWeeks: '{n}\\s*주\\s*(?:후|뒤)(?:에)?', monthly: '매월|매달',
    yearly: '매년', monthDay: '(?:매월|매달)\\s*{d}일(?:에|마다)?', workdays: '평일(?:마다|에)?(?=\\s|$)',
  },
  th: {
    today: 'วันนี้', tomorrow: 'พรุ่งนี้', after: 'มะรืน(?:นี้)?',
    daily: 'ทุกวัน(?!จันทร์|อังคาร|พุธ|พฤหัส|ศุกร์|เสาร์|อาทิตย์|ที่|ธรรมดา)|ทุกๆ\\s*วัน', weekly: 'ทุกสัปดาห์',
    wd: ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัส(?:บดี)?', 'ศุกร์', 'เสาร์'],
    every: 'ทุก(?:วัน)?{wd}', on: 'วัน{wd}(?:หน้า|นี้)?',
    time: [`(?:ตอน|เวลา)?\\s*${HM}(?:\\s*น\\.)?`, '(?:ตอน|เวลา)\\s*(?<h>\\d{1,2})\\s*(?:นาฬิกา|น\\.)', '(?:ตอน)?(?<pm>บ่าย)\\s*(?<h>\\d{1,2})\\s*โมง', '(?:ตอน)?(?<h>\\d{1,2})\\s*โมง(?:(?<am>เช้า)|(?<pm>เย็น))?', '(?:ตอน)?(?<tum>[1-5])\\s*ทุ่ม'],
    hours: '(?:เป็นเวลา\\s*)?{n}\\s*ชั่วโมง(?<plus>ครึ่ง)?', minutes: '(?:เป็นเวลา\\s*)?{n}\\s*นาที', half: '(?:เป็นเวลา\\s*)?ครึ่งชั่วโมง', solid: true,
    range: `(?:ตั้งแต่|ตอน|เวลา)?\\s*${A}(?:\\s*น\\.)?\\s*(?:ถึง|-|–)\\s*(?<eh>\\d{1,2})[:.](?<em>\\d{2})(?:\\s*น\\.)?`,
    inDays: 'อีก\\s*{n}\\s*วัน', inWeeks: 'อีก\\s*{n}\\s*(?:สัปดาห์|อาทิตย์)', monthly: 'ทุกเดือน',
    yearly: 'ทุกปี', monthDay: 'ทุกวันที่\\s*{d}(?:\\s*ของเดือน)?', workdays: '(?:ทุก)?วันธรรมดา|(?:วัน)?จันทร์\\s*(?:ถึง|-)\\s*(?:วัน)?ศุกร์', and: 'และ', pre: 'วันที่',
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
  half?: RegExp;
  range?: RegExp;
  inDays: RegExp;
  inWeeks: RegExp;
  monthly: RegExp;
  yearly: RegExp;
  monthDay: RegExp;
  workdays?: RegExp;
  /** «25. Dezember 2027», «12月25日»: группы d, y и mo (номер) или mon (название) */
  date: RegExp;
  /** номер месяца (0–11) по названию */
  monthOf: (name: string) => number;
  /** номер дня недели в найденном тексте */
  wdIn: (text: string) => number;
  /** все дни: «每周一三五», «매주 월·수·금», «毎週月水金» */
  wdsIn: (text: string) => number[];
  nextWeek?: RegExp;
}

const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
/** Названия месяцев, как их пишут в дате («5 grudnia»), и сами по себе («Dezember»): из Intl, без словаря */
function monthNames(code: MoreCode): string[][] {
  const { locale, tag }: { locale?: string; tag: string } = MORE[code];
  const loc = locale ?? tag;
  const inDate = new Intl.DateTimeFormat(loc, { day: 'numeric', month: 'long' });
  return Array.from({ length: 12 }, (_, i) => {
    const at = new Date(2026, i, 5);
    const name = inDate.formatToParts(at).find((x) => x.type === 'month')?.value ?? '';
    // без точек и знаков, которые часто не набирают: «फ़रवरी» / «फरवरी», «février» / «fevrier»
    return [...new Set([name, name.normalize('NFD').replace(/[\u0300-\u036f\u093c]/g, '').normalize('NFC')])].filter(Boolean);
  });
}

const cache = new Map<MoreCode, MoreRules>();
export function moreRules(code: MoreCode): MoreRules {
  let r = cache.get(code);
  if (r) return r;
  const w = WORDS[code];
  const re = (src: string) => new RegExp(w.solid ? `(?:${src})` : `(?<=^|[\\s,.;:()،])(?:${src})(?=$|[\\s,.;:!?()،؟])`, 'iu');
  const any = `(?:${w.wd.join('|')})`;
  // месяцы: длинные раньше — «tháng 12» не читается как «tháng 1»
  const months = w.solid && code !== 'th' ? [] : monthNames(code);
  const monAny = months.flat().sort((a, b) => b.length - a.length).map(esc).join('|');
  const pre = w.pre ? `(?:(?:${w.pre})\\s*)?` : '';
  const date =
    w.solid && code !== 'th'
      ? '(?:(?<y>\\d{4})\\s*[年년]\\s*)?(?<mo>\\d{1,2})\\s*[月월]\\s*(?<d>\\d{1,2})\\s*[日号號일](?:に|までに|에|까지)?'
      : `${pre}(?<d>\\d{1,2})(?:\\.|er|º|°)?\\s*(?:de\\s+)?(?<mon>${monAny})(?!\\p{L})(?:['’]?(?:da|de|ta|te))?(?:\\s+(?:de\\s+)?(?<y>\\d{4}))?${w.pre ? `|(?:${w.pre})\\s*(?<d2>\\d{1,2})[./](?<mo2>\\d{1,2})(?:[./](?<y2>\\d{4}))?\\.?` : ''}`;
  const num = w.one ? `(?:(?<n>\\d+(?:[.,]\\d+)?)|(?<one>${w.one}))` : '(?<n>\\d+(?:[.,]\\d+)?)';
  // арабское «كل خميس»: день без артикля
  const bare = code === 'ar' ? w.wd.map((d) => `${d}|${d.replace(/ال/g, '')}`) : w.wd;
  // «金曜日», «금요일»: 日 и 일 внутри слова «день недели» — не воскресенье
  const days = bare.map((d) => new RegExp(w.solid && code !== 'th' ? `(?<![曜요])(?:${d})(?=$|曜|요일|に|まで|\\s)` : `(?:${d})`, 'i'));
  const wdIn = (text: string) => days.findIndex((d) => d.test(text));
  r = {
    today: re(w.today), tomorrow: re(w.tomorrow), after: re(w.after), daily: re(w.daily), weekly: re(w.weekly),
    every: re(w.and ? `(?:${w.every})(?:(?:\\s*,\\s*|\\s${w.solid ? '*' : '+'}(?:${w.and})\\s*)(?:${w.every}|(?:${bare.join('|')})s?))*`.replace(/\{wd\}/g, any) : w.every.replace(/\{wd\}/g, any)), on: re(w.on.replace(/\{wd\}/g, any)),
    time: w.time.map((src) => re(w.solid ? src : `(?:at\\s+)?(?:${src})${w.am && w.pm ? `(?:\\s+(?:(?<am3>${w.am})|(?<pm3>${w.pm})))?` : ''}`)), hours: re(w.hours.replace('{n}', num)), minutes: re(w.minutes.replace('{n}', num)),
    inDays: re(w.inDays.replace('{n}', '(?<n>\\d{1,3})')), inWeeks: re(w.inWeeks.replace('{n}', '(?<n>\\d{1,2})')), monthly: re(w.monthly), yearly: re(w.yearly),
    monthDay: re(w.monthDay.replace('{d}', '(?<d>\\d{1,2})')), ...(w.workdays ? { workdays: re(w.workdays) } : {}), date: re(date),
    monthOf: (name) => {
      const key = name.toLocaleLowerCase(MORE[code].tag).replace(/\s+/g, ' ');
      return months.findIndex((v) => v.some((x) => x.toLocaleLowerCase(MORE[code].tag) === key));
    },
    ...(w.half ? { half: re(w.half) } : {}), ...(w.range ? { range: re(w.range) } : {}), ...(w.nextWeek ? { nextWeek: re(w.nextWeek) } : {}),
    wdIn,
    // китайский, японский, корейский: дни — отдельные знаки после «каждую неделю»
    wdsIn: (text) => {
      if (code !== 'zh' && code !== 'ja' && code !== 'ko') {
        const all = days.flatMap((d, i) => (d.test(text) ? [i] : []));
        return all.length ? all : [0];
      }
      const tail = text.replace(/^(?:每[个個]?(?:周|週|星期)|毎週の?|매주)|(?:曜日?|요일).*$/g, '');
      const set = w.wd.flatMap((d, i) => (d.split('|').some((x) => tail.includes(x)) ? [i] : []));
      return set.length ? set : [Math.max(0, wdIn(text))];
    },
  };
  cache.set(code, r);
  return r;
}
