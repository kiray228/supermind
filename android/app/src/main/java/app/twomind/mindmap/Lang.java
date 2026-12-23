package app.twomind.mindmap;

import android.content.Context;
import android.content.res.Configuration;
import android.content.res.Resources;
import android.os.Build;

import org.json.JSONObject;

import java.util.Locale;
import java.util.regex.Pattern;

/**
 * Язык подписей нативной части (виджеты, будильники, выбор карты): как в приложении.
 * Приложение присылает его в данных виджетов (поле lang: ru / en / kk / es / de / ja…); пока данных нет — по языкам системы,
 * как в src/i18n: первый казахский или русский/соседний — он; испанский и остальные — если стоят раньше английского; иначе английский.
 * Строки из ресурсов (values — английские, values-ru, values-kk, values-es, values-de…) — на любом; t(ru, en) для казахского — по-русски,
 * t(ru, en, kk) — по-казахски, t(ru, en, kk, es) — по-испански (без испанского варианта испанскому интерфейсу — английский).
 * Ещё шестнадцать языков переводятся по английской строке — LangMore.
 */
final class Lang {
    private Lang() {}

    private static final String KEY_LANG = "lang";
    /** Языки, носители которых чаще читают по-русски, чем по-английски (как RU_LIKE в src/i18n) */
    private static final Pattern RU_LIKE = Pattern.compile("^(ru|be|uz|ky|tg|hy|az|ka|tk|mn)\\b", Pattern.CASE_INSENSITIVE);
    private static final Pattern KK = Pattern.compile("^kk\\b", Pattern.CASE_INSENSITIVE);
    /** es, es-419, es-MX, es_ES — но не est (эстонский) */
    private static final Pattern ES = Pattern.compile("^es(?![a-z])", Pattern.CASE_INSENSITIVE);
    private static final Pattern EN_TAG = Pattern.compile("^en\\b", Pattern.CASE_INSENSITIVE);
    static final Locale RU = Locale.forLanguageTag("ru");
    static final Locale EN = Locale.ENGLISH;
    static final Locale KZ = Locale.forLanguageTag("kk");
    static final Locale ES_LOC = Locale.forLanguageTag("es");

    /** "ru" / "en" / "kk" / "es" или код из LangMore */
    private static volatile String code;
    private static final java.util.Map<String, Resources> resCache = new java.util.concurrent.ConcurrentHashMap<>();

    /** Язык из данных приложения или null */
    static String fromJson(String json) {
        if (json == null) return null;
        try {
            String l = new JSONObject(json).optString("lang", "");
            return "ru".equals(l) || "en".equals(l) || "kk".equals(l) || "es".equals(l) || LangMore.has(l) ? l : null;
        } catch (Exception e) {
            return null;
        }
    }

    /** Приложение прислало данные: запомнить язык отдельно (для быстрого чтения) */
    static void onData(Context ctx, String json) {
        String l = fromJson(json);
        if (l == null) return;
        ctx.getSharedPreferences(TodayWidget.PREFS, Context.MODE_PRIVATE).edit().putString(KEY_LANG, l).apply();
        code = l;
    }

    /** Язык подписей: "ru", "en", "kk", "es" или код из LangMore */
    static String code(Context ctx) {
        String v = code;
        if (v != null) return v;
        android.content.SharedPreferences p = ctx.getSharedPreferences(TodayWidget.PREFS, Context.MODE_PRIVATE);
        String l = p.getString(KEY_LANG, null);
        if (l == null) l = fromJson(p.getString("data", null));
        v = l != null ? l : systemLang();
        code = v;
        return v;
    }

    /** Подписи — по-английски */
    static boolean en(Context ctx) {
        return "en".equals(code(ctx));
    }

    /** Подписи — по-казахски */
    static boolean kk(Context ctx) {
        return "kk".equals(code(ctx));
    }

    /** Подписи — по-испански */
    static boolean es(Context ctx) {
        return "es".equals(code(ctx));
    }

    /** Язык по списку языков системы (теги BCP 47) — то же правило, что langFromSystem в src/i18n */
    static String fromTags(java.util.List<String> tags) {
        if (tags.isEmpty()) return "ru";
        boolean sawEn = false;
        for (String tag : tags) {
            if (KK.matcher(tag).find()) return "kk";
            if (RU_LIKE.matcher(tag).find()) return "ru";
            if (ES.matcher(tag).find() && !sawEn) return "es";
            String more = LangMore.ofTag(tag);
            // украинский — на любом месте: раньше вместо него был русский
            if (more != null && (!sawEn || "uk".equals(more))) return more;
            if (EN_TAG.matcher(tag).find()) sawEn = true;
        }
        return "en";
    }

    private static String systemLang() {
        java.util.List<String> tags = new java.util.ArrayList<>();
        if (Build.VERSION.SDK_INT >= 24) {
            android.os.LocaleList list = android.os.LocaleList.getDefault();
            for (int i = 0; i < list.size(); i++) tags.add(list.get(i).toLanguageTag());
        } else {
            tags.add(Locale.getDefault().toLanguageTag());
        }
        return fromTags(tags);
    }

    static Locale locale(Context ctx) {
        String c = code(ctx);
        if (LangMore.has(c)) return Locale.forLanguageTag(LangMore.TAGS.get(c));
        return "en".equals(c) ? EN : "kk".equals(c) ? KZ : "es".equals(c) ? ES_LOC : RU;
    }

    /** Русский или английский вариант (для казахского — русский, для испанского — английский) */
    static String t(Context ctx, String ru, String en) {
        String c = code(ctx);
        if (LangMore.has(c)) return tr(ctx, en);
        return "en".equals(c) || "es".equals(c) ? en : ru;
    }

    /** Русский, английский или казахский вариант (для испанского — английский) */
    static String t(Context ctx, String ru, String en, String kk) {
        String c = code(ctx);
        if (LangMore.has(c)) return tr(ctx, en);
        return "en".equals(c) || "es".equals(c) ? en : "kk".equals(c) ? kk : ru;
    }

    /** Русский, английский, казахский или испанский вариант */
    static String t(Context ctx, String ru, String en, String kk, String es) {
        String c = code(ctx);
        if (LangMore.has(c)) return tr(ctx, en);
        return "en".equals(c) ? en : "kk".equals(c) ? kk : "es".equals(c) ? es : ru;
    }

    /** Один из шестнадцати языков LangMore */
    static boolean more(Context ctx) {
        return LangMore.has(code(ctx));
    }

    private static volatile String moreCode;
    private static volatile LangMore moreTable;

    /** Перевод английской подписи на язык LangMore; на остальных языках и без таблицы — как есть */
    static String tr(Context ctx, String en) {
        String c = code(ctx);
        if (!LangMore.has(c)) return en;
        LangMore m = moreTable;
        if (m == null || !c.equals(moreCode)) {
            m = new LangMore(readTable(ctx, c));
            moreTable = m;
            moreCode = c;
        }
        return m.tr(en);
    }

    private static java.util.Map<String, String> readTable(Context ctx, String code) {
        java.util.Map<String, String> out = new java.util.HashMap<>();
        try (java.io.InputStream in = ctx.getAssets().open("lang/" + code + ".json")) {
            java.io.ByteArrayOutputStream buf = new java.io.ByteArrayOutputStream();
            byte[] b = new byte[8192];
            int n;
            while ((n = in.read(b)) > 0) buf.write(b, 0, n);
            JSONObject o = new JSONObject(buf.toString("UTF-8"));
            for (java.util.Iterator<String> it = o.keys(); it.hasNext(); ) {
                String k = it.next();
                out.put(k, o.getString(k));
            }
        } catch (Exception e) {
            // подписи останутся английскими
        }
        return out;
    }

    /**
     * Число со словом: по-русски — три формы (1 день, 2 дня, 5 дней), по-английски — две (1 day, 2 days).
     * Возвращает только слово, без числа. Для казахского — русские формы; с аргументом kk — казахское слово.
     * Для испанского без испанских форм — английские.
     */
    static String plural(Context ctx, int n, String one, String few, String many, String enOne, String enMany) {
        if (more(ctx)) return tr(ctx, Math.abs(n) == 1 ? enOne : enMany);
        if (en(ctx) || es(ctx)) return Math.abs(n) == 1 ? enOne : enMany;
        return ruPlural(n, one, few, many);
    }

    /** То же с казахским: после числа слово по-казахски не меняется (5 күн, 3 тапсырма) — одна форма */
    static String plural(Context ctx, int n, String one, String few, String many, String enOne, String enMany, String kk) {
        if (kk(ctx)) return kk;
        return plural(ctx, n, one, few, many, enOne, enMany);
    }

    /** То же с испанским: две формы, как в английском (1 día, 2 días) */
    static String plural(Context ctx, int n, String one, String few, String many, String enOne, String enMany, String kk, String esOne, String esMany) {
        if (es(ctx)) return Math.abs(n) == 1 ? esOne : esMany;
        return plural(ctx, n, one, few, many, enOne, enMany, kk);
    }

    static String ruPlural(int n, String one, String few, String many) {
        int a = Math.abs(n) % 100, b = a % 10;
        if (a > 10 && a < 20) return many;
        if (b == 1) return one;
        if (b >= 2 && b <= 4) return few;
        return many;
    }

    /** Ресурсы на языке приложения (а не системы): для строк из values (английские) / values-ru / values-kk / values-de… */
    static Resources res(Context ctx) {
        String k = code(ctx);
        Resources r = resCache.get(k);
        if (r != null) return r;
        Configuration c = new Configuration(ctx.getResources().getConfiguration());
        c.setLocale(locale(ctx));
        r = ctx.createConfigurationContext(c).getResources();
        resCache.put(k, r);
        return r;
    }

    static String str(Context ctx, int id) {
        return res(ctx).getString(id);
    }
}
